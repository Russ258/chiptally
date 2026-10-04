import { doc, getDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { auth, db, functions } from '../firebase';

export const HOSTING_ENTITLEMENT = 'host_lifetime';
export const HOSTING_PRODUCT = 'chiptally_host_lifetime';
export const HOSTING_ACCESS_MAX_AGE_MS = 10 * 60 * 1000;

// Accepts only a recent server-verified hosting grant for the current signed-in account.
export function hasFreshHostingAccess(access, now = Date.now()) {
  const verified = access?.verifiedAt?.toMillis?.();
  return access?.active === true && access?.source === 'revenuecat'
    && Number.isFinite(verified) && verified <= now && now - verified < HOSTING_ACCESS_MAX_AGE_MS;
}

// Asks the trusted backend to verify this account's store purchase without accepting a client-supplied unlock.
export async function refreshHostingAccess() {
  if (!auth.currentUser || auth.currentUser.isAnonymous) throw new Error('Create an account or sign in before unlocking hosting.');
  const uid = auth.currentUser.uid;
  const result = await httpsCallable(functions, 'refreshHostingAccess')();
  if (auth.currentUser?.uid !== uid) throw new Error('Your account changed. Check hosting access again.');
  return result.data;
}

// Prevents game creation without a current hosting grant while leaving joining independent of purchases.
export async function requireHostingAccess(uid) {
  if (auth.currentUser?.uid !== uid || auth.currentUser.isAnonymous) throw new Error('Sign in to your hosting account first.');
  const snapshot = await getDoc(doc(db, 'hostingAccess', uid));
  if (!snapshot.exists() || !hasFreshHostingAccess(snapshot.data())) {
    throw new Error('Unlock hosting or restore your purchase before creating a game.');
  }
}
