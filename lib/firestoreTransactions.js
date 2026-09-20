import {
  doc, collection, runTransaction, updateDoc, setDoc, increment, serverTimestamp,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  computeNextHandPositions, getFirstToActPreflop, getFirstToActPostflop, getNextSeatToAct,
  isStreetClosed, countPlayersStillInHand, splitPot, computeSidePots, computeMinRaiseTotal,
} from './pokerLogic';
import { buildPlayerDoc, generateGuestId } from './players';

const STREETS = ['preflop', 'flop', 'turn', 'river'];

// Writes an entry to the game's append-only action-log subcollection as part of an in-flight transaction.
// `seq` breaks ties between entries written by the SAME transaction: every write in one commit resolves to the
// identical serverTimestamp, so ordering by createdAt alone leaves same-commit entries in random document-id
// order — which is how Hand History ended up printing "— River —" above "— Turn —" on an all-in runout, and how
// a fold-out win could print before the fold that caused it. Callers that log more than once pass increasing
// values; readers sort on (createdAt, seq) via sortActionLog() in lib/handHistory.js.
// Returns the new entry's document id so a caller can reference it later — undoLastAction() needs it to name
// exactly which entries its undo retracts, since the log is append-only and nothing is ever deleted or rewritten.
function logAction(tx, gameCode, entry, seq = 0) {
  const ref = doc(collection(db, 'games', gameCode, 'actions'));
  tx.set(ref, { ...entry, seq, createdAt: serverTimestamp() });
  return ref.id;
}

// Snapshots a player's identity as it stands right now, for embedding in a log entry. Session stats used to
// resolve names by looking up the CURRENT occupant of a seat index, which silently mis-attributed a whole
// session's stats once a seat changed hands (leave + rejoin, or a host reseating people) and dropped anyone who
// had left the table entirely. Stamping identity at write time is the same reason pot_awarded already records
// displayName on its `winners`, extended to every entry stats are derived from.
function playerIdentity(p) {
  return { playerId: p.id, seatIndex: p.seatIndex, displayName: p.displayName };
}

// Fetches the game doc and the fresh state of a set of player docs inside a transaction, for atomic read-then-write logic.
async function readGameAndPlayers(tx, gameCode, playerIds) {
  const gameRef = doc(db, 'games', gameCode);
  const gameSnap = await tx.get(gameRef);
  if (!gameSnap.exists()) throw new Error('Game not found.');
  const game = gameSnap.data();

  const players = [];
  for (const id of playerIds) {
    const ref = doc(db, 'games', gameCode, 'players', id);
    const snap = await tx.get(ref);
    players.push({ id, ref, ...snap.data() });
  }
  return { gameRef, game, players };
}

// Snapshots every player's mutable per-hand fields plus the game's mutable turn/pot fields, for one-step undo.
// Captures ALL players, not just whoever's acting — a raise/all-in can reset hasActedThisStreet on OTHER live
// players (reopening the street), and a fold-out win pays a DIFFERENT player than the one folding, so undoing
// either correctly requires more than just the acting player's own prior state.
function buildUndoSnapshot(game, players) {
  const playersSnapshot = {};
  players.forEach((p) => {
    playersSnapshot[p.id] = {
      stack: p.stack,
      currentStreetBet: p.currentStreetBet,
      handContribution: p.handContribution || 0,
      isFolded: p.isFolded,
      isAllIn: p.isAllIn,
      hasActedThisStreet: p.hasActedThisStreet,
    };
  });
  return {
    forHandNumber: game.currentHandNumber,
    gameFields: {
      pot: game.pot,
      currentBetToMatch: game.currentBetToMatch,
      // Restored alongside currentBetToMatch, never separately: computeMinRaiseTotal derives the legal minimum
      // raise from BOTH fields, so putting the bet back without the raise size that produced it leaves the table
      // demanding a min-raise sized off an action that no longer exists (undo a raise to $50 over a $10 bet and
      // the next raise would still have to be to $50, blocking every legal raise in between).
      lastRaiseSize: game.lastRaiseSize || 0,
      lastAggressorSeatIndex: game.lastAggressorSeatIndex,
      currentTurnSeatIndex: game.currentTurnSeatIndex,
      currentStreet: game.currentStreet,
    },
    players: playersSnapshot,
  };
}

