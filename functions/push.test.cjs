const test=require('node:test');
const assert=require('node:assert/strict');
const {sendPush,sendPushOnce}=require('./pushService.cjs');

test('opted-out accounts send no alert and do not fetch device tokens',async()=>{
  let sent=false;
  const db={doc:()=>({get:async()=>({data:()=>({notificationsEnabled:false})})})};
  await sendPush(db,'person',{title:'Invitation',body:'Join a game',screen:'Inbox'},async()=>{sent=true;});
  assert.equal(sent,false);
});

test('a deleted recipient cannot receive deferred alerts or recreate delivery metadata',async()=>{
  const writes=[];let sent=false;
  const db={doc:path=>({path}),runTransaction:async task=>task({get:async ref=>({exists:ref.path.startsWith('deletedAccounts/'),data:()=>undefined}),set:(...args)=>writes.push(args)})};
  await sendPushOnce(db,'old-event','deleted-person',{title:'Invitation'},async()=>{sent=true;});
  assert.deepEqual(writes,[]);assert.equal(sent,false);
});

test('expired device registrations are removed and alert payloads exclude financial metadata',async()=>{
  let removed=false,body;
  const device={data:()=>({token:'ExpoPushToken[fake-local-token]'}),ref:{path:'users/person/pushDevices/device',delete:async()=>{removed=true;}}};
  const db={doc:path=>({get:async()=>path.startsWith('deletedAccounts/')?{exists:false}:{data:()=>({notificationsEnabled:true})}}),collection:()=>({where:()=>({get:async()=>({docs:[device]})})})};
  await sendPush(db,'person',{title:'Invitation',body:'Join a game',screen:'Inbox',net:999},async(_url,options)=>{body=JSON.parse(options.body);return {ok:true,json:async()=>({data:{status:'error',details:{error:'DeviceNotRegistered'}}})};});
  assert.equal(removed,true);assert.equal(body.net,undefined);assert.deepEqual(body.data,{screen:'Inbox',recipientUid:'person'});
});
