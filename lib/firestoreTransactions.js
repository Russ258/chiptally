import {
  doc, collection, getDoc, runTransaction, increment, serverTimestamp,
} from 'firebase/firestore';
import { db, auth } from '../firebase';
import { validateChipAmount } from './amounts';
import {
  computeNextHandPositions, getFirstToActPreflop, getFirstToActPostflop, getNextSeatToAct,
  isStreetClosed, countPlayersStillInHand, splitPot, computeSidePots, computeMinRaiseTotal, canPlayerRaise, canStraddle, captureGameState,
} from './pokerLogic';
import { buildPlayerDoc, generateGuestId } from './players';
import { paymentKey } from './settlement';

const STREETS = ['preflop', 'flop', 'turn', 'river'];

function newActionRef(gameCode) {
  return doc(collection(db, 'games', gameCode, 'actions'));
}

// Runs a transaction whose first log entry doubles as its receipt. If the connection drops after the server commits
// but before the reply arrives, the SDK retries; finding the receipt means the first attempt already landed, so the
// retry stops instead of reporting a failure (or repeating the change) for something that went through.
async function runLoggedTransaction(gameCode, run) {
  const receipt = newActionRef(gameCode);
  let retrying = false;
  await runTransaction(db, async (tx) => {
    if (retrying && (await tx.get(receipt)).exists()) return;
    retrying = true;
    await run(tx, receipt);
  });
}

// Rules judge a commit against the newest data, so the slower of two devices is refused outright rather than retried.
// Treats that refusal as success only when the document shows the work is already done.
async function unlessAlreadyDone(transaction, ref, isDone) {
  try {
    await transaction;
  } catch (error) {
    if (error.code !== 'permission-denied') throw error;
    const latest = await getDoc(ref).catch(() => null);
    if (!latest?.exists() || !isDone(latest.data())) throw error;
  }
}

