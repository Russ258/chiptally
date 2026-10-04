import React, { useState, useEffect, useRef } from 'react';
import { View, Text, TouchableOpacity,Share } from 'react-native';
import { usePreventRemove } from '@react-navigation/native';
import { sendPasswordResetEmail } from 'firebase/auth';
import { auth } from '../firebase';
import Button from '../components/Button';
import NotificationSettings from '../components/NotificationSettings';
import ThemeToggle from '../components/ThemeToggle';
import Sheet from '../components/Sheet';
import { PhonePage, PageHeading, Field, Avatar, Notice } from '../components/PhoneUI';
import { fetchMySessions,formatSessionNet,sessionTime } from '../lib/sessions';
import * as ImagePicker from 'expo-image-picker';
import { useAuth } from '../contexts/AuthContext';
import { useDialog } from '../contexts/DialogContext';
import { useTheme } from '../contexts/ThemeContext';
import { displayFont } from '../theme/fonts';
import { uploadAvatar, saveProfile, linkAnonymousAccount, signInWithEmail, signOutUser, deleteCurrentAccount } from '../lib/profile';

// Maps Firebase Auth error codes to friendly, actionable messages for the sign-up/sign-in forms.
function friendlyAuthError(error) {
  switch (error.code) {
    case 'auth/weak-password':
      return 'Password must be at least 6 characters.';
    case 'auth/invalid-email':
      return 'Enter a valid email address.';
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Incorrect email or password.';
    case 'auth/user-not-found':
      return 'No account found for that email.';
    default:
      return error.message;
  }
}

