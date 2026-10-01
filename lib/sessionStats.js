// Pure derivation helpers for end-of-night "fun stats" — head-to-head records, win-rate-postflop, and session
// awards. Session-only (no lifetime tracking), derived entirely from one game's action log + its current players.
// No Firestore/UI dependencies here, same as lib/pokerLogic.js and lib/handHistory.js.
//
// Everything here keys on playerId and reads displayName straight out of the log entry that recorded the event,
// never by looking up who currently occupies a seat index. Seats are not stable identity: a player can leave and
// someone else can sit down in their chair, and the host can reseat people outright. Resolving names at read time
// re-labelled a whole session's records the moment that happened, and silently dropped anyone who had left the
// table before settlement. The `players` argument is now only a fallback for games logged before the log carried
// identities of its own.

// Pulls a pot layer's eligible-or-winning players as {playerId, seatIndex, displayName}. Prefers the identities
// stamped into the layer at award time; falls back to resolving seat indices against the live players list for
// logs written before those existed.
function layerPlayers(layer, kind, players) {
  const embedded = kind === 'winner' ? layer.winnerPlayers : layer.eligiblePlayers;
  if (embedded) return embedded;
  const seats = (kind === 'winner' ? layer.winnerSeatIndices : layer.eligibleSeatIndices) || [];
  return seats.map((seatIndex) => resolveSeat(seatIndex, players));
}

// Best-effort identity for a bare seat index out of a legacy log entry.
function resolveSeat(seatIndex, players) {
  const p = (players || []).find((pl) => pl.seatIndex === seatIndex);
  return {
    playerId: p?.id ?? `seat-${seatIndex}`,
    seatIndex,
    displayName: p?.displayName || `Seat ${seatIndex + 1}`,
  };
}

// Adds a handNumber to a playerId-keyed map of Sets.
function addHand(map, playerId, handNumber) {
  if (!map[playerId]) map[playerId] = new Set();
  map[playerId].add(handNumber);
}

// Head-to-head win/loss records, defined strictly as real showdowns: for every pot-award layer with 2+ eligible
// players, count a win for whoever's in that layer's winners against everyone else who was eligible for that SAME
// layer. Deliberately per-layer, not a flattened whole-hand union — a side pot's eligible players may not include
// everyone eligible for the main pot in the same hand, and flattening would credit a head-to-head match between
// two players who never actually contested the same money. Fold-out wins never count (no real showdown happened).
export function computeHeadToHead(actions, players = []) {
  const names = {}; // playerId -> displayName
  const winsAgainst = {}; // winsAgainst[winnerId][loserId] = count

  actions.filter((a) => a.type === 'pot_awarded').forEach((a) => {
    (a.potLayers || []).forEach((layer) => {
      const eligible = layerPlayers(layer, 'eligible', players);
      const winners = layerPlayers(layer, 'winner', players);
      if (eligible.length < 2) return;
      [...eligible, ...winners].forEach((p) => { names[p.playerId] = p.displayName; });

      const winnerIds = new Set(winners.map((p) => p.playerId));
      const losers = eligible.filter((p) => !winnerIds.has(p.playerId));
      winners.forEach((w) => {
        losers.forEach((l) => {
          winsAgainst[w.playerId] = winsAgainst[w.playerId] || {};
          winsAgainst[w.playerId][l.playerId] = (winsAgainst[w.playerId][l.playerId] || 0) + 1;
        });
      });
    });
  });

  const seen = new Set();
  const pairs = [];
  Object.keys(winsAgainst).forEach((winnerId) => {
    Object.keys(winsAgainst[winnerId]).forEach((loserId) => {
      const [playerA, playerB] = [winnerId, loserId].sort();
      const key = `${playerA}|${playerB}`;
      if (seen.has(key)) return;
      seen.add(key);
      pairs.push({
        playerA, playerB, nameA: names[playerA], nameB: names[playerB],
        aWins: winsAgainst[playerA]?.[playerB] || 0,
        bWins: winsAgainst[playerB]?.[playerA] || 0,
      });
    });
  });
  return pairs.sort((a, b) => (b.aWins + b.bWins) - (a.aWins + a.bWins));
}