// Writes an entry to the game's append-only action-log subcollection as part of an in-flight transaction.
// `seq` breaks ties between entries written by the SAME transaction: every write in one commit resolves to the
// identical serverTimestamp, so ordering by createdAt alone leaves same-commit entries in random document-id
// order — which is how Hand History ended up printing "— River —" above "— Turn —" on an all-in runout, and how
// a fold-out win could print before the fold that caused it. Callers that log more than once pass increasing
// values; readers sort on (createdAt, seq) via sortActionLog() in lib/handHistory.js.
// Returns the new entry's document id so a caller can reference it later — undoLastAction() needs it to name
// exactly which entries its undo retracts, since the log is append-only and nothing is ever deleted or rewritten.
function logAction(tx, gameCode, entry, seq = 0, ref = newActionRef(gameCode)) {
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
async function readGameAndPlayers(tx, gameCode, playerIds = []) {
  const gameRef = doc(db, 'games', gameCode);
  const gameSnap = await tx.get(gameRef);
  if (!gameSnap.exists()) throw new Error('Game not found.');
  const game = gameSnap.data();
  if (!Number.isInteger(game.seatCount) || game.seatCount < 2 || game.seatCount > 9) throw new Error('Invalid table size.');
  const seats = await Promise.all(Array.from({ length: game.seatCount }, (_, i) => tx.get(doc(db, 'games', gameCode, 'seats', String(i)))));
  // Seat locks are read inside every transaction so a late claim/leave forces a retry with the actual roster.
  const ids = [...new Set([...playerIds, ...(game.handPlayerIds || []), ...seats.filter((snap) => snap.exists()).map((snap) => snap.data().uid)])];
  const players = [];
  for (const id of ids) {
    const ref = doc(db, 'games', gameCode, 'players', id);
    const snap = await tx.get(ref);
    if (!snap.exists()) continue;
    const player = { id, ref, ...snap.data() };
    if (player.seatIndex == null) {
      if (game.currentStreet && game.handPlayerIds?.includes(id)) throw new Error('Seating changed during this hand.');
      continue;
    }
    assertSeat(game, player.seatIndex);
    const seat = seats[player.seatIndex];
    if (seat.exists() && seat.data().uid !== id) throw new Error('Seating changed — refresh the table.');
    validateChipAmount(player.stack, { allowZero: true, label: 'Stack' });
    validateChipAmount(player.totalBuyIn, { allowZero: true, label: 'Buy-in' });
    players.push(player);
  }
  if (new Set(players.map((p) => p.seatIndex)).size !== players.length) throw new Error('Two players occupy the same seat.');
  if (game.currentStreet && game.handPlayerIds
    && (players.length !== game.handPlayerIds.length || players.some((p) => !game.handPlayerIds.includes(p.id)))) {
    throw new Error('Seating changed during this hand.');
  }
  return { gameRef, game, players };
}

// Rejects mutations against a completed game or a revision newer than the screen that initiated them.
function assertGameState(game, expected) {
  if (game.status === 'complete') throw new Error('This session has ended.');
  if (expected && JSON.stringify(captureGameState(game)) !== JSON.stringify(expected)) {
    throw new Error('The game changed — check the table and try again.');
  }
}

// Requires the current signed-in host for host-only operations without changing the trusted-member write model.
function assertHost(game) {
  if (auth.currentUser?.uid !== game.hostUid) throw new Error('Only the host can do this.');
}

// Rejects phase transitions and seating changes while a hand or unresolved pot remains.
function assertBetweenHands(game) {
  if (game.currentTurnSeatIndex != null || game.currentStreet || game.pot !== 0) {
    throw new Error('A hand is in progress — finish it first.');
  }
}

// Requires a seat index within the configured table's range.
function assertSeat(game, seatIndex) {
  if (!Number.isInteger(seatIndex) || seatIndex < 0 || seatIndex >= game.seatCount) throw new Error('Choose a valid seat.');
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
      lastActedBet: p.lastActedBet ?? null,
    };
  });
  return {
    forHandNumber: game.currentHandNumber,
    rosterVersion: game.rosterVersion || 0,
    seats: Object.fromEntries(players.map((p) => [p.id, p.seatIndex])),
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
export async function startHand(gameCode, seatedPlayerIds, expected) {
  await runLoggedTransaction(gameCode, async (tx, receipt) => {
    const { gameRef, game, players } = await readGameAndPlayers(tx, gameCode, seatedPlayerIds);
    assertGameState(game, expected);
    assertHost(game);
    assertBetweenHands(game);
    if (game.onBreak) throw new Error('Resume the game before dealing.');
    validateChipAmount(game.smallBlind, { label: 'Small blind' });
    validateChipAmount(game.bigBlind, { label: 'Big blind' });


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
    // Preserve the posted-blind house rule, but never ask a player to match less than the other posted blind.
    const sbPost = Math.min(game.smallBlind, sbPlayer.stack);
    const bbPost = Math.min(game.bigBlind, bbPlayer.stack);

    const postedPlayers = effectivePlayers.map((p) => {
      const postAmount = p.isActive ? (p.seatIndex === sbSeatIndex ? sbPost : p.seatIndex === bbSeatIndex ? bbPost : 0) : 0;
      const fields = {
        isActive: p.isActive, isFolded: false, isAllIn: postAmount > 0 && postAmount === p.stack,
        currentStreetBet: postAmount, handContribution: postAmount, hasActedThisStreet: false,
        lastActedBet: null, stack: p.stack - postAmount,
      };
      tx.update(p.ref, fields);
      return { ...p, ...fields };
    });
    const betToMatch = Math.max(sbPost, bbPost);
    const firstTurn = isStreetClosed({ ...game, currentBetToMatch: betToMatch }, postedPlayers)
      ? null : getFirstToActPreflop(bbSeatIndex, postedPlayers, game.seatCount);

    tx.update(gameRef, {
      status: 'active',
      currentHandNumber: increment(1),
      dealerSeatIndex,
      sbSeatIndex,
      bbSeatIndex,
      utgSeatIndex,
      currentTurnSeatIndex: firstTurn,
      currentStreet: 'preflop',
      currentBetToMatch: betToMatch,
      handPlayerIds: players.map((p) => p.id),
      stateVersion: increment(1),
      // Reset each new hand: nobody's raised yet, so the minimum first raise is governed by the big-blind floor
      // in computeMinRaiseTotal, canPlayerRaise, canStraddle, captureGameState, not by whatever the last hand's biggest raise happened to be.
      lastRaiseSize: 0,
      lastAggressorSeatIndex: bbSeatIndex,
      pot: sbPost + bbPost,
      undoSnapshot: null,
      updatedAt: serverTimestamp(),
    });

    logAction(tx, gameCode, {
      type: 'hand_start', dealerSeatIndex, sbSeatIndex, bbSeatIndex, sbPost, bbPost,
      handNumber: (game.currentHandNumber || 0) + 1,
    }, 0, receipt);
  });
}

// Applies a player's action (fold/check/call/raise/all-in/straddle), validates it's legal and their turn, and advances turn/street state.
// actingPlayerId is normally the caller's own uid, but the host may pass a guest player's id to act on behalf of a no-phone player they added.
export async function submitAction(gameCode, callerUid, actingPlayerId, actionType, amount, seatedPlayerIds, expected) {
  await runLoggedTransaction(gameCode, async (tx, receipt) => {
    const { gameRef, game, players } = await readGameAndPlayers(tx, gameCode, seatedPlayerIds);
    assertGameState(game, expected);

    const me = players.find((p) => p.id === actingPlayerId);
    if (!me) throw new Error('That player is not seated in this game.');
    if (actingPlayerId !== callerUid && game.hostUid !== callerUid) {
      throw new Error('Only the host can act on behalf of another player.');
    }
    if (game.currentTurnSeatIndex !== me.seatIndex) throw new Error("It's not your turn.");
    if (!game.currentStreet || game.status !== 'active') throw new Error('There is no hand to act in.');
    if (!me.isActive || me.isFolded || me.isAllIn) throw new Error('You cannot act right now.');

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
      if (me.currentStreetBet < game.currentBetToMatch) throw new Error('There is a bet to call, you cannot check.');
    } else if (actionType === 'call') {
      const toCall = Math.min(Math.max(0, game.currentBetToMatch - me.currentStreetBet), me.stack);
      newStack = me.stack - toCall;
      newStreetBet = me.currentStreetBet + toCall;
      newHandContribution += toCall;
      newPot = game.pot + toCall;
      newIsAllIn = newStack === 0 && toCall > 0;
      logAmount = toCall;
    } else if (actionType === 'raise' || actionType === 'straddle') {
      if (!canPlayerRaise(game, me)) throw new Error('Betting has not reopened for a raise — call or fold.');
      if (actionType === 'straddle' && !canStraddle(game, me.seatIndex)) throw new Error('A straddle is not available now.');
      const targetTotal = actionType === 'straddle' ? game.straddleAmount : amount;
      validateChipAmount(targetTotal, { label: 'Raise' });
      if (targetTotal > me.currentStreetBet + me.stack) throw new Error('Raise exceeds your stack.');
      if (!targetTotal || targetTotal <= game.currentBetToMatch) {
        throw new Error('Raise must be greater than the current bet.');
      }
      // A straddle's amount is fixed by the game's own config (already validated by canStraddle), not chosen by
      // the player, so it's exempt from the true-min-raise floor below — only a freely-chosen raise needs it.
      if (actionType === 'raise') {
        const minRaiseTotal = computeMinRaiseTotal(
          game.currentBetToMatch, game.lastRaiseSize, game.bigBlind, Number.MAX_SAFE_INTEGER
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
      newLastRaiseSize = Math.max(game.bigBlind, newStreetBet - game.currentBetToMatch);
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
        if (!canPlayerRaise(game, me)) throw new Error('Betting has not reopened — you may only call or fold.');
        const increase = newStreetBet - game.currentBetToMatch;
        if (increase >= Math.max(game.lastRaiseSize || 0, game.bigBlind)) newLastRaiseSize = increase;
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
      lastActedBet: actionType === 'straddle' ? null : newCurrentBetToMatch,
    });

    const updatedPlayers = players.map((p) => (p.id === actingPlayerId
      ? {
        ...p, stack: newStack, currentStreetBet: newStreetBet, handContribution: newHandContribution,
        isFolded: newIsFolded, isAllIn: newIsAllIn, hasActedThisStreet: newHasActed,
        lastActedBet: actionType === 'straddle' ? null : newCurrentBetToMatch,
      }
      : p));

    // Matching the new bet still requires action, while lastActedBet separately controls the right to raise.
    validateChipAmount(newPot, { allowZero: true, label: 'Pot' });
    const gameUpdate = {
      pot: newPot,
      currentBetToMatch: newCurrentBetToMatch,
      lastRaiseSize: newLastRaiseSize,
      lastAggressorSeatIndex: newLastAggressor,
      undoSnapshot,
      stateVersion: increment(1),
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
        const fields = { isFolded: false, isAllIn: false, handContribution: 0 };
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
      type: actionType, isRaise: newCurrentBetToMatch > game.currentBetToMatch, amount: logAmount, street: game.currentStreet, handNumber: game.currentHandNumber,
    }, 0, receipt)];
    if (foldWinEntry) loggedIds.push(logAction(tx, gameCode, foldWinEntry, 1));
    undoSnapshot.actionIds = loggedIds;

    tx.update(gameRef, gameUpdate);
  });
}

