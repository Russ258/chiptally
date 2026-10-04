const assert=require('node:assert/strict');
const serverRequire=require('node:module').createRequire(require('node:path').resolve(__dirname,'../functions/package.json'));
const {initializeApp}=serverRequire('firebase-admin/app');
const {getFirestore,FieldValue}=serverRequire('firebase-admin/firestore');
process.env.FIRESTORE_EMULATOR_HOST='127.0.0.1:18080';
initializeApp({projectId:'demo-chiptally-trigger'});const db=getFirestore();
// Verifies that the real background trigger saves unopened players' results after a game completes.
async function main(){
 const game=db.doc('games/TRGR');
 await game.set({hostUid:'trigger-host',status:'lobby',pot:0,currentStreet:null,currentTurnSeatIndex:null});
 for(const [id,stack] of [['trigger-host',101],['trigger-friend',99],['guest_trigger',100]])await game.collection('players').doc(id).set({displayName:id,stack,totalBuyIn:100});
 await game.update({status:'complete',endedAt:FieldValue.serverTimestamp()});
 const deadline=Date.now()+30000;
 while(Date.now()<deadline){
  if((await game.get()).data().resultsRecorded)break;
  await new Promise(resolve=>setTimeout(resolve,250));
 }
 assert.equal((await game.get()).data().resultsRecorded,true,'Completion trigger must run without any Results screen');
 assert.equal((await db.doc('users/trigger-host/sessionResults/TRGR').get()).data().net,1);
 assert.equal((await db.doc('users/trigger-friend/sessionResults/TRGR').get()).data().net,-1);
 assert.equal((await db.doc('users/guest_trigger').get()).exists,false);
 const appApi=require('firebase/app'),authApi=require('firebase/auth'),storageApi=require('firebase/storage');
 const app=appApi.initializeApp({projectId:'demo-chiptally-trigger',apiKey:'demo-key',storageBucket:'demo-chiptally-trigger.appspot.com'},'deleted-avatar-check');
 const clientAuth=authApi.getAuth(app);authApi.connectAuthEmulator(clientAuth,'http://127.0.0.1:19099',{disableWarnings:true});
 await authApi.signInAnonymously(clientAuth);
 const storage=storageApi.getStorage(app);storageApi.connectStorageEmulator(storage,'127.0.0.1',19199);
 const uid=clientAuth.currentUser.uid,ref=storageApi.ref(storage,`profile-photos/${uid}`);
 await storageApi.uploadBytes(ref,new Uint8Array([1,2,3]),{contentType:'image/png'});
 await db.doc(`deletedAccounts/${uid}`).set({startedAt:FieldValue.serverTimestamp()});
 await assert.rejects(()=>storageApi.uploadBytes(ref,new Uint8Array([1,2,3]),{contentType:'image/png'}),error=>error.code==='storage/unauthorized');
 await appApi.deleteApp(app);
 console.log('PASS deletion marker blocks a cached-session avatar re-upload.');
 console.log('PASS real completion trigger records everyone without opening the app; isolated demo project only.');
}
main().then(()=>process.exit(0)).catch(error=>{console.error(error);process.exit(1);});