// Starts a new hand: rotates dealer/small-blind/big-blind, posts blinds, resets per-hand player state, and sets the first seat to act.
// Used both to start the very first hand from the Lobby and to deal each subsequent hand from the table.
export async function startHand(gameCode, seatedPlayerIds) {
  await runTransaction(db, async (tx) => {
    const { gameRef, game, players } = await readGameAndPlayers(tx, gameCode, seatedPlayerIds);

    // Recompute active status from actual stack size (busted players who didn't rebuy sit out, rebought players return),
    // and clear last hand's fold/all-in state — dealer/blind rotation must see everyone as fresh for the new hand.
    const effectivePlayers = players.map((p) => ({ ...p, isActive: p.stack > 0, isFolded: false, isAllIn: false }));
    const activeCount = effectivePlayers.filter((p) => p.isActive).length;
    if (activeCount < 2) throw new Error('Need at least 2 players with chips to start a hand.');

    const prevDealer = game.dealerSeatIndex !== null && game.dealerSeatIndex !== undefined ? game.dealerSeatIndex : -1;
    const { dealerSeatIndex, sbSeatIndex, bbSeatIndex } = computeNextHandPositions(prevDealer, effectivePlayers, game.seatCount);
    const utgSeatIndex = getFirstToActPreflop(bbSeatIndex, effectivePlayers, game.seatCount);

    const sbPlayer = effectivePlayers.find((p) => p.seatIndex === sbSeatIndex);
    const bbPlayer = effectivePlayers.find((p) => p.seatIndex === bbSeatIndex);
    // Intentional: a blind is capped at what the player actually has. A big blind who can't cover the full amount
    // posts all-in for less, and the bet everyone else has to match is that smaller real amount (set as
    // currentBetToMatch below) — standard poker, since you can only ever be asked to match chips that are really
    // in front of you. This is not a rounding bug; don't "correct" it to the nominal big blind.
    const sbPost = Math.min(game.smallBlind, sbPlayer.stack);
    const bbPost = Math.min(game.bigBlind, bbPlayer.stack);

    effectivePlayers.forEach((p) => {
      if (!p.isActive) {
        tx.update(p.ref, {
          isActive: false, currentStreetBet: 0, handContribution: 0, hasActedThisStreet: false, isFolded: false, isAllIn: false,
        });
        return;
      }
      const postAmount = p.seatIndex === sbSeatIndex ? sbPost : p.seatIndex === bbSeatIndex ? bbPost : 0;
      tx.update(p.ref, {
        isActive: true,
        isFolded: false,
        isAllIn: postAmount > 0 && postAmount === p.stack,
        currentStreetBet: postAmount,
        handContribution: postAmount,
        hasActedThisStreet: false,
        stack: p.stack - postAmount,
      });
    });

    tx.update(gameRef, {
      status: 'active',
      currentHandNumber: increment(1),
      dealerSeatIndex,
      sbSeatIndex,
      bbSeatIndex,
      utgSeatIndex,
      currentTurnSeatIndex: utgSeatIndex,
      currentStreet: 'preflop',
      currentBetToMatch: bbPost,
      // Reset each new hand: nobody's raised yet, so the minimum first raise is governed by the big-blind floor
      // in computeMinRaiseTotal, not by whatever the last hand's biggest raise happened to be.
      lastRaiseSize: 0,
      lastAggressorSeatIndex: bbSeatIndex,
      pot: sbPost + bbPost,
      undoSnapshot: null,
      updatedAt: serverTimestamp(),
    });

    logAction(tx, gameCode, {
      type: 'hand_start', dealerSeatIndex, sbSeatIndex, bbSeatIndex, sbPost, bbPost,
      handNumber: (game.currentHandNumber || 0) + 1,
    });
  });
}