// Advances from the current street to the next (flop/turn/river), resetting per-street bet state — only once betting is closed.
export async function advanceStreet(gameCode, seatedPlayerIds, expected) {
  await runLoggedTransaction(gameCode, async (tx, receipt) => {
    const { gameRef, game, players } = await readGameAndPlayers(tx, gameCode, seatedPlayerIds);
    assertGameState(game, expected);

    assertHost(game);
    if (game.currentTurnSeatIndex != null || !isStreetClosed(game, players)) throw new Error('Betting is not complete for this street yet.');

    const idx = STREETS.indexOf(game.currentStreet);
    if (idx === -1 || idx === STREETS.length - 1) throw new Error('No further streets to advance to.');

    players.forEach((p) => {
      if (p.isActive && !p.isFolded) {
        tx.update(p.ref, { currentStreetBet: 0, hasActedThisStreet: false, lastActedBet: null });
      }
    });

    const resetPlayers = players.map((p) => (p.isActive && !p.isFolded ? { ...p, currentStreetBet: 0, hasActedThisStreet: false, lastActedBet: null } : p));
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
    }, logSeq, receipt);
    while (noMoreBettingPossible && nextStreet !== 'river') {
      nextStreet = STREETS[STREETS.indexOf(nextStreet) + 1];
      logSeq += 1;
      logAction(tx, gameCode, { type: 'street_advance', street: nextStreet, handNumber: game.currentHandNumber }, logSeq);
    }

    const nextTurnSeatIndex = noMoreBettingPossible
      ? null : getFirstToActPostflop(game.dealerSeatIndex, resetPlayers, game.seatCount);

    tx.update(gameRef, {
      currentStreet: nextStreet,
      stateVersion: increment(1),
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
export async function awardPot(gameCode, potAwards, seatedPlayerIds, expected) {
  await runLoggedTransaction(gameCode, async (tx, receipt) => {
    const { gameRef, game, players } = await readGameAndPlayers(tx, gameCode, seatedPlayerIds);
    assertGameState(game, expected);

    assertHost(game);
    if (game.currentStreet !== 'river' || game.currentTurnSeatIndex !== null || !isStreetClosed(game, players)) {
      throw new Error('Betting must be complete before awarding the pot.');
    }
    if (game.pot <= 0) throw new Error('There is no pot to award.');

    const sidePots = computeSidePots(players);
    if (sidePots.reduce((sum, pot) => sum + pot.amount, 0) !== game.pot) throw new Error('Pot totals do not balance — do not award this hand.');
    if (!Array.isArray(potAwards) || sidePots.length !== potAwards.length) {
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
      if (!Array.isArray(winnerIds) || new Set(winnerIds).size !== winnerIds.length) throw new Error('Invalid winner selection.');
      const winners = players.filter((p) => winnerIds.includes(p.id));
      const winnerSeatIndices = winners.map((p) => p.seatIndex);
      const allEligible = winners.length === winnerIds.length && winnerSeatIndices.length > 0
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
      const fields = { isFolded: false, isAllIn: false, handContribution: 0 };
      if (payout > 0) fields.stack = p.stack + payout;
      if (p.currentStreetBet > 0) fields.currentStreetBet = 0;
      tx.update(p.ref, fields);
    });

    const undoSnapshot = buildUndoSnapshot(game, players);
    undoSnapshot.actionIds = [logAction(tx, gameCode, {
      type: 'pot_awarded', potAwards, payoutsBySeat, winners: Object.values(winnersByPlayerId), potLayers, handNumber: game.currentHandNumber,
    }, 0, receipt)];
    tx.update(gameRef, {
      pot: 0,
      stateVersion: increment(1),
      currentStreet: null,
      currentTurnSeatIndex: null,
      undoSnapshot,
      updatedAt: serverTimestamp(),
    });
  });
}

// Restore one betting action or showdown award, including its history entries.
// Rebuys, roster changes, new hands and street advances invalidate the snapshot.
export async function undoLastAction(gameCode, expected) {
  const gameRef = doc(db, 'games', gameCode);
  await runLoggedTransaction(gameCode, async (tx, receipt) => {
    const gameSnap = await tx.get(gameRef);
    if (!gameSnap.exists()) throw new Error('Game not found.');
    const game = gameSnap.data();
    assertGameState(game, expected);
    assertHost(game);
    const snapshot = game.undoSnapshot;
    if (!snapshot) throw new Error('Nothing to undo.');
    if (game.onBreak) throw new Error('Resume play before undoing an action.');
    if (snapshot.forHandNumber !== game.currentHandNumber) throw new Error('Too late to undo — a new hand has started.');

    if ((snapshot.rosterVersion || 0) !== (game.rosterVersion || 0)) throw new Error('Seating changed — this action cannot be undone.');
    for (const playerId of Object.keys(snapshot.players)) {
      const playerSnap = await tx.get(doc(db, 'games', gameCode, 'players', playerId));
      if (!playerSnap.exists() || (snapshot.seats && playerSnap.data().seatIndex !== snapshot.seats[playerId])) {
        throw new Error('Seating changed — this action cannot be undone.');
      }
    }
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
      }, 0, receipt);
    }
    tx.update(gameRef, { ...snapshot.gameFields, undoSnapshot: null, stateVersion: increment(1), updatedAt: serverTimestamp() });
  });
}

