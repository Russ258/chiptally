const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');
const { getStorage } = require('firebase-admin/storage');
const { onCall } = require('firebase-functions/v2/https');
const { onDocumentUpdated,onDocumentCreated,onDocumentWritten } = require('firebase-functions/v2/firestore');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { createLaunchService } = require('./launchService.cjs');
const { sendPushOnce,checkPushReceipts } = require('./pushService.cjs');
initializeApp();
// Constructs the free-launch services using the current project's trusted server SDKs.
function service() { return createLaunchService({db:getFirestore(),auth:getAuth(),bucket:getStorage().bucket(process.env.CHIPTALLY_STORAGE_BUCKET || undefined)}); }
exports.finalizeSession = onDocumentUpdated({document:'games/{gameCode}',region:'us-central1',retry:true,timeoutSeconds:120},async event=>{
  if (event.data.after.data().status==='complete' && event.data.before.data().status!=='complete') await service().finalize(event.params.gameCode);
});
exports.saveAllSessionResults = onCall({region:'us-central1',timeoutSeconds:120},request=>service().retryResults(request));
exports.markSettlementPayment = onCall({region:'us-central1'},request=>service().markPayment(request));
exports.sendPokerInvitation = onCall({region:'us-central1'},request=>service().sendInvitation(request));
exports.respondPokerInvitation = onCall({region:'us-central1'},request=>service().respondInvitation(request));
exports.leavePokerGroup = onCall({region:'us-central1'},request=>service().leaveGroup(request));
exports.registerPokerPushDevice = onCall({region:'us-central1'},request=>service().registerPushDevice(request));
exports.removePokerPushDevice = onCall({region:'us-central1'},request=>service().removePushDevice(request));
exports.deleteChipTallyAccount = onCall({region:'us-central1',timeoutSeconds:540},request=>service().deleteAccount(request));
exports.invitationNotification = onDocumentWritten({document:'invitations/{id}',region:'us-central1',retry:true},async event=>{
  const invite=event.data.after.data();
  if (invite?.status==='pending' && event.data.before.data()?.status!=='pending') await sendPushOnce(getFirestore(),event.id,invite.recipientUid,{title:'A seat at the table',body:`${invite.senderName} invited you to ${invite.targetName}.`,screen:'Inbox'});
});
exports.friendRequestNotification = onDocumentCreated({document:'friendships/{id}',region:'us-central1',retry:true},async event=>{
  const friendship=event.data.data();
  const uid=friendship.members.find(id=>id!==friendship.requestedBy);
  if (uid && friendship.status==='pending') await sendPushOnce(getFirestore(),event.id,uid,{title:'New friend request',body:'Open ChipTally to see your friend request.',screen:'Friends'});
});
exports.pushReceiptCleanup = onSchedule({schedule:'every 15 minutes',region:'us-central1'},()=>checkPushReceipts(getFirestore()));
