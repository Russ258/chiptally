import React,{useState,useCallback,useRef} from 'react';
import { View,Text } from 'react-native';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { useFocusData } from '../hooks/useFocusData';
import { invitationFriends,listGroups,sendInvitation } from '../lib/social';
import { PhonePage,PageHeading,Avatar,Notice } from '../components/PhoneUI';
import Button from '../components/Button';
import { displayFont } from '../theme/fonts';

// Invites accepted friends or a whole poker group with visible pending and failed states.
export default function InviteScreen({navigation,route}) {
  const {user}=useAuth(),{theme}=useTheme(),{kind,targetId,targetName}=route.params;
  const [busy,setBusy]=useState(null),[sent,setSent]=useState(new Set()),[message,setMessage]=useState(''),[actionError,setActionError]=useState(''),busyRef=useRef(false);
  // Loads invitation targets only for a permanent signed-in account.
  const load=useCallback(async()=>user.isAnonymous?{friends:[],groups:[]}:{friends:await invitationFriends(user.uid),groups:kind==='game'?await listGroups(user.uid):[]},[user.uid,user.isAnonymous,kind]);
  const {data,loading,error,retry}=useFocusData(load);
  // Sends a selected invitation once and reports the server-confirmed number of new invitations.
  const send=async(key,selection)=>{
    if(busyRef.current)return;busyRef.current=true;setBusy(key);setMessage('');setActionError('');
    try{const result=await sendInvitation({kind,targetId,...selection});setSent(current=>new Set(current).add(key));setMessage(result.sent?`${result.sent} ${result.sent===1?'invitation sent':'invitations sent'}. They’ll appear in your friends’ invitation inbox.`:'An invitation is already pending or accepted.');}
    catch(error){setActionError(error.message);}finally{busyRef.current=false;setBusy(null);}
  };
  if(user.isAnonymous)return <PhonePage><PageHeading title="Invite your people" detail="Sharing the game code is free for everyone. Create a free account to send invitations inside ChipTally." /><Button label="Create account" onPress={()=>navigation.navigate('Profile',{createAccount:true})} /></PhonePage>;
  return <PhonePage><PageHeading title={kind==='group'?'Build your regular table':'Bring everyone in'} detail={`Invite to ${targetName || (kind==='game'?`table ${targetId}`:'your group')}. Joining a game still asks each player to confirm their seat and buy-in.`} />
    <Notice message={loading?'Finding your friends…':message} /><Notice error message={actionError || error?.message} />{error&&<Button label="Try again" onPress={retry} />}
    {kind==='game'&&!!data?.groups.length&&<><Text style={{color:theme.text,fontFamily:displayFont,fontSize:23,marginVertical:16}}>Invite a whole group</Text>{data.groups.map(group=><View key={group.id} style={{backgroundColor:theme.surface,padding:18,borderRadius:16,marginBottom:12,gap:14}}><Text style={{color:theme.text,fontFamily:displayFont,fontSize:20}}>{group.name}</Text><Button variant="secondary" label={sent.has(group.id)?'Invited':`Invite ${group.members.length-1} ${group.members.length===2?'other member':'other members'}`} disabled={!!busy||sent.has(group.id)||group.members.length<2} busy={busy===group.id} onPress={()=>send(group.id,{groupId:group.id})} /></View>)}</>}
    <Text style={{color:theme.text,fontFamily:displayFont,fontSize:23,marginVertical:16}}>Friends</Text>{!loading&&!error&&!data?.friends.length&&<><Notice message="Accept a friend request first, then invite them here." /><Button variant="secondary" label="Find friends" onPress={()=>navigation.navigate('Friends')} /></>}
    {data?.friends.map(friend=><View key={friend.uid} style={{backgroundColor:theme.surface,padding:18,borderRadius:16,marginBottom:12,gap:14}}><View style={{flexDirection:'row',alignItems:'center',gap:12}}><Avatar name={friend.displayName} photoURL={friend.photoURL} /><Text style={{flex:1,color:theme.text,fontFamily:displayFont,fontSize:20}}>{friend.displayName || 'Player'}</Text></View><Button variant="secondary" label={sent.has(friend.uid)?'Invited':'Send invitation'} busy={busy===friend.uid} disabled={!!busy||sent.has(friend.uid)} onPress={()=>send(friend.uid,{recipientUid:friend.uid})} /></View>)}
  </PhonePage>;
}
