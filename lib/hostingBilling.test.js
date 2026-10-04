jest.mock('expo/virtual/env', () => ({ env: process.env }));
jest.mock('react-native', () => ({ Platform: { OS: 'ios' }, NativeModules: { RNPurchases: {} } }));
jest.mock('../firebase', () => ({ auth: { currentUser: { uid: 'host', isAnonymous: false } } }));
jest.mock('./hostingAccess', () => ({ HOSTING_ENTITLEMENT: 'host_lifetime', HOSTING_PRODUCT: 'chiptally_host_lifetime', refreshHostingAccess: jest.fn().mockResolvedValue({ active: false }) }));
jest.mock('firebase/firestore', () => ({}));
jest.mock('firebase/functions', () => ({}));
jest.mock('react-native-purchases', () => ({ __esModule: true, default: {
  configure: jest.fn(), getAppUserID: jest.fn().mockResolvedValue('host'), logIn: jest.fn(),
  getOfferings: jest.fn(), getCustomerInfo: jest.fn(), purchasePackage: jest.fn(), restorePurchases: jest.fn()
} }));
let billing, sdk, auth;
const pkg = { packageType: 'LIFETIME', product: { identifier: 'chiptally_host_lifetime', priceString: '$5.00' } };
beforeEach(() => {
  jest.resetModules(); process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY = 'public-test-sdk-key';
  billing = require('./hostingBilling'); sdk = require('react-native-purchases').default; auth = require('../firebase').auth;
  sdk.getOfferings.mockResolvedValue({ all: { hosting: { availablePackages: [pkg] } } });
  sdk.getCustomerInfo.mockResolvedValue({ entitlements: { active: {} } });
});
test('checkout uses a lifetime package and account-bound public SDK configuration', async () => {
  const offer = await billing.loadHostingOffer('host');
  sdk.purchasePackage.mockResolvedValue({ customerInfo: { entitlements: { active: { host_lifetime: {} } } } });
  const result = await billing.purchaseHosting('host', offer.pkg);
  expect(sdk.configure).toHaveBeenCalledWith({ apiKey: 'public-test-sdk-key', appUserID: 'host' });
  expect(sdk.purchasePackage).toHaveBeenCalledTimes(1);
  expect(billing.storeHasHosting(result.customerInfo)).toBe(true);
});
test('a monthly or unrelated product cannot open checkout', async () => {
  await expect(billing.purchaseHosting('host', { ...pkg, packageType: 'MONTHLY' })).rejects.toThrow();
  await expect(billing.purchaseHosting('host', { ...pkg, product: { identifier: 'other' } })).rejects.toThrow();
  expect(sdk.purchasePackage).not.toHaveBeenCalled();
});
test('a queued purchase stops if the authenticated account changes', async () => {
  auth.currentUser = { uid: 'other', isAnonymous: false };
  await expect(billing.purchaseHosting('host', pkg)).rejects.toThrow('Sign in');
  expect(sdk.purchasePackage).not.toHaveBeenCalled();
});
test('restore uses store restoration and cancellation never retries checkout', async () => {
  sdk.restorePurchases.mockResolvedValue({ entitlements: { active: { host_lifetime: {} } } });
  expect(billing.storeHasHosting(await billing.restoreHosting('host'))).toBe(true);
  sdk.purchasePackage.mockRejectedValue({ userCancelled: true });
  await expect(billing.purchaseHosting('host', pkg)).rejects.toEqual({ userCancelled: true });
  expect(billing.hostingErrorMessage({ userCancelled: true })).toBe('');
  expect(sdk.purchasePackage).toHaveBeenCalledTimes(1);
  expect(billing.hostingErrorMessage({ code: '20' })).toContain('pending');
});

test('checkout never charges when the backend is unavailable or hosting is already unlocked', async () => {
  const access = require('./hostingAccess');
  access.refreshHostingAccess.mockRejectedValueOnce(new Error('Verification unavailable'));
  await expect(billing.purchaseHosting('host', pkg)).rejects.toThrow('Verification unavailable');
  expect(sdk.purchasePackage).not.toHaveBeenCalled();
  access.refreshHostingAccess.mockResolvedValue({ active: true });
  expect(await billing.purchaseHosting('host', pkg)).toEqual({ alreadyUnlocked: true });
  expect(sdk.purchasePackage).not.toHaveBeenCalled();
});
