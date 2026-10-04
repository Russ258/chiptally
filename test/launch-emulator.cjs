const assert=require('node:assert/strict');
const serverRequire=require('node:module').createRequire(require('node:path').resolve(__dirname,'../functions/package.json'));
const {initializeApp}=serverRequire('firebase-admin/app');
const {getAuth}=serverRequire('firebase-admin/auth');
const {getFirestore,Timestamp}=serverRequire('firebase-admin/firestore');
const {createLaunchService}=require('../functions/launchService.cjs');
const projectId='demo-chiptally';
process.env.FIRESTORE_EMULATOR_HOST='127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST='127.0.0.1:9099';
initializeApp({projectId});
const db=getFirestore(),auth=getAuth(),service=createLaunchService({db,auth,bucket:{file:()=>({delete:async()=>{}})}});
const suffix=Date.now().toString(36),host=`launch-host-${suffix}`,friend=`launch-friend-${suffix}`,stranger=`launch-other-${suffix}`;
let passed=0;
// Creates a service request that represents a freshly authenticated email/password identity.
function request(uid,data={}){return {auth:{uid,token:{auth_time:Date.now()/1000,firebase:{sign_in_provider:'password'}}},data};}
// Records a completed integration check against disposable demo data only.
async function check(name,task){await task();passed++;console.log(`PASS ${name}`);}
// Creates test identities and exercises trusted services against the actual Firestore transaction engine.
async function main(){
 for(const code of ['LCHT','UNBL','OPEN']){
  const ref=db.doc(`games/${code}`),previous=await ref.get();
  if(previous.exists && !previous.data().hostUid.startsWith('launch-host-'))throw new Error('Refusing to replace another demo fixture.');
  await db.recursiveDelete(ref);
 }
 for(const uid of [host,friend,stranger]){
  await auth.createUser({uid,email:`${uid}@example.test`,password:'local-test-password'});
  await db.doc(`publicProfiles/${uid}`).set({displayName:uid,photoURL:null,hasAccount:true});
  await db.doc(`users/${uid}`).set({displayName:uid,totalNet:0});
 }
 const closed={hostUid:host,status:'complete',pot:0,currentStreet:null,currentTurnSeatIndex:null,endedAt:Timestamp.now(),seatCount:3};
 await db.doc('games/LCHT').set(closed);
 await db.doc(`games/LCHT/players/${host}`).set({stack:130,totalBuyIn:100,displayName:'Host'});
 await db.doc(`games/LCHT/players/${friend}`).set({stack:60,totalBuyIn:100,displayName:'Friend'});
 await db.doc('games/LCHT/players/guest_local').set({stack:110,totalBuyIn:100,displayName:'Guest'});
 await check('every participant gets results without opening Results, including concurrent retries',async()=>{
  await Promise.all([service.finalize('LCHT'),service.finalize('LCHT')]);
  assert.equal((await db.doc(`users/${host}`).get()).data().totalNet,30);
  assert.equal((await db.doc(`users/${friend}`).get()).data().totalNet,-40);
  assert.equal((await db.doc(`users/${friend}/sessionResults/LCHT`).get()).data().net,-40);
  assert.equal((await db.doc('users/guest_local').get()).exists,false);
 });
 await check('legacy corrections add only the difference and later retries do not double count',async()=>{
  await db.doc(`users/${friend}/sessionResults/LCHT`).set({net:100,totalBuyIn:100,finalStack:200});
  await db.doc(`users/${friend}`).update({totalNet:100});
  await service.finalize('LCHT');await service.finalize('LCHT');
  assert.equal((await db.doc(`users/${friend}`).get()).data().totalNet,-40);
 });
 await check('unbalanced finalization writes no results and unrelated people cannot trigger it',async()=>{
  await db.doc('games/UNBL').set(closed);await db.doc(`games/UNBL/players/${host}`).set({stack:101,totalBuyIn:100});
  await assert.rejects(()=>service.finalize('UNBL'),/balance/);
  assert.equal((await db.doc(`users/${host}/sessionResults/UNBL`).get()).exists,false);
  await assert.rejects(()=>service.retryResults(request(stranger,{gameCode:'LCHT'})),/members/);
 });
 await check('paid checklist accepts only exact transfers from the host and rejects stale toggles',async()=>{
  const data={gameCode:'LCHT',from:friend,to:host,paid:true,expectedPaid:false};
  await assert.rejects(()=>service.markPayment(request(friend,data)),/host/);
  await assert.rejects(()=>service.markPayment(request(host,{...data,to:stranger})),/settlement/);
  await service.markPayment(request(host,data));
  await assert.rejects(()=>service.markPayment(request(host,data)),/changed/);
  await service.markPayment(request(host,{...data,paid:false,expectedPaid:true}));
  assert.equal((await db.doc(`games/LCHT/players/${friend}`).get()).data().stack,60);
 });
 const friendship=[host,friend].sort().join('_');
 await db.doc(`friendships/${friendship}`).set({members:[host,friend].sort(),requestedBy:host,status:'accepted'});
 const groupId=`group-${suffix}`;
 await db.doc(`groups/${groupId}`).set({name:'Friday players',ownerUid:host,members:[host],archived:false});
 let inviteId;
 await check('only friends can receive invitations, repeated taps are idempotent and recipient alone can accept',async()=>{
  await assert.rejects(()=>service.sendInvitation(request(host,{kind:'group',targetId:groupId,recipientUid:stranger})),/friend/);
  assert.equal((await service.sendInvitation(request(host,{kind:'group',targetId:groupId,recipientUid:friend}))).sent,1);
  assert.equal((await service.sendInvitation(request(host,{kind:'group',targetId:groupId,recipientUid:friend}))).sent,0);
  const invites=await db.collection('invitations').where('recipientUid','==',friend).get();inviteId=invites.docs[0].id;
  await assert.rejects(()=>service.respondInvitation(request(host,{invitationId:inviteId,accept:true})),/someone else/);
  await Promise.all([service.respondInvitation(request(friend,{invitationId:inviteId,accept:true})),service.respondInvitation(request(friend,{invitationId:inviteId,accept:true}))]);
  assert.deepEqual((await db.doc(`groups/${groupId}`).get()).data().members,[host,friend]);
 });
 await db.doc('games/OPEN').set({...closed,status:'lobby'});
 await check('game invitations create membership with zero chips and never overwrite an existing buy-in',async()=>{
  await service.sendInvitation(request(host,{kind:'game',targetId:'OPEN',groupId}));
  const invites=await db.collection('invitations').where('recipientUid','==',friend).get();const id=invites.docs.find(doc=>doc.data().kind==='game').id;
  await service.respondInvitation(request(friend,{invitationId:id,accept:true}));
  assert.equal((await db.doc(`games/OPEN/players/${friend}`).get()).data().totalBuyIn,0);
  await db.doc(`games/OPEN/players/${friend}`).update({stack:100,totalBuyIn:100});
  await service.respondInvitation(request(friend,{invitationId:id,accept:true}));
  assert.equal((await db.doc(`games/OPEN/players/${friend}`).get()).data().totalBuyIn,100);
 });
 await check('leaving transfers group ownership and closes an empty group',async()=>{
  await service.leaveGroup(request(host,{groupId}));assert.equal((await db.doc(`groups/${groupId}`).get()).data().ownerUid,friend);
  await service.leaveGroup(request(friend,{groupId}));assert.equal((await db.doc(`groups/${groupId}`).get()).data().archived,true);
 });
 await check('expanded client rules keep groups, invitations, completion markers and payment records private',async()=>{
  const appApi=require('firebase/app'),clientAuth=require('firebase/auth'),store=require('firebase/firestore');
  const app=appApi.initializeApp({projectId:'demo-chiptally',apiKey:'demo-key'},`launch-rules-${suffix}`),a=clientAuth.getAuth(app),client=store.getFirestore(app);
  clientAuth.connectAuthEmulator(a,'http://127.0.0.1:9099',{disableWarnings:true});store.connectFirestoreEmulator(client,'127.0.0.1',8080);
  await clientAuth.signInWithEmailAndPassword(a,`${host}@example.test`,'local-test-password');
  const group=store.doc(store.collection(client,'groups'));
  await store.setDoc(group,{name:'Private group',members:[host],ownerUid:host,archived:false,createdAt:store.serverTimestamp()});
  await assert.rejects(()=>store.updateDoc(group,{members:[host,stranger]}),error=>error.code==='permission-denied');
  assert.ok((await store.getDocs(store.query(store.collection(client,'groups'),store.where('members','array-contains',host)))).size>0);
  await assert.rejects(()=>store.setDoc(store.doc(client,'users',host),{totalNet:999999},{merge:true}),error=>error.code==='permission-denied');
  await assert.rejects(()=>store.setDoc(store.doc(client,'invitations','forged'),{senderUid:host,recipientUid:friend,status:'pending'}),error=>error.code==='permission-denied');
  await assert.rejects(()=>store.setDoc(store.doc(client,'games','LCHT','payments','forged'),{paid:true}),error=>error.code==='permission-denied');
  await assert.rejects(()=>store.updateDoc(store.doc(client,'games','OPEN'),{resultsRecorded:true}),error=>error.code==='permission-denied');
  await clientAuth.signInWithEmailAndPassword(a,`${stranger}@example.test`,'local-test-password');
  await assert.rejects(()=>store.getDoc(group),error=>error.code==='permission-denied');
  await assert.rejects(()=>store.getDoc(store.doc(client,'invitations',inviteId)),error=>error.code==='permission-denied');
  await appApi.deleteApp(app);
 });
 await check('deletion blocks stale sign-in and open games without removing private data',async()=>{
  const old=request(host);old.auth.token.auth_time-=600;
  await assert.rejects(()=>service.deleteAccount(old),/password/);
  await assert.rejects(()=>service.deleteAccount(request(friend)),/open games/);
  assert.equal((await db.doc(`publicProfiles/${friend}`).get()).exists,true);
  assert.equal((await db.doc(`deletedAccounts/${friend}`).get()).exists,false);
 });
 await check('device registration switches owners and unrelated accounts cannot remove it',async()=>{
  const token='ExpoPushToken[local-emulator-device]';
  await service.registerPushDevice(request(host,{token}));await service.registerPushDevice(request(friend,{token}));
  assert.equal((await db.collection(`users/${host}/pushDevices`).get()).size,0);
  await service.removePushDevice(request(stranger,{token}));assert.equal((await db.collection(`users/${friend}/pushDevices`).get()).size,1);
 });
 await db.doc('games/OPEN').update({status:'complete'});
 await db.doc('games/LCHT/actions/redaction').set({type:'pot_awarded',winners:[{playerId:friend,displayName:'Friend',amount:10}],potLayers:[{eligiblePlayers:[{playerId:friend,displayName:'Friend'}]}]});
 await check('deletion removes private history and friendships while preserving anonymous balances',async()=>{
  await service.deleteAccount(request(friend));
  assert.equal((await db.doc(`users/${friend}`).get()).exists,false);
  assert.equal((await db.doc(`users/${friend}/sessionResults/LCHT`).get()).exists,false);
  assert.equal((await db.doc(`publicProfiles/${friend}`).get()).exists,false);
  assert.equal((await db.doc(`friendships/${friendship}`).get()).exists,false);
  const player=(await db.doc(`games/LCHT/players/${friend}`).get()).data();assert.equal(player.displayName,'Deleted player');assert.equal(player.stack,60);
  const action=(await db.doc('games/LCHT/actions/redaction').get()).data();assert.equal(action.winners[0].displayName,'Deleted player');assert.equal(action.potLayers[0].eligiblePlayers[0].displayName,'Deleted player');assert.equal(action.winners[0].amount,10);
  await service.finalize('LCHT');assert.equal((await db.doc(`users/${friend}`).get()).exists,false);
 });
 console.log(`${passed} launch service integration checks passed; demo project only.`);
}
main().then(()=>process.exit(0)).catch(error=>{console.error(error);process.exit(1);});
