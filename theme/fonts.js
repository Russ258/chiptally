import { Platform } from 'react-native';

// Cross-platform monospace font stack used for all dollar amounts, so figures align cleanly and read at a glance.
export const monoFont = Platform.select({
  ios: 'Menlo',
  android: 'monospace',
  default: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
});

export const displayFont = 'PlayfairDisplay_700Bold';
