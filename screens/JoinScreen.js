import React, { useState, useRef } from 'react';
import { View, Text, TextInput, TouchableOpacity, KeyboardAvoidingView, Platform } from 'react-native';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { useDialog } from '../contexts/DialogContext';
import { joinGameByCode } from '../lib/gameCode';
import { monoFont, displayFont } from '../theme/fonts';

// Opens a code-bearing QR link and confirms membership before entering the lobby or completed settlement.
export default function JoinScreen({ route, navigation }) {
  const { user } = useAuth();
  const { theme } = useTheme();
  const { alert } = useDialog();
  const [name, setName] = useState(user.displayName || '');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const gameCode = String(route.params?.gameCode || '').toUpperCase();
  // Joins the linked game once, preserving existing seat and buy-in data.
  const join = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const status = await joinGameByCode(gameCode,user.uid,name,user.photoURL);
      navigation.replace(status === 'complete' ? 'Settlement' : 'Lobby',{gameCode});
    } catch (e) { alert('Could not join',e.message); }
    finally { busyRef.current = false; setBusy(false); }
  };
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{flex:1,backgroundColor:theme.background,justifyContent:'center',padding:24}}>
      <Text style={{color:theme.text,fontFamily:displayFont,fontSize:24,textAlign:'center'}}>Join Game</Text>
      <Text style={{color:theme.accent,fontFamily:monoFont,fontSize:32,textAlign:'center',marginVertical:20}}>{gameCode}</Text>
      <Text style={{color:theme.textSecondary,marginBottom:8}}>Your name</Text>
      <TextInput accessibilityLabel="Your name" value={name} onChangeText={setName} placeholder="Your name" placeholderTextColor={theme.textSecondary}
        style={{color:theme.text,backgroundColor:theme.inputBg,borderColor:theme.border,borderWidth:1,borderRadius:8,paddingHorizontal:14,minHeight:48,marginBottom:16}} />
      <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={join} style={{backgroundColor:theme.accent,minHeight:48,borderRadius:8,justifyContent:'center',alignItems:'center'}}>
        <Text style={{color:theme.accentText,fontFamily:displayFont}}>{busy?'Joining…':'Join Game'}</Text>
      </TouchableOpacity>
    </KeyboardAvoidingView>
  );
}
