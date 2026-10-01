import {
  getNextSeatToAct,
  countActivePlayers,
  countPlayersWhoCanAct,
  countPlayersStillInHand,
  computeNextHandPositions,
  getFirstToActPreflop,
  getFirstToActPostflop,
  isStreetClosed,
  canStraddle,
  getDefaultRemainderSeat,
  splitPot,
  computeSidePots,
  computeMinRaiseTotal,
  checkChipConservation,
} from './pokerLogic';
import { sortActionLog, excludeUndoneActions } from './handHistory';
import {
  computeHeadToHead, computeShowdownWinRate, computeWinRatePostflop, computeVpipPfr, computeSessionAwards,
} from './sessionStats';

// Builds a minimal player fixture with sensible defaults, overridden by whatever fields the test cares about.
function makePlayer(overrides) {
  return {
    seatIndex: 0,
    isActive: true,
    isFolded: false,
    isAllIn: false,
    currentStreetBet: 0,
    hasActedThisStreet: false,
    handContribution: 0,
    stack: 100,
    ...overrides,
  };
}

describe('getNextSeatToAct', () => {
  test('wraps around the table to find the next live seat', () => {
    const players = [
      makePlayer({ seatIndex: 0 }),
      makePlayer({ seatIndex: 1 }),
      makePlayer({ seatIndex: 2 }),
    ];
    expect(getNextSeatToAct(2, players, 3)).toBe(0);
  });

  test('skips folded, all-in, and inactive seats', () => {
    const players = [
      makePlayer({ seatIndex: 0 }),
      makePlayer({ seatIndex: 1, isFolded: true }),
      makePlayer({ seatIndex: 2, isAllIn: true }),
      makePlayer({ seatIndex: 3, isActive: false }),
      makePlayer({ seatIndex: 4 }),
    ];
    expect(getNextSeatToAct(0, players, 5)).toBe(4);
  });

  test('returns null when no seat can act', () => {
    const players = [makePlayer({ seatIndex: 0, isFolded: true }), makePlayer({ seatIndex: 1, isAllIn: true })];
    expect(getNextSeatToAct(0, players, 2)).toBeNull();
  });
});

describe('player counting helpers', () => {
  const players = [
    makePlayer({ seatIndex: 0 }),
    makePlayer({ seatIndex: 1, isFolded: true }),
    makePlayer({ seatIndex: 2, isAllIn: true }),
    makePlayer({ seatIndex: 3, isActive: false }),
  ];

  test('countActivePlayers counts everyone not busted', () => {
    expect(countActivePlayers(players)).toBe(3);
  });

  test('countPlayersWhoCanAct excludes folded and all-in players', () => {
    expect(countPlayersWhoCanAct(players)).toBe(1);
  });

  test('countPlayersStillInHand excludes only folded/busted players', () => {
    expect(countPlayersStillInHand(players)).toBe(2);
  });
});

describe('computeNextHandPositions', () => {
  test('rotates SB/BB normally at 3+ handed', () => {
    const players = [makePlayer({ seatIndex: 0 }), makePlayer({ seatIndex: 1 }), makePlayer({ seatIndex: 2 })];
    const { dealerSeatIndex, sbSeatIndex, bbSeatIndex, isHeadsUp } = computeNextHandPositions(0, players, 3);
    expect(dealerSeatIndex).toBe(1);
    expect(sbSeatIndex).toBe(2);
    expect(bbSeatIndex).toBe(0);
    expect(isHeadsUp).toBe(false);
  });

  test('heads-up: dealer also posts the small blind', () => {
    const players = [makePlayer({ seatIndex: 0 }), makePlayer({ seatIndex: 1 })];
    const { dealerSeatIndex, sbSeatIndex, bbSeatIndex, isHeadsUp } = computeNextHandPositions(0, players, 2);
    expect(isHeadsUp).toBe(true);
    expect(sbSeatIndex).toBe(dealerSeatIndex);
    expect(bbSeatIndex).not.toBe(dealerSeatIndex);
  });

  test('skips busted (inactive) seats when rotating', () => {
    const players = [
      makePlayer({ seatIndex: 0 }),
      makePlayer({ seatIndex: 1, isActive: false }),
      makePlayer({ seatIndex: 2 }),
    ];
    const { dealerSeatIndex } = computeNextHandPositions(0, players, 3);
    expect(dealerSeatIndex).toBe(2);
  });
});