// Applies a player's action (fold/check/call/raise/all-in/straddle), validates it's legal and their turn, and advances turn/street state.
// actingPlayerId is normally the caller's own uid, but the host may pass a guest player's id to act on behalf of a no-phone player they added.
export async function submitAction(gameCode, callerUid, actingPlayerId, actionType, amount, seatedPlayerIds) {
  await runTransaction(db, async (tx) => {
    const { gameRef, game, players } = await readGameAndPlayers(tx, gameCode, seatedPlayerIds);

    const me = players.find((p) => p.id === actingPlayerId);
    if (!me) throw new Error('That player is not seated in this game.');
    if (actingPlayerId !== callerUid && game.hostUid !== callerUid) {
      throw new Error('Only the host can act on behalf of another player.');
    }
    if (game.currentTurnSeatIndex !== me.seatIndex) throw new Error("It's not your turn.");
    if (me.isFolded || me.isAllIn) throw new Error('You cannot act right now.');

    const undoSnapshot = buildUndoSnapshot(game, players);

    let newStack = me.stack;
    let newStreetBet = me.currentStreetBet;
    let newHandContribution = me.handContribution || 0;
    let newPot = game.pot;
    let newCurrentBetToMatch = game.currentBetToMatch;
    let newLastAggressor = game.lastAggressorSeatIndex;
    // Only changes when this action itself raises the bet — carried through unchanged for fold/check/call/an
    // all-in that merely calls, since the "size of the last raise" a future raise must beat hasn't changed.
    let newLastRaiseSize = game.lastRaiseSize || 0;
    let newIsFolded = false;
    let newIsAllIn = false;
    let newHasActed = true;
    // The raw `amount` param is only meaningful as-is for raise/straddle (a raise-TO target). call/allin pass
    // `null` for it since the amount is derived from state, not chosen by the caller — logAmount fills that in
    // with the actual chips contributed so the action log (and Hand History) can show a real dollar figure.
    let logAmount = amount || 0;

    if (actionType === 'fold') {
      newIsFolded = true;
    } else if (actionType === 'check') {
      if (me.currentStreetBet !== game.currentBetToMatch) throw new Error('There is a bet to call, you cannot check.');
    } else if (actionType === 'call') {
      const toCall = Math.min(game.currentBetToMatch - me.currentStreetBet, me.stack);
      newStack = me.stack - toCall;
      newStreetBet = me.currentStreetBet + toCall;
      newHandContribution += toCall;
      newPot = game.pot + toCall;
      newIsAllIn = newStack === 0 && toCall > 0;
      logAmount = toCall;
    } else if (actionType === 'raise' || actionType === 'straddle') {
      const targetTotal = actionType === 'straddle' ? game.straddleAmount : amount;
      if (!targetTotal || targetTotal <= game.currentBetToMatch) {
        throw new Error('Raise must be greater than the current bet.');
      }
      // A straddle's amount is fixed by the game's own config (already validated by canStraddle), not chosen by
      // the player, so it's exempt from the true-min-raise floor below — only a freely-chosen raise needs it.
      if (actionType === 'raise') {
        const minRaiseTotal = computeMinRaiseTotal(
          game.currentBetToMatch, game.lastRaiseSize, game.bigBlind, me.currentStreetBet + me.stack
        );
        if (targetTotal < minRaiseTotal) {
          throw new Error(`Raise must be to at least $${minRaiseTotal} (or go all-in for less).`);
        }
      }
      const addAmount = Math.min(targetTotal - me.currentStreetBet, me.stack);
      newStack = me.stack - addAmount;
      newStreetBet = me.currentStreetBet + addAmount;
      newHandContribution += addAmount;
      newPot = game.pot + addAmount;
      newLastRaiseSize = newStreetBet - game.currentBetToMatch;
      newCurrentBetToMatch = newStreetBet;
      newLastAggressor = me.seatIndex;
      newIsAllIn = newStack === 0;
      // A straddle behaves like a blind post, not a voluntary raise: the straddler still gets a closing option later.
      newHasActed = actionType !== 'straddle';
    } else if (actionType === 'allin') {
      const addAmount = me.stack;
      newStack = 0;
      newStreetBet = me.currentStreetBet + addAmount;
      newHandContribution += addAmount;
      newPot = game.pot + addAmount;
      newIsAllIn = true;
      if (newStreetBet > game.currentBetToMatch) {
        newLastRaiseSize = newStreetBet - game.currentBetToMatch;
        newCurrentBetToMatch = newStreetBet;
        newLastAggressor = me.seatIndex;
      }
      logAmount = addAmount;
    } else {
      throw new Error('Unknown action type.');
    }

    tx.update(me.ref, {
      stack: newStack,
      currentStreetBet: newStreetBet,
      handContribution: newHandContribution,
      isFolded: newIsFolded,
      isAllIn: newIsAllIn,
      hasActedThisStreet: newHasActed,
    });

    const updatedPlayers = players.map((p) => (p.id === actingPlayerId
      ? {
        ...p, stack: newStack, currentStreetBet: newStreetBet, handContribution: newHandContribution,
        isFolded: newIsFolded, isAllIn: newIsAllIn, hasActedThisStreet: newHasActed,
      }
      : p));

    // A raise/straddle/all-in that increases the bet re-opens action: everyone else must act again.
    if (newCurrentBetToMatch > game.currentBetToMatch) {
      updatedPlayers.forEach((p) => {
        if (p.id !== actingPlayerId && p.isActive && !p.isFolded && !p.isAllIn) {
          tx.update(p.ref, { hasActedThisStreet: false });
          p.hasActedThisStreet = false;
        }
      });
    }

    const gameUpdate = {
      pot: newPot,
      currentBetToMatch: newCurrentBetToMatch,
      lastRaiseSize: newLastRaiseSize,
      lastAggressorSeatIndex: newLastAggressor,
      undoSnapshot,
      updatedAt: serverTimestamp(),
    };

    let foldWinEntry = null;
    if (countPlayersStillInHand(updatedPlayers) <= 1) {
      const winner = updatedPlayers.find((p) => p.isActive && !p.isFolded);
      if (winner) {
        // A fold-out win never goes through awardPot(), so it's the only hand-ending path with no dedicated
        // "who won" log entry otherwise — needed for stats like win-rate-postflop, which must count wins
        // regardless of whether the hand ended by real showdown or everyone else folding.
        foldWinEntry = {
          type: 'hand_won_by_fold', winnerId: winner.id, displayName: winner.displayName,
          seatIndex: winner.seatIndex, amount: newPot, handNumber: game.currentHandNumber,
        };
      }
      // Pay the winner and sweep everyone's leftover per-hand display state in the same pass — the chips just
      // moved into the winner's stack, so a seat still showing its last bet next to a $0 pot would display
      // phantom money, and a seat still tagged ALL IN or Folded is describing a hand that's already over (an
      // "ALL IN" tag directly above "stack $80" is simply false). The hand is finished, so all three clear
      // together. (The undo snapshot captured every player's pre-action values, so Undo restores these cleanly.)
      updatedPlayers.forEach((p) => {
        const fields = { isFolded: false, isAllIn: false };
        if (winner && p.id === winner.id) fields.stack = winner.stack + newPot;
        if (p.currentStreetBet > 0) fields.currentStreetBet = 0;
        tx.update(p.ref, fields);
      });
      gameUpdate.pot = 0;
      gameUpdate.currentTurnSeatIndex = null;
      gameUpdate.currentStreet = null;
    } else if (isStreetClosed({ ...game, currentBetToMatch: newCurrentBetToMatch }, updatedPlayers)) {
      gameUpdate.currentTurnSeatIndex = null;
    } else {
      gameUpdate.currentTurnSeatIndex = getNextSeatToAct(me.seatIndex, updatedPlayers, game.seatCount);
    }

    // Logged before the game doc is written so their ids can go into the undo snapshot: undoLastAction() needs to
    // name the exact entries it retracts, since the log is append-only and it can't delete or rewrite them.
    const loggedIds = [logAction(tx, gameCode, {
      seatIndex: me.seatIndex, uid: actingPlayerId, actedByUid: callerUid, displayName: me.displayName,
      type: actionType, amount: logAmount, street: game.currentStreet, handNumber: game.currentHandNumber,
    })];
    if (foldWinEntry) loggedIds.push(logAction(tx, gameCode, foldWinEntry, 1));
    undoSnapshot.actionIds = loggedIds;

    tx.update(gameRef, gameUpdate);
  });
}

