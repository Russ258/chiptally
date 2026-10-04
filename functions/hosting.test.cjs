const test = require('node:test');
const assert = require('node:assert/strict');
const { verifiedHostingGrant, authorizedWebhook, webhookUserIds, PRODUCT } = require('./hostingPolicy.cjs');
const { createHostingService } = require('./hostingService.cjs');

// Supplies a store-verified lifetime purchase for server authorization tests.
function purchase(overrides = {}) {
  return { subscriber: { entitlements: { host_lifetime: { product_identifier: PRODUCT, expires_date: null } },
    non_subscriptions: { [PRODUCT]: [{ id: 'verified-transaction', store: 'app_store', is_sandbox: false, ...overrides }] } } };
}
// Builds an isolated verifier with observable writes and a controllable store response.
function fixture({ payload = purchase(), existing, user = { providerData: [{}] }, ok = true } = {}) {
  const writes = [];
  const fetchCalls = [];
  const service = createHostingService({ apiKey: 'server-only-test-key', auth: { getUser: async () => user },
    now: () => 1000, timestamp: value => ({ toMillis: () => value }),
    fetchImpl: async (...args) => { fetchCalls.push(args); return { ok, json: async () => payload }; },
    db: { collection: () => ({ doc: uid => uid }), runTransaction: async task => task({
      get: async () => ({ exists: !!existing, data: () => existing }), set: (ref, value) => writes.push({ ref, value })
    }) }
  });
  return { service, writes, fetchCalls };
}
test('only the configured lifetime product from a verified supported store grants hosting', () => {
  assert.equal(verifiedHostingGrant(purchase()).active, true);
  assert.equal(verifiedHostingGrant(purchase({ store: 'promotional' })).active, false);
  assert.equal(verifiedHostingGrant(purchase({ refunded_at: '2026-01-01' })).active, false);
  const wrong = purchase(); wrong.subscriber.entitlements.host_lifetime.product_identifier = 'other';
  assert.equal(verifiedHostingGrant(wrong).active, false);
  const expired = purchase(); expired.subscriber.entitlements.host_lifetime.expires_date = '2099-01-01';
  assert.equal(verifiedHostingGrant(expired).active, false);
  const removed = purchase(); removed.subscriber.entitlements = {};
  assert.equal(verifiedHostingGrant(removed).active, false);
});
test('sandbox purchases never grant production access by default', () => {
  assert.equal(verifiedHostingGrant(purchase({ is_sandbox: true })).active, false);
  assert.equal(verifiedHostingGrant(purchase({ is_sandbox: true }), { allowSandbox: true }).active, true);
  assert.equal(verifiedHostingGrant(purchase({ is_sandbox: undefined })).active, false);
});
test('invalid service responses fail instead of silently granting or revoking', () => {
  assert.throws(() => verifiedHostingGrant({}), /Invalid/);
});
test('webhook authorization fails closed and recognizes account transfers', () => {
  const secret = 'Bearer '.padEnd(48, 'x');
  assert.equal(authorizedWebhook(secret, secret), true);
  assert.equal(authorizedWebhook(secret.slice(0, -1), secret), false);
  assert.equal(authorizedWebhook(undefined, secret), false);
  assert.equal(authorizedWebhook('short', 'short'), false);
  assert.deepEqual(webhookUserIds({ app_user_id: 'host', aliases: ['host', '$RCAnonymousID:abc', '../bad'], transferred_from: ['old'], transferred_to: ['new'] }), ['host', 'old', 'new']);
});
test('the server checks the authenticated account and writes the verified store result', async () => {
  const f = fixture();
  assert.deepEqual(await f.service.sync('host'), { active: true });
  assert.equal(f.writes[0].ref, 'host'); assert.equal(f.writes[0].value.source, 'revenuecat');
  assert.equal(f.fetchCalls[0][0], 'https://api.revenuecat.com/v1/subscribers/host');
});
test('a store-service outage produces no access write', async () => {
  const f = fixture({ ok: false }); await assert.rejects(() => f.service.sync('host'), /unavailable/);
  assert.equal(f.writes.length, 0);
});
test('anonymous and disabled accounts cannot obtain a grant', async () => {
  for (const user of [{ providerData: [] }, { providerData: [{}], disabled: true }]) {
    const f = fixture({ user }); await assert.rejects(() => f.service.sync('host'), /permanent/);
    assert.equal(f.fetchCalls.length, 0);
  }
});
test('refund removal revokes the grant and old lookups cannot overwrite a newer revocation', async () => {
  const removed = purchase(); removed.subscriber.entitlements = {};
  const refund = fixture({ payload: removed }); await refund.service.sync('host');
  assert.equal(refund.writes[0].value.active, false);
  const stale = fixture({ existing: { active: false, verifiedAt: { toMillis: () => 2000 } } });
  assert.deepEqual(await stale.service.sync('host'), { active: false }); assert.equal(stale.writes.length, 0);
});