// Adds host-approved chips to a seated player's stack without changing the current hand's eligibility.
export async function rebuy(gameCode, uid, amount, expected) {
  validateChipAmount(amount);
  const gameRef = doc(db, 'games', gameCode);
  const playerRef = doc(db, 'games', gameCode, 'players', uid);
  await runLoggedTransaction(gameCode, async (tx, receipt) => {
    const [gameSnap, playerSnap] = await Promise.all([tx.get(gameRef), tx.get(playerRef)]);
    if (!gameSnap.exists() || !playerSnap.exists()) throw new Error('Game or player not found.');
    const game = gameSnap.data();
    assertGameState(game, expected);
    assertHost(game);
    const player = playerSnap.data();
    assertCanRebuy(game, player, amount);
    tx.update(playerRef, { stack: player.stack + amount, totalBuyIn: player.totalBuyIn + amount,
      ...(!game.currentStreet ? { isActive: true } : {}) });
    tx.update(gameRef, { undoSnapshot: null, stateVersion: increment(1), updatedAt: serverTimestamp() });
    logAction(tx, gameCode, { type: 'rebuy', uid, displayName: player.displayName, seatIndex: player.seatIndex,
      amount, handNumber: game.currentHandNumber || 0 }, 0, receipt);
  });
}

// Validates a rebuy against fresh player balances and live-hand restrictions.
function assertCanRebuy(game, player, amount) {
  if (player.seatIndex == null) throw new Error('Sit at the table before adding chips.');
  if (game.currentStreet && player.isActive && !player.isFolded) throw new Error('Finish the hand before adding chips.');
  validateChipAmount(player.stack + amount, { label: 'Stack' });
  validateChipAmount(player.totalBuyIn + amount, { label: 'Buy-in' });
}

