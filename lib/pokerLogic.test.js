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
