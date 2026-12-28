import React, { useState } from 'react';
import { View, Text, TextInput, StyleSheet, useWindowDimensions } from 'react-native';
import Slider from '@react-native-community/slider';
import * as Haptics from 'expo-haptics';
import { useTheme } from '../contexts/ThemeContext';
import { monoFont, displayFont } from '../theme/fonts';
import { raisePresets } from '../lib/tableActions';
import { parseChipAmount } from '../lib/amounts';
import Sheet from './Sheet';
import Button from './Button';
import { Touch } from './Motion';

export default function ActionBar({ pot, toCall, canCheck, myStack, myStreetBet, minRaiseTotal, maxRaiseTotal,
  chipDenominations, canStraddle, straddleAmount, busy, raiseAllowed = true, allInAllowed = true,
  onFold, onCheck, onCall, onRaise, onAllIn, onStraddle, actorName }) {
  const { theme } = useTheme();
  const { width, height } = useWindowDimensions();
  const landscape = width > height && width >= 560;
  const [sheet, setSheet] = useState(null);
  const [raiseValue, setRaiseValue] = useState(String(minRaiseTotal));
  const [error, setError] = useState(null);
  const step = chipDenominations?.[0] || 1;
  const canRaise = raiseAllowed && maxRaiseTotal > minRaiseTotal;
  const call = Math.min(toCall, myStack);
  const target = Number(raiseValue);
  const valid = canRaise && /^\d+$/.test(raiseValue.trim()) && Number.isSafeInteger(target)
    && target >= minRaiseTotal && target <= maxRaiseTotal;
  const close = () => setSheet(null);
  const setAmount = text => { setRaiseValue(text); setError(null); };
  const select = amount => {
    Haptics.selectionAsync().catch(() => {});
    setAmount(String(Math.max(minRaiseTotal, Math.min(maxRaiseTotal, amount))));
  };
  const nudge = delta => select((valid ? target : minRaiseTotal) + delta);
  const confirm = () => {
    try {
      const amount = parseChipAmount(raiseValue, { label: 'Raise total' });
      if (amount < minRaiseTotal || amount > maxRaiseTotal) throw new Error(`Choose a total from ${minRaiseTotal} to ${maxRaiseTotal}.`);
      close();
      if (amount === maxRaiseTotal) onAllIn();
      else onRaise(amount);
    } catch (cause) { setError(cause.message); }
  };

  return <>
    <View style={[styles.bar, landscape && styles.wide]}>
      <View style={[styles.context, landscape && styles.wideContext]}>
        <Text accessibilityLiveRegion="polite" style={[styles.actor, { color: theme.text }]}>
          {actorName ? `Playing for ${actorName}` : 'Your turn'}
        </Text>
        <Text style={[styles.detail, { color: theme.textSecondary }]}>
          {canCheck ? 'Free check' : call === myStack ? 'Call is all-in' : `${(myStack - call).toLocaleString('en-US')} after call`}
        </Text>
      </View>
      <View style={[styles.row, landscape && styles.grow]}>
        <Button variant="danger" label="Fold" style={styles.action} disabled={busy} onPress={onFold} />
        <Button label={canCheck ? 'Check' : `Call ${call}`} style={[styles.action, { flex: 1.45 }]}
          disabled={busy} onPress={canCheck ? onCheck : onCall} />
        <Button variant="secondary" label="Raise" style={styles.action} disabled={busy || !canRaise}
          onPress={() => { setAmount(String(minRaiseTotal)); setSheet('raise'); }} />
        <Touch accessibilityRole="button" accessibilityLabel="More actions" disabled={busy}
          onPress={() => setSheet('more')} style={[styles.more, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}>
          <Text style={{ color: theme.text, letterSpacing: 1 }}>•••</Text>
        </Touch>
      </View>
    </View>
    {sheet === 'more' && <Sheet visible title="More actions" onClose={close}>
      {actorName && <Text style={{ color: theme.text }}>Playing for {actorName}</Text>}
      {canStraddle && <Button label={`Straddle ${straddleAmount}`} disabled={busy}
        onPress={() => { close(); onStraddle(); }} />}
      <Button variant="danger" label={`All-in ${myStack}`} disabled={busy || !allInAllowed}
        onPress={() => { close(); onAllIn(); }} />
      {!raiseAllowed && <Text style={{ color: theme.textSecondary }}>A short all-in hasn’t reopened your raise. You can call or fold.</Text>}
    </Sheet>}
    {sheet === 'raise' && <Sheet visible title={actorName ? `Raise for ${actorName}` : 'Build your raise'} onClose={close}
      footer={<Button label={valid ? target === maxRaiseTotal ? `All-in to ${target}` : `Raise to ${target}` : 'Confirm raise'}
        disabled={busy || !valid} onPress={confirm} />}>
      <View style={styles.row}>
        <TextInput accessibilityLabel="Raise total" keyboardType="number-pad" value={raiseValue} onChangeText={setAmount}
          style={[styles.input, { color: theme.text, borderColor: error ? theme.red : theme.border, backgroundColor: theme.inputBg }]} />
        <View style={styles.grow}>
          <Text style={[styles.detail, { color: theme.textSecondary }]}>Min {minRaiseTotal} · Max {maxRaiseTotal}</Text>
          {valid && <Text style={[styles.detail, { color: theme.accent }]}>
            Add {target - myStreetBet} · {maxRaiseTotal - target} left
          </Text>}
        </View>
      </View>
      <View style={styles.row}>
        <Button label="−" variant="secondary" style={styles.step} hint={`Decrease by ${step} chips`}
          onPress={() => nudge(-step)} disabled={busy || (valid && target <= minRaiseTotal)} />
        <Slider accessibilityLabel="Raise total slider" style={styles.slider} minimumValue={minRaiseTotal}
          maximumValue={maxRaiseTotal} step={1} value={valid ? target : minRaiseTotal}
          onValueChange={value => setAmount(String(Math.round(value)))} onSlidingComplete={() => Haptics.selectionAsync().catch(() => {})}
          minimumTrackTintColor={theme.accent} maximumTrackTintColor={theme.border} thumbTintColor={theme.accent} />
        <Button label="+" variant="secondary" style={styles.step} hint={`Increase by ${step} chips`}
          onPress={() => nudge(step)} disabled={busy || (valid && target >= maxRaiseTotal)} />
      </View>
      <View style={styles.presets}>
        {raisePresets(pot, toCall, myStreetBet, minRaiseTotal, maxRaiseTotal).map(([label, value]) =>
          <Button key={label} label={label} variant={value === target ? 'primary' : 'secondary'} style={styles.preset}
            hint={`Raise to ${value} chips`} disabled={busy} onPress={() => select(value)} />)}
      </View>
      <View style={styles.presets}>
        {chipDenominations.map(amount => <Button key={amount} variant="secondary" style={styles.preset}
          label={`+${amount}`} onPress={() => nudge(amount)} disabled={busy || (valid && target >= maxRaiseTotal)} />)}
      </View>
      {!!error && <Text accessibilityRole="alert" style={{ color: theme.red }}>{error}</Text>}
    </Sheet>}
  </>;
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  bar: { padding: 8, gap: 9 },
  wide: { flexDirection: 'row', alignItems: 'center' },
  context: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 5, paddingHorizontal: 6 },
  wideContext: { flexDirection: 'column', alignItems: 'flex-start', width: '23%', maxWidth: 196, gap: 2 },
  actor: { fontFamily: displayFont, fontSize: 15, flexShrink: 1 },
  detail: { fontSize: 12, fontFamily: monoFont, lineHeight: 18 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  action: { flex: 1, paddingHorizontal: 4, minHeight: 52 },
  more: { width: 44, minHeight: 52, borderWidth: 1, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  input: { flex: 0.75, minHeight: 54, borderWidth: 1, borderRadius: 14, paddingHorizontal: 10, fontFamily: monoFont, fontSize: 24 },
  slider: { flex: 1, height: 44 },
  step: { width: 44, minHeight: 44, paddingHorizontal: 4, paddingVertical: 6 },
  presets: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  preset: { flexGrow: 1, minHeight: 44, paddingHorizontal: 8, paddingVertical: 7 },
});
