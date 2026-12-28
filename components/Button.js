import React from 'react';
import { Text, StyleSheet, ActivityIndicator } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Icon from './Icon';
import { Touch } from './Motion';
import { useTheme } from '../contexts/ThemeContext';
import { displayFont, monoFont } from '../theme/fonts';

// Renders an accessible, full-size button with consistent pressed, disabled, and pending states.
export default function Button({ label, onPress, variant = 'primary', disabled = false, busy = false, hint, style, icon }) {
  const { theme } = useTheme();
  const primary = variant === 'primary';
  const color = primary ? theme.accentText : variant === 'danger' ? theme.red : theme.text;
  return <Touch accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint}
    accessibilityState={{ disabled: disabled || busy, busy }} disabled={disabled || busy} onPress={onPress}
    style={[styles.button, { backgroundColor: primary ? theme.accent : theme.surfaceAlt,
      borderColor: primary ? theme.accent : theme.border, opacity: disabled || busy ? 0.48 : 1 }, style]}>
    <LinearGradient pointerEvents="none" colors={primary ? theme.metal : theme.sheen}
      start={{ x: 0, y: 0 }} end={{ x: 0.85, y: 1 }} style={StyleSheet.absoluteFill} />
    {!!icon && !busy && <Icon name={icon} color={color} size={18} />}
    {busy && <ActivityIndicator size="small" color={color} />}
    <Text style={[styles.label, { color, fontFamily: displayFont }]}>
      {label.split(/(\$[−+-]?\d+|\d+)/).map((part, index) => index % 2
        ? <Text key={index} style={{ fontFamily: monoFont }}>{part}</Text> : part)}
    </Text>
  </Touch>;
}
const styles = StyleSheet.create({
  button: { minWidth: 44, minHeight: 52, paddingHorizontal: 16, paddingVertical: 12, overflow: 'hidden', borderRadius: 15, borderWidth: 1,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  label: { fontSize: 16, textAlign: 'center', flexShrink: 1 },
});
