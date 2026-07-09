import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Slider from '@react-native-community/slider';
import { useTheme } from '../contexts/ThemeContext';
import { monoFont, displayFont } from '../theme/fonts';

// Clamps a raise target between the legal min and max raise-to amounts.
function clampRaise(amount, minRaiseTotal, maxRaiseTotal) {
  return Math.max(minRaiseTotal, Math.min(maxRaiseTotal, amount));
}

// Bottom action bar for the local player's turn: fold/check/call/raise/all-in, plus a conditional straddle button for UTG.
// The raise panel offers pot-fraction quick-bet buttons and a slider instead of a numeric text field.
export default function ActionBar({
  toCall, canCheck, myStack, myStreetBet, pot, minRaiseTotal, maxRaiseTotal,
  canStraddle, straddleAmount,
  onFold, onCheck, onCall, onRaise, onAllIn, onStraddle,
}) {
  const { theme } = useTheme();
  const [raiseOpen, setRaiseOpen] = useState(false);
  const [raiseValue, setRaiseValue] = useState(minRaiseTotal);

  const currentBetToMatch = myStreetBet + toCall;

  const openRaisePanel = () => {
    setRaiseValue(minRaiseTotal);
    setRaiseOpen(true);
  };

  const confirmRaise = () => {
    setRaiseOpen(false);
    onRaise(Math.round(raiseValue));
  };

  const potFractionButtons = [
    { label: '¼ Pot', amount: currentBetToMatch + 0.25 * pot },
    { label: '½ Pot', amount: currentBetToMatch + 0.5 * pot },
    { label: '¾ Pot', amount: currentBetToMatch + 0.75 * pot },
    { label: 'Pot', amount: currentBetToMatch + pot },
  ];

  if (raiseOpen) {
    return (
      <View style={[styles.bar, { backgroundColor: theme.surface, borderTopColor: theme.border }]}>
        <Text style={[styles.raiseAmount, { color: theme.accent, fontFamily: monoFont }]}>
          ${Math.round(raiseValue)}
        </Text>
        <Text style={[styles.raiseRange, { color: theme.textSecondary, fontFamily: monoFont }]}>
          min ${minRaiseTotal} · max ${maxRaiseTotal}
        </Text>

        <Slider
          style={styles.slider}
          minimumValue={minRaiseTotal}
          maximumValue={maxRaiseTotal}
          step={1}
          value={raiseValue}
          onValueChange={setRaiseValue}
          minimumTrackTintColor={theme.accent}
          maximumTrackTintColor={theme.border}
          thumbTintColor={theme.accent}
        />

        <View style={styles.quickRow}>
          {potFractionButtons.map((b) => (
            <TouchableOpacity
              key={b.label}
              style={[styles.quickBtn, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}
              onPress={() => setRaiseValue(clampRaise(Math.round(b.amount), minRaiseTotal, maxRaiseTotal))}
            >
              <Text style={[styles.quickBtnText, { color: theme.text }]}>{b.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.raiseBtnRow}>
          <TouchableOpacity onPress={() => setRaiseOpen(false)} style={styles.cancelBtn}>
            <Text style={[styles.cancelText, { color: theme.textSecondary }]}>Cancel</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.confirmRaiseBtn, { backgroundColor: theme.accent }]} onPress={confirmRaise}>
            <Text style={[styles.confirmRaiseText, { color: theme.accentText, fontFamily: displayFont, fontWeight: 'normal' }]}>Confirm Raise</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.bar, { backgroundColor: theme.surface, borderTopColor: theme.border }]}>
      <View style={styles.row}>
        <TouchableOpacity
          style={[styles.btn, styles.btnOutline, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}
          onPress={onFold}
        >
          <Text style={[styles.btnText, { color: theme.red, fontFamily: displayFont, fontWeight: 'normal' }]}>Fold</Text>
        </TouchableOpacity>
        {canCheck ? (
          <TouchableOpacity style={[styles.btn, { backgroundColor: theme.accent }]} onPress={onCheck}>
            <Text style={[styles.btnText, { color: theme.accentText, fontFamily: displayFont, fontWeight: 'normal' }]}>Check</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity style={[styles.btn, { backgroundColor: theme.accent }]} onPress={onCall}>
            <Text style={[styles.btnText, { color: theme.accentText, fontFamily: displayFont, fontWeight: 'normal' }]}>
              Call <Text style={{ fontFamily: monoFont }}>${Math.min(toCall, myStack)}</Text>
            </Text>
          </TouchableOpacity>
        )}
        {maxRaiseTotal > minRaiseTotal && (
          <TouchableOpacity style={[styles.btn, styles.btnOutline, { borderColor: theme.accent }]} onPress={openRaisePanel}>
            <Text style={[styles.btnText, { color: theme.accent, fontFamily: displayFont, fontWeight: 'normal' }]}>Raise</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity
          style={[styles.btn, styles.btnOutline, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}
          onPress={onAllIn}
        >
          <Text style={[styles.btnText, { color: theme.badgeBB, fontFamily: displayFont, fontWeight: 'normal' }]}>All-In</Text>
        </TouchableOpacity>
      </View>
      {canStraddle && (
        <TouchableOpacity style={[styles.straddleBtn, { borderColor: theme.accent }]} onPress={onStraddle}>
          <Text style={[styles.straddleText, { color: theme.accent, fontFamily: displayFont, fontWeight: 'normal' }]}>
            Post Straddle (<Text style={{ fontFamily: monoFont }}>${straddleAmount}</Text>)
          </Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { paddingHorizontal: 14, paddingVertical: 8, borderTopWidth: 1 },
  row: { flexDirection: 'row', gap: 8 },
  btn: { flex: 1, paddingVertical: 13, borderRadius: 8, alignItems: 'center' },
  btnOutline: { backgroundColor: 'transparent', borderWidth: 1 },
  btnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  straddleBtn: { marginTop: 8, paddingVertical: 8, borderRadius: 8, borderWidth: 1, alignItems: 'center' },
  straddleText: { fontWeight: '600', fontSize: 13 },
  raiseAmount: { fontSize: 32, fontWeight: '700', textAlign: 'center' },
  raiseRange: { fontSize: 12, textAlign: 'center', marginTop: 2, marginBottom: 4 },
  slider: { width: '100%', height: 36 },
  quickRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  quickBtn: { flex: 1, paddingVertical: 10, borderRadius: 8, borderWidth: 1, alignItems: 'center' },
  quickBtnText: { fontWeight: '600', fontSize: 13 },
  raiseBtnRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 },
  cancelBtn: { paddingVertical: 10, paddingHorizontal: 8 },
  cancelText: { fontSize: 15 },
  confirmRaiseBtn: { paddingVertical: 12, paddingHorizontal: 24, borderRadius: 8 },
  confirmRaiseText: { fontWeight: '700' },
});
