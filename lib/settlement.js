// Computes each player's net win/loss and a minimal set of suggested payments to settle the session,
// ported from the debt-simplification logic already proven in TravelTogether's ExpenseScreen.js.
export function calcSettlement(players) {
  const net = {};
  players.forEach((p) => {
    net[p.id] = p.stack - p.totalBuyIn;
  });

  const debtors = Object.entries(net).filter(([, v]) => v < -0.01).sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const creditors = Object.entries(net).filter(([, v]) => v > 0.01).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

  const d = debtors.map(([k, v]) => [k, -v]);
  const c = creditors.map(([k, v]) => [k, v]);
  const payments = [];

  let di = 0;
  let ci = 0;
  while (di < d.length && ci < c.length) {
    const pay = Math.min(d[di][1], c[ci][1]);
    payments.push({ from: d[di][0], to: c[ci][0], amount: pay });
    d[di][1] -= pay;
    c[ci][1] -= pay;
    if (d[di][1] < 0.01) di++;
    if (c[ci][1] < 0.01) ci++;
  }

  return { net, payments };
}

// Identifies a transfer consistently across the host checklist and trusted backend.
export function paymentKey(payment) { return `${encodeURIComponent(payment.from)}~${encodeURIComponent(payment.to)}`; }