// For each player, the share of hands they saw the flop in (didn't fold preflop) that they went on to win —
// counting both real-showdown wins (pot_awarded) and fold-out wins (hand_won_by_fold), since either is a genuine
// win in a hand they chose to play past preflop. Players who have since left the table still appear: they played
// those hands, and dropping them because their seat is now empty threw away half the night's stats.
export function computeWinRatePostflop(actions, players = []) {
  const sawFlop = {}; // playerId -> Set(handNumber)
  const names = {};

  actions
    .filter((a) => a.type === 'street_advance' && a.street === 'flop')
    .forEach((a) => {
      const seenPlayers = a.sawFlopPlayers
        || (a.sawFlopSeatIndices || []).map((seatIndex) => resolveSeat(seatIndex, players));
      seenPlayers.forEach((p) => {
        names[p.playerId] = p.displayName;
        addHand(sawFlop, p.playerId, a.handNumber);
      });
    });

  const wonHand = {}; // playerId -> Set(handNumber)
  actions.forEach((a) => {
    if (a.type === 'pot_awarded') {
      (a.winners || []).forEach((w) => addHand(wonHand, w.playerId, a.handNumber));
    } else if (a.type === 'hand_won_by_fold') {
      addHand(wonHand, a.winnerId, a.handNumber);
    }
  });

  return Object.keys(sawFlop)
    .map((playerId) => {
      const flopHands = sawFlop[playerId];
      const wins = [...flopHands].filter((h) => wonHand[playerId]?.has(h)).length;
      return {
        playerId, displayName: names[playerId],
        handsSawFlop: flopHands.size, handsWon: wins,
        winRate: wins / flopHands.size,
      };
    })
    .sort((a, b) => b.winRate - a.winRate);
}

// Biggest pot won, most folds, most aggressive (most raises), "Comeback of the Night" — largest pot won in a hand
// where the winner also went all-in that same hand (a true stack-low-point swing can't be reconstructed since
// rebuys don't affect turn order and only became action-logged for this exact purpose) — and "Degen of the
// Night", whoever rebought the most times. Purely for laughs, free to add now that rebuys are logged.
// Names come from each logged action's own displayName, so a player who has since left still gets their award.
export function computeSessionAwards(actions) {
  const names = {}; // uid -> displayName, as recorded on the action itself
  const foldCounts = {};
  const raiseCounts = {};
  const rebuyCounts = {};
  const allinHandsByUid = {};

  actions.forEach((a) => {
    if (a.uid && a.displayName) names[a.uid] = a.displayName;
    if (a.type === 'fold') foldCounts[a.uid] = (foldCounts[a.uid] || 0) + 1;
    if (a.type === 'raise') raiseCounts[a.uid] = (raiseCounts[a.uid] || 0) + 1;
    if (a.type === 'rebuy') rebuyCounts[a.uid] = (rebuyCounts[a.uid] || 0) + 1;
    if (a.type === 'allin') {
      if (!allinHandsByUid[a.uid]) allinHandsByUid[a.uid] = new Set();
      allinHandsByUid[a.uid].add(a.handNumber);
    }
  });

  let biggestPot = null; // { amount, handNumber, displayName }
  let comeback = null;
  actions.forEach((a) => {
    let total = null;
    let winnerIds = [];
    let winnerNames = null;
    if (a.type === 'pot_awarded') {
      total = (a.winners || []).reduce((sum, w) => sum + w.amount, 0);
      winnerIds = (a.winners || []).map((w) => w.playerId);
      winnerNames = (a.winners || []).map((w) => w.displayName).join(' & ');
    } else if (a.type === 'hand_won_by_fold') {
      total = a.amount;
      winnerIds = [a.winnerId];
      winnerNames = a.displayName;
    }
    if (total === null) return;

    if (!biggestPot || total > biggestPot.amount) {
      biggestPot = { amount: total, handNumber: a.handNumber, displayName: winnerNames };
    }
    const anyAllIn = winnerIds.some((id) => allinHandsByUid[id]?.has(a.handNumber));
    if (anyAllIn && (!comeback || total > comeback.amount)) {
      comeback = { amount: total, handNumber: a.handNumber, displayName: winnerNames };
    }
  });

  const topOf = (counts) => Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
  const mostFoldsUid = topOf(foldCounts);
  const mostRaisesUid = topOf(raiseCounts);
  const mostRebuysUid = topOf(rebuyCounts);

  return {
    biggestPot,
    comeback,
    mostFolds: mostFoldsUid ? { displayName: names[mostFoldsUid], count: foldCounts[mostFoldsUid] } : null,
    mostAggressive: mostRaisesUid ? { displayName: names[mostRaisesUid], count: raiseCounts[mostRaisesUid] } : null,
    mostRebuys: mostRebuysUid && rebuyCounts[mostRebuysUid] > 0
      ? { displayName: names[mostRebuysUid], count: rebuyCounts[mostRebuysUid] } : null,
  };
}

