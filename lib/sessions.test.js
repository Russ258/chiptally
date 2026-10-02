import { fetchMySessions, rememberSession, sessionRoute, sortSessions } from './sessions';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getDoc, getDocs, setDoc } from 'firebase/firestore';

jest.mock('../firebase', () => ({ db: {} }));
jest.mock('@react-native-async-storage/async-storage', () => ({ __esModule: true, default: { getItem: jest.fn(), setItem: jest.fn() } }));
jest.mock('firebase/firestore', () => ({
  // Resolves references to predictable paths for identity-bound data assertions.
  doc: (_db,...parts) => ({ path:parts.join('/') }),
  // Resolves a collection path without requiring a live Firebase connection.
  collection: (_db,...parts) => ({ path:parts.join('/') }),
  getDoc: jest.fn(), getDocs: jest.fn(), setDoc: jest.fn(),
  // Provides a marker for server-generated visit timestamps.
  serverTimestamp: () => 'server-time',
}));

// Creates a snapshot that behaves like a present or missing Firestore document.
function snapshot(data,id='ABCD') { return { id, exists: () => data!==undefined, data: () => data }; }
// Creates a timestamp used to exercise session ordering independently of the device clock.
function timestamp(value) { return { toMillis: () => value }; }

beforeEach(() => { jest.clearAllMocks(); AsyncStorage.getItem.mockResolvedValue('[]'); AsyncStorage.setItem.mockResolvedValue(); setDoc.mockResolvedValue(); });

test('return routes distinguish lobby, active table, and completed settlement', () => {
  expect(sessionRoute({status:'lobby'})).toBe('Lobby');
  expect(sessionRoute({status:'active',isSeated:false})).toBe('GameTable');
  expect(sessionRoute({status:'complete'})).toBe('Settlement');
});

test('revisiting a completed session does not move its date ahead of a newer night', () => {
  const sessions=[{gameCode:'OLDN',status:'complete',endedAt:timestamp(10),visitedAt:timestamp(100)},
    {gameCode:'NEWN',status:'complete',endedAt:timestamp(20)}];
  expect(sortSessions(sessions).map((s) => s.gameCode)).toEqual(['NEWN','OLDN']);
  expect(sessions[0].gameCode).toBe('OLDN');
});

test('remembered codes are deduplicated and stored under the current identity', async () => {
  AsyncStorage.getItem.mockResolvedValue('["ABCD","WXYZ"]');
  await rememberSession('alice','ABCD');
  expect(AsyncStorage.setItem).toHaveBeenCalledWith('chiptally:sessions:alice','["ABCD","WXYZ"]');
  expect(setDoc).toHaveBeenCalledWith({path:'users/alice/sessionLinks/ABCD'},{gameCode:'ABCD',visitedAt:'server-time'});
});

test('legacy results appear without a session link and use frozen player balances', async () => {
  getDocs.mockImplementation(async (ref) => ({docs:ref.path.endsWith('sessionResults')?[snapshot({net:999,endedAt:timestamp(20)})]:[]}));
  getDoc.mockImplementation(async (ref) => snapshot(ref.path.endsWith('/players/alice')?{stack:125,totalBuyIn:100,seatIndex:null}:{status:'complete',smallBlind:1,bigBlind:2,currentHandNumber:3}));
  const sessions=await fetchMySessions('alice');
  expect(sessions).toHaveLength(1);
  expect(sessions[0]).toMatchObject({gameCode:'ABCD',net:25,finalStack:125,isSeated:false,status:'complete'});
  expect(getDocs).toHaveBeenCalledWith({path:'users/alice/sessionResults'});
  expect(AsyncStorage.getItem).toHaveBeenCalledWith('chiptally:sessions:alice');
});

test('a local code never offers a return route unless the identity still has membership', async () => {
  AsyncStorage.getItem.mockResolvedValue('["ABCD","not-a-code"]');
  getDocs.mockResolvedValue({docs:[]});
  getDoc.mockImplementation(async (ref) => snapshot(ref.path.includes('/players/')?undefined:{status:'active'}));
  expect(await fetchMySessions('bob')).toEqual([]);
  expect(getDoc).toHaveBeenCalledTimes(2);
});
