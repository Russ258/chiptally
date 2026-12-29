const { createHash } = require('node:crypto');
const { FieldValue, FieldPath } = require('firebase-admin/firestore');
const { HttpsError } = require('firebase-functions/v2/https');
const { redactIdentity,finalBalances,paymentKey,invitationKey,recentAuthentication } = require('./launchPolicy.cjs');
const { settle } = require('./settlement.cjs');

// Builds launch services with injectable Firebase dependencies for local integration tests.
function createLaunchService({db,auth,bucket,now=Date.now}) {
  // Rejects missing, deleted or anonymous identities where permanent social accounts are required.
  async function identity(request, permanent=false) {
    if (!request.auth) throw new HttpsError('unauthenticated','Sign in first.');
    const uid=request.auth.uid;
    if ((await db.doc(`deletedAccounts/${uid}`).get()).exists) throw new HttpsError('failed-precondition','Account deletion is in progress.');
    if (permanent && request.auth.token.firebase?.sign_in_provider === 'anonymous') throw new HttpsError('failed-precondition','Create a free account for groups and invitations.');
    return uid;
  }
  // Records every real participant atomically per identity and safely retries legacy corrections or duplicate events.
  async function finalize(gameCode) {
    const ref=db.doc(`games/${gameCode}`), game=(await ref.get()).data();
    if (!game) throw new HttpsError('not-found','Game not found.');
    const snapshot=await ref.collection('players').get();
    let rows;
    try{rows=finalBalances(game,snapshot.docs.map(p=>({id:p.id,...p.data()})));}catch(error){throw new HttpsError('failed-precondition',error.message);}
    for (const row of rows.filter(p=>!p.id.startsWith('guest_'))) {
      await db.runTransaction(async tx=>{
        const result=db.doc(`users/${row.id}/sessionResults/${gameCode}`),user=db.doc(`users/${row.id}`),deleted=db.doc(`deletedAccounts/${row.id}`);
        const [old,tombstone]=await Promise.all([tx.get(result),tx.get(deleted)]);
        if (tombstone.exists) return;
        const previous=old.data();
        if (previous?.net===row.net && previous.totalBuyIn===row.totalBuyIn && previous.finalStack===row.stack) return;
        tx.set(result,{gameCode,net:row.net,totalBuyIn:row.totalBuyIn,finalStack:row.stack,endedAt:game.endedAt || FieldValue.serverTimestamp()});
        tx.set(user,{totalNet:FieldValue.increment(row.net-(previous?.net || 0))},{merge:true});
        tx.set(user.collection('sessionLinks').doc(gameCode),{gameCode,visitedAt:game.endedAt || FieldValue.serverTimestamp()},{merge:true});
      });
    }
    await ref.update({resultsRecorded:true,resultsRecordedAt:FieldValue.serverTimestamp()});
    return {saved:true,participants:rows.filter(p=>!p.id.startsWith('guest_')).length};
  }
  // Gives table members an explicit retry path for a failed or delayed background finalization.
  async function retryResults(request) {
    const uid=await identity(request),code=String(request.data?.gameCode || '');
    if (!/^[A-Z2-9]{4}$/.test(code)) throw new HttpsError('invalid-argument','Invalid game code.');
    const [game,player]=await Promise.all([db.doc(`games/${code}`).get(),db.doc(`games/${code}/players/${uid}`).get()]);
    if (game.data()?.hostUid!==uid && !player.exists) throw new HttpsError('permission-denied','Only table members can save results.');
    return finalize(code);
  }
  // Lets only the host mark a valid suggested transfer paid without changing any final chip balance.
  async function markPayment(request) {
    const uid=await identity(request),{gameCode,from,to,paid,expectedPaid}=request.data || {};
    if (!/^[A-Z2-9]{4}$/.test(gameCode || '') || typeof paid!=='boolean' || typeof expectedPaid!=='boolean') throw new HttpsError('invalid-argument','Invalid transfer.');
    const gameRef=db.doc(`games/${gameCode}`),snap=await gameRef.get();
    if (snap.data()?.hostUid!==uid) throw new HttpsError('permission-denied','Only the host can update the payment checklist.');
    const players=await gameRef.collection('players').get();
    const rate = snap.data().cashRate;
    let payments;
    try {
      const rows = finalBalances(snap.data(), players.docs.map(p => ({ id: p.id, ...p.data() })));
      payments = settle(rows, rate).payments;
    } catch (error) {
      throw new HttpsError('failed-precondition', error.message);
    }
    const payment = payments.find(p => p.from === from && p.to === to);
    if (rate && payment?.amount !== request.data.cents) {
      throw new HttpsError('failed-precondition', 'Refresh the cash settlement before marking paid.');
    }
    if (!payment) throw new HttpsError('invalid-argument','This transfer is not in the final settlement.');
    await db.runTransaction(async tx=>{
      const ref=gameRef.collection('payments').doc(paymentKey(payment)),old=await tx.get(ref);
      if ((old.data()?.paid===true)!==expectedPaid) throw new HttpsError('aborted','The checklist changed. Refresh and try again.');
      tx.set(ref,{...payment,paid,updatedBy:uid,updatedAt:FieldValue.serverTimestamp()});
    });
    return {paid};
  }
  // Sends an invitation only from an authorized host or group owner to a friend or fellow group member.
  async function sendInvitation(request) {
    const uid=await identity(request,true),{kind,targetId,recipientUid,groupId}=request.data || {};
    if (!['game','group'].includes(kind) || typeof targetId!=='string' || targetId.includes('/')) throw new HttpsError('invalid-argument','Choose a table or group.');
    const target=await db.doc(`${kind==='game'?'games':'groups'}/${targetId}`).get(),data=target.data();
    if (!data || (kind==='game'?data.hostUid:data.ownerUid)!==uid || data.status==='complete' || data.archived) throw new HttpsError('permission-denied','Only the host or group owner can invite people.');
    let recipients;
    if (groupId && kind==='game') {
      const group=(await db.doc(`groups/${groupId}`).get()).data();
      if (!group?.members?.includes(uid) || group.archived) throw new HttpsError('permission-denied','Choose one of your groups.');
      recipients=group.members.filter(id=>id!==uid);
    } else {
      if (typeof recipientUid!=='string' || recipientUid.includes('/') || recipientUid===uid) throw new HttpsError('invalid-argument','Choose a friend.');
      const friendship=await db.doc(`friendships/${[uid,recipientUid].sort().join('_')}`).get();
      if (friendship.data()?.status!=='accepted') throw new HttpsError('permission-denied','Invite an accepted friend.');
      recipients=[recipientUid];
    }
    const sender=(await db.doc(`publicProfiles/${uid}`).get()).data();
    let sent=0;
    for (const recipient of recipients) {
      const profile=(await db.doc(`publicProfiles/${recipient}`).get()).data();
      if (!profile?.hasAccount || (await db.doc(`deletedAccounts/${recipient}`).get()).exists) continue;
      const id=invitationKey(kind,targetId,uid,recipient);
      const made=await db.runTransaction(async tx=>{
        const ref=db.doc(`invitations/${id}`),limit=db.doc(`invitationLimits/${uid}`);
        const [previous,rate]=await Promise.all([tx.get(ref),tx.get(limit)]);
        const freshTarget=await tx.get(target.ref),targetData=freshTarget.data();
        const deletedSender=await tx.get(db.doc(`deletedAccounts/${uid}`)),deletedRecipient=await tx.get(db.doc(`deletedAccounts/${recipient}`));
        if(deletedSender.exists || deletedRecipient.exists || !targetData || targetData.archived || targetData.status==='complete' || (kind==='game'?targetData.hostUid:targetData.ownerUid)!==uid)throw new HttpsError('permission-denied','This invitation is no longer available.');
        if(groupId && kind==='game'){
          const currentGroup=await tx.get(db.doc(`groups/${groupId}`));
          if(currentGroup.data()?.archived || !currentGroup.data()?.members?.includes(uid) || !currentGroup.data()?.members?.includes(recipient))return false;
        }else{
          const currentFriend=await tx.get(db.doc(`friendships/${[uid,recipient].sort().join('_')}`));
          if(currentFriend.data()?.status!=='accepted')throw new HttpsError('permission-denied','Invite an accepted friend.');
        }
        if (previous.data()?.status==='pending' || (previous.data()?.status==='accepted' && (kind==='game' || targetData.members.includes(recipient)))) return false;
        if (previous.exists && now()-(previous.data().createdAt?.toMillis() || 0)<86400000) throw new HttpsError('resource-exhausted','Wait a day before inviting this person again.');
        const count=rate.data()?.window===Math.floor(now()/3600000)?rate.data().count:0;
        if (count>=60) throw new HttpsError('resource-exhausted','Too many invitations. Try again later.');
        tx.set(limit,{window:Math.floor(now()/3600000),count:count+1});
        tx.set(ref,{kind,targetId,senderUid:uid,recipientUid:recipient,senderName:sender?.displayName || 'A friend',targetName:kind==='group'?data.name:`Table ${targetId}`,status:'pending',createdAt:FieldValue.serverTimestamp()});
        return true;
      });
      if (made) sent++;
    }
    return {sent};
  }
  // Accepts invitations transactionally without buying chips or letting a sender accept for someone else.
  async function respondInvitation(request) {
    const uid=await identity(request,true),{invitationId,accept}=request.data || {};
    if (!/^[a-f0-9]{64}$/.test(invitationId || '') || typeof accept!=='boolean') throw new HttpsError('invalid-argument','Invalid invitation.');
    return db.runTransaction(async tx=>{
      const ref=db.doc(`invitations/${invitationId}`),snap=await tx.get(ref),invite=snap.data();
      if (invite?.recipientUid!==uid) throw new HttpsError('permission-denied','This invitation belongs to someone else.');
      if (invite.status!=='pending') {const destination=await tx.get(db.doc(`${invite.kind==='group'?'groups':'games'}/${invite.targetId}`));return {kind:invite.kind,targetId:invite.targetId,status:invite.status,gameStatus:destination.data()?.status};}
      const deletedRecipient=await tx.get(db.doc(`deletedAccounts/${uid}`));
      if(deletedRecipient.exists)throw new HttpsError('failed-precondition','Account deletion is in progress.');
      const target=db.doc(`${invite.kind==='group'?'groups':'games'}/${invite.targetId}`),targetSnap=await tx.get(target),data=targetSnap.data();
      const profile=await tx.get(db.doc(`publicProfiles/${uid}`));
      const playerRef=invite.kind==='game'?target.collection('players').doc(uid):null;
      const player=playerRef?await tx.get(playerRef):null;
      if (accept && (!data || data.archived || data.status==='complete')) throw new HttpsError('failed-precondition','This table or group is no longer open. Decline the invitation to clear it.');
      if (accept && invite.kind==='group') {
        if (!data.members.includes(uid) && data.members.length>=30) throw new HttpsError('failed-precondition','This group is full.');
        tx.update(target,{members:FieldValue.arrayUnion(uid)});
      }
      if (accept && playerRef) {
        if (!player.exists) tx.set(playerRef,{displayName:profile.data()?.displayName || 'Player',photoURL:profile.data()?.photoURL || null,accountUid:uid,seatIndex:null,stack:0,totalBuyIn:0,currentStreetBet:0,handContribution:0,hasActedThisStreet:false,lastActedBet:null,isFolded:false,isAllIn:false,isActive:true,joinedAt:FieldValue.serverTimestamp()});
        tx.set(db.doc(`users/${uid}/sessionLinks/${invite.targetId}`),{gameCode:invite.targetId,visitedAt:FieldValue.serverTimestamp()});
      }
      const status=accept?'accepted':'declined';
      tx.update(ref,{status,respondedAt:FieldValue.serverTimestamp()});
      return {kind:invite.kind,targetId:invite.targetId,status,gameStatus:data?.status};
    });
  }
  // Removes a member and transfers ownership or archives the group when its last member leaves.
  async function leaveGroup(request) {
    const uid=await identity(request,true),groupId=request.data?.groupId;
    if (typeof groupId!=='string' || groupId.includes('/')) throw new HttpsError('invalid-argument','Invalid group.');
    await db.runTransaction(async tx=>{
      const ref=db.doc(`groups/${groupId}`),snapshot=await tx.get(ref),group=snapshot.data();
      if (!group?.members?.includes(uid)) throw new HttpsError('permission-denied','You are not in this group.');
      const members=group.members.filter(id=>id!==uid);
      tx.update(ref,{members,ownerUid:group.ownerUid===uid?(members[0] || ''):group.ownerUid,archived:members.length===0});
    });
    return {left:true};
  }
  // Scans legacy participant references in pages so account deletion also covers games without saved session links.
  async function participantReferences(uid) {
    const refs=[];let last=null;
    while (true) {
      let query=db.collectionGroup('players').orderBy(FieldPath.documentId()).limit(250);
      if (last) query=query.startAfter(last);
      const page=await query.get();
      for (const doc of page.docs) if (doc.id===uid) refs.push(doc.ref);
      if (page.size<250) break;
      last=page.docs[page.docs.length-1];
    }
    return refs;
  }
  // Deletes private identity and social data while retaining anonymous chip records required by other table members.
  async function deleteAccount(request) {
    if (!request.auth || !recentAuthentication(request.auth,now())) throw new HttpsError('unauthenticated','Confirm your password again before deleting your account.');
    const uid=request.auth.uid,tombstone=db.doc(`deletedAccounts/${uid}`);
    const existing=await tombstone.get();
    if (!existing.exists) await tombstone.set({startedAt:FieldValue.serverTimestamp()});
    const players=await participantReferences(uid),hosted=await db.collection('games').where('hostUid','==',uid).get();
    const games=new Map(hosted.docs.map(doc=>[doc.ref.path,doc]));
    for (const player of players) {
      const game=await player.parent.parent.get();
      games.set(game.ref.path,game);
    }
    for (const game of games.values()) {
      if (game.data()?.status==='complete') continue;
      const player=await game.ref.collection('players').doc(uid).get();
      if (game.data()?.hostUid===uid || (player.data()?.totalBuyIn || 0)>0) {
        if (!existing.exists) await tombstone.delete();
        throw new HttpsError('failed-precondition','Finish your open games before deleting your account. Your table still needs its chip records.');
      }
    }
    for (const ref of players) await ref.update({displayName:'Deleted player',photoURL:null,accountUid:FieldValue.delete(),accountDeleted:true});
    for (const game of games.values()) {
      const actions=await game.ref.collection('actions').get();
      for (const action of actions.docs) {
        const data=action.data();
        const cleaned=redactIdentity(data,uid);
        if(JSON.stringify(cleaned)!==JSON.stringify(data))await action.ref.set(cleaned);
      }
      const requests=await game.ref.collection('rebuyRequests').where('uid','==',uid).get();
      for(const doc of requests.docs)await doc.ref.set({displayName:'Deleted player'},{merge:true});
    }
    const relationships=await db.collection('friendships').where('members','array-contains',uid).get();
    for (const doc of relationships.docs) await doc.ref.delete();
    const codes=await db.collection('friendCodes').where('uid','==',uid).get();
    for (const doc of codes.docs) await doc.ref.delete();
    const groups=await db.collection('groups').where('members','array-contains',uid).get();
    for (const doc of groups.docs) await db.runTransaction(async tx=>{
      const current=await tx.get(doc.ref),data=current.data(),members=data.members.filter(id=>id!==uid);
      tx.update(doc.ref,{members,ownerUid:data.ownerUid===uid?(members[0] || ''):data.ownerUid,archived:!members.length});
    });
    for (const field of ['senderUid','recipientUid']) {
      const invites=await db.collection('invitations').where(field,'==',uid).get();
      for (const doc of invites.docs) await doc.ref.delete();
    }
    const pushOwners=await db.collection('pushOwners').where('uid','==',uid).get();
    for(const doc of pushOwners.docs)await doc.ref.delete();
    const prefix=`users/${uid}/pushDevices/`;
    const receipts=await db.collection('pushReceipts').where('devicePath','>=',prefix).where('devicePath','<=',prefix+'\uf8ff').get();
    for(const doc of receipts.docs)await doc.ref.delete();
    await db.recursiveDelete(db.doc(`users/${uid}`));
    await db.doc(`publicProfiles/${uid}`).delete();
    await db.doc(`hostingAccess/${uid}`).delete();
    await db.doc(`invitationLimits/${uid}`).delete();
    await db.doc(`notificationLimits/${uid}`).delete();
    const deliveries=await db.collection('notificationDeliveries').where('uid','==',uid).get();
    for(const doc of deliveries.docs)await doc.ref.delete();
    if (bucket) await bucket.file(`profile-photos/${uid}`).delete({ignoreNotFound:true});
    try { await auth.deleteUser(uid); } catch (error) { if (error.code!=='auth/user-not-found') throw error; }
    await tombstone.set({completedAt:FieldValue.serverTimestamp()},{merge:true});
    return {deleted:true};
  }
  // Registers one device to one account at a time so account switches cannot retain another person's alerts.
  async function registerPushDevice(request) {
    const uid=await identity(request,true),token=request.data?.token;
    if (!/^(ExponentPushToken|ExpoPushToken)\[[^\]]{8,200}\]$/.test(token || '')) throw new HttpsError('invalid-argument','Invalid notification device.');
    const id=createHash('sha256').update(token).digest('hex'),owner=db.doc(`pushOwners/${id}`);
    await db.runTransaction(async tx=>{
      const previous=await tx.get(owner);
      if(previous.data()?.uid && previous.data().uid!==uid)tx.delete(db.doc(`users/${previous.data().uid}/pushDevices/${id}`));
      tx.set(owner,{uid});
      tx.set(db.doc(`users/${uid}/pushDevices/${id}`),{token,enabled:true,updatedAt:FieldValue.serverTimestamp()});
      tx.set(db.doc(`users/${uid}`),{notificationsEnabled:true},{merge:true});
    });
    return {enabled:true};
  }
  // Unregisters only a device owned by the caller before sign-out or an account switch.
  async function removePushDevice(request) {
    const uid=await identity(request),token=request.data?.token;
    if(typeof token!=='string')throw new HttpsError('invalid-argument','Invalid device.');
    const id=createHash('sha256').update(token).digest('hex'),owner=db.doc(`pushOwners/${id}`);
    await db.runTransaction(async tx=>{
      const previous=await tx.get(owner);
      if(previous.data()?.uid===uid){tx.delete(owner);tx.delete(db.doc(`users/${uid}/pushDevices/${id}`));}
    });
    return {removed:true};
  }
  return {finalize,retryResults,markPayment,sendInvitation,respondInvitation,leaveGroup,deleteAccount,registerPushDevice,removePushDevice};
}
module.exports={createLaunchService};
