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
  // Betting requires at least two players who can still make a decision. Once at most one live player isn't
  // all-in, no FUTURE bet is possible — but that lone player may still owe money on the CURRENT bet (e.g. they've
  // only posted the blind so far) and must still decide fold-or-call on that before anything auto-closes. Once
  // they've matched, nothing left could ever raise them, so every remaining street can skip requiring their
  // action too — without this, the app kept demanding they manually Check through streets with no live decision.
  const liveNotAllIn = live.filter((p) => !p.isAllIn);
  if (liveNotAllIn.length <= 1 && liveNotAllIn.every((p) => p.currentStreetBet >= game.currentBetToMatch)) {
    return true;
  }
  return live.every(
    (p) => p.isAllIn || (p.hasActedThisStreet && p.currentStreetBet >= game.currentBetToMatch)
  );
}

// Checks whether a given seat is eligible to post the (single, UTG-only) straddle: straddle enabled, pre-flop, and it's that seat's first action of the hand.
// The bet-to-match must still be exactly the big blind — once a straddle or raise has happened, preflop action
// returning to UTG is a closing option, not a fresh first action, and re-offering the straddle there produced a
// button that could only ever error out ("Raise must be greater than the current bet").
export function canStraddle(game, seatIndex) {
  return (
    !!game.straddleEnabled &&
    game.currentStreet === 'preflop' &&
    game.currentTurnSeatIndex === seatIndex &&
    seatIndex === game.utgSeatIndex &&
    game.currentBetToMatch === game.bigBlind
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
// The override is only honored if it names an actual winner: payouts are keyed by winning seat, so a remainder
// pointed at a non-winner would simply never be paid out and those chips would vanish from the table (breaking
// chip conservation and shortchanging the table by the odd chip at settlement). Falling back to the default keeps
// the guarantee that the returned payouts always sum to exactly potAmount, whatever the caller passes in.
export function splitPot(potAmount, winnerSeatIndices, dealerSeatIndex, seatCount, remainderSeatOverride) {
  if (!Number.isSafeInteger(potAmount) || potAmount < 0 || winnerSeatIndices.length === 0
    || new Set(winnerSeatIndices).size !== winnerSeatIndices.length) {
    throw new Error('Invalid pot amount or winners.');
  }
  const n = winnerSeatIndices.length;
  const share = Math.floor(potAmount / n);
  const remainder = potAmount - share * n;
  const overrideIsAWinner =
    remainderSeatOverride !== null
    && remainderSeatOverride !== undefined
    && winnerSeatIndices.includes(remainderSeatOverride);
  const remainderSeat = overrideIsAWinner
    ? remainderSeatOverride
    : getDefaultRemainderSeat(dealerSeatIndex, winnerSeatIndices, seatCount);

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
// Two eligible-seat lists represent the same contest if they contain the same seats, regardless of order.
function sameEligibility(a, b) {
  if (a.length !== b.length) return false;
  const setB = new Set(b);
  return a.every((seat) => setB.has(seat));
}

// Computes current seated players’ main and side pots while ignoring frozen contributions from departed players.
export function computeSidePots(players) {
  const contributors = players.filter((p) => p.seatIndex != null && p.handContribution > 0);
  if (contributors.length === 0) return [];

  const levels = [...new Set(contributors.map((p) => p.handContribution))].sort((a, b) => a - b);

  const pots = [];
  let prevLevel = 0;
  // Chips from a layer nobody live can claim, held over until there IS a pot to fold them into. The `else if
  // (last)` below only had somewhere to put them once at least one layer existed; if the very first layer had no
  // live claimant its chips were silently dropped and the hand would pay out short. No reachable hand state
  // produces that today (the lowest layer is funded by every contributor, and a fold-out win never reaches
  // awardPot), but this file's whole job is making sure every chip lands somewhere, so it's carried rather than
  // trusted to stay unreachable.
  let orphanedAmount = 0;
  levels.forEach((level) => {
    const payers = contributors.filter((p) => p.handContribution >= level);
    const amount = (level - prevLevel) * payers.length;
    if (amount > 0) {
      const eligibleSeatIndices = payers.filter((p) => !p.isFolded).map((p) => p.seatIndex);
      const last = pots[pots.length - 1];
      if (eligibleSeatIndices.length > 0) {
        // A folded contributor's lower-level chips don't change who can WIN the money — if the eligible set is
        // identical to the layer below (e.g. a short-stacked player folded but everyone still live contributed
        // the same amount as each other), merge into one pot instead of forcing the host to award the same two
        // people twice across an artificial "main pot" / "side pot" split.
        if (last && sameEligibility(last.eligibleSeatIndices, eligibleSeatIndices)) {
          last.amount += amount;
        } else {
          pots.push({ amount, eligibleSeatIndices });
        }
        // This layer has live claimants, so anything held over from earlier layers finally has a home.
        pots[pots.length - 1].amount += orphanedAmount;
        orphanedAmount = 0;
      } else if (last) {
        // Everyone who funded this layer has since folded — its chips join whoever last had a live claim to the pot.
        last.amount += amount;
      } else {
        // No live claimant yet and no pot to merge into: hold the chips for the first layer that has one.
        orphanedAmount += amount;
      }
    }
    prevLevel = level;
  });
  // Nothing in this hand ever had a live claimant (no reachable state does this) — rather than destroy the chips,
  // hand them to the last layer so the pots still add up to everything that was contributed.
  if (orphanedAmount > 0 && pots.length > 0) pots[pots.length - 1].amount += orphanedAmount;
  return pots;
}

// Minimum legal raise-to total: the current bet plus the size of the largest bet/raise so far this street (or the
// big blind, if nobody's bet yet) — the standard poker rule that a raise must be at least as large as the previous
// one, not just "double the current bet" (which is only coincidentally correct for a single opening preflop raise;
// after a raise to $10 over a $2 big blind, the true minimum next raise is to $18, not $20). Capped at the acting
// player's max possible raise-to (their whole stack) so a short stack still gets a sane slider range — they'd use
// the All-In action instead of Raise if they can't afford a full legal raise.
export function computeMinRaiseTotal(currentBetToMatch, lastRaiseSize, bigBlind, maxRaiseTotal) {
  return Math.min(currentBetToMatch + Math.max(lastRaiseSize || 0, bigBlind), maxRaiseTotal);
}

// Dev-time sanity check that chip conservation holds: every dollar is either in a stack, the pot, or was never bought in.
export function checkChipConservation(game, players) {
  const totalStacks = players.reduce((sum, p) => sum + p.stack, 0);
  const totalBuyIns = players.reduce((sum, p) => sum + p.totalBuyIn, 0);
  return totalStacks + game.pot === totalBuyIns;
}

// Reports whether a player may raise after accounting for individual and cumulative short all-ins.
export function canPlayerRaise(game, player) {
  if (!player || !player.isActive || player.isFolded || player.isAllIn) return false;
  if (!player.hasActedThisStreet) return true;
  const lastFaced = player.lastActedBet ?? player.currentStreetBet;
  return game.currentBetToMatch - lastFaced >= Math.max(game.lastRaiseSize || 0, game.bigBlind);
}

// Captures the screen's game revision so a delayed tap cannot affect a newer hand or street.
export function captureGameState(game) {
  return { handNumber: game.currentHandNumber || 0, street: game.currentStreet ?? null, version: game.stateVersion || 0 };
}
