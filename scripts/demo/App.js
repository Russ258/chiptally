// Copied into both source trees by run.cjs so imports resolve to the matching screens.
import React from 'react';
import { View, Text } from 'react-native';
import { NavigationContainer, DarkTheme, DefaultTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import { PlayfairDisplay_700Bold } from '@expo-google-fonts/playfair-display/700Bold';
import { PlayfairDisplay_400Regular } from '@expo-google-fonts/playfair-display/400Regular';
import { Manrope_700Bold } from '@expo-google-fonts/manrope/700Bold';
import { DMMono_500Medium } from '@expo-google-fonts/dm-mono/500Medium';
import { ThemeProvider, useTheme } from './contexts/ThemeContext';
import { DialogProvider } from './contexts/DialogContext';
import { displayFont } from './theme/fonts';
import * as motion from './hooks/useReducedMotion';
import Table from './screens/GameTableScreen';
import Settlement from './screens/SettlementScreen';
import Home from './screens/HomeScreen';
import Lobby from './screens/LobbyScreen';
import Stats from './screens/SessionStatsScreen';
import History from './screens/HandHistoryScreen';
import { Avatar } from './components/PhoneUI';
import Button from './components/Button';
import { modern, scene, gameCode } from '../store';

const Stack = createNativeStackNavigator();
const Motion = motion.MotionProvider || React.Fragment;
const start = scene === 'home' ? 'Home' : ['settle', 'imbalance'].includes(scene) ? 'Settlement' : 'GameTable';
const fonts = modern
  ? { Manrope_700Bold, DMMono_500Medium }
  : { PlayfairDisplay_700Bold, PlayfairDisplay_400Regular };
const offlineScreens = [
  'Invite',
  'Profile',
  'Friends',
  'Groups',
  'Join',
  'Sessions',
  'Leaderboard',
  'Progress',
  'Inbox',
  'FriendProfile',
];

function DemoOnly({ navigation }) {
  const { theme } = useTheme();
  return (
    <View style={{ padding: 28, gap: 24 }}>
      <Text style={{ fontSize: 18, color: theme.text }}>
        Accounts, invitations and online tables are disabled in this local demo.
      </Text>
      <Button label="Go back" onPress={() => navigation.goBack()} />
    </View>
  );
}

function Demo() {
  const { theme, isDark } = useTheme();
  const base = isDark ? DarkTheme : DefaultTheme;
  const nav = {
    ...base,
    colors: {
      ...base.colors,
      background: theme.background,
      card: theme.surface,
      text: theme.text,
      primary: theme.accent,
      border: theme.border,
    },
  };
  const options = {
    headerStyle: { backgroundColor: modern ? theme.background : theme.surface },
    headerShadowVisible: !modern,
    headerTintColor: theme.text,
    headerTitleStyle: { fontFamily: displayFont, fontWeight: 'normal' },
    animation: 'none',
  };
  const routes =
    start === 'Home' ? [{ name: 'Home' }] : [{ name: 'Home' }, { name: start, params: { gameCode } }];
  return (
    <NavigationContainer theme={nav} initialState={{ routes, index: routes.length - 1 }}>
      <Stack.Navigator screenOptions={options}>
        <Stack.Screen
          name="Home"
          component={Home}
          options={{ title: modern ? '' : 'ChipTally', headerRight: () => <Avatar name="Guest" size={34} /> }}
        />
        <Stack.Screen name="GameTable" component={Table} options={{ headerShown: false }} />
        <Stack.Screen
          name="Settlement"
          component={Settlement}
          options={{ title: modern ? 'ChipTally' : 'Results', headerBackVisible: false }}
        />
        <Stack.Screen name="Lobby" component={Lobby} options={{ title: 'Players & seats' }} />
        <Stack.Screen name="SessionStats" component={Stats} options={{ title: 'Session stats' }} />
        <Stack.Screen name="HandHistory" component={History} options={{ title: 'Hand history' }} />
        {offlineScreens.map((name) => (
          <Stack.Screen name={name} key={name} component={DemoOnly} options={{ title: 'Local demo' }} />
        ))}
      </Stack.Navigator>
    </NavigationContainer>
  );
}

export default function App() {
  const [ready, error] = useFonts(fonts);
  if (!ready && !error) return null;
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <Motion>
          <DialogProvider>
            <Demo />
          </DialogProvider>
        </Motion>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
