// Pure derivation helpers for end-of-night "fun stats" — head-to-head records, win-rate-postflop, and session
// awards. Session-only (no lifetime tracking), derived entirely from one game's action log + its current players.
// No Firestore/UI dependencies here, same as lib/pokerLogic.js and lib/handHistory.js.

// Head-to-head win/loss records, defined strictly as real showdowns: for every pot-award layer with 2+ eligible
// players, count a win for whoever's in that layer's winners against everyone else who was eligible for that SAME
// layer. Deliberately per-layer, not a flattened whole-hand union — a side pot's eligible players may not include
// everyone eligible for the main pot in the same hand, and flattening would credit a head-to-head match between
// two players who never actually contested the same money. Fold-out wins never count (no real showdown happened).
export function computeHeadToHead(actions, players) {
  const nameOf = (seatIndex) => players.find((p) => p.seatIndex === seatIndex)?.displayName || `Seat ${seatIndex + 1}`;
  const winsAgainst = {}; // winsAgainst[winnerSeat][loserSeat] = count

  actions.filter((a) => a.type === 'pot_awarded').forEach((a) => {
    (a.potLayers || []).forEach((layer) => {
      const eligible = layer.eligibleSeatIndices || [];
      const winners = layer.winnerSeatIndices || [];
      if (eligible.length < 2) return;
      const losers = eligible.filter((s) => !winners.includes(s));
      winners.forEach((w) => {
        losers.forEach((l) => {
          winsAgainst[w] = winsAgainst[w] || {};
          winsAgainst[w][l] = (winsAgainst[w][l] || 0) + 1;
        });
      });
    });
  });

  const pairKey = (a, b) => [a, b].sort((x, y) => x - y).join('-');
  const seen = new Set();
  const pairs = [];
  Object.keys(winsAgainst).forEach((wSeat) => {
    Object.keys(winsAgainst[wSeat]).forEach((lSeat) => {
      const key = pairKey(Number(wSeat), Number(lSeat));
      if (seen.has(key)) return;
      seen.add(key);
      const [seatA, seatB] = key.split('-').map(Number);
      pairs.push({
        seatA, seatB, nameA: nameOf(seatA), nameB: nameOf(seatB),
        aWins: winsAgainst[seatA]?.[seatB] || 0,
        bWins: winsAgainst[seatB]?.[seatA] || 0,
      });
    });
  });
  return pairs.sort((a, b) => (b.aWins + b.bWins) - (a.aWins + a.bWins));
}

