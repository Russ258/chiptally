const { verifiedHostingGrant } = require('./hostingPolicy.cjs');

// Creates a purchase verifier with injectable services so identity, outages and stale responses can be tested.
function createHostingService({ auth, db, apiKey, allowSandbox = false, fetchImpl = fetch, now = Date.now, timestamp }) {
  // Verifies the account and latest store entitlement before writing its private hosting grant.
  async function sync(uid) {
    const user = await auth.getUser(uid);
    if (user.disabled || !user.providerData?.length) throw new Error('A permanent account is required.');
    if (!apiKey) throw new Error('Purchase verification is not configured.');
    const startedAt = now();
    const response = await fetchImpl(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(uid)}`, {
      headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' }, signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) throw new Error('Purchase verification is unavailable.');
    const grant = verifiedHostingGrant(await response.json(), { allowSandbox });
    const ref = db.collection('hostingAccess').doc(uid);
    return db.runTransaction(async tx => {
      const previous = await tx.get(ref);
      // A slower, older lookup cannot replace a more recent refund or purchase verification.
      if (previous.exists && previous.data().verifiedAt?.toMillis() > startedAt) return { active: previous.data().active === true };
      tx.set(ref, { ...grant, source: 'revenuecat', verifiedAt: timestamp(startedAt) });
      return { active: grant.active };
    });
  }
  return { sync };
}
module.exports = { createHostingService };
