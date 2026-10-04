const { timingSafeEqual } = require('node:crypto');
const ENTITLEMENT = 'host_lifetime';
const PRODUCT = 'chiptally_host_lifetime';

// Grants hosting only for the configured lifetime entitlement backed by a verified Apple or Google purchase.
function verifiedHostingGrant(payload, { allowSandbox = false } = {}) {
  if (!payload?.subscriber || typeof payload.subscriber !== 'object') throw new Error('Invalid purchase-service response.');
  const subscriber = payload.subscriber;
  const entitlement = subscriber.entitlements?.[ENTITLEMENT];
  if (!entitlement || entitlement.product_identifier !== PRODUCT || entitlement.expires_date !== null) return { active: false };
  const purchases = subscriber.non_subscriptions?.[PRODUCT];
  if (!Array.isArray(purchases)) return { active: false };
  const purchase = purchases.find(item => ['app_store', 'play_store'].includes(item.store)
    && (item.is_sandbox === false || (allowSandbox && item.is_sandbox === true))
    && !item.refunded_at && typeof item.id === 'string' && item.id.length > 0);
  return purchase ? { active: true, productId: PRODUCT, store: purchase.store, sandbox: purchase.is_sandbox } : { active: false };
}

// Compares the configured webhook authorization value without leaking partial secret matches.
function authorizedWebhook(actual, expected) {
  if (typeof actual !== 'string' || typeof expected !== 'string' || expected.length < 32) return false;
  const received = Buffer.from(actual), configured = Buffer.from(expected);
  return received.length === configured.length && timingSafeEqual(received, configured);
}

// Collects affected custom account IDs for purchase, refund, alias and transfer notifications.
function webhookUserIds(event) {
  const ids = [event?.app_user_id, event?.original_app_user_id, ...(Array.isArray(event?.aliases) ? event.aliases : []),
    ...(Array.isArray(event?.transferred_from) ? event.transferred_from : []), ...(Array.isArray(event?.transferred_to) ? event.transferred_to : [])];
  return [...new Set(ids.filter(id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id)))];
}
module.exports = { ENTITLEMENT, PRODUCT, verifiedHostingGrant, authorizedWebhook, webhookUserIds };