describe('getFirstToActPreflop / getFirstToActPostflop', () => {
  const players = [makePlayer({ seatIndex: 0 }), makePlayer({ seatIndex: 1 }), makePlayer({ seatIndex: 2 })];

  test('preflop action starts after the big blind (UTG)', () => {
    expect(getFirstToActPreflop(1, players, 3)).toBe(2);
  });

  test('postflop action starts after the dealer', () => {
    expect(getFirstToActPostflop(0, players, 3)).toBe(1);
  });
});

describe('isStreetClosed', () => {
  test('open when a live player has not yet acted', () => {
    const players = [
      makePlayer({ seatIndex: 0, currentStreetBet: 2, hasActedThisStreet: true }),
      makePlayer({ seatIndex: 1, currentStreetBet: 2, hasActedThisStreet: false }),
    ];
    expect(isStreetClosed({ currentBetToMatch: 2 }, players)).toBe(false);
  });

  test('closed once everyone live has acted and matched the bet', () => {
    const players = [
      makePlayer({ seatIndex: 0, currentStreetBet: 2, hasActedThisStreet: true }),
      makePlayer({ seatIndex: 1, currentStreetBet: 2, hasActedThisStreet: true }),
    ];
    expect(isStreetClosed({ currentBetToMatch: 2 }, players)).toBe(true);
  });

  test('closed with a single live player left (everyone else folded)', () => {
    const players = [
      makePlayer({ seatIndex: 0, isFolded: true }),
      makePlayer({ seatIndex: 1, currentStreetBet: 0, hasActedThisStreet: false }),
    ];
    expect(isStreetClosed({ currentBetToMatch: 0 }, players)).toBe(true);
  });

  // Regression test for a real bug: two players go all-in, leaving one live player who has NOT yet matched the
  // bet (only posted a blind so far). The street must stay open until that player folds/calls/raises — an earlier
  // fix wrongly closed the street here since it only checked "at most one non-all-in player remains" without also
  // checking whether that player had actually matched the current bet, which skipped their required decision.
  test('stays open when the lone non-all-in player still owes money on the current bet', () => {
    const players = [
      makePlayer({ seatIndex: 0, isAllIn: true, currentStreetBet: 100 }),
      makePlayer({ seatIndex: 1, isAllIn: true, currentStreetBet: 100 }),
      makePlayer({ seatIndex: 2, currentStreetBet: 2, hasActedThisStreet: false }),
    ];
    expect(isStreetClosed({ currentBetToMatch: 100 }, players)).toBe(false);
  });

  test('closes once that lone non-all-in player has matched the bet', () => {
    const players = [
      makePlayer({ seatIndex: 0, isAllIn: true, currentStreetBet: 100 }),
      makePlayer({ seatIndex: 1, isAllIn: true, currentStreetBet: 100 }),
      makePlayer({ seatIndex: 2, currentStreetBet: 100, hasActedThisStreet: true }),
    ];
    expect(isStreetClosed({ currentBetToMatch: 100 }, players)).toBe(true);
  });

  test('closes immediately once everyone live is all-in, regardless of hasActedThisStreet', () => {
    const players = [
      makePlayer({ seatIndex: 0, isAllIn: true, currentStreetBet: 40 }),
      makePlayer({ seatIndex: 1, isAllIn: true, currentStreetBet: 100 }),
    ];
    expect(isStreetClosed({ currentBetToMatch: 100 }, players)).toBe(true);
  });
});

