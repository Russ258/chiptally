import React from 'react';
import { View, Text, Image, StyleSheet } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { Arrival } from './Motion';
import { monoFont } from '../theme/fonts';

const STREET_LABELS = { preflop: 'Pre-flop', flop: 'Flop', turn: 'Turn', river: 'River' };

// Two lines leave room for bets between the top and bottom seats on short phones.
export default function PotDisplay({ pot, street, currentBetToMatch, compact }) {
  const { theme } = useTheme();
  return <View style={styles.container}>
    <Arrival change={pot} y={-7} style={styles.line}>
      <Image source={require('../assets/spade.png')} style={{ width: compact ? 26 : 34, height: compact ? 26 : 34 }} />
      <Text style={[styles.label, { color: theme.tableAccent }]}>POT</Text>
      <Text style={[styles.amount, compact && styles.small, { color: theme.text }]}>{pot}</Text>
    </Arrival>
    {!!street && <View style={styles.line}>
      <Text style={{ color: theme.textSecondary, fontSize: 12, fontWeight: '600' }}>{STREET_LABELS[street] || street}</Text>
      {!!currentBetToMatch && <Text style={[styles.match, { color: theme.badgeBB }]}>Match {currentBetToMatch}</Text>}
    </View>}
  </View>;
}

const styles = StyleSheet.create({
  container: { alignItems: 'center', justifyContent: 'center' },
  line: { flexDirection: 'row', gap: 7, alignItems: 'center' },
  label: { fontSize: 13, fontWeight: '800', letterSpacing: 1.5 },
  amount: { fontFamily: monoFont, fontSize: 38, lineHeight: 44, fontWeight: '800' },
  small: { fontSize: 28, lineHeight: 32 },
  match: { fontFamily: monoFont, fontSize: 12, fontWeight: '700' },
});