// Advances from the current street to the next (flop/turn/river), resetting per-street bet state — only once betting is closed.
export async function advanceStreet(gameCode, seatedPlayerIds) {
  await runTransaction(db, async (tx) => {
    const { gameRef, game, players } = await readGameAndPlayers(tx, gameCode, seatedPlayerIds);

    if (!isStreetClosed(game, players)) throw new Error('Betting is not complete for this street yet.');

    const idx = STREETS.indexOf(game.currentStreet);
    if (idx === -1 || idx === STREETS.length - 1) throw new Error('No further streets to advance to.');

    players.forEach((p) => {
      if (p.isActive && !p.isFolded) {
        tx.update(p.ref, { currentStreetBet: 0, hasActedThisStreet: false });
      }
    });

    const resetPlayers = players.map((p) => (p.isActive && !p.isFolded ? { ...p, currentStreetBet: 0, hasActedThisStreet: false } : p));
    const live = resetPlayers.filter((p) => p.isActive && !p.isFolded);
    // Once at most one live player isn't all-in, no further betting is possible for the rest of the hand — skip
    // straight through to the river/showdown in this same transaction instead of making the host tap "Next Street"
    // through each remaining street in turn for a betting round that can never actually happen.
    const noMoreBettingPossible = live.filter((p) => !p.isAllIn).length <= 1;

    let nextStreet = STREETS[idx + 1];
    // Every street logged below lands in one commit with one shared timestamp, so each entry carries its own
    // increasing seq — without it the runout's streets render in random order (see logAction).
    let logSeq = 0;
    logAction(tx, gameCode, {
      type: 'street_advance', street: nextStreet, handNumber: game.currentHandNumber,
      // Only meaningful on the preflop->flop transition — the "who saw the flop" record win-rate-postflop stats
      // are computed against. Cheap to compute since `players` (with fresh isFolded/isActive) is already loaded.
      // sawFlopPlayers carries each player's identity as of this deal; sawFlopSeatIndices is kept alongside it
      // only so logs written before that existed still render.
      ...(nextStreet === 'flop'
        ? { sawFlopSeatIndices: live.map((p) => p.seatIndex), sawFlopPlayers: live.map(playerIdentity) }
        : {}),
    }, logSeq);
    while (noMoreBettingPossible && nextStreet !== 'river') {
      nextStreet = STREETS[STREETS.indexOf(nextStreet) + 1];
      logSeq += 1;
      logAction(tx, gameCode, { type: 'street_advance', street: nextStreet, handNumber: game.currentHandNumber }, logSeq);
    }

    const nextTurnSeatIndex = noMoreBettingPossible
      ? null : getFirstToActPostflop(game.dealerSeatIndex, resetPlayers, game.seatCount);

    tx.update(gameRef, {
      currentStreet: nextStreet,
      currentBetToMatch: 0,
      // A new street is a fresh betting round: last street's raise sizes don't carry over, so the minimum
      // opening bet here falls back to the big-blind floor in computeMinRaiseTotal.
      lastRaiseSize: 0,
      lastAggressorSeatIndex: null,
      currentTurnSeatIndex: nextTurnSeatIndex,
      undoSnapshot: null,
      updatedAt: serverTimestamp(),
    });
  });
}

