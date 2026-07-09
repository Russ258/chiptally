import { Platform } from 'react-native';

// Cross-platform monospace font stack used for all dollar amounts, so figures align cleanly and read at a glance.
export const monoFont = Platform.select({
  ios: 'Menlo',
  android: 'monospace',
  default: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
});

// Display font used for titles, player names, and button labels. To try a different look, swap these two
// constants for another @expo-google-fonts package (update the useFonts() call in App.js to match).
export const displayFont = 'PlayfairDisplay_700Bold';
export const displayFontRegular = 'PlayfairDisplay_400Regular';