describe('canStraddle', () => {
  const baseGame = {
    straddleEnabled: true, currentStreet: 'preflop', currentTurnSeatIndex: 3, utgSeatIndex: 3,
    currentBetToMatch: 2, bigBlind: 2,
  };

  test('true only when straddling is enabled, preflop, and it is UTG\'s first option', () => {
    expect(canStraddle(baseGame, 3)).toBe(true);
  });

  test('false postflop even if it is otherwise UTG\'s turn', () => {
    expect(canStraddle({ ...baseGame, currentStreet: 'flop' }, 3)).toBe(false);
  });

  test('false when straddling is disabled', () => {
    expect(canStraddle({ ...baseGame, straddleEnabled: false }, 3)).toBe(false);
  });

  // Regression test: after UTG posts the straddle (or anyone raises), preflop action can legally return to UTG —
  // that's a closing option, not a fresh first action, and the straddle button must NOT be offered again. The old
  // check ignored the bet-to-match, so the button reappeared and could only ever error out when pressed.
  test('false once the bet to match exceeds the big blind (straddle or raise already posted)', () => {
    expect(canStraddle({ ...baseGame, currentBetToMatch: 4 }, 3)).toBe(false);
  });
});

describe('computeMinRaiseTotal', () => {
  // Regression case for the real bug: "double the bet" gave $20 here, but the true minimum (bet + size of the
  // last raise) is $18 — a raise to $10 over a $2 big blind is a raise of $8, so the next raise must be by at
  // least $8 again, to $18.
  test('true min-raise is current bet + last raise size, not double the bet', () => {
    expect(computeMinRaiseTotal(10, 8, 2, 1000)).toBe(18);
  });

  test('floors at the big blind when nobody has raised yet this street (opening bet)', () => {
    expect(computeMinRaiseTotal(0, 0, 2, 1000)).toBe(2);
  });

  test('first raise over the big blind must be to at least double it', () => {
    expect(computeMinRaiseTotal(2, 0, 2, 1000)).toBe(4);
  });

  test('caps at the acting player\'s max possible raise-to', () => {
    expect(computeMinRaiseTotal(10, 8, 2, 15)).toBe(15);
  });
});

describe('getDefaultRemainderSeat / splitPot', () => {
  test('remainder goes to the first winner in turn order after the dealer', () => {
    expect(getDefaultRemainderSeat(0, [2, 4], 6)).toBe(2);
    expect(getDefaultRemainderSeat(3, [2, 4], 6)).toBe(4);
  });

  test('splits evenly with no remainder', () => {
    const payouts = splitPot(100, [1, 2], 0, 6);
    expect(payouts).toEqual({ 1: 50, 2: 50 });
  });

  test('gives the odd chip to the default remainder seat', () => {
    const payouts = splitPot(101, [1, 2], 0, 6);
    expect(payouts[1] + payouts[2]).toBe(101);
    expect(payouts[1]).toBe(51);
  });

  test('honors an explicit remainder seat override', () => {
    const payouts = splitPot(101, [1, 2], 0, 6, 2);
    expect(payouts[2]).toBe(51);
    expect(payouts[1]).toBe(50);
  });

  test('single winner takes the whole pot', () => {
    expect(splitPot(75, [3], 0, 6)).toEqual({ 3: 75 });
  });

  // Regression test for silently destroyed chips: awardPot() recomputes the side-pot layers itself so the payout
  // math can't be spoofed, but it forwarded the host's `remainderSeatOverride` straight through unchecked. Since
  // payouts are keyed by winning seat, an override naming a seat that didn't win this layer (a stale selection
  // from a previous layer, or any client sending a bad value) left the odd chip assigned to nobody — the table
  // would come up a chip short at settlement and the chip-conservation check would start warning. The override
  // must be ignored unless it names an actual winner, and the payouts must always add back up to the full pot.
  test('ignores a remainder seat override that is not one of the winners', () => {
    const payouts = splitPot(101, [1, 2], 0, 6, 4);
    expect(payouts[1] + payouts[2]).toBe(101);
    expect(payouts).toEqual({ 1: 51, 2: 50 }); // falls back to the default (first winner after the dealer)
    expect(payouts[4]).toBeUndefined();
  });

  test('a null/undefined override still falls back to the default remainder seat', () => {
    expect(splitPot(101, [1, 2], 0, 6, null)).toEqual({ 1: 51, 2: 50 });
    expect(splitPot(101, [1, 2], 0, 6, undefined)).toEqual({ 1: 51, 2: 50 });
  });

  // Seat 0 is a legitimate winner and a legitimate remainder target; a falsy-but-valid seat index must not be
  // mistaken for "no override supplied".
  test('honors seat 0 as an explicit remainder seat override', () => {
    expect(splitPot(101, [0, 3], 2, 6, 0)).toEqual({ 0: 51, 3: 50 });
  });
});

