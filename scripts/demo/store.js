// Single-tab adapter for the subset of the Firestore API used by the sample hands.
// Each iframe owns its own documents. No app credentials or network calls.
const params = new URLSearchParams(location.search);
export const modern = params.get('version') === 'after';
export const scene = params.get('scene') || 'portrait';
export const gameCode = 'DEMO';
const uid = 'alex';
export const auth = { currentUser: { uid, displayName: 'Alex', isAnonymous: true } };
// Keep the browser preview silent until the user opts into chip sounds.
export const ImpactFeedbackStyle = {},
  NotificationFeedbackType = {};
export const impactAsync = async () => {},
  notificationAsync = impactAsync,
  selectionAsync = impactAsync;

export const useAuth = () => ({ user: auth.currentUser });
export const useMySessions = () => ({ sessions: [], loading: false });
export const useSessionLink = () => {};
export const rememberSession = async () => {};
export const recordSessionResult = async () => {};
export const listMyFriendships = async () => [];
export const saveProfile = async () => {};
export const sessionRoute = () => 'Home';
export const sendFriendRequest = async () => {
  throw new Error('Friends are offline in the demo.');
};

const documents = new Map();
const listeners = new Set();
const timestamp = (ms) => ({ toMillis: () => ms, toDate: () => new Date(ms), seconds: Math.floor(ms / 1000) });
export const serverTimestamp = () => timestamp(Date.now());
export const increment = (delta) => ({ delta });
export const db = { path: '' };
let counter = 0;
function reference(parent, parts, list) {
  const path = [parent.path, ...parts].filter(Boolean).join('/');
  return { path, id: path.split('/').pop(), list };
}
export const doc = (parent, ...parts) => reference(parent, parts.length ? parts : ['event' + ++counter], false);
export const collection = (parent, ...parts) => reference(parent, parts, true);
// The sample host sees all requests and history, in insertion order.
export const query = (ref) => ref;
export const where = () => null;
export const orderBy = () => null;

function snapshot(ref) {
  const value = documents.get(ref.path);
  const result = {
    id: ref.id,
    ref,
    data: () => value,
    exists: () => value !== undefined,
    metadata: { fromCache: false, hasPendingWrites: false },
  };
  if (ref.list) {
    const prefix = ref.path + '/';
    result.docs = [...documents.keys()]
      .filter((key) => key.startsWith(prefix) && !key.slice(prefix.length).includes('/'))
      .map((key) => snapshot(doc(db, key)));
    result.forEach = (fn) => result.docs.forEach(fn);
  }
  return result;
}
export const getDoc = async (ref) => snapshot(ref);
export const getDocsFromServer = getDoc;

export function onSnapshot(ref, ...args) {
  const next = args.find((arg) => typeof arg === 'function');
  const listen = (paths) => {
    if (!paths || paths.some((key) => key === ref.path || (ref.list && key.startsWith(ref.path + '/'))))
      next(snapshot(ref));
  };
  listeners.add(listen);
  listen();
  return () => listeners.delete(listen);
}

// Stage writes until the real table transaction succeeds. Failed actions leave the sample untouched.
export async function runTransaction(_db, action) {
  const pending = new Map();
  function set(ref, fields, options) {
    const last = pending.get(ref.path) || documents.get(ref.path) || {};
    const out = options?.merge ? { ...last } : {};
    for (const [key, value] of Object.entries(fields)) {
      out[key] = value?.delta != null ? (last[key] || 0) + value.delta : value;
    }
    pending.set(ref.path, out);
  }
  const result = await action({
    get: getDoc,
    set,
    update: (ref, fields) => set(ref, fields, { merge: true }),
    delete: (ref) => pending.set(ref.path, undefined),
  });
  pending.forEach((value, key) => (value === undefined ? documents.delete(key) : documents.set(key, value)));
  const paths = [...pending.keys()];
  for (const notify of [...listeners]) notify(paths);
  return result;
}

