import React, { useEffect,useRef } from 'react';
import { listenForInvitationAlerts } from './lib/notifications';
import { NavigationContainer,createNavigationContainerRef } from '@react-navigation/native';
import { StatusBar, ActivityIndicator, View, Text, TouchableOpacity, Platform } from 'react-native';
import { useFonts } from 'expo-font';
import { Manrope_700Bold } from '@expo-google-fonts/manrope/700Bold';
import { DMMono_500Medium } from '@expo-google-fonts/dm-mono/500Medium';
import { PlayfairDisplay_700Bold } from '@expo-google-fonts/playfair-display/700Bold';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ThemeProvider, useTheme } from './contexts/ThemeContext';
import AppNavigator from './navigation/AppNavigator';
import ErrorBoundary from './components/ErrorBoundary';
import { MotionProvider } from './hooks/useReducedMotion';
import { DialogProvider } from './contexts/DialogContext';
import { DarkTheme } from './theme/colors';
import { isFirebaseConfigured } from './firebase';
import { displayFont } from './theme/fonts';

// URL <-> screen mapping. Without it React Navigation's web build serves every screen from "/", so a refresh or a
// shared link dumped the player back on Home and lost the game they were in — noticeable because the table is a
// screen people leave open for hours. The game code travels as a path segment (/table/SVEM) rather than a query
// string so the links read the way the game code is spoken out loud.
const linking = {
  prefixes: ['chiptally://', ...(Platform.OS === 'web' ? [] : ['https://chiptally.app'])],
  config: {
    screens: {
      Home: '',
      Join: 'join/:gameCode',
      Lobby: 'lobby/:gameCode',
      GameTable: 'table/:gameCode',
      Settlement: 'settlement/:gameCode',
      HandHistory: 'history/:gameCode',
      SessionStats: 'stats/:gameCode',
      Profile: 'profile',
      Friends: 'friends',
      Sessions: 'sessions',
      Leaderboard: 'leaderboard',
      Groups: 'groups/:groupId?',
      Inbox: 'invitations',
      Progress: 'progress'
    }
  }
};

// Shown instead of the app on a fresh clone, before real Firebase credentials have been filled into .env.
function FirebaseNotConfigured() {
  const {
    theme
  } = useTheme();
  return <View style={{
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.background,
    padding: 24
  }}>
      <Text style={{
      color: theme.accent,
      fontSize: 18,
      fontWeight: '700',
      marginBottom: 10
    }}>Firebase not configured</Text>
      <Text style={{
      color: theme.text,
      fontSize: 14,
      textAlign: 'center'
    }}>
        Copy .env.example to .env and fill in your Firebase project's config values, then restart the dev server.
      </Text>
    </View>;
}

// Shown when anonymous sign-in failed, so the app can't produce a uid. Every screen past this point reads
// user.uid unconditionally, so this is the one place that has to hold the line — entering the app without a
// signed-in user is what used to crash it. Offers a retry rather than a dead end.
function SignInFailed() {
  const {
    theme
  } = useTheme();
  const {
    authError,
    retrySignIn
  } = useAuth();
  return <View style={{
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.background,
    padding: 24
  }}>
      <Text style={{
      color: theme.text,
      fontSize: 18,
      fontFamily: displayFont,
      marginBottom: 10,
      textAlign: 'center'
    }}>
        Couldn't connect
      </Text>
      <Text style={{
      color: theme.textSecondary,
      fontSize: 14,
      textAlign: 'center',
      marginBottom: 22
    }}>
        ChipTally needs a connection to start a session. Check your network and try again.
      </Text>
      <TouchableOpacity onPress={retrySignIn} style={{
      backgroundColor: theme.accent,
      minHeight: 48,
      paddingHorizontal: 32,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center'
    }}>
        <Text style={{
        color: theme.accentText,
        fontSize: 15,
        fontWeight: '600',
        fontFamily: displayFont
      }}>Try Again</Text>
      </TouchableOpacity>
      {!!authError?.code && <Text style={{
      color: theme.textSecondary,
      fontSize: 11,
      marginTop: 18
    }}>{authError.code}</Text>}
    </View>;
}

// Renders a loading spinner until anonymous auth resolves, then shows the app's navigator.
function Main() {
  const {
    user,
    loading,
    authError
  } = useAuth();
  const {
    theme,
    isDark
  } = useTheme();
  const navigationRef=useRef(createNavigationContainerRef()),pendingAlert=useRef(null);
  useEffect(()=>{
    if(!user)return;
    let active=true,remove=null;
    listenForInvitationAlerts(user.uid,screen=>{if(!active)return;if(navigationRef.current.isReady())navigationRef.current.navigate(screen);else pendingAlert.current=screen;}).then(cleanup=>{if(active)remove=cleanup;else cleanup();}).catch(error=>console.warn('[chiptally] notification routing unavailable',error));
    return ()=>{active=false;pendingAlert.current=null;remove?.();};
  },[user?.uid]);
  if (loading) {
    return <View style={{
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: theme.background
    }}>
        <ActivityIndicator size="large" color={theme.accent} />
      </View>;
  }

  // Covers both a reported failure and the "not loading, still no user" case, so nothing downstream ever has to
  // defend against a null user.
  if (authError || !user) return <SignInFailed />;
  return <>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
      <NavigationContainer key={user.uid} ref={navigationRef.current} linking={linking} onReady={()=>{if(pendingAlert.current){navigationRef.current.navigate(pendingAlert.current);pendingAlert.current=null;}}}>
        <AppNavigator />
      </NavigationContainer>
    </>;
}
export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    PlayfairDisplay_700Bold, Manrope_700Bold, DMMono_500Medium,
  });
  if (!fontsLoaded && !fontError) {
    return <View style={{
      flex: 1,
      backgroundColor: DarkTheme.background,
      alignItems: 'center',
      justifyContent: 'center'
    }}>
        <ActivityIndicator size="large" color={DarkTheme.accent} />
      </View>;
  }
  return <ThemeProvider>
    <MotionProvider>
      <DialogProvider>
        <ErrorBoundary>
          {isFirebaseConfigured ? <AuthProvider>
            <Main />
          </AuthProvider> : <FirebaseNotConfigured />}
        </ErrorBoundary>
      </DialogProvider>
    </MotionProvider>
  </ThemeProvider>;
}