describe('computeSidePots', () => {
  test('no contributions yields no pots', () => {
    expect(computeSidePots([makePlayer({ seatIndex: 0, handContribution: 0 })])).toEqual([]);
  });

  test('single layer when everyone contributed the same amount', () => {
    const players = [
      makePlayer({ seatIndex: 0, handContribution: 50 }),
      makePlayer({ seatIndex: 1, handContribution: 50 }),
      makePlayer({ seatIndex: 2, handContribution: 50 }),
    ];
    const pots = computeSidePots(players);
    expect(pots).toEqual([{ amount: 150, eligibleSeatIndices: [0, 1, 2] }]);
  });

  test('short all-in creates a side pot the short stack is not eligible for', () => {
    const players = [
      makePlayer({ seatIndex: 0, handContribution: 20, isAllIn: true }), // short stack, all-in for less
      makePlayer({ seatIndex: 1, handContribution: 100 }),
      makePlayer({ seatIndex: 2, handContribution: 100 }),
    ];
    const pots = computeSidePots(players);
    expect(pots).toEqual([
      { amount: 60, eligibleSeatIndices: [0, 1, 2] }, // main pot: 20 x 3 contributors
      { amount: 160, eligibleSeatIndices: [1, 2] }, // side pot: (100-20) x 2 remaining contributors
    ]);
  });

  // Regression test for a real bug found in family play: a folded player's smaller contribution used to force an
  // artificial "Main Pot + Side Pot" split even though the set of players who could actually WIN the money never
  // changed (the two live all-in players were the only real contest either way). Consecutive layers with the same
  // eligible-winner set must merge into one pot instead of making the host award the same two people twice.
  test('merges layers when a folded contributor does not change who is eligible to win', () => {
    const players = [
      makePlayer({ seatIndex: 0, handContribution: 2, isFolded: true }), // folded after posting a small blind
      makePlayer({ seatIndex: 1, handContribution: 100, isAllIn: true }),
      makePlayer({ seatIndex: 2, handContribution: 100, isAllIn: true }),
    ];
    const pots = computeSidePots(players);
    expect(pots).toEqual([{ amount: 202, eligibleSeatIndices: [1, 2] }]);
  });

  test('a folded contributor\'s chips at the top level roll into the last live pot', () => {
    const players = [
      makePlayer({ seatIndex: 0, handContribution: 100 }),
      makePlayer({ seatIndex: 1, handContribution: 100 }),
      makePlayer({ seatIndex: 2, handContribution: 150, isFolded: true }), // raised big then folded
    ];
    const pots = computeSidePots(players);
    // Everyone funds the 0-100 layer (eligible 0,1); the folded player's extra 50 has no live claimant of its
    // own layer, so it should join the pot the live players are actually contesting rather than vanishing or
    // creating a phantom third layer with an empty eligible list.
    expect(pots).toEqual([{ amount: 350, eligibleSeatIndices: [0, 1] }]);
  });

  // Defensive: no reachable hand state produces a lowest layer with no live claimant (every contributor funds
  // it, and a hand where everyone folds never reaches awardPot). If one ever did, those chips used to be
  // dropped on the floor — the pots would total less than what was contributed and the table would pay out
  // short. They must be carried into the first layer that does have a live claimant instead.
  test('chips from a fully-folded first layer are carried forward, never dropped', () => {
    const players = [
      makePlayer({ seatIndex: 0, handContribution: 10, isFolded: true }),
      makePlayer({ seatIndex: 1, handContribution: 10, isFolded: true }),
      makePlayer({ seatIndex: 2, handContribution: 50 }),
      makePlayer({ seatIndex: 3, handContribution: 50 }),
    ];
    const pots = computeSidePots(players);
    const totalContributed = 10 + 10 + 50 + 50;
    expect(pots.reduce((sum, p) => sum + p.amount, 0)).toBe(totalContributed);
    expect(pots).toEqual([{ amount: 120, eligibleSeatIndices: [2, 3] }]);
  });

  test('three-way multi-level all-in produces three correctly-ordered layers', () => {
    const players = [
      makePlayer({ seatIndex: 0, handContribution: 10, isAllIn: true }),
      makePlayer({ seatIndex: 1, handContribution: 30, isAllIn: true }),
      makePlayer({ seatIndex: 2, handContribution: 100 }),
    ];
    const pots = computeSidePots(players);
    expect(pots).toEqual([
      { amount: 30, eligibleSeatIndices: [0, 1, 2] }, // 10 x 3
      { amount: 40, eligibleSeatIndices: [1, 2] }, // 20 x 2
      { amount: 70, eligibleSeatIndices: [2] }, // 70 x 1
    ]);
  });
});

