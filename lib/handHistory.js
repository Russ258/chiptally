// Pure helpers for turning the games/{gameCode}/actions log into a readable hand-by-hand history.
// No Firestore/UI dependencies here, same as lib/pokerLogic.js and lib/settlement.js.

const ACTION_VERBS = {
  fold: 'folded', check: 'checked', call: 'called', raise: 'raised to', allin: 'went all-in', straddle: 'posted straddle',
};

// Groups a flat actions array into per-hand buckets (each hand's events in original order), most recent hand first.
export function groupActionsByHand(actions) {
  const hands = new Map();
  actions.forEach((a) => {
    const num = a.handNumber || 0;
    if (!hands.has(num)) hands.set(num, []);
    hands.get(num).push(a);
  });
  return [...hands.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([handNumber, events]) => ({ handNumber, events }));
}

// Formats one action-log entry into a single human-readable line. `playersBySeat` (seatIndex -> displayName) is
// only used for hand_start's dealer/blinds labels — informational, not money-bearing, so a stale lookup after a
// later seat reassignment is an acceptable tradeoff. pot_awarded instead logs displayName directly at write time,
// specifically because that path IS money-bearing and needs to stay correct even if the seat later changes hands.
export function formatActionLine(action, playersBySeat = {}) {
  const nameAt = (seatIndex) => playersBySeat[seatIndex] || `Seat ${seatIndex + 1}`;

  switch (action.type) {
    case 'hand_start':
      return `Hand #${action.handNumber} — ${nameAt(action.dealerSeatIndex)} deals, ${nameAt(action.sbSeatIndex)} posts $${action.sbPost}, ${nameAt(action.bbSeatIndex)} posts $${action.bbPost}`;
    case 'street_advance':
      return `— ${action.street.charAt(0).toUpperCase()}${action.street.slice(1)} —`;
    case 'pot_awarded':
      return (action.winners || []).map((w) => `${w.displayName} won $${w.amount}`).join(', ') || 'Pot awarded';
    case 'hand_won_by_fold':
      return `${action.displayName} wins $${action.amount} (everyone else folded)`;
    default: {
      const verb = ACTION_VERBS[action.type] || action.type;
      const showsAmount = action.type === 'call' || action.type === 'raise' || action.type === 'allin';
      return `${action.displayName} ${verb}${showsAmount ? ` $${action.amount}` : ''}`;
    }
  }
}

// Finds the single largest pot awarded across a session's action log, for a one-line summary stat. Considers
// both real showdowns (pot_awarded) and fold-out wins (hand_won_by_fold) — a hand can end either way.
export function getBiggestPot(actions) {
  let biggest = null;
  actions.forEach((a) => {
    let total = null;
    if (a.type === 'pot_awarded') total = (a.winners || []).reduce((sum, w) => sum + w.amount, 0);
    else if (a.type === 'hand_won_by_fold') total = a.amount;
    if (total !== null && (!biggest || total > biggest.amount)) biggest = { amount: total, handNumber: a.handNumber };
  });
  return biggest;
}
