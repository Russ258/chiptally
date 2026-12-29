import { collection,doc,getDoc,getDocs,query,where,setDoc,runTransaction,serverTimestamp } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db,functions,auth } from '../firebase';
import { listMyFriendships } from './friendships';

// Calls a trusted launch service and turns missing deployment into an actionable message.
export async function callLaunchService(name,data) {
  try { return (await httpsCallable(functions,name)(data)).data; }
  catch(error) {
    if (['functions/not-found','functions/unavailable','functions/internal'].includes(error.code)) throw new Error('Could not connect right now. Check your connection and try again.');
    throw error;
  }
}
// Loads accepted friends with public identity fields for invitation pickers.
export async function invitationFriends(uid) {
  const list=await listMyFriendships(uid);
  return Promise.all(list.filter(friend=>friend.status==='accepted').map(async friend=>{
    const id=friend.members.find(member=>member!==uid),snapshot=await getDoc(doc(db,'publicProfiles',id));
    return {uid:id,...snapshot.data()};
  }));
}
// Lists only groups that include the current account.
export async function listGroups(uid) {
  const snap=await getDocs(query(collection(db,'groups'),where('members','array-contains',uid)));
  return snap.docs.map(doc=>({id:doc.id,...doc.data()})).filter(group=>!group.archived);
}
// Creates an invitation-only poker group with the caller as its first member and owner.
export async function createGroup(name) {
  const uid=auth.currentUser?.uid;
  if (!uid || auth.currentUser.isAnonymous) throw new Error('Create a free account first.');
  if (!name.trim() || name.trim().length>40) throw new Error('Choose a group name up to 40 characters.');
  const ref=doc(collection(db,'groups'));
  await setDoc(ref,{name:name.trim(),ownerUid:uid,members:[uid],archived:false,createdAt:serverTimestamp()});
  return ref.id;
}
// Loads the current account's invitation inbox without exposing another recipient's invitations.
export async function listInvitations(uid) {
  const snap=await getDocs(query(collection(db,'invitations'),where('recipientUid','==',uid)));
  return snap.docs.map(doc=>({id:doc.id,...doc.data()})).filter(invite=>invite.status==='pending').sort((a,b)=>(b.createdAt?.toMillis() || 0)-(a.createdAt?.toMillis() || 0));
}
// Sends an individual or whole-group invitation without adding anyone's buy-in.
export function sendInvitation(data) { return callLaunchService('sendPokerInvitation',data); }
// Accepts or declines an invitation using server-validated membership changes.
export function respondInvitation(invitationId,accept) { return callLaunchService('respondPokerInvitation',{invitationId,accept}); }
// Leaves a group, handing ownership to the next member or closing the group when nobody is left.
export async function leaveGroup(groupId,uid=auth.currentUser.uid) {
  const ref=doc(db,'groups',groupId);
  await runTransaction(db,async tx=>{
    const group=(await tx.get(ref)).data();
    const members=group.members.filter(id=>id!==uid);
    tx.update(ref,{members,ownerUid:group.ownerUid===uid?(members[0] || ''):group.ownerUid,archived:members.length===0});
  });
}
