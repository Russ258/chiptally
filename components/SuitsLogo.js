import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';

// Ordered (not recolored) so the suits' natural black/red coloring alternates: white, red, white, red.
const SUITS = [
  { symbol: '♠', red: false },
  { symbol: '♥', red: true },
  { symbol: '♣', red: false },
  { symbol: '♦', red: true },
];

// Renders the four card suits in a clean row for the app's home screen branding — no chip/badge shape, just the glyphs.
export default function SuitsLogo({ size = 40 }) {
  const { theme } = useTheme();
  return (
    <View style={styles.row}>
      {SUITS.map((s) => (
        <Text key={s.symbol} style={[styles.suit, { fontSize: size, color: s.red ? theme.red : theme.text }]}>
          {s.symbol}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  suit: { fontWeight: '700' },
});
