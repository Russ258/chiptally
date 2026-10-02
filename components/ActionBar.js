import React, { useState } from 'react';
import { View, Text, Pressable, TextInput, StyleSheet, useWindowDimensions } from 'react-native';
import Slider from '@react-native-community/slider';
import { useTheme } from '../contexts/ThemeContext';
import { monoFont, displayFont } from '../theme/fonts';
import { parseChipAmount } from '../lib/amounts';
import Sheet from './Sheet';
import Button from './Button';

// Renders a betting action with a separate numeric line and accessible pressed and disabled feedback.
function ActionButton({ title, detail, onPress, disabled, primary, danger, compact }) {
  const { theme } = useTheme();
  return <Pressable accessibilityRole="button" accessibilityLabel={`${title}${detail ? ` ${detail}` : ''}`}
    accessibilityState={{disabled}} disabled={disabled} onPress={onPress}
    style={({pressed}) => [styles.action,compact&&{flexBasis:'45%'},{backgroundColor:primary?theme.tableAccent:theme.surfaceAlt,borderColor:primary?theme.tableAccent:theme.border,opacity:disabled?0.45:pressed?0.72:1}]}>
    <Text style={{color:primary?theme.tableAccentText:danger?theme.red:theme.text,fontFamily:displayFont,fontSize:17}}>{title}</Text>
    {!!detail && <Text style={{color:primary?theme.tableAccentText:theme.textSecondary,fontFamily:monoFont,fontSize:13,marginTop:3}}>{detail}</Text>}
  </Pressable>;
}

