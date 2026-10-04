import React from 'react';
import { TouchableOpacity, Text, StyleSheet } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';

// Small header button that flips between light and dark theme.
export default function ThemeToggle() {
  const { isDark, toggleTheme, theme } = useTheme();
  return (
    <TouchableOpacity
      accessibilityRole="button" accessibilityLabel={`Switch to ${isDark ? 'light' : 'dark'} appearance`}
      onPress={toggleTheme}
      style={[styles.btn, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}
    >
      <Text style={[styles.label, { color: theme.text }]}>{isDark ? 'Light' : 'Dark'}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  btn: {
    minHeight: 48, minWidth: 80, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, borderWidth: 1,
    marginRight: 12, alignItems: 'center', justifyContent: 'center',
  },
  label: { fontSize: 12, fontWeight: '600' },
});