// Creates at most one pending rebuy request per player, even when the request is submitted twice.
export async function requestRebuy(gameCode, uid, displayName, amount) {
  validateChipAmount(amount);
  const ref = doc(db, 'games', gameCode, 'rebuyRequests', uid);
  await unlessAlreadyDone(runTransaction(db, async (tx) => {
    const [gameSnap, playerSnap, requestSnap] = await Promise.all([
      tx.get(doc(db, 'games', gameCode)), tx.get(doc(db, 'games', gameCode, 'players', uid)), tx.get(ref),
    ]);
    if (!gameSnap.exists() || !playerSnap.exists()) throw new Error('Game or player not found.');
    assertGameState(gameSnap.data());
    assertCanRebuy(gameSnap.data(), playerSnap.data(), amount);
    if (requestSnap.exists() && requestSnap.data().status === 'pending') return;
    tx.set(ref, { uid, displayName: playerSnap.data().displayName, amount, status: 'pending', createdAt: serverTimestamp() });
  }), ref, (request) => request.status === 'pending');
}

// Approves a still-pending rebuy exactly once, using the current player's balances and game state.
export async function approveRebuy(gameCode, requestId) {
  const reqRef = doc(db, 'games', gameCode, 'rebuyRequests', requestId);
  const gameRef = doc(db, 'games', gameCode);
  await unlessAlreadyDone(runTransaction(db, async (tx) => {
    const [snap, gameSnap] = await Promise.all([tx.get(reqRef), tx.get(gameRef)]);
    if (!gameSnap.exists()) throw new Error('Game not found.');
    assertGameState(gameSnap.data());
    assertHost(gameSnap.data());
    if (!snap.exists() || snap.data().status !== 'pending') return;
    const { uid, amount } = snap.data();
    validateChipAmount(amount);
    const playerRef = doc(db, 'games', gameCode, 'players', uid);
    const playerSnap = await tx.get(playerRef);
    if (!playerSnap.exists()) throw new Error('That player is no longer in this game.');
    const game = gameSnap.data();
    const player = playerSnap.data();
    assertCanRebuy(game, player, amount);
    tx.update(playerRef, { stack: player.stack + amount, totalBuyIn: player.totalBuyIn + amount,
      ...(!game.currentStreet ? { isActive: true } : {}) });
    tx.update(gameRef, { undoSnapshot: null, stateVersion: increment(1), updatedAt: serverTimestamp() });
    tx.update(reqRef, { status: 'approved' });
    logAction(tx, gameCode, { type: 'rebuy', uid, displayName: player.displayName, seatIndex: player.seatIndex,
      amount, handNumber: game.currentHandNumber || 0 });
  }), reqRef, (request) => request.status !== 'pending');
}

