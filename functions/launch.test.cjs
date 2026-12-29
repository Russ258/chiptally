const test=require('node:test');
const assert=require('node:assert/strict');
const {finalBalances,suggestedPayments,paymentKey,invitationKey,recentAuthentication}=require('./launchPolicy.cjs');
const closed={status:'complete',pot:0,currentStreet:null,currentTurnSeatIndex:null};
test('finalization rejects open hands, unsafe balances and lost chips',()=>{
  const rows=[{id:'a',stack:120,totalBuyIn:100},{id:'b',stack:80,totalBuyIn:100}];
  assert.equal(finalBalances(closed,rows)[0].net,20);
  assert.throws(()=>finalBalances({...closed,currentStreet:'river'},rows));
  assert.throws(()=>finalBalances(closed,[...rows,{id:'c',stack:1,totalBuyIn:0}]));
  assert.throws(()=>finalBalances(closed,[{id:'a',stack:.5,totalBuyIn:.5}]));
});
test('equal-net settlements are stable after snapshot reorder and conserve every chip',()=>{
  const rows=[{id:'z',net:-10},{id:'a',net:-10},{id:'y',net:10},{id:'b',net:10}];
  const expected=[{from:'a',to:'b',amount:10},{from:'z',to:'y',amount:10}];
  assert.deepEqual(suggestedPayments(rows),expected);
  assert.deepEqual(suggestedPayments([...rows].reverse()),expected);
  assert.equal(paymentKey(expected[0]),'a~b');
});
test('invitation keys separate recipients and targets while making retries idempotent',()=>{
  const id=invitationKey('game','ABCD','host','friend');
  assert.equal(id,invitationKey('game','ABCD','host','friend'));
  assert.notEqual(id,invitationKey('game','ABCD','host','another'));
  assert.notEqual(id,invitationKey('group','ABCD','host','friend'));
});
test('deletion requires a recent real sign-in and rejects expired or future timestamps',()=>{
  assert.ok(recentAuthentication({token:{auth_time:1000}},1100000));
  assert.equal(recentAuthentication({token:{auth_time:1000}},1300000),false);
  assert.equal(recentAuthentication({token:{auth_time:1200}},1100000),false);
  assert.equal(recentAuthentication({token:{auth_time:'1000'}},1100000),false);
});

test('the host checklist validates rounded cash pairs and rejects stale chip-only clients', async () => {
  const { createLaunchService } = require('./launchService.cjs');
  const docs = [-2, 1, 1].map((net, index) => ({
    id: String(index), data: () => ({ totalBuyIn: 2, stack: 2 + net }),
  }));
  const game = {
    get: async () => ({ data: () => ({ ...closed, hostUid: 'host', cashRate: { cents: 500, chips: 1000, symbol: '$' } }) }),
    collection: () => ({ get: async () => ({ docs }), doc: key => key }),
  };
  const writes = [];
  const db = {
    doc: path => path.startsWith('games/') ? game : { get: async () => ({ exists: false }) },
    runTransaction: fn => fn({ get: async () => ({ data: () => null }), set: (key, data) => writes.push({ key, data }) }),
  };
  const { markPayment } = createLaunchService({ db });
  const mark = changes => markPayment({ auth: { uid: 'host' }, data: {
    gameCode: 'TEST', from: '0', to: '1', paid: true, expectedPaid: false, ...changes,
  } });
  await assert.rejects(mark({}));
  await assert.rejects(mark({ cents: 2 }));
  await assert.rejects(mark({ cents: 1, to: '2' }));
  await mark({ cents: 1 });
  assert.equal(writes.length, 1);
  assert.equal(writes[0].key, 'cash:0~1');
  assert.equal(writes[0].data.amount, 1);
  assert.equal(writes[0].data.unit, 'cents');
});