// Builds an action-log fixture whose createdAt mimics a Firestore Timestamp (or null, for a write that hasn't
// been acked by the server yet).
function makeAction(ms, seq, extra = {}) {
  return { createdAt: ms === null ? null : { toMillis: () => ms }, seq, ...extra };
}

describe('sortActionLog', () => {
  // Regression test for a real ordering bug seen in the preview: an all-in runout logs the turn AND the river
  // from a single advanceStreet transaction, every write in one Firestore commit resolves to the SAME
  // serverTimestamp, and orderBy('createdAt') then falls back to random document-id order — so Hand History
  // printed "— River —" above "— Turn —". The per-commit `seq` must break the tie.
  test('orders same-commit entries by seq, not by arrival order', () => {
    const river = makeAction(1000, 1, { type: 'street_advance', street: 'river' });
    const turn = makeAction(1000, 0, { type: 'street_advance', street: 'turn' });
    expect(sortActionLog([river, turn]).map((a) => a.street)).toEqual(['turn', 'river']);
  });

  // Same class of bug on the fold-out path: submitAction writes the fold and the hand_won_by_fold entry it
  // triggers in one commit, so the payout line could print above the fold that caused it.
  test('keeps a fold-out win after the fold that triggered it', () => {
    const win = makeAction(500, 1, { type: 'hand_won_by_fold' });
    const fold = makeAction(500, 0, { type: 'fold' });
    expect(sortActionLog([win, fold]).map((a) => a.type)).toEqual(['fold', 'hand_won_by_fold']);
  });

  test('sorts by timestamp first, seq only as a tiebreaker', () => {
    const later = makeAction(2000, 0, { type: 'call' });
    const earlier = makeAction(1000, 9, { type: 'raise' });
    expect(sortActionLog([later, earlier]).map((a) => a.type)).toEqual(['raise', 'call']);
  });

  // A write still in flight has a null createdAt locally, which sorts before everything and would float the
  // newest action to the TOP of a live Hand History list. It's the most recent action, so it belongs last.
  test('treats a not-yet-acked write (null createdAt) as the newest entry', () => {
    const pending = makeAction(null, 0, { type: 'call' });
    const settled = makeAction(1000, 0, { type: 'raise' });
    expect(sortActionLog([pending, settled]).map((a) => a.type)).toEqual(['raise', 'call']);
  });

  test('tolerates legacy entries written before seq existed', () => {
    const a = makeAction(1000, undefined, { type: 'fold' });
    const b = makeAction(2000, undefined, { type: 'check' });
    expect(sortActionLog([b, a]).map((a2) => a2.type)).toEqual(['fold', 'check']);
  });

  test('does not mutate the array it was given', () => {
    const input = [makeAction(2000, 0, { type: 'b' }), makeAction(1000, 0, { type: 'a' })];
    const sorted = sortActionLog(input);
    expect(input.map((a) => a.type)).toEqual(['b', 'a']);
    expect(sorted.map((a) => a.type)).toEqual(['a', 'b']);
  });
});

