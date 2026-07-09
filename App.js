import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { StatusBar, ActivityIndicator, View, Text } from 'react-native';
import { useFonts, PlayfairDisplay_700Bold, PlayfairDisplay_400Regular } from '@expo-google-fonts/playfair-display';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ThemeProvider, useTheme } from './contexts/ThemeContext';
import AppNavigator from './navigation/AppNavigator';
import ErrorBoundary from './components/ErrorBoundary';
import { isFirebaseConfigured } from './firebase';

// Shown instead of the app on a fresh clone, before real Firebase credentials have been filled into .env.
function FirebaseNotConfigured() {
  const { theme } = useTheme();
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.background, padding: 24 }}>
      <Text style={{ color: theme.accent, fontSize: 18, fontWeight: '700', marginBottom: 10 }}>Firebase not configured</Text>
      <Text style={{ color: theme.text, fontSize: 14, textAlign: 'center' }}>
        Copy .env.example to .env and fill in your Firebase project's config values, then restart the dev server.
      </Text>
    </View>
  );
}

// Renders a loading spinner until anonymous auth resolves, then shows the app's navigator.
function Main() {
  const { loading } = useAuth();
  const { theme, isDark } = useTheme();

  if (loading) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: theme.background }}>
        <ActivityIndicator size="large" color={theme.accent} />
      </View>
    );
  }

  return (
    <>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
      <NavigationContainer>
        <AppNavigator />
      </NavigationContainer>
    </>
  );
}

export default function App() {
  const [fontsLoaded] = useFonts({ PlayfairDisplay_700Bold, PlayfairDisplay_400Regular });

  if (!fontsLoaded) {
    return (
      <View style={{ flex: 1, backgroundColor: '#0E0F12', alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator size="large" color="#5B7CFA" />
      </View>
    );
  }

  return (
    <ThemeProvider>
      <ErrorBoundary>
        {isFirebaseConfigured ? (
          <AuthProvider>
            <Main />
          </AuthProvider>
        ) : (
          <FirebaseNotConfigured />
        )}
      </ErrorBoundary>
    </ThemeProvider>
  );
}
