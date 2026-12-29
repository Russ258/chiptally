import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../contexts/ThemeContext';

// Blur only overlays. Inline panels use the same edge lighting without sampling the screen.
export default function Glass({ children, style, overlay, accent, ...props }) {
  const { theme } = useTheme();
  return <View {...props} style={[styles.panel, {
    backgroundColor: overlay && Platform.OS !== 'android' ? theme.glass : theme.surface,
    borderColor: accent ? theme.accentEdge : theme.border,
  }, style]}>
    {overlay && Platform.OS !== 'android' && <BlurView pointerEvents="none" tint={theme.mode} intensity={42} style={StyleSheet.absoluteFill} />}
    <LinearGradient pointerEvents="none" colors={accent ? theme.glint : theme.sheen}
      end={{ x: 0.9, y: 1 }} style={StyleSheet.absoluteFill} />
    {children}
  </View>;
}

const styles = StyleSheet.create({
  panel: { overflow: 'hidden', borderRadius: 20, borderWidth: 1 },
});