describe('excludeUndoneActions', () => {
  // Regression test for undone actions still scoring. The action log is append-only, so undoLastAction() can't
  // delete the entry it reverses — it appends an `action_undone` marker naming the ids. Before that existed, a
  // host who fat-fingered Fold and immediately hit Undo still had that fold counted in Most Folds and dragged
  // the player's VPIP down for a hand they never actually folded, and it still printed in Hand History.
  test('drops both the undone entry and the retraction marker', () => {
    const log = [
      { id: 'a1', type: 'fold', uid: 'u1' },
      { id: 'a2', type: 'action_undone', undoneActionIds: ['a1'] },
      { id: 'a3', type: 'call', uid: 'u1' },
    ];
    expect(excludeUndoneActions(log).map((a) => a.id)).toEqual(['a3']);
  });

  test('a single undo can retract several entries from the same commit', () => {
    const log = [
      { id: 'a1', type: 'fold', uid: 'u1' },
      { id: 'a2', type: 'hand_won_by_fold', winnerId: 'u2' },
      { id: 'a3', type: 'action_undone', undoneActionIds: ['a1', 'a2'] },
    ];
    expect(excludeUndoneActions(log)).toEqual([]);
  });

  test('leaves a log with no undos untouched apart from returning the same entries', () => {
    const log = [{ id: 'a1', type: 'fold' }, { id: 'a2', type: 'call' }];
    expect(excludeUndoneActions(log).map((a) => a.id)).toEqual(['a1', 'a2']);
  });

  test('an undone fold no longer counts toward Most Folds', () => {
    const log = [
      { id: 'a1', type: 'fold', uid: 'u1', displayName: 'Russ', handNumber: 1 },
      { id: 'a2', type: 'action_undone', undoneActionIds: ['a1'], handNumber: 1 },
      { id: 'a3', type: 'fold', uid: 'u2', displayName: 'Dana', handNumber: 1 },
    ];
    expect(computeSessionAwards(excludeUndoneActions(log)).mostFolds)
      .toEqual({ displayName: 'Dana', count: 1 });
  });
});

