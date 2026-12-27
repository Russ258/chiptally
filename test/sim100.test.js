// Scratch simulation (added by Grok Bot 2026-10-11): 6-handed, 100-hand game through the real transaction layer
// using the in-memory Firestore adapter. Not production; no network.
jest.mock('firebase/firestore', () => require('./memoryFirestore').memoryFirestore);
jest.mock('../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'p0' } } }));
import { seedDocuments, readDocument, allDocuments } from './memoryFirestore';
import { startHand, submitAction, advanceStreet, awardPot, claimSeat, rebuy, leaveGame, endSession } from '../lib/firestoreTransactions';
import { computeSidePots, checkChipConservation, computeMinRaiseTotal, canPlayerRaise } from '../lib/pokerLogic';
import { calcSettlement } from '../lib/settlement';

let seed = Number(process.env.SIM_SEED || 20261011);
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const G = 'games/SIM6'; const ids = ['p0','p1','p2','p3','p4','p5'];
const game = () => readDocument(G);
const players = () => Object.entries(allDocuments()).filter(([k]) => k.startsWith(G + '/players/')).map(([k, v]) => ({ id: k.split('/').pop(), ...v }));
const conserved = () => checkChipConservation(game(), players());

test('6-handed 100-hand session conserves chips and settles correctly', async () => {
  const docs = { [G]: { hostUid: 'p0', status: 'lobby', seatCount: 6, smallBlind: 1, bigBlind: 2, currentHandNumber: 0,
    currentTurnSeatIndex: null, currentStreet: null, currentBetToMatch: 0, lastAggressorSeatIndex: null, dealerSeatIndex: null, pot: 0 } };
  ids.forEach((id) => { docs[`${G}/players/${id}`] = { displayName: id, seatIndex: null, stack: 0, totalBuyIn: 0, currentStreetBet: 0,
    handContribution: 0, hasActedThisStreet: false, lastActedBet: null, isFolded: false, isAllIn: false, isActive: true }; });
  seedDocuments(docs);
  for (let i = 0; i < 6; i++) await claimSeat('SIM6', ids[i], i, 200);
  expect(conserved()).toBe(true);
  const stats = { hands: 0, actions: 0, folds: 0, showdowns: 0, sidePotHands: 0, rebuys: 0, rebuyChips: 0, errors: [], violations: 0, splitHands: 0 };
  for (let h = 0; h < 100; h++) {
    for (const p of players()) if (p.stack === 0 && p.seatIndex != null) { await rebuy('SIM6', p.id, 200); stats.rebuys++; stats.rebuyChips += 200; }
    await startHand('SIM6', ids); stats.hands++;
    let guard = 0;
    while (guard++ < 500) {
      const g = game();
      if (!g.currentStreet) break;
      if (g.currentTurnSeatIndex != null) {
        const me = players().find((p) => p.seatIndex === g.currentTurnSeatIndex);
        const toCall = g.currentBetToMatch - me.currentStreetBet; const r = rnd();
        let act, amt = null;
        if (toCall > 0 && r < 0.3) act = 'fold';
        else if (r < 0.82 || !canPlayerRaise(g, me)) act = toCall > 0 ? 'call' : 'check';
        else if (r < 0.95) { act = 'raise'; const min = computeMinRaiseTotal(g.currentBetToMatch, g.lastRaiseSize, g.bigBlind, Number.MAX_SAFE_INTEGER);
          amt = min + Math.floor(rnd() * 3) * g.bigBlind; if (amt >= me.stack + me.currentStreetBet) { act = 'allin'; amt = null; } }
        else act = 'allin';
        try { await submitAction('SIM6', g.hostUid, me.id, act, amt, ids); stats.actions++; if (act === 'fold') stats.folds++; }
        catch (e) { stats.errors.push(`h${h} ${act}: ${e.message}`); await submitAction('SIM6', g.hostUid, me.id, toCall > 0 ? 'call' : 'check', null, ids); }
      } else if (g.currentStreet !== 'river') await advanceStreet('SIM6', ids);
      else {
        const pots = computeSidePots(players()); if (pots.length > 1) stats.sidePotHands++;
        const awards = pots.map((pot) => { const e = pot.eligibleSeatIndices; const split = e.length > 1 && rnd() < 0.08;
          const seats = split ? e.slice(0, 2) : [e[Math.floor(rnd() * e.length)]]; if (split) stats.splitHands++;
          return { winnerIds: seats.map((s) => players().find((p) => p.seatIndex === s).id) }; });
        await awardPot('SIM6', awards, ids); stats.showdowns++;
      }
      if (!conserved()) stats.violations++;
    }
    expect(game().pot).toBe(0);
    if (!conserved()) stats.violations++;
  }
  // Cash out: one player leaves early-ish (frozen balance), then host ends session.
  await leaveGame('SIM6', 'p5');
  await endSession('SIM6');
  const final = players();
  const { net, payments } = calcSettlement(final);
  const totalBuyIn = final.reduce((s, p) => s + p.totalBuyIn, 0), totalStack = final.reduce((s, p) => s + p.stack, 0);
  const netSum = Object.values(net).reduce((a, b) => a + b, 0);
  const after = { ...net }; payments.forEach((x) => { after[x.from] += x.amount; after[x.to] -= x.amount; });
  console.log(JSON.stringify({ stats: { ...stats, errors: stats.errors.length, sampleErrors: stats.errors.slice(0, 5) },
    totalBuyIn, totalStack, netSum, players: final.map((p) => ({ id: p.id, buyIn: p.totalBuyIn, stack: p.stack, net: net[p.id] })), payments,
    residualAfterPayments: after, handNumber: game().currentHandNumber, status: game().status }, null, 1));
  expect(stats.violations).toBe(0);
  expect(totalStack).toBe(totalBuyIn);
  expect(netSum).toBe(0);
  Object.values(after).forEach((v) => expect(v).toBe(0));
  expect(payments.length).toBeLessThanOrEqual(5);
}, 120000);
