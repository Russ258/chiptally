import { tableEffects } from './tableEffects';

const game = { id: 'demo', currentHandNumber: 3, currentStreet: 'river', currentBetToMatch: 10, stateVersion: 7, pot: 20 };
const players = [0, 1].map(seatIndex => ({
  id: String(seatIndex), seatIndex, stack: 90, currentStreetBet: 10, totalBuyIn: 100,
}));
const previous = { game, players };
const next = { ...game, stateVersion: 8 };
const award = { ...next, pot: 0, currentStreet: null, undoSnapshot: {
  forHandNumber: 3, gameFields: { pot: 20 }, players: { 0: { stack: 90 }, 1: { stack: 90 } },
} };

test('celebrates only a confirmed distribution of the whole pot, including splits', () => {
  const split = players.map(p => ({ ...p, stack: 100 }));
  expect(tableEffects(previous, award, split)).toEqual([{ type: 'award', seat: 0 }, { type: 'award', seat: 1 }]);
  expect(tableEffects(previous, award, [{ ...players[0], stack: 110 }, players[1]])).toEqual([{ type: 'award', seat: 0 }]);
  expect(tableEffects(previous, award, [split[0], players[1]])).toEqual([]);
  expect(tableEffects(previous, { ...award, undoSnapshot: null }, split)).toEqual([]);
});

test('opening a table, undoing an award and reconnecting do not reanimate chips', () => {
  expect(tableEffects(null, next, players)).toEqual([]);
  expect(tableEffects({ game: award, players }, { ...game, stateVersion: 9, undoSnapshot: null }, players)).toEqual([]);
  expect(tableEffects(previous, { ...award, stateVersion: 10 }, players)).toEqual([]);
  expect(tableEffects(previous, { ...next, currentHandNumber: 4 }, players)).toEqual([]);
});

test('calls slide, raises lift and rebuys are distinct from wins', () => {
  const changed = [{ ...players[0], currentStreetBet: 20, stack: 80 }, players[1]];
  const action = { ...next, pot: 30, undoSnapshot: {}, currentBetToMatch: 20 };
  expect(tableEffects(previous, action, changed)).toEqual([{ type: 'raise', seat: 0 }]);
  expect(tableEffects({ ...previous, game: { ...game, currentBetToMatch: 20 } }, action, changed))
    .toEqual([{ type: 'call', seat: 0 }]);
  const added = [players[0], { ...players[1], stack: 190, totalBuyIn: 200 }];
  expect(tableEffects(previous, next, added)).toEqual([{ type: 'rebuy', seat: 1 }]);
  expect(tableEffects(previous, game, added)).toEqual([{ type: 'rebuy', seat: 1 }]);
  expect(tableEffects({ game, players: added }, next, added)).toEqual([]);
});

test('only visible wagers sweep into the center when the street advances', () => {
  const turn = { ...previous, game: { ...game, currentStreet: 'turn' }, players: [players[0], { ...players[1], isFolded: true }] };
  expect(tableEffects(turn, next, players)).toEqual([{ type: 'sweep', seat: 0 }]);
});