export async function callLaunchService(name, payment) {
  if (name === 'markSettlementPayment') {
    const key = (payment.cents != null ? 'cash:' : '') + payment.from + '~' + payment.to;
    await runTransaction(db, (tx) =>
      tx.set(doc(db, 'games', payment.gameCode, 'payments', key), { paid: payment.paid }),
    );
  }
}

function seed(hand) {
  const done = ['settle', 'imbalance'].includes(hand);
  const street = { play: 'preflop', free: 'flop', showdown: 'river' }[hand] || null;
  const path = 'games/' + gameCode;
  const names = ['Alex', 'Sam', 'Jordan', 'Riley', 'Morgan', 'Kai'];
  const keys = names.map((name, i) => (i ? 'guest_' + name : uid));
  const now = serverTimestamp();
  const stacks = done
    ? [860, 1140, 940, 1060, 1000, 1000]
    : hand === 'rebuy'
      ? [0, 1860, 920, 780, 1150, 1290]
      : [1130, 960, 1250, 840, 750, 1070];
  if (hand === 'imbalance') stacks[5] -= 5;
  const bets = hand === 'play' ? [0, 0, 0, 0, 5, 10] : names.map(() => 0);
  const contributions =
    hand === 'showdown' ? names.map(() => 35) : hand === 'free' ? names.map(() => 30) : bets;
  const positions =
    hand === 'free'
      ? { dealerSeatIndex: 5, sbSeatIndex: 0, bbSeatIndex: 1 }
      : { dealerSeatIndex: 3, sbSeatIndex: 4, bbSeatIndex: 5 };
  documents.set(path, {
    hostUid: uid,
    status: done ? 'complete' : 'active',
    seatCount: names.length,
    smallBlind: 5,
    bigBlind: 10,
    defaultBuyIn: 1000,
    straddleEnabled: true,
    straddleAmount: 20,
    chipDenominations: [5, 10, 25, 50, 100],
    onBreak: hand === 'break',
    stateVersion: 1,
    rosterVersion: 1,
    currentHandNumber: done ? 42 : 17,
    ...positions,
    utgSeatIndex: 0,
    currentTurnSeatIndex: ['play', 'free'].includes(hand) ? 0 : null,
    currentStreet: street,
    currentBetToMatch: hand === 'play' ? 10 : 0,
    lastRaiseSize: 0,
    lastAggressorSeatIndex: hand === 'play' ? 5 : null,
    handPlayerIds: keys,
    pot: contributions.reduce((a, b) => a + b, 0),
    undoSnapshot: null,
    updatedAt: now,
    createdAt: timestamp(Date.now() - 5400000),
    ...(done ? { endedAt: now, resultsRecorded: hand === 'settle' } : {}),
    ...(modern ? { cashRate: { cents: 2000, chips: 1000, symbol: '$' } } : {}),
  });
  keys.forEach((id, i) => {
    documents.set(path + '/players/' + id, {
      displayName: names[i],
      seatIndex: i,
      stack: stacks[i] - contributions[i],
      totalBuyIn: 1000,
      currentStreetBet: bets[i],
      handContribution: contributions[i],
      hasActedThisStreet: hand === 'showdown',
      isAllIn: false,
      isFolded: false,
      lastActedBet: null,
      isActive: stacks[i] > 0,
      joinedAt: now,
    });
    documents.set(path + '/seats/' + i, { uid: id });
  });
  if (hand === 'settle')
    documents.set(path + '/payments/' + (modern ? 'cash:' : '') + 'guest_Jordan~guest_Riley', { paid: true });
  if (street)
    documents.set(path + '/actions/start', {
      type: 'hand_start',
      handNumber: 17,
      createdAt: now,
      seq: 0,
      ...positions,
      sbPost: 5,
      bbPost: 10,
    });
}
seed(scene === 'portrait' ? 'play' : scene);
