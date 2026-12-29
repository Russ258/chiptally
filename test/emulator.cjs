const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const babel = require('@babel/core');
const { initializeApp, deleteApp } = require('firebase/app');
const authApi = require('firebase/auth');
const firestore = require('firebase/firestore');
const storageApi = require('firebase/storage');
const projectId = 'demo-chiptally';
const apps = [];
let passed = 0;

// Creates a real Firebase SDK client connected exclusively to the local demo emulators.
async function client(name) {
  const app = initializeApp({ projectId, apiKey: 'demo-key', storageBucket: `${projectId}.appspot.com` }, name);
  apps.push(app);
  const auth = authApi.getAuth(app);
  authApi.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  const db = firestore.getFirestore(app);
  firestore.connectFirestoreEmulator(db, '127.0.0.1', 8080);
  const storage = storageApi.getStorage(app);
  storageApi.connectStorageEmulator(storage, '127.0.0.1', 9199);
  await authApi.signInAnonymously(auth);
  return { app, auth, db, storage, uid: auth.currentUser.uid };
}

// Loads the actual app logic with its Firebase configuration replaced by a local emulator client.
function modules(context) {
  const cache = {};
  // Transpiles and resolves a framework-free app module without importing the production configuration.
  function load(name) {
    if (cache[name]) return cache[name];
    const module = { exports: {} };
    cache[name] = module.exports;
    const filename = path.resolve(__dirname, '..', 'lib', `${name}.js`);
    const code = babel.transformSync(fs.readFileSync(filename, 'utf8'), { filename, babelrc: false, configFile: false,
      presets: [[require.resolve('@babel/preset-env'), { targets: { node: 'current' } }]] }).code;
    // Resolves local helpers and the SDK while keeping production credentials out of the test process.
    function resolve(dependency) {
      if (dependency === '../firebase') return context;
      if (dependency === '@react-native-async-storage/async-storage') return { getItem: async () => null, setItem: async () => undefined, multiRemove: async () => undefined };
      if (dependency.startsWith('./')) return load(dependency.slice(2));
      return require(dependency);
    }
    vm.runInThisContext(`(function(require, module, exports) {\n${code}\n})`, { filename })(resolve, module, module.exports);
    return module.exports;
  }
  return load;
}

// Counts one successful real-SDK verification and prints a readable test label.
async function check(name, task) {
  await task();
  passed++;
  console.log(`PASS ${name}`);
}

// Requires a rules-denied operation to fail with the SDK's permission-denied error.
async function denied(task) {
  await assert.rejects(task, (error) => String(error.code).includes('permission-denied'));
}

// Seeds a completed two-player game and its saved result as the emulator's administrator, bypassing the rules.
async function seedFinishedGame(code, hostUid, uid) {
  const value = (v) => v === null ? { nullValue: null } : typeof v === 'number' ? { integerValue: String(v) } : { stringValue: v };
  const write = async (path, data) => {
    const response = await fetch(`http://127.0.0.1:8080/v1/projects/${projectId}/databases/(default)/documents/${path}`, {
      method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, value(v)])) }),
    });
    assert.ok(response.ok, await response.text());
  };
  await write(`games/${code}`, { hostUid, status: 'complete', pot: 0, currentStreet: null, currentTurnSeatIndex: null });
  await write(`games/${code}/players/${uid}`, { displayName: 'Member', stack: 100, totalBuyIn: 100 });
  await write(`users/${uid}/sessionLinks/${code}`, { gameCode: code });
  await write(`users/${uid}/sessionResults/${code}`, { gameCode: code, net: 0, totalBuyIn: 100, finalStack: 100 });
}

