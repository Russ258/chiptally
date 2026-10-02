import React from 'react';
import { View, TouchableOpacity, Text, Image, StyleSheet } from 'react-native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useTheme } from '../contexts/ThemeContext';
import { monoFont } from '../theme/fonts';
import { useAuth } from '../contexts/AuthContext';
import ThemeToggle from '../components/ThemeToggle';
import { displayFont } from '../theme/fonts';

import SessionsScreen from '../screens/SessionsScreen';
import JoinScreen from '../screens/JoinScreen';
import HomeScreen from '../screens/HomeScreen';
import LobbyScreen from '../screens/LobbyScreen';
import GameTableScreen from '../screens/GameTableScreen';
import SettlementScreen from '../screens/SettlementScreen';
import ProfileScreen from '../screens/ProfileScreen';
import FriendsScreen from '../screens/FriendsScreen';
import LeaderboardScreen from '../screens/LeaderboardScreen';
import HandHistoryScreen from '../screens/HandHistoryScreen';

const Stack = createNativeStackNavigator();

// Small header button showing the user's photo/initial; taps into the Profile screen to edit it or sign up/in.
function ProfileButton({ navigation }) {
  const { user } = useAuth();
  const { theme } = useTheme();
  const initial = (user?.displayName || '?').trim().charAt(0).toUpperCase();

  return (
    <TouchableOpacity accessibilityRole="button" accessibilityLabel="Your profile" style={styles.profileBtn} onPress={() => navigation.navigate('Profile')}>
      {user?.photoURL ? (
        <Image source={{ uri: user.photoURL }} style={[styles.profileAvatar, { borderColor: theme.border }]} />
      ) : (
        <View style={[styles.profileAvatar, styles.profilePlaceholder, { backgroundColor: theme.accent }]}>
          <Text style={styles.profileInitial}>{initial}</Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

// Small header button linking to the leaderboard, styled to match the profile button next to it.
function LeaderboardButton({ navigation }) {
  const { theme } = useTheme();
  return (
    <TouchableOpacity accessibilityRole="button" accessibilityLabel="Leaderboard" style={styles.leaderboardBtn} onPress={() => navigation.navigate('Leaderboard')}>
      <Text style={[styles.leaderboardText, { fontFamily: monoFont, color: theme.badgeBB, borderColor: theme.badgeBB }]}>RANK</Text>
    </TouchableOpacity>
  );
}

// Renders the leaderboard and profile buttons alongside the theme toggle, since a screen's own headerRight
// replaces (not merges with) the navigator-level default.
function HomeHeaderRight({ navigation }) {
  return (
    <View style={styles.headerRow}>
      <LeaderboardButton navigation={navigation} />
      <ProfileButton navigation={navigation} />
      <ThemeToggle />
    </View>
  );
}

// Defines the app's linear flow (Home -> Lobby -> GameTable -> Settlement), passing gameCode via route params.
export default function AppNavigator() {
  const { theme } = useTheme();

  return (
    <Stack.Navigator
      screenOptions={{
        headerStyle: { backgroundColor: theme.surface },
        headerTintColor: theme.text,
        headerTitleStyle: { fontFamily: displayFont, fontWeight: 'normal' },
        headerRight: () => <ThemeToggle />,
      }}
    >
      <Stack.Screen
        name="Home"
        component={HomeScreen}
        options={({ navigation }) => ({ title: 'ChipTally', headerRight: () => <HomeHeaderRight navigation={navigation} /> })}
      />
      <Stack.Screen name="Sessions" component={SessionsScreen} options={{ title: 'Sessions' }} />
      <Stack.Screen name="Join" component={JoinScreen} options={{ title: 'Join Game' }} />
      <Stack.Screen name="Lobby" component={LobbyScreen} options={{ title: 'Lobby' }} />
      <Stack.Screen name="GameTable" component={GameTableScreen} options={{ title: 'Table', headerShown: false }} />
      <Stack.Screen name="Settlement" component={SettlementScreen} options={{ title: 'Settlement' }} />
      <Stack.Screen name="Profile" component={ProfileScreen} options={{ title: 'Your Profile' }} />
      <Stack.Screen name="Friends" component={FriendsScreen} options={{ title: 'Friends' }} />
      <Stack.Screen name="Leaderboard" component={LeaderboardScreen} options={{ title: 'Leaderboard' }} />
      <Stack.Screen name="HandHistory" component={HandHistoryScreen} options={{ title: 'Hand History' }} />
    </Stack.Navigator>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center' },
  leaderboardBtn: { marginRight: 8, minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  leaderboardText: { fontSize: 10, fontWeight: '700', borderWidth: 1, borderRadius: 4, paddingHorizontal: 5, paddingVertical: 4 },
  profileBtn: { marginRight: 8, minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  profileAvatar: { width: 30, height: 30, borderRadius: 15, borderWidth: 1 },
  profilePlaceholder: { alignItems: 'center', justifyContent: 'center' },
  profileInitial: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
});
