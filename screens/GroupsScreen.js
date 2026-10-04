import React,{useState,useCallback,useRef} from 'react';
import { View,Text } from 'react-native';
import { doc,getDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { useDialog } from '../contexts/DialogContext';
import { useFocusData } from '../hooks/useFocusData';
import { listGroups,createGroup,leaveGroup } from '../lib/social';
import { PhonePage,PageHeading,Field,Avatar,Notice } from '../components/PhoneUI';
import Button from '../components/Button';
import Sheet from '../components/Sheet';
import { displayFont } from '../theme/fonts';

// Organizes recurring poker groups with member invitations, group game setup and explicit ownership transfers.
export default function GroupsScreen({navigation,route}) {
  const {user}=useAuth(),{theme}=useTheme(),{alert}=useDialog(),groupId=route.params?.groupId;
  const [name,setName]=useState(''),[creating,setCreating]=useState(false),[busy,setBusy]=useState(false),[actionError,setActionError]=useState(''),busyRef=useRef(false);
  // Loads the current group and public member identities or the account's group list.
  const load=useCallback(async()=>{
    if (user.isAnonymous) return [];
    if (!groupId) return listGroups(user.uid);
    const snapshot=await getDoc(doc(db,'groups',groupId));
    if (!snapshot.exists() || snapshot.data().archived) throw new Error('This group is no longer available.');
    const group={id:snapshot.id,...snapshot.data()};
    const profiles=await Promise.all(group.members.map(async uid=>({uid,...(await getDoc(doc(db,'publicProfiles',uid))).data()})));
    return {...group,profiles};
  },[user.uid,user.isAnonymous,groupId]);
  const {data,loading,error,retry}=useFocusData(load),card={padding:20,backgroundColor:theme.surface,borderRadius:18,gap:16,marginBottom:14};
  // Creates a group once and leaves the name available if saving fails.
  const save=async()=>{
    if (busyRef.current) return;busyRef.current=true;setBusy(true);setActionError('');
    try {const id=await createGroup(name);setCreating(false);setName('');navigation.push('Groups',{groupId:id});}
    catch(error){setActionError(error.message);}finally{busyRef.current=false;setBusy(false);}
  };
  // Confirms leaving and explains where ownership goes before changing membership.
  const confirmLeave=()=>alert('Leave this group?',data?.ownerUid===user.uid?'Ownership passes to the next member. If you are the last member, the group closes.':'You can return later with a new invitation.',[{text:'Stay',style:'cancel'},{text:'Leave group',style:'destructive',onPress:async()=>{
    if(busyRef.current)return;busyRef.current=true;setBusy(true);setActionError('');
    try{await leaveGroup(groupId);navigation.popTo('Groups',{});}catch(error){setActionError(error.message);}finally{busyRef.current=false;setBusy(false);}
  }}]);
  if(user.isAnonymous)return <PhonePage><PageHeading title="Your regular table" detail="Create a free account to make poker groups, invite friends and keep the next night together." /><Button label="Create account" onPress={()=>navigation.navigate('Profile',{createAccount:true})} /></PhonePage>;
  return <PhonePage><PageHeading title={groupId?(data?.name || 'Your group'):'Poker groups'} detail={groupId?'The same people, another good night. Invitations add people to the group; buy-ins stay at the table.':'Bring your regular players together. Groups are private and invitation-only.'} />
    {loading&&<Notice message="Loading your group…" />}{error&&<><Notice error message={error.message} /><Button label="Try again" onPress={retry} /></>}<Notice error message={actionError} />
    {!groupId?<><Button label="Create a group" onPress={()=>{setActionError('');setCreating(true);}} style={{marginBottom:20}} />{!loading&&!error&&!data?.length&&<Notice message="Your first group starts with a name. Invite accepted friends once you’ve created it." />}{!error&&Array.isArray(data)&&data.map(group=><View key={group.id} style={card}><Text style={{color:theme.text,fontFamily:displayFont,fontSize:23}}>{group.name}</Text><Notice message={`${group.members.length} ${group.members.length===1?'member':'members'}`} /><Button variant="secondary" label="Open group" onPress={()=>navigation.push('Groups',{groupId:group.id})} /></View>)}</>:!loading&&!error&&data?.profiles&&<>
      <View style={card}><Button label="Start a group game" onPress={()=>navigation.navigate('Home',{groupId:data.id,groupName:data.name})} /><Button variant="secondary" label="Your group results" onPress={()=>navigation.navigate('Progress',{groupId:data.id,groupName:data.name})} />{data.ownerUid===user.uid?<Button variant="secondary" label="Invite friends to group" onPress={()=>navigation.navigate('Invite',{kind:'group',targetId:data.id,targetName:data.name})} />:<Notice message="The group owner can invite new members." />}</View>
      <Text style={{fontFamily:displayFont,color:theme.text,fontSize:23,marginVertical:16}}>At your table · {data.members.length}/30</Text>{data.profiles.map(profile=><View key={profile.uid} style={{...card,flexDirection:'row',alignItems:'center'}}><Avatar name={profile.displayName || 'Player'} photoURL={profile.photoURL} /><View style={{flex:1}}><Text style={{fontFamily:displayFont,color:theme.text,fontSize:19}}>{profile.displayName || 'Player'}{profile.uid===user.uid?' · you':''}</Text>{profile.uid===data.ownerUid&&<Text style={{color:theme.accent,marginTop:6}}>Group owner</Text>}</View></View>)}<Button variant="danger" label="Leave group" disabled={busy} onPress={confirmLeave} />
    </>}
    <Sheet visible={creating} title="Name your group" onClose={()=>{if(!busy)setCreating(false);}} footer={<Button label="Create group" busy={busy} onPress={save} />}><Field label="Group name" value={name} onChangeText={setName} maxLength={40} placeholder="Friday night poker" /><Notice error message={actionError} /></Sheet>
  </PhonePage>;
}