// Runs permissions and gameplay checks against disposable local demo data.
async function main() {
  const host = await client('host');
  const member = await client('member');
  const stranger = await client('stranger');
  const hostLoad = modules(host), memberLoad = modules(member);
  const hostTx = hostLoad('firestoreTransactions');
  const settings = { status:'lobby',seatCount:3,smallBlind:1,bigBlind:2,defaultBuyIn:100,straddleEnabled:false,straddleAmount:0,
    chipDenominations:[1,2,5,10],currentHandNumber:0,dealerSeatIndex:null,sbSeatIndex:null,bbSeatIndex:null,utgSeatIndex:null,
    currentTurnSeatIndex:null,currentStreet:null,currentBetToMatch:0,lastAggressorSeatIndex:null,pot:0 };
  let code;
  await check('hosting is free for anonymous and permanent accounts without purchase access', async () => {
    const freeSettings = { ...settings, hostUid: stranger.uid };
    await firestore.setDoc(firestore.doc(firestore.collection(stranger.db,'games')),freeSettings);
    await authApi.linkWithCredential(stranger.auth.currentUser, authApi.EmailAuthProvider.credential(`host-${stranger.uid}@example.test`, 'local-emulator-only-password'));
    await firestore.setDoc(firestore.doc(firestore.collection(stranger.db,'games')),freeSettings);
    await denied(() => firestore.setDoc(firestore.doc(stranger.db,'games','FAKE'),{...settings,hostUid:host.uid}));
    await denied(() => firestore.setDoc(firestore.doc(host.db,'hostingAccess',host.uid),{active:true,source:'revenuecat',verifiedAt:firestore.serverTimestamp()}));
    await denied(() => firestore.getDoc(firestore.doc(stranger.db,'hostingAccess',host.uid)));
  });
  await check('cash rates are optional, validated at creation and immutable during play', async () => {
    const ref = firestore.doc(firestore.collection(host.db, 'games'));
    const create = cashRate => firestore.setDoc(ref, { ...settings, hostUid: host.uid, cashRate });
    await denied(() => create({ cents: 0, chips: 100, symbol: '$' }));
    await denied(() => create({ cents: 1.5, chips: 100, symbol: '$' }));
    await denied(() => create({ cents: 2000, chips: 100, symbol: 'invalid' }));
    await denied(() => create({ cents: 2000, symbol: '$' }));
    await denied(() => create({ cents: 2000, chips: 0, symbol: '$' }));
    await create({ cents: 2000, chips: 100, symbol: '$' });
    await denied(() => firestore.updateDoc(ref, { 'cashRate.cents': 3000 }));
    await denied(() => firestore.updateDoc(ref, { 'cashRate.chips': 50 }));
    await denied(() => firestore.updateDoc(ref, { cashRate: firestore.deleteField() }));
    await firestore.updateDoc(ref, { stateVersion: 1 });
  });
  await check('atomic game creation and initial host membership', async () => {
    code = await hostLoad('gameCode').createGameWithCode(host.uid,settings,hostLoad('players').buildPlayerDoc('Host'));
    assert.equal((await firestore.getDoc(firestore.doc(host.db,'games',code))).data().hostUid,host.uid);
  });
  await check('join-by-code works before table read permission', async () => {
    await memberLoad('gameCode').joinGameByCode(code,member.uid,'Member',null);
    assert.equal((await firestore.getDocs(firestore.collection(member.db,'games',code,'players'))).size,2);
  });
  await check('session references persist and remain private to their owner', async () => {
    await hostLoad('sessions').rememberSession(host.uid,code);
    const sessions=await hostLoad('sessions').fetchMySessions(host.uid);
    assert.equal(sessions.length,1);
    assert.equal(sessions[0].gameCode,code);
    assert.equal(hostLoad('sessions').sessionRoute(sessions[0]),'Lobby');
    await denied(() => firestore.getDocs(firestore.collection(stranger.db,'users',host.uid,'sessionLinks')));
    await denied(() => firestore.setDoc(firestore.doc(stranger.db,'users',stranger.uid,'sessionLinks',code),{gameCode:code,visitedAt:firestore.serverTimestamp()}));
  });
  await check('strangers cannot list games, players, actions, or seats', async () => {
    await denied(() => firestore.getDocs(firestore.collection(stranger.db,'games')));
    for (const collection of ['players','actions','seats']) await denied(() => firestore.getDocs(firestore.collection(stranger.db,'games',code,collection)));
  });
  await check('host and non-host seat claims both pass rules', async () => {
    await hostTx.claimSeat(code,host.uid,0,100);
    await memberLoad('firestoreTransactions').claimSeat(code,member.uid,1,100);
  });
  await check('guest creation and lobby swaps keep seat locks consistent', async () => {
    const guest = await hostTx.addGuestPlayer(code,2,'Guest',100);
    await hostTx.swapSeats(code,member.uid,1,2,guest);
    await hostTx.swapSeats(code,guest,1,2,member.uid);
  });
  await check('repeated deal is rejected and all three players remain included', async () => {
    await hostTx.startHand(code,[host.uid,member.uid]);
    await assert.rejects(() => hostTx.startHand(code,[host.uid,member.uid]),/hand is in progress/);
    const game = (await firestore.getDoc(firestore.doc(host.db,'games',code))).data();
    assert.equal(game.handPlayerIds.length,3);
    assert.equal(game.pot,3);
  });
  await check('non-host action can update other players and append history', async () => {
    // Three-handed: host acts first, followed by the small-blind member, then the big-blind guest.
    await hostTx.submitAction(code,host.uid,host.uid,'call',null,[host.uid,member.uid]);
    const players=(await firestore.getDocs(firestore.collection(host.db,'games',code,'players'))).docs;
    const guest=players.find((p) => p.id.startsWith('guest_')).id;
    await memberLoad('firestoreTransactions').submitAction(code,member.uid,member.uid,'raise',6,[host.uid,member.uid,guest]);
    await hostTx.submitAction(code,host.uid,guest,'fold',null,[host.uid,member.uid,guest]);
    await hostTx.submitAction(code,host.uid,host.uid,'fold',null,[host.uid,member.uid,guest]);
    assert.equal((await firestore.getDoc(firestore.doc(member.db,'games',code))).data().pot,0);
  });
  await check('request duplication, approval, and later request reuse pass rules', async () => {
    await memberLoad('firestoreTransactions').requestRebuy(code,member.uid,'Member',10);
    await memberLoad('firestoreTransactions').requestRebuy(code,member.uid,'Member',10);
    await hostTx.approveRebuy(code,member.uid);
    await hostTx.approveRebuy(code,member.uid);
    await hostTx.denyRebuy(code,member.uid);
    assert.equal((await firestore.getDoc(firestore.doc(host.db,'games',code,'rebuyRequests',member.uid))).data().status,'approved');
    await memberLoad('firestoreTransactions').requestRebuy(code,member.uid,'Member',5);
    await hostTx.denyRebuy(code,member.uid);
  });
  await check('non-host request queries expose only their own requests', async () => {
    const q=firestore.query(firestore.collection(member.db,'games',code,'rebuyRequests'),firestore.where('uid','==',member.uid));
    assert.equal((await firestore.getDocs(q)).size,1);
    await denied(() => firestore.getDocs(firestore.collection(member.db,'games',code,'rebuyRequests')));
  });
  await check('early settlement result writes fail at both app and rules boundaries', async () => {
    await assert.rejects(() => memberLoad('leaderboard').recordSessionResult(code,member.uid),/after the session/);
    await denied(() => firestore.setDoc(firestore.doc(member.db,'users',member.uid,'sessionResults',code),{gameCode:code,net:999,totalBuyIn:100,finalStack:1099}));
  });
  await check('completed results save once and completed balances cannot reopen', async () => {
    await hostTx.endSession(code);
    await memberLoad('leaderboard').recordSessionResult(code,member.uid);
    await memberLoad('leaderboard').recordSessionResult(code,member.uid);
    const result=(await firestore.getDoc(firestore.doc(member.db,'users',member.uid,'sessionResults',code))).data();
    assert.equal(result.net,4);
    assert.equal((await firestore.getDoc(firestore.doc(member.db,'users',member.uid))).data().totalNet,4);
    await denied(() => firestore.updateDoc(firestore.doc(host.db,'games',code),{status:'active'}));
    await denied(() => firestore.updateDoc(firestore.doc(member.db,'games',code,'players',member.uid),{stack:999}));
  });
  await check('only the host can keep the settled checklist, and it never changes a balance', async () => {
    const transfer={from:host.uid,to:member.uid,amount:2};
    const ref=(who,id=`${host.uid}~${member.uid}`) => firestore.doc(who.db,'games',code,'payments',id);
    const record={...transfer,paid:true,updatedBy:host.uid,updatedAt:firestore.serverTimestamp()};
    await hostTx.setPaymentMark(code,host.uid,transfer,true);
    assert.equal((await firestore.getDoc(ref(member))).data().paid,true);
    await hostTx.setPaymentMark(code,host.uid,transfer,false);
    assert.equal((await firestore.getDoc(ref(member))).data().paid,false);
    await hostTx.setPaymentMark(code,host.uid,{...transfer,unit:'cents'},true);
    await denied(() => firestore.setDoc(ref(member),{...record,updatedBy:member.uid}));
    await denied(() => firestore.setDoc(ref(host,'forged'),record));
    await denied(() => firestore.setDoc(ref(host,`${host.uid}~nobody`),{...record,to:'nobody'}));
    await denied(() => firestore.setDoc(ref(host),{...record,amount:-5}));
    await denied(() => firestore.setDoc(ref(host),{...record,note:'extra'}));
    await denied(() => firestore.deleteDoc(ref(host)));
    const player=(await firestore.getDoc(firestore.doc(host.db,'games',code,'players',member.uid))).data();
    assert.equal(player.stack-player.totalBuyIn,4);
  });
  await check('history discovers completed results and removes them from resume choices', async () => {
    const sessions=await hostLoad('sessions').fetchMySessions(host.uid);
    assert.equal(sessions.length,1);
    assert.equal(sessions[0].status,'complete');
    assert.equal(hostLoad('sessions').sessionRoute(sessions[0]),'Settlement');
    assert.equal(sessions[0].net,-2);
  });
  await check('a profile without an avatar saves its name and mirrors a null public photo', async () => {
    await hostLoad('profile').saveProfile({ displayName: 'Host', photoURL: null });
    await host.auth.currentUser.reload();
    assert.equal(host.auth.currentUser.displayName, 'Host');
    const profile = (await firestore.getDoc(firestore.doc(host.db, 'publicProfiles', host.uid))).data();
    assert.equal(profile.displayName, 'Host');
    assert.equal(profile.photoURL, null);
  });
  await check('private totals require accepted friendship; public identity has no totals', async () => {
    await hostLoad('profile').syncPublicProfile(host.auth.currentUser);
    await memberLoad('profile').syncPublicProfile(member.auth.currentUser);
    await denied(() => firestore.getDoc(firestore.doc(stranger.db,'users',member.uid)));
    await denied(() => firestore.getDocs(firestore.collection(stranger.db,'users')));
    const profile=(await firestore.getDoc(firestore.doc(stranger.db,'publicProfiles',member.uid))).data();
    assert.equal(profile.totalNet,undefined);
    await hostLoad('friendships').sendFriendRequest(host.uid,member.uid);
    await hostLoad('friendships').sendFriendRequest(host.uid,member.uid);
    const friendshipId=[host.uid,member.uid].sort().join('_');
    await denied(() => firestore.getDoc(firestore.doc(host.db,'users',member.uid)));
    await memberLoad('friendships').respondToFriendRequest(friendshipId,true);
    assert.equal((await firestore.getDoc(firestore.doc(host.db,'users',member.uid))).data().totalNet,4);
  });
  await check('friend shared history compares only final results in games both joined', async () => {
    const ownSessions = await hostLoad('sessions').fetchMySessions(host.uid);
    const shared = await hostLoad('sessions').fetchSharedSessions(member.uid, ownSessions);
    assert.equal(shared.length, 1);
    assert.equal(shared[0].net, -2);
    assert.equal(shared[0].friendNet, 4);
    assert.equal((await hostLoad('sessions').fetchSharedSessions(stranger.uid, ownSessions)).length, 0);
    const active = ownSessions.map(session => ({ ...session, status: 'active' }));
    assert.equal((await hostLoad('sessions').fetchSharedSessions(member.uid, active)).length, 0);
  });
  await check('friend codes are reserved and readable without private profile queries', async () => {
    const code=await memberLoad('friendCode').ensureFriendCode(member.uid);
    assert.equal(await hostLoad('friendCode').findUidByFriendCode(code),member.uid);
    assert.equal(await memberLoad('friendCode').ensureFriendCode(member.uid),code);
  });
  await check('avatar rules allow owner images and block other owners, nonimages, and oversize uploads', async () => {
    const ref=storageApi.ref(host.storage,`profile-photos/${host.uid}`);
    await storageApi.uploadBytes(ref,new Uint8Array([137,80,78,71]),{contentType:'image/png'});
    assert.ok(await storageApi.getDownloadURL(ref));
    await assert.rejects(() => storageApi.uploadBytes(storageApi.ref(stranger.storage,`profile-photos/${host.uid}`),new Uint8Array([1]),{contentType:'image/png'}));
    await assert.rejects(() => storageApi.uploadBytes(ref,new Uint8Array([1]),{contentType:'text/plain'}));
    await assert.rejects(() => storageApi.uploadBytes(ref,new Uint8Array(5*1024*1024+1),{contentType:'image/png'}));
    await storageApi.deleteObject(ref);
  });
  await check('deleting an account from the phone clears private data and keeps the table balanced', async () => {
    // More saved nights than the rules may look up documents for in one batch.
    const codes=[...'ABCDEFGHJKLMNPQRSTUVWXYZ234567'].map(letter=>`ZZ${letter}Z`);
    await Promise.all(codes.map(finished=>seedFinishedGame(finished,host.uid,member.uid)));
    await memberLoad('sessions').rememberSession(member.uid,code);
    await denied(() => firestore.getDocs(firestore.collection(member.db,'games')));
    await denied(() => firestore.deleteDoc(firestore.doc(member.db,'users',member.uid,'sessionResults',code)));
    await denied(() => firestore.deleteDoc(firestore.doc(stranger.db,'users',member.uid)));
    const seat=firestore.doc(member.db,'games',code,'players',member.uid);
    const before=(await firestore.getDoc(seat)).data();
    await denied(() => firestore.updateDoc(seat,{displayName:'Deleted player',photoURL:null,accountDeleted:true,stack:9999}));
    await denied(() => firestore.updateDoc(seat,{displayName:'Someone else',photoURL:null,accountDeleted:true}));
    await denied(() => firestore.updateDoc(firestore.doc(stranger.db,'games',code,'players',member.uid),{displayName:'Deleted player',photoURL:null,accountDeleted:true}));

    const { linkAnonymousAccount, deleteCurrentAccount }=memberLoad('profile');
    const { createGroup, leaveGroup }=memberLoad('social');
    await linkAnonymousAccount(`member-${member.uid}@example.test`.toLowerCase(),'local-test-password');
    const groupId=await createGroup('Friday players');
    const group=firestore.doc(member.db,'groups',groupId);
    await denied(() => firestore.updateDoc(group,{members:[],ownerUid:member.uid,archived:true}));
    await denied(() => firestore.updateDoc(group,{members:[member.uid,stranger.uid]}));
    const friendCode=await memberLoad('friendCode').ensureFriendCode(member.uid);
    const photo=storageApi.ref(member.storage,`profile-photos/${member.uid}`);
    await storageApi.uploadBytes(photo,new Uint8Array([137,80,78,71]),{contentType:'image/png'});
    await memberLoad('profile').saveProfile({displayName:'Member',photoURL:await storageApi.getDownloadURL(photo)});
    const openCode=await memberLoad('gameCode').createGameWithCode(member.uid,{...settings,hostUid:member.uid},memberLoad('players').buildPlayerDoc('Member'));

    await assert.rejects(() => deleteCurrentAccount('wrong-password'),error=>/wrong-password|invalid-credential/.test(error.code));
    await assert.rejects(() => deleteCurrentAccount('local-test-password'),/open games/);
    assert.equal((await firestore.getDoc(firestore.doc(host.db,'publicProfiles',member.uid))).exists(),true);
    await memberLoad('firestoreTransactions').endSession(openCode);
    await deleteCurrentAccount('local-test-password');

    assert.equal(member.auth.currentUser,null);
    assert.equal((await firestore.getDoc(firestore.doc(host.db,'publicProfiles',member.uid))).exists(),false);
    assert.equal((await firestore.getDoc(firestore.doc(host.db,'friendCodes',friendCode))).exists(),false);
    assert.equal((await hostLoad('friendships').listMyFriendships(host.uid)).length,0);
    await assert.rejects(() => storageApi.getDownloadURL(storageApi.ref(host.storage,`profile-photos/${member.uid}`)),error=>error.code==='storage/object-not-found');
    for (const path of ['sessionResults','sessionLinks','']) {
      const response=await fetch(`http://127.0.0.1:8080/v1/projects/${projectId}/databases/(default)/documents/users/${member.uid}${path && `/${path}`}`,{headers:{Authorization:'Bearer owner'}});
      if (path) assert.equal((await response.json()).documents,undefined); else assert.equal(response.status,404);
    }
    for (const finished of [code,codes[0],codes.at(-1)]) {
      const player=(await firestore.getDoc(firestore.doc(host.db,'games',finished,'players',member.uid))).data();
      assert.equal(player.displayName,'Deleted player');
      assert.equal(player.photoURL,null);
      if (finished===code) assert.deepEqual([player.stack,player.totalBuyIn],[before.stack,before.totalBuyIn]);
    }
    await assert.rejects(() => authApi.signInWithEmailAndPassword(member.auth,`member-${member.uid}@example.test`.toLowerCase(),'local-test-password'));
  });
  console.log(`\n${passed} emulator checks passed; all data was confined to ${projectId}.`);
}
main().catch((error) => { console.error(error); process.exitCode=1; }).finally(async () => {
  for (const app of apps) await deleteApp(app);
});
