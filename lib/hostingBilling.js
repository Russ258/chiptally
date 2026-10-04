import { Platform, NativeModules } from 'react-native';
import { auth } from '../firebase';
import { HOSTING_ENTITLEMENT, HOSTING_PRODUCT, refreshHostingAccess } from './hostingAccess';

const apiKey = Platform.OS === 'ios' ? process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY
  : Platform.OS === 'android' ? process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY : '';
export const canUseStorePurchases = !!apiKey && !!NativeModules.RNPurchases && Platform.OS !== 'web';
let queue = Promise.resolve();
let configured = false;

// Serializes store calls so a purchase or restore cannot accidentally run under a different account.
function withAccount(uid, task) {
  const next = queue.catch(() => {}).then(async () => {
    if (!canUseStorePurchases) throw new Error('Purchases are not available in this build yet. You can still join games for free.');
    if (auth.currentUser?.uid !== uid || auth.currentUser.isAnonymous) throw new Error('Sign in to your hosting account first.');
    const Purchases = require('react-native-purchases').default;
    if (!configured) {
      Purchases.configure({ apiKey, appUserID: uid });
      configured = true;
    } else if (await Purchases.getAppUserID() !== uid) {
      await Purchases.logIn(uid);
    }
    if (auth.currentUser?.uid !== uid || auth.currentUser.isAnonymous) throw new Error('Your account changed. Try again.');
    const result = await task(Purchases);
    if (auth.currentUser?.uid !== uid) throw new Error('Your account changed. Restore your purchase from the account you used to buy it.');
    return result;
  });
  queue = next;
  return next;
}

// Checks the store's hosting entitlement for feedback while the backend remains responsible for granting access.
export function storeHasHosting(info) {
  return !!info?.entitlements?.active?.[HOSTING_ENTITLEMENT];
}

// Loads the configured one-time hosting package and its localized store price.
export function loadHostingOffer(uid) {
  return withAccount(uid, async Purchases => {
    const [offerings, customerInfo] = await Promise.all([Purchases.getOfferings(), Purchases.getCustomerInfo()]);
    const offer = offerings.all.hosting;
    const pkg = offer?.availablePackages.find(item => item.packageType === 'LIFETIME'
      && item.product.identifier === HOSTING_PRODUCT);
    if (!pkg && !storeHasHosting(customerInfo)) throw new Error('Hosting purchases are temporarily unavailable. Please try again later.');
    return { pkg, customerInfo };
  });
}

// Opens the native store checkout for the lifetime hosting product without charging per game.
export function purchaseHosting(uid, pkg) {
  if (!pkg || pkg.product.identifier !== HOSTING_PRODUCT || pkg.packageType !== 'LIFETIME') {
    return Promise.reject(new Error('The hosting purchase could not load. Please try again.'));
  }
  return withAccount(uid, async Purchases => {
    // Verify that access can be delivered before opening checkout, and avoid charging an existing host.
    const verified = await refreshHostingAccess();
    if (verified.active) return { alreadyUnlocked: true };
    if (auth.currentUser?.uid !== uid || auth.currentUser.isAnonymous) throw new Error('Your account changed. Try again.');
    return Purchases.purchasePackage(pkg);
  });
}

// Restores a previous store purchase to the original ChipTally hosting account.
export function restoreHosting(uid) {
  return withAccount(uid, Purchases => Purchases.restorePurchases());
}

// Converts store and backend failures into clear messages, treating cancellation as an ordinary exit.
export function hostingErrorMessage(error) {
  if (error?.userCancelled) return '';
  switch (String(error?.code)) {
    case '20': return 'Payment is pending approval. Once approved, check hosting access again.';
    case '6': return 'Hosting was already purchased. Restore your purchase to recover access.';
    case '7': return 'This purchase belongs to another ChipTally account. Sign in to the account you used to buy it.';
    case 'functions/not-found':
    case 'functions/failed-precondition': return 'Hosting purchases are not available yet. Joining games is still free.';
    case 'functions/unavailable':
    case 'functions/internal': return 'Could not verify hosting access. Check your connection and try again; no new purchase is needed.';
    default: return error?.message || 'Could not complete this request. Please try again.';
  }
}