// Awards the pot to declared winners at showdown, one entry in potAwards per side-pot layer (main pot first, then
// each side pot outward), in the same order lib/pokerLogic.js's computeSidePots() returns them — the common case
// (no all-in-for-less this hand) is just a single layer covering the whole pot. Side pots are recomputed here from
// each player's handContribution rather than trusted from the client, so the payout math can't be spoofed; only the
// *choice* of winner(s) within each layer's eligible set comes from the host via potAwards.
export async function awardPot(gameCode, potAwards, seatedPlayerIds) {
  await runTransaction(db, async (tx) => {
    const { gameRef, game, players } = await readGameAndPlayers(tx, gameCode, seatedPlayerIds);

    if (game.currentStreet !== 'river' && game.currentTurnSeatIndex !== null) {
      throw new Error('Betting must be complete before awarding the pot.');
    }
    if (game.pot <= 0) throw new Error('There is no pot to award.');

    const sidePots = computeSidePots(players);
    if (sidePots.length !== potAwards.length) {
      throw new Error('The pot changed since this screen opened — reopen Award Pot and try again.');
    }

    const payoutsBySeat = {};
    // Keyed by player id (not seat) so history can render "who won" from immutable log data, unaffected by a seat
    // later being reassigned to a different player via the leave/rejoin feature — the same reason every OTHER
    // logged action already carries displayName alongside seatIndex.
    const winnersByPlayerId = {};
    // Per-layer eligibility + winners, kept separate from the flattened winnersByPlayerId above — head-to-head
    // stats need to know exactly who contested the SAME money, and a flattened whole-hand union would wrongly
    // treat two players as having gone head-to-head if one was only eligible for a side pot the other never funded.
    const potLayers = [];
    sidePots.forEach((pot, i) => {
      const { winnerIds, remainderSeatOverride } = potAwards[i];
      const winners = players.filter((p) => winnerIds.includes(p.id));
      const winnerSeatIndices = winners.map((p) => p.seatIndex);
      const allEligible = winnerSeatIndices.length > 0
        && winnerSeatIndices.every((s) => pot.eligibleSeatIndices.includes(s));
      if (!allEligible) throw new Error('Invalid winner selection for one of the pots.');

      const payouts = splitPot(pot.amount, winnerSeatIndices, game.dealerSeatIndex, game.seatCount, remainderSeatOverride);
      winners.forEach((p) => {
        const amount = payouts[p.seatIndex] || 0;
        payoutsBySeat[p.seatIndex] = (payoutsBySeat[p.seatIndex] || 0) + amount;
        if (!winnersByPlayerId[p.id]) {
          winnersByPlayerId[p.id] = { playerId: p.id, displayName: p.displayName, seatIndex: p.seatIndex, amount: 0 };
        }
        winnersByPlayerId[p.id].amount += amount;
      });
      potLayers.push({
        amount: pot.amount,
        eligibleSeatIndices: pot.eligibleSeatIndices,
        winnerSeatIndices,
        // Identities stamped at write time, for the same reason winnersByPlayerId above carries displayName:
        // head-to-head and showdown stats are per-layer, and resolving these seat indices against the live
        // players list at read time re-labels a whole session's records the moment a seat changes hands.
        eligiblePlayers: players.filter((p) => pot.eligibleSeatIndices.includes(p.seatIndex)).map(playerIdentity),
        winnerPlayers: winners.map(playerIdentity),
      });
    });

    players.forEach((p) => {
      const payout = payoutsBySeat[p.seatIndex] || 0;
      // Sweep the finished hand's per-seat display state: leftover street bets (a river betting round that closed
      // leaves them populated) would show phantom money next to an empty pot, and the ALL IN / Folded tags would
      // keep describing a hand that's over — an "ALL IN" tag sitting above a freshly-paid "stack $80" is just
      // wrong. startHand() recomputes all of this on the next deal; this only fixes the between-hands view.
      const fields = { isFolded: false, isAllIn: false };
      if (payout > 0) fields.stack = p.stack + payout;
      if (p.currentStreetBet > 0) fields.currentStreetBet = 0;
      tx.update(p.ref, fields);
    });

    tx.update(gameRef, {
      pot: 0,
      currentStreet: null,
      currentTurnSeatIndex: null,
      undoSnapshot: null,
      updatedAt: serverTimestamp(),
    });

    logAction(tx, gameCode, {
      type: 'pot_awarded', potAwards, payoutsBySeat, winners: Object.values(winnersByPlayerId), potLayers, handNumber: game.currentHandNumber,
    });
  });
}

