import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { doc,setDoc,getDoc } from 'firebase/firestore';
import { auth,db } from '../firebase';
import { callLaunchService } from './social';
const KEY='chiptally:pushRegistration';

// Checks that optional native notification support is available in an installed physical-device build.
export function notificationsAvailable() { return Platform.OS!=='web' && Device.isDevice && Constants.executionEnvironment!=='storeClient'; }

// Requests notification permission only after a person explicitly enables alerts, then registers this device privately.
export async function enableNotifications() {
  const uid=auth.currentUser?.uid;
  if (!uid || auth.currentUser.isAnonymous) throw new Error('Create a free account for invitation alerts.');
  if (!notificationsAvailable()) throw new Error('Enable alerts in an installed iPhone or Android build. The browser and Expo Go preview cannot receive game alerts.');
  const Notifications=await import('expo-notifications');
  if (Platform.OS==='android') await Notifications.setNotificationChannelAsync('default',{name:'Poker invitations',importance:Notifications.AndroidImportance.DEFAULT});
  let permissions=await Notifications.getPermissionsAsync();
  if (!permissions.granted) permissions=await Notifications.requestPermissionsAsync();
  if (!permissions.granted) throw new Error('Notifications are off in your phone settings. Invitations still appear inside ChipTally.');
  const projectId=Constants.expoConfig?.extra?.eas?.projectId || Constants.easConfig?.projectId;
  if (!projectId) throw new Error('Notification project configuration is missing from this build.');
  const token=(await Notifications.getExpoPushTokenAsync({projectId})).data;
  if(auth.currentUser?.uid!==uid)throw new Error('Your account changed. Enable alerts again.');
  await callLaunchService('registerPokerPushDevice',{token});
  await AsyncStorage.setItem(KEY,JSON.stringify({uid,token}));
}

// Detaches this device before sign-out or account switching so another person's invitation alerts do not remain registered.
export async function unregisterCurrentPushDevice() {
  const value=JSON.parse(await AsyncStorage.getItem(KEY) || 'null');
  if (value?.uid===auth.currentUser?.uid) {
    try{await callLaunchService('removePokerPushDevice',{token:value.token});}
    catch(error){const deleted=await getDoc(doc(db,'deletedAccounts',value.uid));if(!deleted.exists())throw error;}
  }
  await AsyncStorage.removeItem(KEY);
}

// Turns off alerts for the account while leaving its invitation inbox fully usable.
export async function disableNotifications() {
  const uid=auth.currentUser?.uid;
  if(!uid)return;
  await setDoc(doc(db,'users',uid),{notificationsEnabled:false},{merge:true});
  await unregisterCurrentPushDevice();
}

// Opens only the signed-in recipient's inbox or friends screen when an optional native alert is tapped.
export async function listenForInvitationAlerts(uid,onOpen) {
  if(!notificationsAvailable())return ()=>{};
  const Notifications=await import('expo-notifications');
  // Validates notification routing instead of trusting an arbitrary destination from push data.
  const open=response=>{
    const data=response?.notification?.request?.content?.data;
    if(auth.currentUser?.uid===uid && data?.recipientUid===uid && ['Inbox','Friends'].includes(data.screen))onOpen(data.screen);
  };
  const listener=Notifications.addNotificationResponseReceivedListener(open);
  const response=await Notifications.getLastNotificationResponseAsync();
  if(response){open(response);await Notifications.clearLastNotificationResponseAsync();}
  return ()=>listener.remove();
}