// Keeps betting controls visible and opens a separate raise builder with an explicit total and contribution preview.
export default function ActionBar({ toCall,canCheck,myStack,myStreetBet,minRaiseTotal,maxRaiseTotal,chipDenominations,
  canStraddle,straddleAmount,busy,raiseAllowed=true,allInAllowed=true,onFold,onCheck,onCall,onRaise,onAllIn,onStraddle,actorName }) {
  const { theme } = useTheme();
  const { width,height } = useWindowDimensions();
  const landscape = width > height;
  const [raiseOpen,setRaiseOpen] = useState(false);
  const [raiseValue,setRaiseValue] = useState(String(minRaiseTotal));
  const [error,setError] = useState(null);
  const step = chipDenominations?.[0] || 1;
  const canRaise = raiseAllowed && maxRaiseTotal > minRaiseTotal;
  const target = Number(raiseValue);
  const valid = Number.isSafeInteger(target) && target >= minRaiseTotal && target <= maxRaiseTotal;
  const match = myStreetBet + toCall;
  // Resets the amount and error when the player opens a new raise decision.
  const openRaise = () => { setRaiseValue(String(minRaiseTotal)); setError(null); setRaiseOpen(true); };
  // Applies one chip increment while keeping the raise total inside its legal range.
  const nudge = (amount) => { setRaiseValue(String(Math.max(minRaiseTotal,Math.min(maxRaiseTotal,(valid?target:minRaiseTotal)+amount)))); setError(null); };
  // Validates an exact whole-chip target before committing the raise to the transaction handler.
  const confirm = () => {
    try {
      const amount = parseChipAmount(raiseValue,{label:'Raise total'});
      if (amount < minRaiseTotal || amount > maxRaiseTotal) throw new Error(`Choose a total from $${minRaiseTotal} to $${maxRaiseTotal}.`);
      setRaiseOpen(false); onRaise(amount);
    } catch (cause) { setError(cause.message); }
  };
  return <>
    <View style={[styles.bar,landscape&&styles.landscapeBar,{backgroundColor:theme.surface,borderTopColor:theme.border}]}>
      <View style={[styles.context,landscape&&styles.landscapeContext]}><Text accessibilityLiveRegion="polite" style={{color:theme.text,fontFamily:displayFont,fontSize:16}}>{actorName?`${actorName}’s turn`:'Your turn'}</Text><Text style={{color:theme.textSecondary,fontFamily:monoFont,fontSize:12}}>{canCheck?'Check available':`${Math.min(toCall,myStack)} to call`}</Text></View>
      <View style={[styles.actions,landscape&&{flex:1},width<480 && styles.compact]}>
        <ActionButton compact={width<480} title="Fold" detail={landscape?null:"Leave this hand"} danger disabled={busy} onPress={onFold} />
        <ActionButton compact={width<480} title={canCheck?'Check':'Call'} detail={canCheck?(landscape?null:'No chips needed'):`$${Math.min(toCall,myStack)}${toCall>=myStack?' · all-in':''}`} disabled={busy} onPress={canCheck?onCheck:onCall} />
        <ActionButton compact={width<480} title="Raise" primary detail={canRaise?`To $${minRaiseTotal}+`:raiseAllowed?'All-in only':'Not reopened'} disabled={busy||!canRaise} onPress={openRaise} />
        <ActionButton compact={width<480} title="All-in" detail={`$${myStack}`} disabled={busy||!allInAllowed} onPress={onAllIn} />
      </View>
      {!raiseAllowed && !landscape && <Text style={{color:theme.textSecondary,fontSize:12,marginTop:8}}>The short all-in has not reopened your raise. You can call or fold.</Text>}
      {canStraddle && <Button variant="secondary" label={`Post straddle · $${straddleAmount}`} disabled={busy} onPress={onStraddle} style={{marginTop:landscape?0:8,...(landscape?{flexBasis:'100%'}:{})}} />}
    </View>
    <Sheet visible={raiseOpen} title="Build your raise" onClose={() => setRaiseOpen(false)}>
      <Text style={{color:theme.textSecondary}}>Raise to this total</Text>
      <TextInput accessibilityLabel="Raise total" keyboardType="number-pad" value={raiseValue} onChangeText={(text) => {setRaiseValue(text);setError(null);}}
        style={[styles.amountInput,{color:theme.text,borderColor:error?theme.red:theme.border,backgroundColor:theme.inputBg,fontFamily:monoFont}]} />
      <Text style={{color:theme.textSecondary,lineHeight:20,fontFamily:monoFont}}>Min ${minRaiseTotal} · Max ${maxRaiseTotal}</Text>
      {valid && <View style={[styles.preview,{backgroundColor:theme.accentSoft}]}><Text style={{color:theme.text}}>Add to pot <Text style={{fontFamily:monoFont}}>${target-myStreetBet}</Text></Text><Text style={{color:theme.text}}>Stack after <Text style={{fontFamily:monoFont}}>${maxRaiseTotal-target}</Text></Text><Text style={{color:theme.textSecondary}}>Raises the bet by <Text style={{fontFamily:monoFont}}>${target-match}</Text></Text></View>}
      <View style={styles.sliderRow}><Button label="−" variant="secondary" hint={`Decrease by ${step} chips`} onPress={() => nudge(-step)} disabled={busy || (valid && target<=minRaiseTotal)} /><Slider accessibilityLabel="Raise total slider" style={{flex:1,height:48}} minimumValue={minRaiseTotal} maximumValue={maxRaiseTotal} step={1} value={valid?target:minRaiseTotal} onValueChange={(value) => {setRaiseValue(String(Math.round(value)));setError(null);}} minimumTrackTintColor={theme.accent} maximumTrackTintColor={theme.border} thumbTintColor={theme.accent} /><Button label="+" variant="secondary" hint={`Increase by ${step} chips`} onPress={() => nudge(step)} disabled={busy || (valid && target>=maxRaiseTotal)} /></View>
      <View style={styles.chips}>{(chipDenominations||[]).map((amount) => <Button key={amount} variant="secondary" style={{flexGrow:1}} label={`+$${amount}`} onPress={() => nudge(amount)} disabled={busy || (valid && target>=maxRaiseTotal)} />)}</View>
      {!!error && <Text accessibilityRole="alert" style={{color:theme.red}}>{error}</Text>}
      <Button label={valid?`Raise to $${target}`:'Confirm raise'} disabled={busy} onPress={confirm} />
      <Button variant="secondary" label="Cancel" onPress={() => setRaiseOpen(false)} />
    </Sheet>
  </>;
}
const styles=StyleSheet.create({
  bar:{paddingHorizontal:16,paddingVertical:12,borderTopWidth:1},context:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',marginBottom:10,gap:12},
  landscapeBar:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:12,paddingHorizontal:12,paddingVertical:7},landscapeContext:{flexDirection:'column',alignItems:'flex-start',justifyContent:'center',width:105,marginBottom:0,gap:3},
  actions:{flexDirection:'row',gap:10},compact:{flexWrap:'wrap'},action:{flex:1,minWidth:82,minHeight:52,borderRadius:12,borderWidth:1,alignItems:'center',justifyContent:'center',padding:8},
  amountInput:{minHeight:64,borderWidth:1,borderRadius:12,paddingHorizontal:16,fontSize:30},preview:{padding:16,borderRadius:12,gap:8},sliderRow:{flexDirection:'row',alignItems:'center',gap:10},chips:{flexDirection:'row',flexWrap:'wrap',gap:8},
});
