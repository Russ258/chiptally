import { actionGuard, controlsKey, raisePresets, seatSummary } from './tableActions';

test('folding prompts only when a free check is available', () => {
  expect(actionGuard('fold', 0, 50)).toBe('free-check');
  expect(actionGuard('fold', 1, 50)).toBeNull();
  expect(actionGuard('check', 0, 50)).toBeNull();
});

test('calling for exactly the stack or more requires confirmation', () => {
  expect(actionGuard('call', 50, 50)).toBe('all-in-call');
  expect(actionGuard('call', 80, 50)).toBe('all-in-call');
  expect(actionGuard('call', 49, 50)).toBeNull();
});

test('raises count the call, include posted chips and clamp odd pots and short stacks', () => {
  expect(raisePresets(51, 10, 5, 25, 100)).toEqual([['Min', 25], ['½ Pot', 45], ['Pot', 76], ['All-in', 100]]);
  expect(raisePresets(9, 0, 0, 6, 8)).toEqual([['Min', 6], ['½ Pot', 6], ['Pot', 8], ['All-in', 8]]);
});

test('leaving a seat summarizes all buy-ins and the frozen stack', () => {
  expect(seatSummary({ stack: 150, totalBuyIn: 100 })).toBe('Stack 150 · bought in 100 · up 50');
  expect(seatSummary({ stack: 0, totalBuyIn: 100 })).toContain('down 100');
});

// A double-tap on Deal also called the big blind for the host, because their buttons appeared under the same finger.
test('controls lock whenever the turn, street or hand changes, but not for a rebuy', () => {
  const game = { currentHandNumber: 1, currentStreet: null, currentTurnSeatIndex: null, stateVersion: 1 };
  const dealt = { ...game, currentHandNumber: 2, currentStreet: 'preflop', currentTurnSeatIndex: 0 };
  const changes = [game, dealt, { ...dealt, currentTurnSeatIndex: 1 }, { ...dealt, currentStreet: 'flop' }, { ...game, onBreak: true }];
  expect(new Set(changes.map(controlsKey)).size).toBe(changes.length);
  expect(controlsKey({ ...dealt, stateVersion: 9 })).toBe(controlsKey(dealt));
});
