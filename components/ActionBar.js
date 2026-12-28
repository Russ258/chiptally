import React, { useState } from 'react';
import { View, Text, TextInput, StyleSheet, useWindowDimensions } from 'react-native';
import Slider from '@react-native-community/slider';
import { useTheme } from '../contexts/ThemeContext';
import { monoFont, displayFont } from '../theme/fonts';
import { raisePresets } from '../lib/tableActions';
import { parseChipAmount } from '../lib/amounts';
import { LinearGradient } from 'expo-linear-gradient';
import { Touch } from './Motion';
import Sheet from './Sheet';
import Button from './Button';

// Renders a betting action with a separate numeric line and accessible pressed and disabled feedback.
function ActionButton({ title, detail, onPress, disabled, primary, danger, compact }) {
  const { theme } = useTheme();
  return <Touch accessibilityRole="button" accessibilityLabel={`${title}${detail ? ` ${detail}` : ''}`}
    accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
    style={[styles.action, compact && { flexBasis: '45%' }, {
      backgroundColor: primary ? theme.tableAccent : theme.surface,
      borderColor: primary ? theme.tableAccent : theme.border, opacity: disabled ? 0.45 : 1,
    }]}>
    <LinearGradient pointerEvents="none" colors={primary ? theme.metal : theme.sheen}
      style={StyleSheet.absoluteFill} end={{ x: 0.8, y: 1 }} />
    <Text style={{color:primary?theme.tableAccentText:danger?theme.red:theme.text,fontFamily:displayFont,fontSize:17}}>{title}</Text>
    {!!detail && <Text style={{color:primary?theme.tableAccentText:theme.textSecondary,fontFamily:monoFont,fontSize:13,marginTop:3}}>{detail}</Text>}
  </Touch>;
}