describe('session stats identity (names come from the log, not the live seat map)', () => {
  // Regression test for stats being re-labelled by a seat changing hands. Russ played hand 1 in seat 0 and then
  // left; Dana later sat down in that same seat 0. Resolving seat 0 against the CURRENT players list at read
  // time credited Russ's showdown record to Dana, and dropped Russ entirely because his seatIndex was null.
  // Identities are now stamped into the log at write time, so hand 1 still belongs to Russ.
  const playersNow = [
    { id: 'russ', seatIndex: null, displayName: 'Russ' }, // left the table
    { id: 'dana', seatIndex: 0, displayName: 'Dana' }, // took Russ's old chair afterwards
    { id: 'kim', seatIndex: 1, displayName: 'Kim' },
  ];
  const awardWithIdentities = {
    id: 'p1', type: 'pot_awarded', handNumber: 1,
    winners: [{ playerId: 'russ', displayName: 'Russ', seatIndex: 0, amount: 100 }],
    potLayers: [{
      amount: 100,
      eligibleSeatIndices: [0, 1],
      winnerSeatIndices: [0],
      eligiblePlayers: [
        { playerId: 'russ', seatIndex: 0, displayName: 'Russ' },
        { playerId: 'kim', seatIndex: 1, displayName: 'Kim' },
      ],
      winnerPlayers: [{ playerId: 'russ', seatIndex: 0, displayName: 'Russ' }],
    }],
  };

  test('head-to-head credits the player who actually played the hand', () => {
    const pairs = computeHeadToHead([awardWithIdentities], playersNow);
    expect(pairs).toHaveLength(1);
    const names = [pairs[0].nameA, pairs[0].nameB].sort();
    expect(names).toEqual(['Kim', 'Russ']);
    expect(names).not.toContain('Dana');
  });

  test('showdown win rate keeps a departed player and does not hand their record to the new occupant', () => {
    const rows = computeShowdownWinRate([awardWithIdentities], playersNow);
    const russ = rows.find((r) => r.playerId === 'russ');
    expect(russ).toMatchObject({ displayName: 'Russ', handsReached: 1, handsWon: 1 });
    expect(rows.find((r) => r.playerId === 'dana')).toBeUndefined();
  });

  test('win-rate-postflop still reports a player who has since left the table', () => {
    const log = [
      {
        id: 's1', type: 'street_advance', street: 'flop', handNumber: 1,
        sawFlopSeatIndices: [0, 1],
        sawFlopPlayers: [
          { playerId: 'russ', seatIndex: 0, displayName: 'Russ' },
          { playerId: 'kim', seatIndex: 1, displayName: 'Kim' },
        ],
      },
      awardWithIdentities,
    ];
    const rows = computeWinRatePostflop(log, playersNow);
    expect(rows.find((r) => r.playerId === 'russ'))
      .toMatchObject({ displayName: 'Russ', handsSawFlop: 1, handsWon: 1, winRate: 1 });
    expect(rows.map((r) => r.displayName)).not.toContain('Dana');
  });

  // Legacy games logged before identities were embedded must still render rather than crash or go blank.
  test('falls back to the live seat map for logs written without embedded identities', () => {
    const legacy = {
      id: 'p0', type: 'pot_awarded', handNumber: 1,
      winners: [{ playerId: 'dana', displayName: 'Dana', seatIndex: 0, amount: 50 }],
      potLayers: [{ amount: 50, eligibleSeatIndices: [0, 1], winnerSeatIndices: [0] }],
    };
    const pairs = computeHeadToHead([legacy], playersNow);
    expect(pairs).toHaveLength(1);
    expect([pairs[0].nameA, pairs[0].nameB].sort()).toEqual(['Dana', 'Kim']);
  });

  test('VPIP is keyed per player, so one seat used by two people is not merged', () => {
    const log = [
      { id: 'v1', type: 'raise', street: 'preflop', uid: 'russ', displayName: 'Russ', seatIndex: 0, handNumber: 1 },
      { id: 'v2', type: 'fold', street: 'preflop', uid: 'dana', displayName: 'Dana', seatIndex: 0, handNumber: 2 },
    ];
    const rows = computeVpipPfr(log);
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.playerId === 'russ')).toMatchObject({ displayName: 'Russ', hands: 1, vpip: 1, pfr: 1 });
    expect(rows.find((r) => r.playerId === 'dana')).toMatchObject({ displayName: 'Dana', hands: 1, vpip: 0, pfr: 0 });
  });
});

describe('checkChipConservation', () => {
  test('true when stacks + pot equal total buy-ins', () => {
    const players = [makePlayer({ stack: 80, totalBuyIn: 100 }), makePlayer({ stack: 40, totalBuyIn: 20 })];
    expect(checkChipConservation({ pot: 0 }, players)).toBe(true);
  });

  test('false when chips have gone missing or been duplicated', () => {
    const players = [makePlayer({ stack: 80, totalBuyIn: 100 }), makePlayer({ stack: 40, totalBuyIn: 20 })];
    expect(checkChipConservation({ pot: 5 }, players)).toBe(false);
  });
});

