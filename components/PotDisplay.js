import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { monoFont } from '../theme/fonts';

const STREET_LABELS = { preflop: 'Pre-Flop', flop: 'Flop', turn: 'Turn', river: 'River' };

// Shows the pot and betting street with a quiet, high-contrast amount on the felt table.
export default function PotDisplay({ pot, street, currentBetToMatch, compact = false, inline = false, table = false }) {
  const { theme } = useTheme();
  return (
    <View style={[styles.container,inline&&{flexDirection:'row',gap:12,flexWrap:'wrap'}]}>
      <Text style={[styles.potLabel, { color: theme.textSecondary }]}>POT</Text>
      <Text
        style={[
          styles.potAmount,
          compact && { fontSize: 32, lineHeight: 38, textShadowRadius: 0 },
          {
            color: table ? theme.text : theme.accent,
            fontFamily: monoFont,
            textShadowColor: theme.accent,
            ...(table ? {textShadowRadius:0,fontSize:compact?28:38,lineHeight:compact?32:44} : {}),
          },
        ]}
      >
        {table ? pot : `$${pot}`}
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