// Denies only a still-pending request, so an approval cannot be overwritten by a stale decline.
export async function denyRebuy(gameCode, requestId) {
  const ref = doc(db, 'games', gameCode, 'rebuyRequests', requestId);
  await unlessAlreadyDone(runTransaction(db, async (tx) => {
    const [gameSnap, snap] = await Promise.all([tx.get(doc(db, 'games', gameCode)), tx.get(ref)]);
    if (!gameSnap.exists()) throw new Error('Game not found.');
    assertGameState(gameSnap.data());
    assertHost(gameSnap.data());
    if (snap.exists() && snap.data().status === 'pending') tx.update(ref, { status: 'denied' });
  }), ref, (request) => request.status !== 'pending');
}

// Claims an empty seat between hands while preserving any banked chips from an earlier departure.
export async function claimSeat(gameCode, uid, seatIndex, buyInAmount) {
  validateChipAmount(buyInAmount, { allowZero: true, label: 'Buy-in' });
  const seatRef = doc(db, 'games', gameCode, 'seats', String(seatIndex));
  const playerRef = doc(db, 'games', gameCode, 'players', uid);
  const gameRef = doc(db, 'games', gameCode);
  await runTransaction(db, async (tx) => {
    const [gameSnap, playerSnap, seatSnap] = await Promise.all([tx.get(gameRef), tx.get(playerRef), tx.get(seatRef)]);
    if (!gameSnap.exists() || !playerSnap.exists()) throw new Error('Join the game before choosing a seat.');
    const game = gameSnap.data();
    assertGameState(game);
    assertBetweenHands(game);
    assertSeat(game, seatIndex);
    const player = playerSnap.data();
    if (player.seatIndex != null) throw new Error('You are already seated.');
    if (seatSnap.exists()) throw new Error('Someone just took that seat, pick another.');
    validateChipAmount(player.stack + buyInAmount, { label: 'Stack' });
    validateChipAmount(player.totalBuyIn + buyInAmount, { label: 'Buy-in' });
    tx.set(seatRef, { uid });
    tx.update(gameRef, { undoSnapshot: null, rosterVersion: increment(1), stateVersion: increment(1), updatedAt: serverTimestamp() });
    tx.update(playerRef, { seatIndex, stack: player.stack + buyInAmount, totalBuyIn: player.totalBuyIn + buyInAmount,
      isActive: true, isFolded: false, isAllIn: false, currentStreetBet: 0, handContribution: 0,
      hasActedThisStreet: false, lastActedBet: null });
  });
}