// For each player, the share of hands they saw the flop in (didn't fold preflop) that they went on to win —
// counting both real-showdown wins (pot_awarded) and fold-out wins (hand_won_by_fold), since either is a genuine
// win in a hand they chose to play past preflop.
export function computeWinRatePostflop(actions, players) {
  const sawFlop = {}; // seatIndex -> Set(handNumber)
  actions
    .filter((a) => a.type === 'street_advance' && a.street === 'flop' && a.sawFlopSeatIndices)
    .forEach((a) => {
      a.sawFlopSeatIndices.forEach((seatIndex) => {
        if (!sawFlop[seatIndex]) sawFlop[seatIndex] = new Set();
        sawFlop[seatIndex].add(a.handNumber);
      });
    });

  const wonHand = {}; // seatIndex -> Set(handNumber)
  actions.forEach((a) => {
    if (a.type === 'pot_awarded') {
      (a.winners || []).forEach((w) => {
        if (!wonHand[w.seatIndex]) wonHand[w.seatIndex] = new Set();
        wonHand[w.seatIndex].add(a.handNumber);
      });
    } else if (a.type === 'hand_won_by_fold') {
      if (!wonHand[a.seatIndex]) wonHand[a.seatIndex] = new Set();
      wonHand[a.seatIndex].add(a.handNumber);
    }
  });

  return players
    .filter((p) => p.seatIndex !== null && sawFlop[p.seatIndex]?.size > 0)
    .map((p) => {
      const flopHands = sawFlop[p.seatIndex];
      const wins = [...flopHands].filter((h) => wonHand[p.seatIndex]?.has(h)).length;
      return {
        playerId: p.id, displayName: p.displayName,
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
export function computeSessionAwards(actions, players) {
  const nameOf = (id) => players.find((p) => p.id === id)?.displayName;

  const foldCounts = {}; // uid -> count
  const raiseCounts = {}; // uid -> count
  const rebuyCounts = {}; // uid -> count
  const allinHandsByUid = {}; // uid -> Set(handNumber)

  actions.forEach((a) => {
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
    let names = null;
    if (a.type === 'pot_awarded') {
      total = (a.winners || []).reduce((sum, w) => sum + w.amount, 0);
      winnerIds = (a.winners || []).map((w) => w.playerId);
      names = (a.winners || []).map((w) => w.displayName).join(' & ');
    } else if (a.type === 'hand_won_by_fold') {
      total = a.amount;
      winnerIds = [a.winnerId];
      names = a.displayName;
    }
    if (total === null) return;

    if (!biggestPot || total > biggestPot.amount) {
      biggestPot = { amount: total, handNumber: a.handNumber, displayName: names };
    }
    const anyAllIn = winnerIds.some((id) => allinHandsByUid[id]?.has(a.handNumber));
    if (anyAllIn && (!comeback || total > comeback.amount)) {
      comeback = { amount: total, handNumber: a.handNumber, displayName: names };
    }
  });

  const mostFoldsUid = Object.keys(foldCounts).sort((a, b) => foldCounts[b] - foldCounts[a])[0];
  const mostRaisesUid = Object.keys(raiseCounts).sort((a, b) => raiseCounts[b] - raiseCounts[a])[0];
  const mostRebuysUid = Object.keys(rebuyCounts).sort((a, b) => rebuyCounts[b] - rebuyCounts[a])[0];

  return {
    biggestPot,
    comeback,
    mostFolds: mostFoldsUid ? { displayName: nameOf(mostFoldsUid), count: foldCounts[mostFoldsUid] } : null,
    mostAggressive: mostRaisesUid ? { displayName: nameOf(mostRaisesUid), count: raiseCounts[mostRaisesUid] } : null,
    mostRebuys: mostRebuysUid && rebuyCounts[mostRebuysUid] > 0
      ? { displayName: nameOf(mostRebuysUid), count: rebuyCounts[mostRebuysUid] } : null,
  };
}

// Classic VPIP (Voluntarily Put money In Pot) and PFR (Preflop Raise): of hands where a player got at least one
// preflop decision, what share did they voluntarily call/raise/straddle into (vs. folding or checking a free
// BB) versus specifically raise. Denominator is "hands with a logged preflop decision" rather than "hands
// seated for" — a player who never got a preflop turn (the action closed before reaching them) can't be judged
// on a choice they never had, so counting that as a de-facto fold would understate their real VPIP.
export function computeVpipPfr(actions) {
  const byHandSeat = {}; // handNumber -> seatIndex -> ordered preflop actions
  actions
    .filter((a) => a.street === 'preflop' && ['fold', 'check', 'call', 'raise', 'allin', 'straddle'].includes(a.type))
    .forEach((a) => {
      byHandSeat[a.handNumber] = byHandSeat[a.handNumber] || {};
      byHandSeat[a.handNumber][a.seatIndex] = byHandSeat[a.handNumber][a.seatIndex] || [];
      byHandSeat[a.handNumber][a.seatIndex].push(a);
    });

  const bySeat = {}; // seatIndex -> { displayName, dealt, vpip, pfr }
  Object.values(byHandSeat).forEach((seats) => {
    Object.entries(seats).forEach(([seatIndex, acts]) => {
      const seat = Number(seatIndex);
      bySeat[seat] = bySeat[seat] || { displayName: acts[0].displayName, dealt: 0, vpip: 0, pfr: 0 };
      bySeat[seat].dealt += 1;
      if (['call', 'raise', 'allin', 'straddle'].includes(acts[0].type)) bySeat[seat].vpip += 1;
      if (acts.some((a) => a.type === 'raise')) bySeat[seat].pfr += 1;
    });
  });

  return Object.entries(bySeat)
    .map(([seatIndex, s]) => ({
      seatIndex: Number(seatIndex), displayName: s.displayName, hands: s.dealt,
      vpip: s.vpip / s.dealt, pfr: s.pfr / s.dealt,
    }))
    .sort((a, b) => b.vpip - a.vpip);
}

// A narrower cousin of win-rate-postflop: of hands a player actually reached a real showdown in (not fold-outs),
// how often did they win? Separates "wins by out-playing to showdown" from "wins by pushing everyone out early".
export function computeShowdownWinRate(actions, players) {
  const nameOf = (seatIndex) => players.find((p) => p.seatIndex === seatIndex)?.displayName || `Seat ${seatIndex + 1}`;
  const reached = {}; // seatIndex -> Set(handNumber)
  const won = {}; // seatIndex -> Set(handNumber)

  actions.filter((a) => a.type === 'pot_awarded').forEach((a) => {
    (a.potLayers || []).forEach((layer) => {
      (layer.eligibleSeatIndices || []).forEach((seat) => {
        if (!reached[seat]) reached[seat] = new Set();
        reached[seat].add(a.handNumber);
      });
      (layer.winnerSeatIndices || []).forEach((seat) => {
        if (!won[seat]) won[seat] = new Set();
        won[seat].add(a.handNumber);
      });
    });
  });

  return Object.keys(reached)
    .map((seatKey) => {
      const seat = Number(seatKey);
      const handsReached = reached[seat].size;
      const handsWon = won[seat]?.size || 0;
      return { seatIndex: seat, displayName: nameOf(seat), handsReached, handsWon, winRate: handsWon / handsReached };
    })
    .sort((a, b) => b.winRate - a.winRate);
}
