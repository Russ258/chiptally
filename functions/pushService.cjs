const { FieldValue } = require('firebase-admin/firestore');
const { createHash } = require('node:crypto');

// Claims each event once and caps recipient alert frequency while allowing failed deliveries to retry.
async function sendPushOnce(db,eventId,uid,message,fetchImpl=fetch) {
  const id=createHash('sha256').update(eventId).digest('hex'),job=db.doc(`notificationDeliveries/${id}`),rate=db.doc(`notificationLimits/${uid}`);
  const claimed=await db.runTransaction(async tx=>{
    const [previous,limit,deleted]=await Promise.all([tx.get(job),tx.get(rate),tx.get(db.doc(`deletedAccounts/${uid}`))]);
    if(deleted.exists)return false;
    if(previous.data()?.done)return false;
    if(previous.data()?.startedAt> Date.now()-60000)throw new Error('Notification delivery is already in progress.');
    const hour=Math.floor(Date.now()/3600000),count=limit.data()?.hour===hour?limit.data().count:0;
    if(count>=30){tx.set(job,{uid,done:true,suppressed:true});return false;}
    tx.set(rate,{hour,count:count+1});tx.set(job,{uid,done:false,startedAt:Date.now()});return true;
  });
  if(!claimed)return;
  try{await sendPush(db,uid,message,fetchImpl);await job.update({done:true});}
  catch(error){await job.update({startedAt:0});throw error;}
}

// Delivers optional invitation alerts and stores tickets for later receipt checks without including financial results.
async function sendPush(db,uid,message,fetchImpl=fetch) {
  if (process.env.GCLOUD_PROJECT?.startsWith('demo-') || process.env.FIREBASE_EMULATOR_HUB) return;
  const profile=await db.doc(`users/${uid}`).get();
  if (!profile.data()?.notificationsEnabled || (await db.doc(`deletedAccounts/${uid}`).get()).exists) return;
  const devices=await db.collection(`users/${uid}/pushDevices`).where('enabled','==',true).get();
  for (const device of devices.docs) {
    const token=device.data().token;
    if (!/^(ExponentPushToken|ExpoPushToken)\[[^\]]+\]$/.test(token || '')) continue;
    const response=await fetchImpl('https://exp.host/--/api/v2/push/send',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({to:token,sound:'default',title:message.title,body:message.body,data:{screen:message.screen,recipientUid:uid}}),signal:AbortSignal.timeout(15000)});
    if (!response.ok) throw new Error('Push delivery temporarily unavailable.');
    const ticket=(await response.json()).data;
    if (ticket?.status==='error' && ticket.details?.error==='DeviceNotRegistered') await device.ref.delete();
    if (ticket?.status==='ok' && ticket.id) await db.doc(`pushReceipts/${ticket.id}`).set({devicePath:device.ref.path,createdAt:FieldValue.serverTimestamp()});
  }
}

// Removes expired device registrations after Expo reports delivery receipts and retires successful tickets.
async function checkPushReceipts(db,fetchImpl=fetch) {
  if (process.env.GCLOUD_PROJECT?.startsWith('demo-') || process.env.FIREBASE_EMULATOR_HUB) return;
  const pending=await db.collection('pushReceipts').limit(100).get();
  if (pending.empty) return;
  const response=await fetchImpl('https://exp.host/--/api/v2/push/getReceipts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids:pending.docs.map(doc=>doc.id)}),signal:AbortSignal.timeout(15000)});
  if (!response.ok) throw new Error('Push receipts unavailable.');
  const receipts=(await response.json()).data || {};
  for (const ticket of pending.docs) {
    const receipt=receipts[ticket.id];
    if (receipt?.details?.error==='DeviceNotRegistered') await db.doc(ticket.data().devicePath).delete();
    if (receipt || Date.now()-(ticket.data().createdAt?.toMillis() || 0)>86400000) await ticket.ref.delete();
  }
}
module.exports={sendPush,sendPushOnce,checkPushReceipts};
