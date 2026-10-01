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
// The raise panel offers a slider plus host-configured chip-denomination buttons (each press adds that chip's
// value on top of whatever's already dialed in, like physically dropping chips into the raise, rather than
// jumping straight to a fixed target) and small step arrows for nudging the total by the smallest denomination.
export default function ActionBar({
  toCall, canCheck, myStack, myStreetBet, minRaiseTotal, maxRaiseTotal, chipDenominations,
  canStraddle, straddleAmount, busy, raiseAllowed = true, allInAllowed = true,
  onFold, onCheck, onCall, onRaise, onAllIn, onStraddle,
}) {
  const { theme } = useTheme();
  const [raiseOpen, setRaiseOpen] = useState(false);
  const [raiseValue, setRaiseValue] = useState(minRaiseTotal);

  const currentBetToMatch = myStreetBet + toCall;
  const step = chipDenominations && chipDenominations.length > 0 ? chipDenominations[0] : 1;
  // computeMinRaiseTotal caps the minimum at the player's own all-in total, so these being equal means the
  // smallest legal raise IS their entire stack — there's no raise to dial in, only All-In.
  const canRaise = raiseAllowed && maxRaiseTotal > minRaiseTotal;

  const openRaisePanel = () => {
    setRaiseValue(minRaiseTotal);
    setRaiseOpen(true);
  };

  const confirmRaise = () => {
    setRaiseOpen(false);
    onRaise(Math.round(raiseValue));
  };

  const addChip = (amount) => {
    setRaiseValue((v) => clampRaise(Math.round(v) + amount, minRaiseTotal, maxRaiseTotal));
  };

  const nudge = (delta) => {
    setRaiseValue((v) => clampRaise(Math.round(v) + delta, minRaiseTotal, maxRaiseTotal));
  };

  if (raiseOpen) {
    return (
      <View style={[styles.bar, { backgroundColor: theme.surface, borderTopColor: theme.border }]}>
        <Text style={[styles.raiseAmount, { color: theme.accent, fontFamily: monoFont }]}>
          Raise by ${Math.round(raiseValue) - currentBetToMatch}
        </Text>
        <Text style={[styles.raiseRange, { color: theme.textSecondary, fontFamily: monoFont }]}>
          to ${Math.round(raiseValue)} total · min by ${minRaiseTotal - currentBetToMatch} · max by ${maxRaiseTotal - currentBetToMatch}
        </Text>

        <View style={styles.sliderRow}>
          <TouchableOpacity
            style={[styles.stepBtn, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}
            onPress={() => nudge(-step)}
          >
            <Text style={[styles.stepBtnText, { color: theme.text }]}>−</Text>
          </TouchableOpacity>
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
          <TouchableOpacity
            style={[styles.stepBtn, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}
            onPress={() => nudge(step)}
          >
            <Text style={[styles.stepBtnText, { color: theme.text }]}>+</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.quickRow}>
          {(chipDenominations || []).map((amount) => (
            <TouchableOpacity
              key={amount}
              style={[styles.quickBtn, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}
              onPress={() => addChip(amount)}
            >
              <Text style={[styles.quickBtnText, { color: theme.text, fontFamily: monoFont }]}>+${amount}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.raiseBtnRow}>
          <TouchableOpacity onPress={() => setRaiseOpen(false)} style={styles.cancelBtn}>
            <Text style={[styles.cancelText, { color: theme.textSecondary }]}>Cancel</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.confirmRaiseBtn, { backgroundColor: theme.accent }]} onPress={confirmRaise} disabled={busy}>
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
          style={[styles.btn, styles.btnOutline, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }, busy && styles.btnDisabled]}
          onPress={onFold}
          disabled={busy}
        >
          <Text style={[styles.btnText, { color: theme.red, fontFamily: displayFont, fontWeight: 'normal' }]}>Fold</Text>
        </TouchableOpacity>
        {canCheck ? (
          <TouchableOpacity style={[styles.btn, { backgroundColor: theme.accent }, busy && styles.btnDisabled]} onPress={onCheck} disabled={busy}>
            <Text style={[styles.btnText, { color: theme.accentText, fontFamily: displayFont, fontWeight: 'normal' }]}>Check</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity style={[styles.btn, { backgroundColor: theme.accent }, busy && styles.btnDisabled]} onPress={onCall} disabled={busy}>
            <Text style={[styles.btnText, { color: theme.accentText, fontFamily: displayFont, fontWeight: 'normal' }]}>
              Call <Text style={{ fontFamily: monoFont }}>${Math.min(toCall, myStack)}</Text>
            </Text>
          </TouchableOpacity>
        )}
        {/* A player whose whole stack is less than one legal min-raise can't raise — their only aggressive move
            is All-In. The button used to disappear entirely at that moment, which looks like the app dropping a
            control mid-hand; it stays put, greyed, and says why. */}
        <TouchableOpacity
          style={[
            styles.btn, styles.btnOutline, { borderColor: theme.accent },
            (busy || !canRaise) && styles.btnDisabled,
          ]}
          onPress={openRaisePanel}
          disabled={busy || !canRaise}
        >
          <Text style={[styles.btnText, { color: theme.accent, fontFamily: displayFont, fontWeight: 'normal' }]}>Raise</Text>
          {!canRaise && (
            <Text style={[styles.btnSubText, { color: theme.textSecondary }]}>{raiseAllowed ? 'all-in only' : 'call or fold'}</Text>
          )}
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.btn, styles.btnOutline, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }, (busy || !allInAllowed) && styles.btnDisabled]}
          onPress={onAllIn}
          disabled={busy || !allInAllowed}
        >
          <Text style={[styles.btnText, { color: theme.badgeBB, fontFamily: displayFont, fontWeight: 'normal' }]}>All-In</Text>
        </TouchableOpacity>
      </View>
      {canStraddle && (
        <TouchableOpacity style={[styles.straddleBtn, { borderColor: theme.accent }, busy && styles.btnDisabled]} onPress={onStraddle} disabled={busy}>
          <Text style={[styles.straddleText, { color: theme.accent, fontFamily: displayFont, fontWeight: 'normal' }]}>
            Post Straddle (<Text style={{ fontFamily: monoFont }}>${straddleAmount}</Text>)
          </Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

// Sizing follows the 44pt-minimum-touch-target rule throughout: these are the buttons people hammer mid-hand,
// often one-handed with the phone flat on a table, so every primary control is at least 48pt tall with full-width
// rows — no small centered pills where a mis-tap folds your hand.
const styles = StyleSheet.create({
  bar: { paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: 1 },
  row: { flexDirection: 'row', gap: 10 },
  btn: { flex: 1, minHeight: 48, paddingVertical: 14, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  btnOutline: { backgroundColor: 'transparent', borderWidth: 1 },
  btnDisabled: { opacity: 0.5 },
  btnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 16 },
  btnSubText: { fontSize: 10, fontWeight: '600', marginTop: 1 },
  straddleBtn: { marginTop: 10, minHeight: 44, paddingVertical: 10, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  straddleText: { fontWeight: '600', fontSize: 14 },
  raiseAmount: { fontSize: 32, fontWeight: '700', textAlign: 'center' },
  raiseRange: { fontSize: 12, textAlign: 'center', marginTop: 2, marginBottom: 6 },
  sliderRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  slider: { flex: 1, height: 44 },
  stepBtn: { width: 44, height: 44, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  stepBtnText: { fontSize: 22, fontWeight: '700', lineHeight: 24 },
  quickRow: { flexDirection: 'row', gap: 10, marginTop: 6, flexWrap: 'wrap' },
  quickBtn: { flexGrow: 1, flexBasis: '22%', minHeight: 44, paddingVertical: 11, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  quickBtnText: { fontWeight: '600', fontSize: 14 },
  raiseBtnRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12 },
  cancelBtn: { minHeight: 48, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  cancelText: { fontSize: 15 },
  // Confirm grows to fill the row: committing the raise is the dominant action here, and a wide target beats a
  // small right-aligned pill when the phone's lying flat on the table.
  confirmRaiseBtn: { flex: 1, minHeight: 48, paddingVertical: 13, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  confirmRaiseText: { fontWeight: '700', fontSize: 16 },
});
