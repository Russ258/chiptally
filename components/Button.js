import React from 'react';
import { Pressable, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { displayFont, monoFont } from '../theme/fonts';

// Renders an accessible, full-size button with consistent pressed, disabled, and pending states.
export default function Button({ label, onPress, variant = 'primary', disabled = false, busy = false, hint, style }) {
  const { theme } = useTheme();
  const primary = variant === 'primary';
  const color = primary ? theme.accentText : variant === 'danger' ? theme.red : theme.text;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint}
    accessibilityState={{ disabled: disabled || busy, busy }} disabled={disabled || busy} onPress={onPress}
    style={({ pressed }) => [styles.button, { backgroundColor: primary ? theme.accent : theme.surfaceAlt,
      borderColor: primary ? theme.accent : theme.border, opacity: disabled || busy ? 0.48 : pressed ? 0.85 : 1, transform: [{scale: pressed ? 0.985 : 1}] }, style]}>
    {busy && <ActivityIndicator size="small" color={color} />}
    <Text style={[styles.label, { color, fontFamily: displayFont }]}>{label.split(/(\$[−+-]?\d+|\d+)/).map((part,index) => /^\$?[−+-]?\d+$/.test(part) ? <Text key={index} style={{fontFamily:monoFont}}>{part}</Text> : part)}</Text>
  </Pressable>;
}
const styles = StyleSheet.create({
  button: { minHeight: 52, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 12, borderWidth: 1,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  label: { fontSize: 15, textAlign: 'center', flexShrink: 1 },
});