import { canPlayerRaise, captureGameState } from './pokerLogic';
import { parseChipAmount, parseChipDenominations } from './amounts';

describe('additional money and action regressions', () => {
  // A former player’s frozen contribution must not become a phantom side pot in the next hand.
  test('side pots exclude players who have left their seats', () => {
    expect(computeSidePots([
      { seatIndex: 0, handContribution: 2, isFolded: false },
      { seatIndex: 1, handContribution: 2, isFolded: false },
      { seatIndex: null, handContribution: 1, isFolded: false },
    ])).toEqual([{ amount: 4, eligibleSeatIndices: [0, 1] }]);
  });
  // A short all-in must not restore the right to raise until cumulative increases reach a full raise.
  test('distinguishes calling a short all-in from having the right to raise', () => {
    const player = { isActive: true, isAllIn: false, isFolded: false, hasActedThisStreet: true, lastActedBet: 50, currentStreetBet: 50 };
    expect(canPlayerRaise({ currentBetToMatch: 55, lastRaiseSize: 40, bigBlind: 2 }, player)).toBe(false);
    expect(canPlayerRaise({ currentBetToMatch: 90, lastRaiseSize: 40, bigBlind: 2 }, player)).toBe(true);
    expect(canPlayerRaise({ currentBetToMatch: 55, lastRaiseSize: 40, bigBlind: 2 }, { ...player, hasActedThisStreet: false })).toBe(true);
  });
  // A small blind above a short big blind has already paid enough and must never owe a negative call.
  test('a lone non-all-in player above the match amount has no remaining betting decision', () => {
    expect(isStreetClosed({ currentBetToMatch: 1 }, [
      { isActive: true, isFolded: false, isAllIn: false, currentStreetBet: 2, hasActedThisStreet: false },
      { isActive: true, isFolded: false, isAllIn: true, currentStreetBet: 1 },
    ])).toBe(true);
  });
  // Typed buy-ins must never round down real money or accept trailing garbage.
  test('chip amount input rejects fractions, malformed strings, and unsafe values', () => {
    for (const value of ['0.50', '100.75', '20abc', '', '-1', '1e3', 'Infinity', '9007199254740992']) expect(() => parseChipAmount(value)).toThrow();
    expect(parseChipAmount('100')).toBe(100);
    expect(parseChipAmount('0', { allowZero: true })).toBe(0);
    expect(parseChipDenominations('10, 2, 10, 5')).toEqual([2,5,10]);
  });
  test('split pots reject duplicate or empty winners instead of discarding chips', () => {
    expect(() => splitPot(10, [], 0, 2)).toThrow();
    expect(() => splitPot(10, [0,0], 0, 2)).toThrow();
  });
  test('legacy games produce a stable initial revision', () => {
    expect(captureGameState({ currentHandNumber: 1 })).toEqual({ handNumber: 1, street: null, version: 0 });
  });
  // VPIP includes money voluntarily added later in a preflop round, and a raising all-in counts toward PFR.
  test('stats count a later voluntary action and distinguish an all-in raise from a call', () => {
    expect(computeVpipPfr([
      { type:'check', uid:'a', displayName:'A', street:'preflop', handNumber:1 },
      { type:'raise', uid:'a', displayName:'A', street:'preflop', handNumber:1 },
      { type:'allin', isRaise:true, uid:'b', displayName:'B', street:'preflop', handNumber:1 },
      { type:'allin', isRaise:false, uid:'c', displayName:'C', street:'preflop', handNumber:1 },
    ])).toEqual(expect.arrayContaining([
      expect.objectContaining({playerId:'a',vpip:1,pfr:1}),
      expect.objectContaining({playerId:'b',vpip:1,pfr:1}),
      expect.objectContaining({playerId:'c',vpip:1,pfr:0}),
    ]));
  });
});
