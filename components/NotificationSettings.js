import React,{useState,useCallback,useRef} from 'react';
import { View,Text,Linking } from 'react-native';
import { doc,getDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { useFocusData } from '../hooks/useFocusData';
import { enableNotifications,disableNotifications } from '../lib/notifications';
import { Notice } from './PhoneUI';
import Button from './Button';
import { displayFont } from '../theme/fonts';

// Lets people opt into invitation alerts with an honest unavailable state and an always-accessible inbox.
export default function NotificationSettings({navigation}) {
  const {user}=useAuth(),{theme}=useTheme(),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),busyRef=useRef(false);
  // Reads the current account's saved alert preference without asking for phone permissions.
  const load=useCallback(async()=>user.isAnonymous?false:(await getDoc(doc(db,'users',user.uid))).data()?.notificationsEnabled===true,[user.uid,user.isAnonymous]);
  const {data,loading,error:loadError,retry}=useFocusData(load);
  // Saves the chosen alert preference once and leaves the existing state intact after registration failure.
  const toggle=async()=>{
    if(busyRef.current)return;busyRef.current=true;setBusy(true);setError('');setMessage('');
    try{if(data)await disableNotifications();else await enableNotifications();setMessage(data?'Alerts turned off. Your inbox still works.':'Invitation alerts enabled.');retry();}
    catch(error){setError(error.message);}finally{busyRef.current=false;setBusy(false);}
  };
  return <View style={{padding:20,backgroundColor:theme.surface,borderRadius:18,marginTop:16,gap:14}}><Text style={{color:theme.text,fontFamily:displayFont,fontSize:22}}>Invitations & alerts</Text><Text style={{color:theme.textSecondary,lineHeight:21}}>Optional alerts for game invitations and friend requests. Results and chip amounts stay inside the app.</Text><Button variant="secondary" label={loading?'Checking alerts…':data?'Turn alerts off':'Enable invitation alerts'} busy={busy} disabled={loading||user.isAnonymous} onPress={toggle} /><Button variant="secondary" label="Open invitation inbox" onPress={()=>navigation.navigate('Inbox')} /><Notice message={message} /><Notice error message={error || loadError?.message} />{!!error&&<Button variant="secondary" label="Open phone settings" onPress={()=>Linking.openSettings().catch(()=>setError('Open your phone settings manually to change notification permissions.'))} />}</View>;
}
