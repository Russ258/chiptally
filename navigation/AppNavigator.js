import React from 'react';
import { TouchableOpacity, StyleSheet } from 'react-native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { Avatar } from '../components/PhoneUI';
import GroupsScreen from '../screens/GroupsScreen';
import InboxScreen from '../screens/InboxScreen';
import InviteScreen from '../screens/InviteScreen';
import ProgressScreen from '../screens/ProgressScreen';
import SessionStatsScreen from '../screens/SessionStatsScreen';
import { INVITATIONS_ENABLED } from '../lib/features';
import { displayFont } from '../theme/fonts';
import SessionsScreen from '../screens/SessionsScreen';
import JoinScreen from '../screens/JoinScreen';
import HomeScreen from '../screens/HomeScreen';
import LobbyScreen from '../screens/LobbyScreen';
import GameTableScreen from '../screens/GameTableScreen';
import SettlementScreen from '../screens/SettlementScreen';
import ProfileScreen from '../screens/ProfileScreen';
import FriendProfileScreen from '../screens/FriendProfileScreen';
import FriendsScreen from '../screens/FriendsScreen';
import LeaderboardScreen from '../screens/LeaderboardScreen';
import HandHistoryScreen from '../screens/HandHistoryScreen';
const Stack = createNativeStackNavigator();

// Small header button showing the user's photo/initial; taps into the Profile screen to edit it or sign up/in.
function ProfileButton({
  navigation
}) {
  const {
    user
  } = useAuth();
  return <TouchableOpacity accessibilityRole="button" accessibilityLabel="Your profile and settings" style={styles.profileBtn} onPress={() => navigation.navigate('Profile')}><Avatar name={user?.displayName || 'Guest'} photoURL={user?.photoURL} size={34} /></TouchableOpacity>;
}

// Defines the app's linear flow (Home -> Lobby -> GameTable -> Settlement), passing gameCode via route params.
export default function AppNavigator() {
  const {
    theme
  } = useTheme();
  const reduced = useReducedMotion();
  return <Stack.Navigator screenOptions={{
    headerStyle: {
      backgroundColor: theme.background
    },
    headerShadowVisible: false,
    headerTintColor: theme.text,
    headerTitleStyle: {
      fontFamily: displayFont,
      fontWeight: 'normal'
    },
    orientation: 'portrait',
    animation: reduced ? 'none' : 'slide_from_right',
    headerBackTitle: 'Back'
  }}>
      <Stack.Screen name="Home" component={HomeScreen} options={({
      navigation
    }) => ({
      title: '',
      headerRight: () => <ProfileButton navigation={navigation} />
    })} />
      {INVITATIONS_ENABLED && <>
        <Stack.Screen name="Groups" component={GroupsScreen} options={{title:'Poker groups'}} />
        <Stack.Screen name="Inbox" component={InboxScreen} options={{title:'Invitations'}} />
        <Stack.Screen name="Invite" component={InviteScreen} options={{title:'Invite players'}} />
      </>}
      <Stack.Screen name="Progress" component={ProgressScreen} options={{title:'Your progress'}} />
      <Stack.Screen name="Sessions" component={SessionsScreen} options={{
      title: 'Sessions'
    }} />
      <Stack.Screen name="Join" component={JoinScreen} options={{
      title: 'Join game'
    }} />
      <Stack.Screen name="Lobby" component={LobbyScreen} options={{
      title: 'Players & seats'
    }} />
      <Stack.Screen name="GameTable" component={GameTableScreen} options={{
      title: 'Table',
      headerShown: false,
      orientation: 'default'
    }} />
      <Stack.Screen name="Settlement" component={SettlementScreen} options={{
      title: 'ChipTally'
    }} />
      <Stack.Screen name="Profile" component={ProfileScreen} options={{
      title: 'Your profile'
    }} />
      <Stack.Screen name="Friends" component={FriendsScreen} options={{
      title: 'Friends'
    }} />
      <Stack.Screen name="FriendProfile" component={FriendProfileScreen} options={{
      title: 'Shared history'
    }} />
      <Stack.Screen name="Leaderboard" component={LeaderboardScreen} options={{
      title: 'Leaderboard'
    }} />
      <Stack.Screen name="SessionStats" component={SessionStatsScreen} options={{
      title: 'Session stats'
    }} />
      <Stack.Screen name="HandHistory" component={HandHistoryScreen} options={{
      title: 'Hand history'
    }} />
    </Stack.Navigator>;
}
const styles = StyleSheet.create({
  profileBtn: {
    minHeight: 44,
    minWidth: 44,
    alignItems: 'center',
    justifyContent: 'center'
  }
});
