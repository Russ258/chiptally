import { settle, paymentKey } from '../functions/settlement.cjs';

export { paymentKey };

// The rate is the host's own buy-in price: this many cents for this many chips. Parse decimal text without floating-point multiplication.
export function parseCashRate(value, symbol, chips) {
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(value.trim());
  const cents = match && Number(match[1] + (match[2] || '').padEnd(2, '0'));
  if (!Number.isSafeInteger(cents) || cents <= 0) throw new Error('Enter what a buy-in costs, with up to two decimal places.');
  if (!Number.isSafeInteger(chips) || chips <= 0) throw new Error('Enter the buy-in in whole chips.');
  return { cents, chips, symbol };
}

export function formatCash(cents, rate) {
  const digits = String(Math.abs(cents)).padStart(3, '0');
  return `${cents < 0 ? '-' : ''}${rate.symbol}${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

export function cashRateText(rate) {
  return `${rate.chips} ${rate.chips === 1 ? 'chip' : 'chips'} = ${formatCash(rate.cents, rate)}`;
}

export function balanceSummary(players) {
  const buyIns = players.reduce((sum, p) => sum + p.totalBuyIn, 0);
  const stacks = players.reduce((sum, p) => sum + p.stack, 0);
  if (![buyIns, stacks].every(Number.isSafeInteger)) return 'Invalid final balances.';
  const delta = stacks - buyIns;
  const status = delta ? `${delta < 0 ? 'Missing' : 'Extra'} ${Math.abs(delta)} chips` : 'Balanced';
  return `Buy-ins ${buyIns} · Stacks ${stacks} · ${status}`;
}

export function calcSettlement(players, rate) {
  let total = 0;
  const rows = players.map(({ id, stack, totalBuyIn }) => {
    total += totalBuyIn;
    if (![stack, totalBuyIn, total].every(n => Number.isSafeInteger(n) && n >= 0)) {
      throw new Error('Invalid final balance.');
    }
    return { id, net: stack - totalBuyIn };
  });
  const { balances, payments } = settle(rows, rate);
  const net = Object.fromEntries(rows.map(p => [p.id, p.net]));
  const cents = rate ? Object.fromEntries(balances.map(p => [p.id, p.net])) : null;
  const results = players.map(p => ({ ...p, net: net[p.id], cents: cents?.[p.id] }))
    .sort((a, b) => b.net - a.net || (b.cents || 0) - (a.cents || 0));
  const rounded = !!rate && rows.some(p => BigInt(p.net) * BigInt(rate.cents) % BigInt(rate.chips) !== BigInt(0));
  return { net, cents, payments, results, rounded };
}

export function paymentAmount(payment, rate, rounded = false) {
  if (!rate) return `${payment.amount} ${payment.amount === 1 ? 'chip' : 'chips'}`;
  const scaled = BigInt(payment.amount) * BigInt(rate.chips);
  const divisor = BigInt(rate.cents);
  const chips = (scaled + divisor / BigInt(2)) / divisor;
  // A rounded cash transfer may no longer match any single chip transfer.
  const exact = !rounded && scaled % divisor === BigInt(0);
  return `${formatCash(payment.amount, rate)} · ${exact ? '' : '≈'}${chips} ${chips === BigInt(1) ? 'chip' : 'chips'}`;
}

export function transferWording({ from, to }, names, viewerId) {
  const payer = from === viewerId ? 'You pay' : `${names[from]} pays`;
  return `${payer} ${to === viewerId ? 'you' : names[to]}`;
}

export function orderedPayments(payments, viewerId, marks) {
  const priority = p => (marks[paymentKey(p)]?.paid ? 2 : 0) + (p.from === viewerId || p.to === viewerId ? 0 : 1);
  return [...payments].sort((a, b) => priority(a) - priority(b));
}

export function resultAmount(net, cents, rate) {
  const chips = `${net > 0 ? '+' : ''}${net} ${Math.abs(net) === 1 ? 'chip' : 'chips'}`;
  return rate ? `${cents > 0 ? '+' : ''}${formatCash(cents, rate)} · ${chips}` : chips;
}

export function settlementRecap(gameCode, { results, payments, rounded }, marks, rate) {
  const names = Object.fromEntries(results.map(p => [p.id, p.displayName]));
  const lines = [`ChipTally · #${gameCode}`, 'Payments'];
  if (!payments.length) lines.push('No transfers needed.');
  for (const p of payments) {
    const paid = marks[paymentKey(p)]?.paid ? ' · Settled' : '';
    lines.push(`${transferWording(p, names)} ${paymentAmount(p, rate, rounded)}${paid}`);
  }
  if (rate) lines.push(cashRateText(rate));
  lines.push('', 'Results');
  for (const p of results) {
    lines.push(`${p.displayName} ${resultAmount(p.net, p.cents, rate)} · Buy-in ${p.totalBuyIn} · Final stack ${p.stack}`);
  }
  return lines.join('\n');
}
