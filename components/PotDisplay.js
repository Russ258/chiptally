import React from 'react';
import { View, Text, Image, StyleSheet } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { Arrival } from './Motion';
import { displayFont, monoFont } from '../theme/fonts';

export default function PotDisplay({ pot, currentBetToMatch, compact }) {
  const { theme } = useTheme();
  const digits = String(pot).length;
  const withChips = pot > 0 && digits <= 5;
  // DM Mono glyphs occupy 0.6 em. Reserve the stack image's space before sizing the amount.
  const available = withChips ? 88 : 144;
  const size = Math.min(compact ? 34 : 46, Math.floor(available / (0.6 * digits)));
  return <View style={styles.container}>
    <Text style={[styles.label, { color: theme.textSecondary }]}>POT</Text>
    <Arrival change={pot} y={-5} style={styles.line}>
      {withChips && <Image source={require('../assets/chip-stack.png')} resizeMode="contain"
        style={{ width: compact ? 36 : 48, height: compact ? 31 : 43 }} />}
      <Text style={[styles.amount, { color: theme.text, fontSize: size, lineHeight: compact ? 36 : 51 }]}>
        {pot}
      </Text>
    </Arrival>
    {!!currentBetToMatch && <Text style={[styles.match, { color: theme.textSecondary }]}>
      {currentBetToMatch} to match
    </Text>}
  </View>;
}

const styles = StyleSheet.create({
  container: { alignItems: 'center', width: 144, justifyContent: 'center' },
  line: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  label: { fontFamily: displayFont, fontSize: 12, lineHeight: 16, letterSpacing: 2.5 },
  amount: { fontFamily: monoFont, letterSpacing: -1, includeFontPadding: false },
  match: { fontFamily: monoFont, fontSize: 12, lineHeight: 16 },
});
