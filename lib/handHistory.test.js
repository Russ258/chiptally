import { formatActionLine } from './handHistory';

// A rebuy printed as just "Di rebuy", with no way to check the buy-in total against the log.
test('a rebuy says how many chips were added', () => {
  expect(formatActionLine({ type: 'rebuy', displayName: 'Di', amount: 300 })).toBe('Di rebought 300 chips');
});
