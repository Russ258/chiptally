import React from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { displayFont } from '../theme/fonts';

// Displays a consistent loading or recoverable error state for game and account screens.
export default function LoadState({ error, message = 'Loading…', onRetry, onHome }) {
  const { theme } = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: theme.background, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      {!error && <ActivityIndicator color={theme.accent} size="large" />}
      <Text accessibilityRole={error ? 'alert' : undefined} style={{ color: theme.text, fontFamily: displayFont, fontSize: 18, marginVertical: 16, textAlign: 'center' }}>
        {error ? 'Could not load' : message}
      </Text>
      {!!error && <Text style={{ color: theme.textSecondary, textAlign: 'center', marginBottom: 20 }}>{error.message}</Text>}
      {!!onRetry && !!error && <TouchableOpacity accessibilityRole="button" onPress={onRetry}
        style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: 24, backgroundColor: theme.accent, borderRadius: 8 }}>
        <Text style={{ color: theme.accentText }}>Try Again</Text>
      </TouchableOpacity>}
      {!!onHome && <TouchableOpacity accessibilityRole="button" onPress={onHome} style={{ minHeight: 48, justifyContent: 'center', marginTop: 8 }}>
        <Text style={{ color: theme.accent }}>Back to Home</Text>
      </TouchableOpacity>}
    </View>
  );
}