// Keeps profile editing separate from account creation and appearance settings.
export default function ProfileScreen({
  route,
  navigation
}) {
  const {
    user,
    refreshUser
  } = useAuth();
  const {
    theme
  } = useTheme();
  const {
    alert
  } = useDialog();
  const deletingRef=useRef(false);
  const [deleteVisible,setDeleteVisible]=useState(false),[deletePassword,setDeletePassword]=useState(''),[deleteError,setDeleteError]=useState(''),[deleting,setDeleting]=useState(false);
  const [localPhotoUri, setLocalPhotoUri] = useState(null);
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [accountVisible, setAccountVisible] = useState(route.params?.createAccount || false);
  const [showPassword, setShowPassword] = useState(false);
  const [profileMessage, setProfileMessage] = useState('');
  const [profileError, setProfileError] = useState('');
  const [authMessage, setAuthMessage] = useState('');
  const [authError, setAuthError] = useState('');
  const [authMode, setAuthMode] = useState(route.params?.signIn ? 'signin' : 'signup'); // 'signup' | 'signin'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submittingAuth, setSubmittingAuth] = useState(false);
  useEffect(() => {
    if (!route.params?.createAccount) return;
    setAuthMode(route.params.signIn ? 'signin' : 'signup');
    setAccountVisible(true);
    navigation.setParams({ createAccount: false, signIn: false });
  }, [route.params?.createAccount, route.params?.signIn, navigation]);
  const dirty = !!localPhotoUri || displayName.trim() !== (user?.displayName || '');
  usePreventRemove(dirty && !submittingAuth && !deleting, ({
    data
  }) => {
    alert('Unsaved profile changes', 'Save your profile before leaving, or discard these edits.', [{
      text: 'Keep editing',
      style: 'cancel'
    }, {
      text: 'Discard edits',
      style: 'destructive',
      onPress: () => navigation.dispatch(data.action)
    }]);
  });
  const photoToShow = localPhotoUri || user?.photoURL;
  const initial = (displayName || 'P').trim().charAt(0).toUpperCase();

  // Opens the photo library so the user can pick and crop a new square avatar image.
  const pickPhoto = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.5
      });
      if (!result.canceled && result.assets?.[0]?.uri) {
        setLocalPhotoUri(result.assets[0].uri);
      }
    } catch (e) {
      alert('Could not open photos', e.message);
    }
  };

  // Uploads a newly-picked photo (if any) and saves the display name, then refreshes the cached auth user.
  const handleSaveProfile = async () => {
    if (!displayName.trim()) {
      setProfileError('Enter your display name.');
      return;
    }
    if (savingProfile) return;
    setProfileError('');
    setProfileMessage('');
    setSavingProfile(true);
    try {
      let photoURL = user?.photoURL || null;
      if (localPhotoUri) {
        photoURL = await uploadAvatar(user.uid, localPhotoUri);
      }
      await saveProfile({
        displayName: displayName.trim(),
        photoURL
      });
      await refreshUser();
      setLocalPhotoUri(null);
      setProfileMessage('Profile saved.');
    } catch (e) {
      setProfileError(e.message);
    } finally {
      setSavingProfile(false);
    }
  };

  // Offers to sign in with the existing account when linking fails because the email is already registered.
  const offerSignInInstead = () => {
    setAuthError('This email already has an account. Sign in to switch to it; your guest history will stay separate.');
    setAuthMode('signin');
  };

  // Upgrades the current anonymous session in place to a permanent account, preserving the same uid/game membership.
  const submitCreateAccount = async () => {
    if (!email.trim() || !password) {
      setAuthError('Enter an email and password.');
      return;
    }
    if (password !== confirmPassword) {
      setAuthError('Passwords do not match. Re-enter them.');
      return;
    }
    if (submittingAuth) return;
    setAuthError('');
    setAuthMessage('');
    setSubmittingAuth(true);
    try {
      await linkAnonymousAccount(email.trim(), password);
      await refreshUser();
      setAccountVisible(false);
      setProfileMessage('Account created. Your guest history stays with you.');
    } catch (e) {
      if (e.code === 'auth/email-already-in-use') {
        offerSignInInstead();
      } else {
        setAuthError(friendlyAuthError(e));
      }
    } finally {
      setSubmittingAuth(false);
    }
  };

  // Signs in to an existing permanent account — note this switches to a different uid than the current session.
  const submitSignIn = async () => {
    if (!email.trim() || !password) {
      setAuthError('Enter an email and password.');
      return;
    }
    if (submittingAuth) return;
    setAuthError('');
    setAuthMessage('');
    setSubmittingAuth(true);
    try {
      await signInWithEmail(email.trim(), password);
      await refreshUser();
    } catch (e) {
      setAuthError(friendlyAuthError(e));
    } finally {
      setSubmittingAuth(false);
    }
  };
  const handleSignOut = () => {
    alert('Sign Out', 'Sign out of your account?', [{
      text: 'Cancel',
      style: 'cancel'
    }, {
      text: 'Sign Out',
      style: 'destructive',
      onPress: async () => {
        try {
          await signOutUser();
        } catch (e) {
          alert('Could not sign out', e.message);
        }
      }
    }]);
  };

  // Exports the current identity's saved session summary through the phone's share sheet before an account switch.
  const exportHistory=async()=>{
    try{
      const sessions=await fetchMySessions(user.uid);
      const lines=[`ChipTally · ${user.displayName || 'Guest'} · saved sessions`,...sessions.map(session=>`${sessionTime(session)?new Date(sessionTime(session)).toLocaleDateString():'Undated'} · ${session.gameCode} · ${session.status}${session.status==='complete'?` · ${formatSessionNet(session.net)} chips`:''}`)];
      if(!sessions.length)lines.push('No saved sessions yet.');
      await Share.share({message:lines.join('\n')});
    }catch(error){alert('Could not export history',error.message);}
  };

  // Deletes only after a password confirmation and keeps service or open-game failures visible in the sheet.
  const confirmDelete=async()=>{
    if(deletingRef.current)return;deletingRef.current=true;setDeleting(true);setDeleteError('');
    try{await deleteCurrentAccount(deletePassword);}
    catch(error){setDeleteError(friendlyAuthError(error));}
    finally{deletingRef.current=false;setDeleting(false);}
  };

  // Sends a password recovery email without revealing whether an account exists.
  const resetPassword = async () => {
    if (!email.trim()) {
      setAuthError('Enter your email first.');
      return;
    }
    if (submittingAuth) return;
    setSubmittingAuth(true);
    setAuthError('');
    setAuthMessage('');
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setAuthMessage('If this email has an account, a reset link will arrive shortly.');
    } catch (e) {
      setAuthError(friendlyAuthError(e));
    } finally {
      setSubmittingAuth(false);
    }
  };
  return <PhonePage>
    <PageHeading title="Make it yours" detail={user.isAnonymous ? 'Guest profile · ready to play' : 'Your profile & preferences'} />
    <View style={{
      alignItems: 'center',
      marginBottom: 24
    }}><TouchableOpacity accessibilityRole="button" accessibilityLabel="Change profile photo" onPress={pickPhoto} style={{
        alignItems: 'center',
        gap: 12
      }}><Avatar name={displayName || 'Guest'} photoURL={photoToShow} size={80} /><Text style={{
          color: theme.accent,
          minHeight: 44,
          paddingVertical: 12
        }}>Change photo</Text></TouchableOpacity></View>
    <Field label="Display name" value={displayName} onChangeText={setDisplayName} autoComplete="name" maxLength={40} error={profileError} />
    <Button label="Save profile" onPress={handleSaveProfile} busy={savingProfile} disabled={!dirty} /><Notice message={profileMessage || (dirty ? 'Unsaved changes' : null)} />
    <View style={{
      padding: 20,
      backgroundColor: theme.surface,
      borderRadius: 18,
      marginTop: 20,
      gap: 14
    }}><Text style={{
        fontFamily: displayFont,
        color: theme.text,
        fontSize: 22
      }}>Appearance</Text><Text style={{
        color: theme.textSecondary,
        lineHeight: 21
      }}>Choose the look that feels right at your table.</Text><ThemeToggle /></View>
    <View style={{
      padding: 20,
      backgroundColor: theme.surface,
      borderRadius: 18,
      marginTop: 16,
      gap: 14
    }}><Text style={{
        fontFamily: displayFont,
        color: theme.text,
        fontSize: 22
      }}>{user.isAnonymous ? 'Keep your nights together' : 'Your account'}</Text><Text style={{
        color: theme.textSecondary,
        lineHeight: 21
      }}>{user.isAnonymous ? 'Create an account to keep this guest profile and its saved sessions across devices.' : user.email}</Text>{user.isAnonymous ? <><Button label="Create account" onPress={() => {
          setAuthMode('signup');
          setAccountVisible(true);
        }} /><Button variant="secondary" label="Sign in to existing account" onPress={() => {
          setAuthMode('signin');
          setAccountVisible(true);
        }} /></> : <Button variant="danger" label="Sign out" onPress={handleSignOut} />}</View>
    {!user.isAnonymous && <><NotificationSettings navigation={navigation} /><Button variant="danger" label="Delete account" onPress={()=>{setDeletePassword('');setDeleteError('');setDeleteVisible(true);}} style={{marginTop:20}} /></>}
    <Sheet visible={deleteVisible} title="Delete your account" onClose={()=>{if(!deleting)setDeleteVisible(false);}} footer={<Button variant="danger" label="Permanently delete account" busy={deleting} onPress={confirmDelete} />}>
      <Notice message="Your profile, private results, photo, friendships and invitations will be removed. Shared games retain anonymous chip records for the other players. Finish your open games first. This cannot be undone." />
      <Field label="Current password" value={deletePassword} onChangeText={setDeletePassword} secureTextEntry autoCapitalize="none" autoComplete="current-password" />
      <Notice error message={deleteError} />
    </Sheet>
    <Button variant="secondary" label="Export saved results" onPress={exportHistory} style={{marginTop:20}} />
    <Button variant="secondary" label="Your friends" onPress={() => navigation.navigate('Friends')} style={{
      marginTop: 20
    }} />
    <Sheet visible={accountVisible && user.isAnonymous} title={authMode === 'signup' ? 'Create your account' : 'Welcome back'} onClose={() => {
      if (!submittingAuth) setAccountVisible(false);
    }} footer={<Button label={authMode === 'signup' ? 'Create account' : 'Sign in'} busy={submittingAuth} onPress={authMode === 'signup' ? submitCreateAccount : submitSignIn} />}>
      <Notice message={authMode === 'signup' ? 'Creating an account keeps your current guest identity and saved sessions.' : 'Signing in switches to that account. Sessions played with this guest identity will not move to the existing account.'} />
      <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
      <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry={!showPassword} autoCapitalize="none" autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'} hint={authMode === 'signup' ? 'At least 6 characters.' : null} />
      {authMode === 'signup' && <Field label="Confirm password" value={confirmPassword} onChangeText={setConfirmPassword} secureTextEntry={!showPassword} autoCapitalize="none" autoComplete="new-password" />}
      <Button variant="secondary" label={showPassword ? 'Hide passwords' : 'Show passwords'} onPress={() => setShowPassword(!showPassword)} />
      {authMode === 'signin' && <Button variant="secondary" label="Save a copy of guest results" disabled={submittingAuth} onPress={exportHistory} />}
      {authMode === 'signin' && <Button variant="secondary" label="Forgot password?" disabled={submittingAuth} onPress={resetPassword} />}
      <Notice error message={authError} /><Notice message={authMessage} />
      <Button variant="secondary" label={authMode === 'signup' ? 'Already have an account? Sign in' : 'Create an account instead'} disabled={submittingAuth} onPress={() => {
        setAuthError('');
        setAuthMode(authMode === 'signup' ? 'signin' : 'signup');
      }} />
    </Sheet>
  </PhonePage>;
}
