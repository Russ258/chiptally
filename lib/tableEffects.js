// Presentation only. Ignore replays, reconnect gaps and roster changes. Never infer a winner from a
// larger stack alone: an award must match the transaction's pre-award snapshot and the entire pot.
export function tableEffects(previous, game, players) {
  if (!previous || previous.game.id !== game.id || previous.game.currentHandNumber !== game.currentHandNumber ||
      previous.game.rosterVersion !== game.rosterVersion) return [];
  const before = previous.game;
  const old = new Map(previous.players.map(p => [p.id, p]));
  // Buy-ins and stacks can change together while the game listener is still on the same version.
  // In that case the balanced player update itself identifies the rebuy.
  if (game.stateVersion === before.stateVersion || game.stateVersion === before.stateVersion + 1) {
    const rebuys = players.filter(p => p.totalBuyIn > old.get(p.id)?.totalBuyIn);
    if (rebuys.length) return rebuys.map(p => ({ type: 'rebuy', seat: p.seatIndex }));
  }
  if (game.stateVersion !== before.stateVersion + 1) return [];
  const events = [];
  if (before.currentStreet && !game.currentStreet && before.pot > 0 && game.pot === 0) {
    const snapshot = game.undoSnapshot;
    if (snapshot?.gameFields?.pot !== before.pot || snapshot.forHandNumber !== game.currentHandNumber) return [];
    let paid = 0;
    for (const player of players) {
      const start = snapshot.players?.[player.id]?.stack;
      if (!Number.isSafeInteger(start) || start !== old.get(player.id)?.stack || player.stack < start) return [];
      if (player.stack > start) {
        events.push({ type: 'award', seat: player.seatIndex });
        paid += player.stack - start;
      }
    }
    return paid === before.pot ? events : [];
  }
  for (const player of players) {
    const prior = old.get(player.id);
    if (!prior) continue;
    const seat = player.seatIndex;
    if (before.currentStreet && game.currentStreet && before.currentStreet !== game.currentStreet && prior.currentStreetBet && !prior.isFolded) {
      events.push({ type: 'sweep', seat });
    } else if (game.currentStreet && game.pot > before.pot && game.undoSnapshot && player.currentStreetBet > prior.currentStreetBet) {
      events.push({ type: game.currentBetToMatch > before.currentBetToMatch ? 'raise' : 'call', seat });
    }
  }
  return events;
}