// Adds a host-managed guest to an empty seat only while the table is between hands.
export async function addGuestPlayer(gameCode, seatIndex, displayName, buyInAmount) {
  validateChipAmount(buyInAmount, { label: 'Buy-in' });
  if (!displayName.trim()) throw new Error('Enter a player name.');
  const guestId = generateGuestId();
  const gameRef = doc(db, 'games', gameCode);
  const seatRef = doc(db, 'games', gameCode, 'seats', String(seatIndex));
  const playerRef = doc(db, 'games', gameCode, 'players', guestId);
  await runTransaction(db, async (tx) => {
    const [gameSnap, seatSnap] = await Promise.all([tx.get(gameRef), tx.get(seatRef)]);
    if (!gameSnap.exists()) throw new Error('Game not found.');
    const game = gameSnap.data();
    assertGameState(game);
    assertHost(game);
    assertBetweenHands(game);
    assertSeat(game, seatIndex);
    if (seatSnap.exists()) throw new Error('Someone just took that seat, pick another.');
    tx.set(seatRef, { uid: guestId });
    tx.set(playerRef, buildPlayerDoc(displayName.trim(), { seatIndex, stack: buyInAmount, totalBuyIn: buyInAmount }));
    tx.update(gameRef, { undoSnapshot: null, rosterVersion: increment(1), stateVersion: increment(1), updatedAt: serverTimestamp() });
  });
  return guestId;
}

// Moves or swaps fresh seat occupants in the lobby, rejecting stale selections and active hands.
export async function swapSeats(gameCode, playerAId, seatIndexA, targetSeatIndex, playerBId) {
  const gameRef = doc(db, 'games', gameCode);
  const playerARef = doc(db, 'games', gameCode, 'players', playerAId);
  const seatARef = doc(db, 'games', gameCode, 'seats', String(seatIndexA));
  const targetSeatRef = doc(db, 'games', gameCode, 'seats', String(targetSeatIndex));
  await runTransaction(db, async (tx) => {
    const [gameSnap, playerASnap, seatASnap, targetSnap] = await Promise.all([
      tx.get(gameRef), tx.get(playerARef), tx.get(seatARef), tx.get(targetSeatRef),
    ]);
    if (!gameSnap.exists()) throw new Error('Game not found.');
    const game = gameSnap.data();
    assertGameState(game);
    assertHost(game);
    assertBetweenHands(game);
    if (game.status !== 'lobby') throw new Error('Seats can only be rearranged before the game starts.');
    assertSeat(game, seatIndexA);
    assertSeat(game, targetSeatIndex);
    if (seatIndexA === targetSeatIndex) return;
    if (!playerASnap.exists() || playerASnap.data().seatIndex !== seatIndexA || !seatASnap.exists() || seatASnap.data().uid !== playerAId) {
      throw new Error('Seating changed — select the player again.');
    }
    if (playerBId) {
      const playerBRef = doc(db, 'games', gameCode, 'players', playerBId);
      const playerBSnap = await tx.get(playerBRef);
      if (!targetSnap.exists() || targetSnap.data().uid !== playerBId || !playerBSnap.exists() || playerBSnap.data().seatIndex !== targetSeatIndex) {
        throw new Error('Seating changed — try again.');
      }
      tx.update(playerBRef, { seatIndex: seatIndexA });
      tx.set(seatARef, { uid: playerBId });
    } else {
      if (targetSnap.exists()) throw new Error('That seat is no longer empty.');
      tx.delete(seatARef);
    }
    tx.update(playerARef, { seatIndex: targetSeatIndex });
    tx.set(targetSeatRef, { uid: playerAId });
    tx.update(gameRef, { undoSnapshot: null, rosterVersion: increment(1), stateVersion: increment(1), updatedAt: serverTimestamp() });
  });
}