// Reverts the single most recent submitAction call, host-only tool for a fat-fingered Fold/Raise/etc. Restores
// every player's and the game's pre-action fields from the snapshot submitAction wrote on that same call, then
// clears the snapshot so it can't be replayed. Only ever covers the latest action — startHand/advanceStreet/
// awardPot each clear the snapshot themselves, so undo becomes unavailable the instant anything else happens.
export async function undoLastAction(gameCode) {
  const gameRef = doc(db, 'games', gameCode);
  await runTransaction(db, async (tx) => {
    const gameSnap = await tx.get(gameRef);
    if (!gameSnap.exists()) throw new Error('Game not found.');
    const game = gameSnap.data();
    const snapshot = game.undoSnapshot;
    if (!snapshot) throw new Error('Nothing to undo.');
    if (snapshot.forHandNumber !== game.currentHandNumber) throw new Error('Too late to undo — a new hand has started.');

    Object.entries(snapshot.players).forEach(([playerId, fields]) => {
      tx.update(doc(db, 'games', gameCode, 'players', playerId), fields);
    });
    // The log is append-only, so an undo can't erase what it reverses — it appends a retraction naming the
    // entries that no longer happened. Readers drop both the retraction and everything it names (see
    // excludeUndoneActions in lib/handHistory.js), which keeps an undone fold out of Hand History and, more
    // importantly, out of Most Folds / VPIP / win-rate — an action the table took back shouldn't score.
    if (snapshot.actionIds?.length) {
      logAction(tx, gameCode, {
        type: 'action_undone',
        undoneActionIds: snapshot.actionIds,
        handNumber: game.currentHandNumber,
      });
    }
    tx.update(gameRef, { ...snapshot.gameFields, undoSnapshot: null, updatedAt: serverTimestamp() });
  });
}

// Adds a rebuy/add-on to a player's stack and cost basis — doesn't affect turn order, but is logged to the action
// log (unlike a plain increment) so session stats can derive a "most rebuys" count. Used for the host's own rebuy,
// which applies immediately with no approval step.
export async function rebuy(gameCode, uid, amount) {
  const gameRef = doc(db, 'games', gameCode);
  const playerRef = doc(db, 'games', gameCode, 'players', uid);
  await runTransaction(db, async (tx) => {
    const [gameSnap, playerSnap] = await Promise.all([tx.get(gameRef), tx.get(playerRef)]);
    if (!gameSnap.exists() || !playerSnap.exists()) throw new Error('Game or player not found.');
    const game = gameSnap.data();
    const player = playerSnap.data();
    // A hand already in progress dealt this player out (they were busted at deal time) — flipping isActive true
    // right now would make turn order, isStreetClosed, and side-pot eligibility treat them as "live" in a hand
    // they never posted blinds into or had a turn in. Leave isActive alone mid-hand; startHand's own stack>0
    // recompute deals them back in cleanly once the actual next hand starts. Between hands it's safe to reactivate
    // immediately so their seat shows "back in" right away instead of waiting for the next deal.
    const handInProgress = game.currentTurnSeatIndex !== null || !!game.currentStreet;
    // No add-ons while live in a hand: adding chips mid-hand raises your all-in ceiling against opponents who
    // committed to the pot when your stack was smaller. Busted (isActive false) or already-folded players aren't
    // contesting this pot, so their rebuys can safely land now and take effect from the next deal.
    if (handInProgress && player.isActive && !player.isFolded) {
      throw new Error("Can't add chips while you're in a hand — finish the hand first.");
    }
    tx.update(playerRef, {
      stack: increment(amount),
      totalBuyIn: increment(amount),
      ...(handInProgress ? {} : { isActive: true }),
    });
    // Retire any pending undo: its snapshot holds this player's PRE-rebuy stack, so replaying it after chips have
    // been added would silently delete them from the table while totalBuyIn still counts them — the player ends
    // the night short by exactly the rebuy amount. Adding chips is the rarer event, so it wins over undo.
    tx.update(gameRef, { undoSnapshot: null });
    logAction(tx, gameCode, {
      type: 'rebuy', uid, displayName: player.displayName, seatIndex: player.seatIndex,
      amount, handNumber: gameSnap.data().currentHandNumber || 0,
    });
  });
}

