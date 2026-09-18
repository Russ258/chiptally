import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { monoFont } from '../theme/fonts';

const STREET_LABELS = { preflop: 'Pre-Flop', flop: 'Flop', turn: 'Turn', river: 'River' };

// Shows the current pot size and betting street at the center of the table. The amount is the visual centerpiece
// of the whole screen: large, bold, and glowing in the accent color, with a soft radial backdrop behind it.
// `currentBetToMatch` (when there's a live bet) is shown as a smaller line beneath the street, so it's unambiguous
// what everyone still needs to call regardless of whose turn it is.
export default function PotDisplay({ pot, street, currentBetToMatch }) {
  const { theme } = useTheme();
  return (
    <View style={styles.container}>
      <Text style={[styles.potLabel, { color: theme.textSecondary }]}>POT</Text>
      <Text
        style={[
          styles.potAmount,
          {
            color: theme.accent,
            fontFamily: monoFont,
            textShadowColor: theme.accent,
          },
        ]}
      >
        ${pot}
      </Text>
      {street && <Text style={[styles.street, { color: theme.textSecondary }]}>{STREET_LABELS[street] || street}</Text>}
      {!!currentBetToMatch && (
        <Text style={[styles.betToMatch, { color: theme.badgeBB, fontFamily: monoFont }]}>
          Bet to match ${currentBetToMatch}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { alignItems: 'center', justifyContent: 'center' },
  potLabel: { fontSize: 10, fontWeight: '700', letterSpacing: 2 },
  potAmount: {
    fontSize: 46, fontWeight: '800', lineHeight: 50, textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 12,
  },
  street: { fontSize: 12, marginTop: 1, fontWeight: '600' },
  betToMatch: { fontSize: 13, marginTop: 6, fontWeight: '700' },
});
