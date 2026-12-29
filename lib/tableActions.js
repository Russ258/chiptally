// Confirmation depends on chips still owed, including when a short stack cannot cover a call.
export function actionGuard(action, toCall, stack) {
  if (action === 'fold' && toCall === 0) return 'free-check';
  if (action === 'call' && stack > 0 && toCall >= stack) return 'all-in-call';
  return null;
}

// Identifies which controls the table is showing: whose turn, which street, which hand. Chip-only updates such as a
// rebuy leave it unchanged.
export function controlsKey(game) {
  return game ? JSON.stringify([game.currentHandNumber, game.currentStreet ?? null, game.currentTurnSeatIndex ?? null, !!game.onBreak]) : null;
}

// A pot-sized raise first calls, then raises by the size of the resulting pot.
export function raisePresets(pot, toCall, streetBet, min, max) {
  const match = streetBet + toCall;
  const clamp = value => Math.max(min, Math.min(max, value));
  return [
    ['Min', min],
    ['½ Pot', clamp(match + Math.floor((pot + toCall) / 2))],
    ['Pot', clamp(match + pot + toCall)],
    ['All-in', max],
  ];
}

export function seatSummary({ stack, totalBuyIn }) {
  const net = stack - totalBuyIn;
  const change = net === 0 ? 'even' : `${net > 0 ? 'up' : 'down'} ${Math.abs(net)}`;
  return `Stack ${stack} · bought in ${totalBuyIn} · ${change}`;
}