// Vacates a player's seat between hands and retires undo without discarding their settlement balance.
export async function leaveGame(gameCode, uid, expected) {
  const gameRef = doc(db, 'games', gameCode);
  const playerRef = doc(db, 'games', gameCode, 'players', uid);
  await runTransaction(db, async (tx) => {
    const [gameSnap, playerSnap] = await Promise.all([tx.get(gameRef), tx.get(playerRef)]);
    if (!gameSnap.exists() || !playerSnap.exists()) throw new Error('Game or player not found.');
    const game = gameSnap.data();
    assertGameState(game, expected);
    assertBetweenHands(game);
    const { seatIndex } = playerSnap.data();
    if (seatIndex == null) return;
    const seatRef = doc(db, 'games', gameCode, 'seats', String(seatIndex));
    const seatSnap = await tx.get(seatRef);
    if (seatSnap.exists() && seatSnap.data().uid !== uid) throw new Error('Seating changed — try again.');
    tx.delete(seatRef);
    tx.update(playerRef, { seatIndex: null, isActive: false, isFolded: false, isAllIn: false, handContribution: 0,
      currentStreetBet: 0, hasActedThisStreet: false, lastActedBet: null });
    tx.update(gameRef, { undoSnapshot: null, rosterVersion: increment(1), stateVersion: increment(1), updatedAt: serverTimestamp() });
  });
}

// Changes the host's break flag only between hands and invalidates stale deal requests.
export async function setBreak(gameCode, onBreak, expected) {
  const ref = doc(db, 'games', gameCode);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('Game not found.');
    const game = snap.data();
    assertGameState(game, expected);
    assertHost(game);
    assertBetweenHands(game);
    tx.update(ref, { onBreak: !!onBreak, stateVersion: increment(1), updatedAt: serverTimestamp() });
  });
}

// Ends a host's session atomically only after all hands and pots have been resolved.
export async function endSession(gameCode, expected) {
  const ref = doc(db, 'games', gameCode);
  await unlessAlreadyDone(runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('Game not found.');
    const game = snap.data();
    assertGameState(game, expected);
    assertHost(game);
    assertBetweenHands(game);
    tx.update(ref, { status: 'complete', undoSnapshot: null, stateVersion: increment(1), updatedAt: serverTimestamp(), endedAt: serverTimestamp() });
  }), ref, (game) => game.status === 'complete');
}

// Ticks or unticks one suggested transfer on the host's shared checklist. This is a note only: it never moves money or
// changes a stack. Asking for a state it is already in does nothing, so a repeated tap or retry is harmless.
export async function setPaymentMark(gameCode, uid, payment, paid) {
  const gameRef = doc(db, 'games', gameCode);
  const ref = doc(db, 'games', gameCode, 'payments', paymentKey(payment));
  await runTransaction(db, async (tx) => {
    const [gameSnap, mark] = await Promise.all([tx.get(gameRef), tx.get(ref)]);
    if (!gameSnap.exists()) throw new Error('Game not found.');
    if (gameSnap.data().hostUid !== uid) throw new Error('Only the host can update the checklist.');
    if (gameSnap.data().status !== 'complete') throw new Error('End the session before settling up.');
    if ((mark.data()?.paid === true) === paid) return;
    tx.set(ref, { ...payment, paid, updatedBy: uid, updatedAt: serverTimestamp() });
  });
}
