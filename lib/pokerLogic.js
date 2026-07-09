// Pure, framework-free poker bookkeeping logic: turn order, blind rotation, street closure, split pots.
// No Firestore/UI dependencies here so this can be reasoned about (and unit-tested) in isolation.

// Finds the next seat after fromSeatIndex that holds an active, non-folded, non-all-in player, wrapping around the table.
export function getNextSeatToAct(fromSeatIndex, players, seatCount) {
  for (let i = 1; i <= seatCount; i++) {
    const candidate = (fromSeatIndex + i) % seatCount;
    const p = players.find((pl) => pl.seatIndex === candidate);
    if (p && p.isActive && !p.isFolded && !p.isAllIn) {
      return candidate;
    }
  }
  return null;
}

// Counts how many seated players are still active (not busted).
export function countActivePlayers(players) {
  return players.filter((p) => p.isActive).length;
}

// Counts players who can still take a betting action this street (active, not folded, not all-in).
export function countPlayersWhoCanAct(players) {
  return players.filter((p) => p.isActive && !p.isFolded && !p.isAllIn).length;
}

// Counts players still live in the current hand (active and not folded) — used to detect a fold-out win.
export function countPlayersStillInHand(players) {
  return players.filter((p) => p.isActive && !p.isFolded).length;
}

// Computes dealer/small-blind/big-blind seats for a new hand, applying the heads-up rule where the dealer also posts the small blind.
export function computeNextHandPositions(oldDealerSeatIndex, players, seatCount) {
  const dealerSeatIndex = getNextSeatToAct(oldDealerSeatIndex, players, seatCount);
  const isHeadsUp = countActivePlayers(players) === 2;

  let sbSeatIndex;
  let bbSeatIndex;
  if (isHeadsUp) {
    sbSeatIndex = dealerSeatIndex;
    bbSeatIndex = getNextSeatToAct(dealerSeatIndex, players, seatCount);
  } else {
    sbSeatIndex = getNextSeatToAct(dealerSeatIndex, players, seatCount);
    bbSeatIndex = getNextSeatToAct(sbSeatIndex, players, seatCount);
  }

  return { dealerSeatIndex, sbSeatIndex, bbSeatIndex, isHeadsUp };
}

// Returns the seat that acts first pre-flop (UTG — the seat after the big blind).
export function getFirstToActPreflop(bbSeatIndex, players, seatCount) {
  return getNextSeatToAct(bbSeatIndex, players, seatCount);
}

// Returns the seat that acts first on the flop/turn/river (the seat after the dealer).
export function getFirstToActPostflop(dealerSeatIndex, players, seatCount) {
  return getNextSeatToAct(dealerSeatIndex, players, seatCount);
}

// Determines whether the current betting street is closed: every live player has matched the bet (or is all-in) and has acted since the last raise.
export function isStreetClosed(game, players) {
  const live = players.filter((p) => p.isActive && !p.isFolded);
  if (live.length <= 1) return true;
  return live.every(
    (p) => p.isAllIn || (p.hasActedThisStreet && p.currentStreetBet === game.currentBetToMatch)
  );
}

// Checks whether a given seat is eligible to post the (single, UTG-only) straddle: straddle enabled, pre-flop, and it's that seat's first action of the hand.
export function canStraddle(game, seatIndex) {
  return (
    !!game.straddleEnabled &&
    game.currentStreet === 'preflop' &&
    game.currentTurnSeatIndex === seatIndex &&
    seatIndex === game.utgSeatIndex
  );
}

// Picks which winning seat receives the odd remainder chip(s) of a split pot: the first winner in turn order after the dealer.
export function getDefaultRemainderSeat(dealerSeatIndex, winnerSeatIndices, seatCount) {
  for (let i = 1; i <= seatCount; i++) {
    const candidate = (dealerSeatIndex + i) % seatCount;
    if (winnerSeatIndices.includes(candidate)) return candidate;
  }
  return winnerSeatIndices[0];
}

// Splits a pot evenly among winning seats, giving any odd remainder to the designated (or default) remainder seat.
export function splitPot(potAmount, winnerSeatIndices, dealerSeatIndex, seatCount, remainderSeatOverride) {
  const n = winnerSeatIndices.length;
  const share = Math.floor(potAmount / n);
  const remainder = potAmount - share * n;
  const remainderSeat =
    remainderSeatOverride ?? getDefaultRemainderSeat(dealerSeatIndex, winnerSeatIndices, seatCount);

  const payouts = {};
  winnerSeatIndices.forEach((seatIndex) => {
    payouts[seatIndex] = share + (seatIndex === remainderSeat ? remainder : 0);
  });
  return payouts;
}

// Layers the hand's total pot into one or more side pots based on each player's total contribution *this hand*
// (handContribution), not just the current street. A player all-in for less than a full call can only ever win
// up to what they personally put in, across every street — any extra other players wagered among themselves goes
// into a separate side pot they aren't eligible for. Folded players' chips stay in whichever layers they funded
// (they don't get refunded), they're just excluded from eligibility for those layers. Returns
// [{ amount, eligibleSeatIndices }, ...] ordered from the main pot outward; with no all-in-for-less this hand,
// it returns a single entry equal to the whole pot (the common case).
export function computeSidePots(players) {
  const contributors = players.filter((p) => p.handContribution > 0);
  if (contributors.length === 0) return [];

  const levels = [...new Set(contributors.map((p) => p.handContribution))].sort((a, b) => a - b);

  const pots = [];
  let prevLevel = 0;
  levels.forEach((level) => {
    const payers = contributors.filter((p) => p.handContribution >= level);
    const amount = (level - prevLevel) * payers.length;
    if (amount > 0) {
      const eligibleSeatIndices = payers.filter((p) => !p.isFolded).map((p) => p.seatIndex);
      if (eligibleSeatIndices.length > 0) {
        pots.push({ amount, eligibleSeatIndices });
      } else if (pots.length > 0) {
        // Everyone who funded this layer has since folded — its chips join whoever last had a live claim to the pot.
        pots[pots.length - 1].amount += amount;
      }
    }
    prevLevel = level;
  });
  return pots;
}

// Dev-time sanity check that chip conservation holds: every dollar is either in a stack, the pot, or was never bought in.
export function checkChipConservation(game, players) {
  const totalStacks = players.reduce((sum, p) => sum + p.stack, 0);
  const totalBuyIns = players.reduce((sum, p) => sum + p.totalBuyIn, 0);
  return totalStacks + game.pot === totalBuyIns;
}
