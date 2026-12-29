import {
  balanceSummary, calcSettlement, orderedPayments, parseCashRate, paymentAmount,
  paymentKey, settlementRecap, transferWording,
} from './settlement';

const rate = parseCashRate('20', '$', 1000);
const players = nets => nets.map((net, i) => ({
  id: String(i), displayName: ['Alex', 'Sam', 'Jordan', 'Chris'][i], totalBuyIn: 200, stack: 200 + net,
}));

test('decimal rates become positive whole cents without floating-point drift', () => {
  expect(parseCashRate('1,15', '€', 100)).toEqual({ cents: 115, chips: 100, symbol: '€' });
  expect(parseCashRate('2.5', '£', 100).cents).toBe(250);
  for (const value of ['0', '-2', '2.001', '2e2', '', '1a']) expect(() => parseCashRate(value, '$', 100)).toThrow();
});

test('a rate changes only settlement, preserving exact chip nets and legacy keys', () => {
  const table = players([-140, 140]);
  const chips = calcSettlement(table);
  const cash = calcSettlement(table, rate);
  expect(cash.net).toEqual(chips.net);
  expect(cash.cents).toEqual({ 0: -280, 1: 280 });
  expect(paymentKey(chips.payments[0])).toBe('0~1');
  expect(paymentKey(cash.payments[0])).not.toBe('0~1');
  expect(paymentAmount(cash.payments[0], rate)).toBe('$2.80 · 140 chips');
});

// At half a cent per chip, rounding two individual 1-chip payments would double the bill.
test('rounding nets before matching pays one cent once, independent of snapshot order', () => {
  const table = players([-2, 1, 1]);
  const half = parseCashRate('5', '$', 1000);
  const settlement = calcSettlement(table, half);
  expect(settlement.cents).toEqual({ 0: -1, 1: 1, 2: 0 });
  expect(settlement.payments).toEqual([{ from: '0', to: '1', amount: 1, unit: 'cents' }]);
  expect(calcSettlement([...table].reverse(), half)).toEqual(settlement);
  expect(paymentAmount(settlement.payments[0], half, settlement.rounded)).toBe('$0.01 · ≈2 chips');
});

test('irregular conversions always produce zero-sum whole cents fully cleared by transfers', () => {
  for (const cents of [1, 99, 333, 500, 1234, 10001]) {
    for (let n = 1; n < 90; n++) {
      const result = calcSettlement(players([-n, -17, 5, n + 12]), { cents, chips: 1000, symbol: '$' });
      const remaining = { ...result.cents };
      expect(Object.values(remaining).every(Number.isSafeInteger)).toBe(true);
      expect(Object.values(remaining).reduce((a, b) => a + b, 0)).toBe(0);
      for (const p of result.payments) {
        remaining[p.from] += p.amount;
        remaining[p.to] -= p.amount;
      }
      expect(Object.values(remaining).every(n => n === 0)).toBe(true);
    }
  }
});

test('unbalanced, fractional, or overflowing balances cannot produce payments', () => {
  expect(() => calcSettlement(players([-4, 5]), rate)).toThrow();
  expect(() => calcSettlement(players([-1.5, 1.5]))).toThrow();
  expect(() => calcSettlement(players([-2, 2]), { ...rate, cents: -1 })).toThrow();
  const max = Number.MAX_SAFE_INTEGER;
  expect(() => calcSettlement([{ id: 'a', totalBuyIn: max, stack: 0 }, { id: 'b', totalBuyIn: 0, stack: max }], rate)).toThrow();
});

test('transfer sentences adapt to the viewer and keep names in a shared recap', () => {
  const names = { a: 'Alex', b: 'Sam', c: 'Jordan' };
  const pay = { from: 'a', to: 'b', amount: 140 };
  const receive = { from: 'b', to: 'a', amount: 140 };
  const other = { from: 'a', to: 'c', amount: 60 };
  const sentence = (p, id) => `${transferWording(p, names, id)} ${paymentAmount(p)}`;
  expect(sentence(pay, 'a')).toBe('You pay Sam 140 chips');
  expect(sentence(receive, 'a')).toBe('Sam pays you 140 chips');
  expect(sentence(other, 'b')).toBe('Alex pays Jordan 60 chips');
  expect(orderedPayments([other, pay, receive], 'b', { 'a~b': { paid: true } })).toEqual([receive, other, pay]);
  const recap = settlementRecap('TEST', calcSettlement(players([-140, 140])), { '0~1': { paid: true } });
  expect(recap).toContain('Alex pays Sam 140 chips · Settled\n\nResults\nSam +140 chips · Buy-in 200 · Final stack 340');
  expect(recap).not.toContain('units');
});

test('a cash recap lists named payments before ranked results and keeps exact chip stacks', () => {
  const recap = settlementRecap('TEST', calcSettlement(players([-140, 140]), rate), {}, rate);
  expect(recap).toContain('Alex pays Sam $2.80 · 140 chips');
  expect(recap).toContain('Results\nSam +$2.80 · +140 chips · Buy-in 200 · Final stack 340');
  expect(recap.indexOf('Alex pays Sam')).toBeLessThan(recap.indexOf('Results'));
});

test('imbalance identifies missing and extra chips with the exact totals', () => {
  expect(balanceSummary(players([-5, 0, 0, 0]))).toBe('Buy-ins 800 · Stacks 795 · Missing 5 chips');
  expect(balanceSummary(players([5, 0, 0, 0]))).toBe('Buy-ins 800 · Stacks 805 · Extra 5 chips');
});

// A $10 buy-in for 300 chips is 3.333... cents per chip. Losing ten buy-ins must cost exactly $100, not $99.99.
test('the host sets both sides of a buy-in and whole buy-ins settle to exactly that price', () => {
  const custom = parseCashRate('10', '$', 300);
  const table = calcSettlement([
    { id: 'a', displayName: 'Alex', totalBuyIn: 3000, stack: 0 },
    { id: 'b', displayName: 'Sam', totalBuyIn: 300, stack: 3300 },
  ], custom);
  expect(table.payments).toEqual([{ from: 'a', to: 'b', amount: 10000, unit: 'cents' }]);
  expect(table.rounded).toBe(false);
  expect(settlementRecap('TEST', table, {}, custom)).toContain('300 chips = $10.00');
  for (const chips of [0, -1, 1.5, undefined]) expect(() => parseCashRate('10', '$', chips)).toThrow();
  expect(() => calcSettlement(players([-2, 2]), { cents: 1000, symbol: '$' })).toThrow();
});