// Keeps betting controls visible and opens a separate raise builder with an explicit total and contribution preview.
export default function ActionBar({ pot,toCall,canCheck,myStack,myStreetBet,minRaiseTotal,maxRaiseTotal,chipDenominations,
  canStraddle,straddleAmount,busy,raiseAllowed=true,allInAllowed=true,onFold,onCheck,onCall,onRaise,onAllIn,onStraddle,actorName }) {
  const { theme } = useTheme();
  const { width,height } = useWindowDimensions();
  const landscape = width > height && width >= 560;
  const [raiseOpen,setRaiseOpen] = useState(false);
  const [raiseValue,setRaiseValue] = useState(String(minRaiseTotal));
  const [error,setError] = useState(null);
  const step = chipDenominations?.[0] || 1;
  const canRaise = raiseAllowed && maxRaiseTotal > minRaiseTotal;
  const target = Number(raiseValue);
  const valid = canRaise && /^\d+$/.test(raiseValue.trim()) && Number.isSafeInteger(target) && target >= minRaiseTotal && target <= maxRaiseTotal;
  const match = myStreetBet + toCall;
  // Resets the amount and error when the player opens a new raise decision.
  const openRaise = () => { setRaiseValue(String(minRaiseTotal)); setError(null); setRaiseOpen(true); };
  // Applies one chip increment while keeping the raise total inside its legal range.
  const nudge = (amount) => { setRaiseValue(String(Math.max(minRaiseTotal,Math.min(maxRaiseTotal,(valid?target:minRaiseTotal)+amount)))); setError(null); };
  // Validates an exact whole-chip target before committing the raise to the transaction handler.
  const confirm = () => {
    try {
      const amount = parseChipAmount(raiseValue,{label:'Raise total'});
      if (amount < minRaiseTotal || amount > maxRaiseTotal) throw new Error(`Choose a total from ${minRaiseTotal} to ${maxRaiseTotal}.`);
      setRaiseOpen(false);
      if (amount === maxRaiseTotal) onAllIn();
      else onRaise(amount);
    } catch (cause) { setError(cause.message); }
  };
  return <>
    <View style={[styles.bar,landscape&&styles.landscapeBar]}>
      <View style={[styles.context,landscape&&styles.landscapeContext]}><Text accessibilityLiveRegion="polite" style={{color:theme.accent,fontFamily:displayFont,fontSize:16}}>{actorName?`Playing for ${actorName}`:'Your turn'}</Text><Text style={{color:theme.textSecondary,fontFamily:monoFont,fontSize:12}}>{canCheck?'Check available':`${Math.min(toCall,myStack)} to call`}</Text></View>
      <View style={[styles.actions,landscape&&{flex:1}]}>
        <ActionButton compact={width<480} title="Fold" danger disabled={busy} onPress={onFold} />
        <ActionButton compact={width<480} primary title={canCheck?'Check':'Call'} detail={canCheck?null:`${Math.min(toCall,myStack)}${toCall>=myStack?' · all-in':''}`} disabled={busy} onPress={canCheck?onCheck:onCall} />
        <ActionButton compact={width<480 && !canStraddle} title="Raise" detail={canRaise?`To ${minRaiseTotal}+`:raiseAllowed?'All-in only':'Not reopened'} disabled={busy||!canRaise} onPress={openRaise} />
        <ActionButton compact={width<480 && !canStraddle} title="All-in" detail={`${myStack}`} disabled={busy||!allInAllowed} onPress={onAllIn} />
        {canStraddle && <ActionButton title="Straddle" detail={String(straddleAmount)}
          disabled={busy} onPress={onStraddle} />}
      </View>
      {!raiseAllowed && !landscape && <Text style={{color:theme.textSecondary,fontSize:12,marginTop:8}}>The short all-in has not reopened your raise. You can call or fold.</Text>}
    </View>
    {raiseOpen && <Sheet visible title="Build your raise" onClose={() => setRaiseOpen(false)} footer={<Button label={valid ? target === maxRaiseTotal ? `All-in to ${target}` : `Raise to ${target}` : 'Confirm raise'} disabled={busy || !valid} onPress={confirm} />}>
      <View style={styles.chips}>
        {raisePresets(pot, toCall, myStreetBet, minRaiseTotal, maxRaiseTotal).map(([label, value]) =>
          <Button key={label} label={label} variant="secondary" style={styles.preset}
            hint={`Raise to ${value} chips`} disabled={busy}
            onPress={() => { setRaiseValue(String(value)); setError(null); }} />)}
      </View>
      <Text style={{color:theme.textSecondary}}>Raise to this total</Text>
      <TextInput accessibilityLabel="Raise total" keyboardType="number-pad" value={raiseValue} onChangeText={(text) => {setRaiseValue(text);setError(null);}}
        style={[styles.amountInput,{color:theme.text,borderColor:error?theme.red:theme.border,backgroundColor:theme.inputBg,fontFamily:monoFont}]} />
      <Text style={{color:theme.textSecondary,lineHeight:20,fontFamily:monoFont}}>Min {minRaiseTotal} · Max {maxRaiseTotal}</Text>
      {valid && <View style={[styles.preview,{backgroundColor:theme.accentSoft}]}><Text style={{color:theme.text}}>Add to pot <Text style={{fontFamily:monoFont}}>{target-myStreetBet}</Text></Text><Text style={{color:theme.text}}>Stack after <Text style={{fontFamily:monoFont}}>{maxRaiseTotal-target}</Text></Text><Text style={{color:theme.textSecondary}}>{toCall>0?'Raises the bet by':'Bets'} <Text style={{fontFamily:monoFont}}>{target-match}</Text></Text></View>}
      <View style={styles.sliderRow}><Button label="−" variant="secondary" hint={`Decrease by ${step} chips`} onPress={() => nudge(-step)} disabled={busy || (valid && target<=minRaiseTotal)} /><Slider accessibilityLabel="Raise total slider" style={{flex:1,height:48}} minimumValue={minRaiseTotal} maximumValue={maxRaiseTotal} step={1} value={valid?target:minRaiseTotal} onValueChange={(value) => {setRaiseValue(String(Math.round(value)));setError(null);}} minimumTrackTintColor={theme.accent} maximumTrackTintColor={theme.border} thumbTintColor={theme.accent} /><Button label="+" variant="secondary" hint={`Increase by ${step} chips`} onPress={() => nudge(step)} disabled={busy || (valid && target>=maxRaiseTotal)} /></View>
      <View style={styles.chips}>{(chipDenominations||[]).map((amount) => <Button key={amount} variant="secondary" style={{flexGrow:1}} label={`+${amount}`} onPress={() => nudge(amount)} disabled={busy || (valid && target>=maxRaiseTotal)} />)}</View>
      {!!error && <Text accessibilityRole="alert" style={{color:theme.red}}>{error}</Text>}
    </Sheet>}
  </>;
}
const styles=StyleSheet.create({
  bar:{paddingHorizontal:16,paddingVertical:10},context:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',marginBottom:10,gap:12},
  landscapeBar:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:12,paddingHorizontal:12,paddingVertical:7},landscapeContext:{flexDirection:'column',alignItems:'flex-start',justifyContent:'center',width:112,marginBottom:0,gap:3},
  actions:{flexDirection:'row',gap:7,flexWrap:'wrap'},action:{flex:1,minWidth:78,minHeight:52,overflow:'hidden',borderRadius:15,borderWidth:1,alignItems:'center',justifyContent:'center',padding:8},
  preset: { flexGrow: 1, minHeight: 44, paddingHorizontal: 8, paddingVertical: 8 },
  amountInput:{minHeight:64,borderWidth:1,borderRadius:12,paddingHorizontal:16,fontSize:30},preview:{padding:16,borderRadius:12,gap:8},sliderRow:{flexDirection:'row',alignItems:'center',gap:10},chips:{flexDirection:'row',flexWrap:'wrap',gap:8},
});
