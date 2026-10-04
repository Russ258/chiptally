const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');
const { onCall, onRequest, HttpsError } = require('firebase-functions/v2/https');
const { defineSecret, defineBoolean } = require('firebase-functions/params');
const { authorizedWebhook, webhookUserIds } = require('./hostingPolicy.cjs');
const { createHostingService } = require('./hostingService.cjs');
initializeApp();
const apiKey = defineSecret('REVENUECAT_SECRET_API_KEY');
const webhookSecret = defineSecret('REVENUECAT_WEBHOOK_AUTH');
const sandbox = defineBoolean('ALLOW_SANDBOX_HOSTING', { default: false });

// Constructs the verifier using server-only credentials and a production-safe sandbox setting.
function service() {
  return createHostingService({ auth: getAuth(), db: getFirestore(), apiKey: apiKey.value(),
    allowSandbox: sandbox.value(), timestamp: Timestamp.fromMillis });
}

// Refreshes only the authenticated permanent account's hosting access and ignores client purchase assertions.
exports.refreshHostingAccess = onCall({ region: 'us-central1', secrets: [apiKey], timeoutSeconds: 30 }, async request => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  if (request.auth.token.firebase?.sign_in_provider === 'anonymous') throw new HttpsError('failed-precondition', 'Create an account first.');
  try {
    return await service().sync(request.auth.uid);
  } catch (_) {
    throw new HttpsError('unavailable', 'Could not verify hosting access. Please try again.');
  }
});

// Rechecks store truth on authenticated notifications so refunds and transfers revoke access without trusting event order.
exports.revenueCatHostingWebhook = onRequest({ region: 'us-central1', secrets: [apiKey, webhookSecret], timeoutSeconds: 60 }, async (request, response) => {
  if (request.method !== 'POST') return response.status(405).send('Method not allowed');
  if (!authorizedWebhook(request.get('authorization'), webhookSecret.value())) return response.status(401).send('Unauthorized');
  const event = request.body?.event;
  if (!event || typeof event.id !== 'string') return response.status(400).send('Invalid event');
  if (event.type === 'TEST') return response.status(200).send('OK');
  const ids = webhookUserIds(event);
  if (ids.length > 20) return response.status(400).send('Too many accounts');
  try {
    const verifier = service();
    for (const uid of ids) {
      try {
        await verifier.sync(uid);
      } catch (e) {
        if (e.code === 'auth/user-not-found') continue;
        throw e;
      }
    }
    return response.status(200).send('OK');
  } catch (_) {
    return response.status(503).send('Retry verification');
  }
});
