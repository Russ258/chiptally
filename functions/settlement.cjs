// Shared with the Expo client. Keep this file dependency-free and inside the Functions deploy root.
function byId(a, b) {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

// The host prices a buy-in: `rate.cents` buys `rate.chips`. Keeping both whole numbers avoids repeating decimals.
// Floor signed nets, then distribute the missing cents to the largest fractional
// remainders. Exact products avoid floating-point ties and overflow before division.
function cashBalances(rows, rate) {
  if (![rate.cents, rate.chips].every(n => Number.isSafeInteger(n) && n > 0) || !['$', '€', '£'].includes(rate.symbol)) {
    throw new Error('Invalid cash rate.');
  }
  const scale = BigInt(rate.chips);
  let sum = BigInt(0);
  const ranked = rows.map(({ id, net }) => {
    const product = BigInt(net) * BigInt(rate.cents);
    const remainder = (product % scale + scale) % scale;
    const floor = (product - remainder) / scale;
    sum += floor;
    return { id, floor, remainder: Number(remainder) };
  });
  ranked.sort((a, b) => b.remainder - a.remainder || byId(a, b));
  const extras = -Number(sum);
  return ranked.map(({ id, floor }, index) => {
    const cents = Number(floor + BigInt(index < extras ? 1 : 0));
    if (!Number.isSafeInteger(cents)) throw new Error('Cash balance exceeds the supported range.');
    return { id, net: cents };
  });
}

function suggestedPayments(rows) {
  const debtors = rows.filter(p => p.net < 0).sort((a, b) => a.net - b.net || byId(a, b));
  const creditors = rows.filter(p => p.net > 0).sort((a, b) => b.net - a.net || byId(a, b));
  const payments = [];
  let d = 0, c = 0;
  let owed = 0, due = 0;
  while (d < debtors.length && c < creditors.length) {
    if (!owed) owed = -debtors[d].net;
    if (!due) due = creditors[c].net;
    const amount = Math.min(owed, due);
    payments.push({ from: debtors[d].id, to: creditors[c].id, amount });
    owed -= amount;
    due -= amount;
    if (!owed) d++;
    if (!due) c++;
  }
  return payments;
}

function settle(rows, rate) {
  if (rows.some(p => !Number.isSafeInteger(p.net)) || rows.reduce((sum, p) => sum + BigInt(p.net), BigInt(0)) !== BigInt(0)) {
    throw new Error('Final chips do not balance.');
  }
  const balances = rate == null ? rows : cashBalances(rows, rate);
  const payments = suggestedPayments(balances);
  return {
    balances,
    payments: rate == null ? payments : payments.map(p => ({ ...p, unit: 'cents' })),
  };
}

// Keep legacy chip checklist keys separate from cash marks, even for the same pair.
function paymentKey(payment) {
  const pair = `${encodeURIComponent(payment.from)}~${encodeURIComponent(payment.to)}`;
  return payment.unit === 'cents' ? `cash:${pair}` : pair;
}

module.exports = { settle, suggestedPayments, paymentKey };