// Classic VPIP (Voluntarily Put money In Pot) and PFR (Preflop Raise): of hands where a player got at least one
// preflop decision, what share did they voluntarily call/raise/straddle into (vs. folding or checking a free
// BB) versus specifically raise. Denominator is "hands with a logged preflop decision" rather than "hands
// seated for" — a player who never got a preflop turn (the action closed before reaching them) can't be judged
// on a choice they never had, so counting that as a de-facto fold would understate their real VPIP.
// Keyed by uid rather than seat: the same chair can belong to two different people across one session.
export function computeVpipPfr(actions) {
  const byHandPlayer = {}; // handNumber -> uid -> ordered preflop actions
  actions
    .filter((a) => a.street === 'preflop' && ['fold', 'check', 'call', 'raise', 'allin', 'straddle'].includes(a.type))
    .forEach((a) => {
      byHandPlayer[a.handNumber] = byHandPlayer[a.handNumber] || {};
      byHandPlayer[a.handNumber][a.uid] = byHandPlayer[a.handNumber][a.uid] || [];
      byHandPlayer[a.handNumber][a.uid].push(a);
    });

  const byPlayer = {}; // uid -> { displayName, dealt, vpip, pfr }
  Object.values(byHandPlayer).forEach((perPlayer) => {
    Object.entries(perPlayer).forEach(([uid, acts]) => {
      byPlayer[uid] = byPlayer[uid] || { displayName: acts[0].displayName, dealt: 0, vpip: 0, pfr: 0 };
      byPlayer[uid].displayName = acts[0].displayName;
      byPlayer[uid].dealt += 1;
      if (acts.some((a) => ['call', 'raise', 'allin', 'straddle'].includes(a.type))) byPlayer[uid].vpip += 1;
      if (acts.some((a) => a.type === 'raise' || (a.type === 'allin' && a.isRaise))) byPlayer[uid].pfr += 1;
    });
  });

  return Object.entries(byPlayer)
    .map(([playerId, s]) => ({
      playerId, displayName: s.displayName, hands: s.dealt,
      vpip: s.vpip / s.dealt, pfr: s.pfr / s.dealt,
    }))
    .sort((a, b) => b.vpip - a.vpip);
}

// A narrower cousin of win-rate-postflop: of hands a player actually reached a real showdown in (not fold-outs),
// how often did they win? Separates "wins by out-playing to showdown" from "wins by pushing everyone out early".
export function computeShowdownWinRate(actions, players = []) {
  const names = {};
  const reached = {}; // playerId -> Set(handNumber)
  const won = {}; // playerId -> Set(handNumber)

  actions.filter((a) => a.type === 'pot_awarded').forEach((a) => {
    (a.potLayers || []).forEach((layer) => {
      layerPlayers(layer, 'eligible', players).forEach((p) => {
        names[p.playerId] = p.displayName;
        addHand(reached, p.playerId, a.handNumber);
      });
      layerPlayers(layer, 'winner', players).forEach((p) => {
        names[p.playerId] = p.displayName;
        addHand(won, p.playerId, a.handNumber);
      });
    });
  });

  return Object.keys(reached)
    .map((playerId) => {
      const handsReached = reached[playerId].size;
      const handsWon = won[playerId]?.size || 0;
      return { playerId, displayName: names[playerId], handsReached, handsWon, winRate: handsWon / handsReached };
    })
    .sort((a, b) => b.winRate - a.winRate);
}
