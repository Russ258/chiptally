import React from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { displayFont, monoFont } from '../theme/fonts';

// Displays a consistent loading or recoverable error state for game and account screens.
export default function LoadState({ error, title, message, onRetry, onHome, homeLabel = 'Back to Home' }) {
  const { theme } = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: theme.background, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      {!error && <ActivityIndicator color={theme.accent} size="large" />}
      <Text accessibilityRole={error ? 'alert' : undefined} style={{ color: theme.text, fontFamily: displayFont, fontSize: 18, marginVertical: 16, textAlign: 'center' }}>
        {title || (error ? error.message || 'Could not load' : message || 'Loading…')}
      </Text>
      {!!title && !!message && <Text style={{ color: theme.textSecondary, fontFamily: monoFont, textAlign: 'center', marginBottom: 20 }}>{message}</Text>}
      {!!onRetry && !!error && <TouchableOpacity accessibilityRole="button" onPress={onRetry}
        style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: 24, backgroundColor: theme.accent, borderRadius: 8 }}>
        <Text style={{ color: theme.accentText }}>Try Again</Text>
      </TouchableOpacity>}
      {!!onHome && <TouchableOpacity accessibilityRole="button" onPress={onHome} style={{ minHeight: 48, justifyContent: 'center', marginTop: 8 }}>
        <Text style={{ color: theme.accent }}>{homeLabel}</Text>
      </TouchableOpacity>}
    </View>
  );
}