// Files a rebuy request that sits pending until the host approves or denies it — used for every non-host rebuy.
export async function requestRebuy(gameCode, uid, displayName, amount) {
  const ref = doc(collection(db, 'games', gameCode, 'rebuyRequests'));
  await setDoc(ref, {
    uid, displayName, amount, status: 'pending', createdAt: serverTimestamp(),
  });
}

// Approves a pending rebuy request, applying the chips to the requester's stack. Idempotent against double-approval
// (a stale second tap after the first already resolved the request) via the pending-status re-check inside the transaction.
export async function approveRebuy(gameCode, requestId) {
  const reqRef = doc(db, 'games', gameCode, 'rebuyRequests', requestId);
  const gameRef = doc(db, 'games', gameCode);
  await runTransaction(db, async (tx) => {
    const [snap, gameSnap] = await Promise.all([tx.get(reqRef), tx.get(gameRef)]);
    if (!snap.exists() || snap.data().status !== 'pending') return;
    const { uid, displayName, amount } = snap.data();
    const playerRef = doc(db, 'games', gameCode, 'players', uid);
    const playerSnap = await tx.get(playerRef);
    if (!playerSnap.exists()) throw new Error('That player is no longer in this game.');
    const game = gameSnap.exists() ? gameSnap.data() : {};
    // Same mid-hand guards as rebuy() above — see its comments for why isActive can't flip true while a hand
    // this player was dealt out of is still in progress, and why a player live in the current hand can't add on.
    const handInProgress = game.currentTurnSeatIndex !== null || !!game.currentStreet;
    const target = playerSnap.data();
    if (handInProgress && target.isActive && !target.isFolded) {
      throw new Error("They're still in this hand — approve the rebuy once the hand is over.");
    }
    tx.update(playerRef, {
      stack: increment(amount),
      totalBuyIn: increment(amount),
      ...(handInProgress ? {} : { isActive: true }),
    });
    // Same reason as rebuy() above: a pending undo snapshot predates these chips and would erase them.
    if (gameSnap.exists()) tx.update(gameRef, { undoSnapshot: null });
    tx.update(reqRef, { status: 'approved' });
    logAction(tx, gameCode, {
      type: 'rebuy', uid, displayName, seatIndex: playerSnap.data().seatIndex,
      amount, handNumber: gameSnap.exists() ? (gameSnap.data().currentHandNumber || 0) : 0,
    });
  });
}

// Denies a pending rebuy request — no stack change, just marks it resolved so the requester's UI clears.
export async function denyRebuy(gameCode, requestId) {
  const ref = doc(db, 'games', gameCode, 'rebuyRequests', requestId);
  await updateDoc(ref, { status: 'denied' });
}

// Seats a player (fresh join or rejoin) into a chosen empty seat with a starting stack. Resets the full per-hand
// field set, not just seat/stack — a rejoining player's doc may still carry stale isFolded/isAllIn/currentStreetBet
// from before they left, which would otherwise render them as "out" or "Folded" until the next hand overwrites it.
// stack/totalBuyIn are INCREMENTED, never overwritten: a rejoining player's doc still carries their frozen
// settlement numbers from before they left, and replacing those would erase their earlier result from the ledger
// entirely (e.g. bust for $100, leave, rejoin for $100 → net $0 instead of the true −$100, shortchanging every
// winner at settlement). Incrementing means they sit back down with their banked chips plus the new buy-in, and
// the session's total money stays conserved. For a first-time join both fields start at 0, so increment ≡ set.
// A games/{gameCode}/seats/{seatIndex} lock doc makes the claim atomic: two players tapping the same empty seat in
// the same instant would otherwise both win their local "seat looks empty" check and collide on one seatIndex.
export async function claimSeat(gameCode, uid, seatIndex, buyInAmount) {
  const seatRef = doc(db, 'games', gameCode, 'seats', String(seatIndex));
  const playerRef = doc(db, 'games', gameCode, 'players', uid);
  const gameRef = doc(db, 'games', gameCode);
  await runTransaction(db, async (tx) => {
    const seatSnap = await tx.get(seatRef);
    if (seatSnap.exists()) throw new Error('Someone just took that seat, pick another.');
    tx.set(seatRef, { uid });
    // Same reason as rebuy(): the last hand's undo snapshot may still hold this player's pre-buy-in stack (a
    // rejoin after leaving between hands), and replaying it would erase the chips they just sat down with.
    tx.update(gameRef, { undoSnapshot: null });
    tx.update(playerRef, {
      seatIndex,
      stack: increment(buyInAmount),
      totalBuyIn: increment(buyInAmount),
      isActive: true,
      isFolded: false,
      isAllIn: false,
      currentStreetBet: 0,
      handContribution: 0,
      hasActedThisStreet: false,
    });
  });
}

