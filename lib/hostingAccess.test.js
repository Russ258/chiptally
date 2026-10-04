import { hasFreshHostingAccess, requireHostingAccess, refreshHostingAccess } from './hostingAccess';
import { auth } from '../firebase';
import { getDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';

jest.mock('../firebase', () => ({ auth: { currentUser: { uid: 'host', isAnonymous: false } }, db: {}, functions: {} }));
jest.mock('firebase/firestore', () => ({
  // Builds a predictable access-document reference for purchase authorization tests.
  doc: (_db, ...parts) => parts.join('/'), getDoc: jest.fn()
}));
jest.mock('firebase/functions', () => ({ httpsCallable: jest.fn() }));
// Creates a grant with a controllable verification time.
function grant(time = 1000) { return { active: true, source: 'revenuecat', verifiedAt: { toMillis: () => time } }; }
beforeEach(() => { jest.clearAllMocks(); auth.currentUser = { uid: 'host', isAnonymous: false }; });
test('a hosting grant must be recent, trusted and active', () => {
  expect(hasFreshHostingAccess(grant(), 2000)).toBe(true);
  expect(hasFreshHostingAccess(grant(), 601000)).toBe(false);
  expect(hasFreshHostingAccess(grant(3000), 2000)).toBe(false);
  expect(hasFreshHostingAccess({ ...grant(), active: false }, 2000)).toBe(false);
  expect(hasFreshHostingAccess({ ...grant(), source: 'client' }, 2000)).toBe(false);
  expect(hasFreshHostingAccess({ active: true }, 2000)).toBe(false);
});
test('anonymous players cannot create games or trigger purchase verification', async () => {
  auth.currentUser.isAnonymous = true;
  await expect(requireHostingAccess('host')).rejects.toThrow('Sign in');
  await expect(refreshHostingAccess()).rejects.toThrow('Create an account');
  expect(getDoc).not.toHaveBeenCalled(); expect(httpsCallable).not.toHaveBeenCalled();
});
test('unpaid permanent accounts cannot create games', async () => {
  getDoc.mockResolvedValue({ exists: () => false });
  await expect(requireHostingAccess('host')).rejects.toThrow('Unlock hosting');
});
test('a paid account uses only its own trusted grant', async () => {
  getDoc.mockResolvedValue({ exists: () => true, data: () => grant(Date.now() - 1000) });
  await expect(requireHostingAccess('host')).resolves.toBeUndefined();
  expect(getDoc).toHaveBeenCalledWith('hostingAccess/host');
  await expect(requireHostingAccess('other')).rejects.toThrow('Sign in');
});
test('verification accepts no client-supplied UID or purchased flag', async () => {
  const call = jest.fn().mockResolvedValue({ data: { active: true } }); httpsCallable.mockReturnValue(call);
  expect(await refreshHostingAccess()).toEqual({ active: true });
  expect(call).toHaveBeenCalledWith();
});
test('an account change during verification cannot unlock the next account', async () => {
  httpsCallable.mockReturnValue(async () => { auth.currentUser = { uid: 'other' }; return { data: { active: true } }; });
  await expect(refreshHostingAccess()).rejects.toThrow('account changed');
});
