import React, { useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView, Image, KeyboardAvoidingView, Platform,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useAuth } from '../contexts/AuthContext';
import { useDialog } from '../contexts/DialogContext';
import { useTheme } from '../contexts/ThemeContext';
import { displayFont } from '../theme/fonts';
import { uploadAvatar, saveProfile, linkAnonymousAccount, signInWithEmail, signOutUser } from '../lib/profile';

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

export default function ProfileScreen({ navigation }) {
  const { user, refreshUser } = useAuth();
  const { theme } = useTheme();
  const { alert } = useDialog();

  const [localPhotoUri, setLocalPhotoUri] = useState(null);
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [savingProfile, setSavingProfile] = useState(false);

  const [authMode, setAuthMode] = useState('signup'); // 'signup' | 'signin'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submittingAuth, setSubmittingAuth] = useState(false);

  const photoToShow = localPhotoUri || user?.photoURL;
  const initial = (displayName || 'P').trim().charAt(0).toUpperCase();

  // Opens the photo library so the user can pick and crop a new square avatar image.
  const pickPhoto = async () => {
    try {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.5,
    });
    if (!result.canceled && result.assets?.[0]?.uri) {
      setLocalPhotoUri(result.assets[0].uri);
    }
    } catch (e) { alert('Could not open photos', e.message); }
  };

  // Uploads a newly-picked photo (if any) and saves the display name, then refreshes the cached auth user.
  const handleSaveProfile = async () => {
    if (!displayName.trim()) {
      alert('Missing name', 'Enter a display name.');
      return;
    }
    setSavingProfile(true);
    try {
      let photoURL = user?.photoURL || null;
      if (localPhotoUri) {
        photoURL = await uploadAvatar(user.uid, localPhotoUri);
      }
      await saveProfile({ displayName: displayName.trim(), photoURL });
      await refreshUser();
      setLocalPhotoUri(null);
      alert('Saved', 'Your profile has been updated.');
    } catch (e) {
      alert('Error', e.message);
    } finally {
      setSavingProfile(false);
    }
  };

  // Offers to sign in with the existing account when linking fails because the email is already registered.
  const offerSignInInstead = () => {
    alert(
      'Account already exists',
      'An account with that email already exists. Sign in instead? This will switch to that account.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Sign In', onPress: () => submitSignIn() },
      ]
    );
  };

  // Upgrades the current anonymous session in place to a permanent account, preserving the same uid/game membership.
  const submitCreateAccount = async () => {
    if (!email.trim() || !password) {
      alert('Missing info', 'Enter an email and password.');
      return;
    }
    if (password !== confirmPassword) {
      alert('Passwords don’t match', 'Re-enter your password.');
      return;
    }
    setSubmittingAuth(true);
    try {
      await linkAnonymousAccount(email.trim(), password);
      await refreshUser();
      alert('Account created', 'Your account is ready.');
      navigation.goBack();
    } catch (e) {
      if (e.code === 'auth/email-already-in-use') {
        offerSignInInstead();
      } else {
        alert('Could not create account', friendlyAuthError(e));
      }
    } finally {
      setSubmittingAuth(false);
    }
  };

  // Signs in to an existing permanent account — note this switches to a different uid than the current session.
  const submitSignIn = async () => {
    if (!email.trim() || !password) {
      alert('Missing info', 'Enter an email and password.');
      return;
    }
    setSubmittingAuth(true);
    try {
      await signInWithEmail(email.trim(), password);
      await refreshUser();
    } catch (e) {
      alert('Could not sign in', friendlyAuthError(e));
    } finally {
      setSubmittingAuth(false);
    }
  };

  const handleSignOut = () => {
    alert('Sign Out', 'Sign out of your account?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: async () => {
          try { await signOutUser(); } catch (e) { alert('Could not sign out', e.message); }
        },
      },
    ]);
  };

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: theme.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.scroll}>
        <TouchableOpacity style={styles.avatarWrap} onPress={pickPhoto}>
          {photoToShow ? (
            <Image source={{ uri: photoToShow }} style={[styles.avatar, { borderColor: theme.accent }]} />
          ) : (
            <View style={[styles.avatar, styles.avatarPlaceholder, { backgroundColor: theme.accent, borderColor: theme.accent }]}>
              <Text style={styles.avatarInitial}>{initial}</Text>
            </View>
          )}
          <Text style={[styles.changePhoto, { color: theme.accent }]}>Change Photo</Text>
        </TouchableOpacity>

        <Text style={[styles.label, { color: theme.textSecondary }]}>Display name</Text>
        <TextInput
          style={[styles.input, { borderColor: theme.border, backgroundColor: theme.inputBg, color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}
          value={displayName}
          onChangeText={setDisplayName}
          placeholder="Your name"
          placeholderTextColor={theme.textSecondary}
        />

        <TouchableOpacity
          style={[styles.saveBtn, { backgroundColor: theme.accent }]}
          onPress={handleSaveProfile}
          disabled={savingProfile}
        >
          <Text style={[styles.saveBtnText, { color: theme.accentText, fontFamily: displayFont, fontWeight: 'normal' }]}>
            {savingProfile ? 'Saving…' : 'Save Profile'}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.friendsLink} onPress={() => navigation.navigate('Friends')}>
          <Text style={[styles.friendsLinkText, { color: theme.accent }]}>Friends</Text>
        </TouchableOpacity>

        <View style={[styles.divider, { backgroundColor: theme.border }]} />

        {user?.isAnonymous ? (
          <View>
            <Text style={[styles.sectionTitle, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>
              {authMode === 'signup' ? 'Create Account' : 'Sign In'}
            </Text>
            <Text style={[styles.sectionHint, { color: theme.textSecondary }]}>
              {authMode === 'signup'
                ? 'Keep your name, photo, and stats across every game and device.'
                : 'Sign in to an account you created previously.'}
            </Text>

            <TextInput
              style={[styles.input, { borderColor: theme.border, backgroundColor: theme.inputBg, color: theme.text }]}
              value={email}
              onChangeText={setEmail}
              placeholder="Email"
              placeholderTextColor={theme.textSecondary}
              autoCapitalize="none"
              keyboardType="email-address"
            />
            <TextInput
              style={[styles.input, { borderColor: theme.border, backgroundColor: theme.inputBg, color: theme.text }]}
              value={password}
              onChangeText={setPassword}
              placeholder="Password"
              placeholderTextColor={theme.textSecondary}
              secureTextEntry
            />
            {authMode === 'signup' && (
              <TextInput
                style={[styles.input, { borderColor: theme.border, backgroundColor: theme.inputBg, color: theme.text }]}
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                placeholder="Confirm password"
                placeholderTextColor={theme.textSecondary}
                secureTextEntry
              />
            )}

            <TouchableOpacity
              style={[styles.saveBtn, { backgroundColor: theme.accent }]}
              onPress={authMode === 'signup' ? submitCreateAccount : submitSignIn}
              disabled={submittingAuth}
            >
              <Text style={[styles.saveBtnText, { color: theme.accentText, fontFamily: displayFont, fontWeight: 'normal' }]}>
                {submittingAuth ? 'Please wait…' : authMode === 'signup' ? 'Create Account' : 'Sign In'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity onPress={() => setAuthMode(authMode === 'signup' ? 'signin' : 'signup')}>
              <Text style={[styles.switchModeLink, { color: theme.textSecondary }]}>
                {authMode === 'signup' ? 'Already have an account? Sign In' : 'Need an account? Create one'}
              </Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View>
            <Text style={[styles.sectionTitle, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>Account</Text>
            <Text style={[styles.sectionHint, { color: theme.textSecondary }]}>Signed in as {user?.email}</Text>
            <TouchableOpacity style={[styles.signOutBtn, { borderColor: theme.red }]} onPress={handleSignOut}>
              <Text style={[styles.signOutText, { color: theme.red, fontFamily: displayFont, fontWeight: 'normal' }]}>Sign Out</Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: 24, paddingBottom: 60 },
  avatarWrap: { alignItems: 'center', marginBottom: 24 },
  avatar: { width: 96, height: 96, borderRadius: 48, borderWidth: 2 },
  avatarPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  avatarInitial: { color: '#FFFFFF', fontSize: 36, fontWeight: '700' },
  changePhoto: { marginTop: 10, fontSize: 14, fontWeight: '600' },
  label: { fontSize: 12, marginBottom: 6, fontWeight: '500' },
  input: {
    height: 46, borderRadius: 6, paddingHorizontal: 14, fontSize: 15, borderWidth: 1, marginBottom: 12,
  },
  saveBtn: { paddingVertical: 13, borderRadius: 8, alignItems: 'center', marginTop: 4 },
  saveBtnText: { fontSize: 15, fontWeight: '600' },
  friendsLink: { alignItems: 'center', marginTop: 20 },
  friendsLinkText: { fontSize: 15, fontWeight: '600' },
  divider: { height: 1, marginVertical: 28 },
  sectionTitle: { fontSize: 19, fontWeight: '700', marginBottom: 4 },
  sectionHint: { fontSize: 13, marginBottom: 16 },
  switchModeLink: { textAlign: 'center', marginTop: 16, fontSize: 14 },
  signOutBtn: { paddingVertical: 13, borderRadius: 8, alignItems: 'center', borderWidth: 1, marginTop: 8 },
  signOutText: { fontSize: 15, fontWeight: '600' },
});
