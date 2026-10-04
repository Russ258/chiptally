import React,{useState,useCallback,useRef} from 'react';
import { View,Text } from 'react-native';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { useFocusData } from '../hooks/useFocusData';
import { listInvitations,respondInvitation } from '../lib/social';
import { PhonePage,PageHeading,Notice } from '../components/PhoneUI';
import Button from '../components/Button';
import { displayFont } from '../theme/fonts';

// Presents private game and group invitations with explicit acceptance and no automatic chip purchase.
export default function InboxScreen({navigation}) {
  const {user}=useAuth(),{theme}=useTheme(),[busy,setBusy]=useState(null),[actionError,setActionError]=useState(''),busyRef=useRef(false);
  // Refreshes only the current account's pending invitations when this screen is opened.
  const load=useCallback(async()=>user.isAnonymous?[]:listInvitations(user.uid),[user.uid,user.isAnonymous]);
  const {data,loading,error,retry}=useFocusData(load);
  // Responds once and opens only the server-confirmed destination after accepting.
  const respond=async(invite,accept)=>{
    if(busyRef.current)return;busyRef.current=true;setBusy(invite.id);setActionError('');
    try{const result=await respondInvitation(invite.id,accept);retry();if(accept&&result.status==='accepted')navigation.navigate(result.kind==='group'?'Groups':result.gameStatus==='complete'?'Settlement':result.gameStatus==='lobby'?'Lobby':'GameTable',result.kind==='group'?{groupId:result.targetId}:{gameCode:result.targetId,wantsSeat:true});}
    catch(error){setActionError(error.message);}finally{busyRef.current=false;setBusy(null);}
  };
  return <PhonePage><PageHeading title="You’re invited" detail="A place with your people. Accepting a game invitation joins the lobby; chips are added only after you confirm a buy-in." />
    <Notice message={loading?'Loading invitations…':null} /><Notice error message={actionError || error?.message} />{error&&<Button label="Try again" onPress={retry} />}
    {user.isAnonymous?<Button label="Create a free account" onPress={()=>navigation.navigate('Profile',{createAccount:true})} />:!loading&&!error&&!data?.length?<><Notice message="No pending invitations. Friend requests are in Friends." /><Button variant="secondary" label="Your friends" onPress={()=>navigation.navigate('Friends')} /></>:data?.map(invite=><View key={invite.id} style={{padding:20,backgroundColor:theme.surface,borderRadius:18,marginBottom:16,gap:14}}><Text style={{fontFamily:displayFont,color:theme.text,fontSize:23}}>{invite.targetName}</Text><Text style={{color:theme.textSecondary,lineHeight:22}}>{invite.senderName} invited you to {invite.kind==='group'?'their poker group':'a game'}.</Text><View style={{flexDirection:'row',gap:10}}><Button variant="secondary" label="Decline" disabled={!!busy} style={{flex:1}} onPress={()=>respond(invite,false)} /><Button label={invite.kind==='group'?'Join group':'Join game'} busy={busy===invite.id} disabled={!!busy} style={{flex:1}} onPress={()=>respond(invite,true)} /></View></View>)}
  </PhonePage>;
}
