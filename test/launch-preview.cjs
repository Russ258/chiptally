const serverRequire=require('node:module').createRequire(require('node:path').resolve(__dirname,'../functions/package.json'));
const {initializeApp}=serverRequire('firebase-admin/app');
const {getAuth}=serverRequire('firebase-admin/auth');
const {getFirestore,Timestamp}=serverRequire('firebase-admin/firestore');
const {createLaunchService}=require('../functions/launchService.cjs');
process.env.FIRESTORE_EMULATOR_HOST='127.0.0.1:8080';process.env.FIREBASE_AUTH_EMULATOR_HOST='127.0.0.1:9099';
initializeApp({projectId:'demo-chiptally'});const db=getFirestore(),auth=getAuth(),service=createLaunchService({db,auth});
// Seeds fictional identities and poker nights exclusively in the disposable local demo project.
async function main(){
 for(const [uid,name] of [['launch-preview-alex','Alex'],['launch-preview-sam','Sam']]){
  try{await auth.createUser({uid,email:`${name.toLowerCase()}@chiptally-preview.test`,password:'local-preview-only',displayName:name});}catch(error){if(error.code!=='auth/uid-already-exists'&&error.code!=='auth/email-already-exists')throw error;}
  await db.doc(`publicProfiles/${uid}`).set({displayName:name,photoURL:null,hasAccount:true});
  await db.doc(`users/${uid}`).set({displayName:name,photoURL:null,hasAccount:true},{merge:true});
 }
 const alex='launch-preview-alex',sam='launch-preview-sam';
 await db.doc(`friendships/${[alex,sam].sort().join('_')}`).set({members:[alex,sam].sort(),requestedBy:alex,status:'accepted'});
 await db.doc('groups/launch-friday').set({name:'Friday night poker',ownerUid:alex,members:[alex,sam],archived:false,createdAt:Timestamp.now()});
 const player={seatIndex:null,currentStreetBet:0,handContribution:0,hasActedThisStreet:false,lastActedBet:null,isFolded:false,isAllIn:false,isActive:true,photoURL:null};
 for(const [code,net,date] of [['PRGA',25,'2026-09-01'],['PRGB',-40,'2026-09-15'],['PRGC',70,'2026-10-01']]){
  const endedAt=Timestamp.fromDate(new Date(date+'T22:00:00Z'));
  await db.doc(`games/${code}`).set({hostUid:alex,groupId:'launch-friday',status:'complete',seatCount:2,pot:0,currentStreet:null,currentTurnSeatIndex:null,smallBlind:1,bigBlind:2,currentHandNumber:18,createdAt:endedAt,endedAt});
  await db.doc(`games/${code}/players/${alex}`).set({...player,accountUid:alex,displayName:'Alex',stack:100+net,totalBuyIn:100});
  await db.doc(`games/${code}/players/${sam}`).set({...player,accountUid:sam,displayName:'Sam',stack:100-net,totalBuyIn:100});
  await service.finalize(code);
 }
 await db.doc('groups/launch-weekend').set({name:'Weekend table',ownerUid:sam,members:[sam],archived:false,createdAt:Timestamp.now()});
 const req={auth:{uid:sam,token:{firebase:{sign_in_provider:'password'}}},data:{kind:'group',targetId:'launch-weekend',recipientUid:alex}};
 await service.sendInvitation(req);
 console.log('Fictional Alex/Sam preview prepared in demo-chiptally only.');
}
main().then(()=>process.exit(0)).catch(error=>{console.error(error);process.exit(1);});