// Host-only: creates a new no-phone guest player directly into an empty seat, through the same seats/{seatIndex}
// lock as claimSeat so a guest-add can't collide with a real player claiming the same seat at the same time.
export async function addGuestPlayer(gameCode, seatIndex, displayName, buyInAmount) {
  const guestId = generateGuestId();
  const seatRef = doc(db, 'games', gameCode, 'seats', String(seatIndex));
  const playerRef = doc(db, 'games', gameCode, 'players', guestId);
  await runTransaction(db, async (tx) => {
    const seatSnap = await tx.get(seatRef);
    if (seatSnap.exists()) throw new Error('Someone just took that seat, pick another.');
    tx.set(seatRef, { uid: guestId });
    tx.set(playerRef, buildPlayerDoc(displayName, { seatIndex, stack: buyInAmount, totalBuyIn: buyInAmount }));
  });
  return guestId;
}

// Host-only, Lobby-only: moves a seated player to an empty seat, or swaps two seated players, before the game
// starts. seats/{seatIndex} lock docs can only be created/deleted per the rules (never updated in place), so a
// swap deletes and recreates both rather than updating the uid field.
export async function swapSeats(gameCode, playerAId, seatIndexA, targetSeatIndex, playerBId) {
  const playerARef = doc(db, 'games', gameCode, 'players', playerAId);
  const seatARef = doc(db, 'games', gameCode, 'seats', String(seatIndexA));
  const targetSeatRef = doc(db, 'games', gameCode, 'seats', String(targetSeatIndex));
  await runTransaction(db, async (tx) => {
    const targetSeatSnap = await tx.get(targetSeatRef);
    if (playerBId) {
      if (!targetSeatSnap.exists() || targetSeatSnap.data().uid !== playerBId) {
        throw new Error('Seating changed — try again.');
      }
      const playerBRef = doc(db, 'games', gameCode, 'players', playerBId);
      tx.update(playerARef, { seatIndex: targetSeatIndex });
      tx.update(playerBRef, { seatIndex: seatIndexA });
      tx.delete(seatARef);
      tx.delete(targetSeatRef);
      tx.set(seatARef, { uid: playerBId });
      tx.set(targetSeatRef, { uid: playerAId });
    } else {
      if (targetSeatSnap.exists()) throw new Error('That seat is no longer empty.');
      tx.update(playerARef, { seatIndex: targetSeatIndex });
      tx.delete(seatARef);
      tx.set(targetSeatRef, { uid: playerAId });
    }
  });
}

// Lets a seated player leave between hands, freezing their stack/totalBuyIn as their final settlement numbers.
// Never deletes the player doc (rules block player deletes) — vacates the seat and clears isActive so pokerLogic's
// turn/dealer-rotation math and AwardPotModal's winner-eligibility filter both exclude them from here on. Re-reads
// the game's turn state inside the transaction rather than trusting the caller's (possibly stale) local betweenHands
// check — otherwise a hand starting in the instant between the UI showing "Leave" and the write landing could vacate
// a seat mid-hand and strand the game with no one able to act.
export async function leaveGame(gameCode, uid) {
  const gameRef = doc(db, 'games', gameCode);
  const playerRef = doc(db, 'games', gameCode, 'players', uid);
  await runTransaction(db, async (tx) => {
    const gameSnap = await tx.get(gameRef);
    const playerSnap = await tx.get(playerRef);
    if (!gameSnap.exists() || !playerSnap.exists()) throw new Error('Game or player not found.');
    const game = gameSnap.data();
    if (game.currentTurnSeatIndex !== null || game.currentStreet) {
      throw new Error('A hand is in progress — try again once the hand is over.');
    }
    const { seatIndex } = playerSnap.data();
    if (seatIndex !== null && seatIndex !== undefined) {
      tx.delete(doc(db, 'games', gameCode, 'seats', String(seatIndex)));
    }
    tx.update(playerRef, { seatIndex: null, isActive: false });
  });
}

// Toggles the host-only table break. A display flag only — nothing else reads it, so pausing/resuming needs no
// rules change: with the break on, the host simply doesn't call startHand(), which already keeps the game in the
// same "between hands" state (no live turn/action bar for anyone) that rebuy/join/leave/end-session already handle.
export async function setBreak(gameCode, onBreak) {
  const ref = doc(db, 'games', gameCode);
  await updateDoc(ref, { onBreak });
}

// Marks the game complete, gated by the caller to only run between hands so no chips are stranded mid-hand.
export async function endSession(gameCode) {
  const ref = doc(db, 'games', gameCode);
  await updateDoc(ref, { status: 'complete', updatedAt: serverTimestamp() });
}
