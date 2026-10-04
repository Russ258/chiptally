import React from 'react';
import { View, Text, Image, StyleSheet, Pressable } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { monoFont, displayFont } from '../theme/fonts';
import { avatarColorFor } from '../lib/avatarColor';

// Presents a round player identity, readable chip stack and compact status without a surrounding card.
export default function Seat({player,isDealer,isSB,isBB,isTurn,isMe,isChipLeader,toCall=0,onPress,onLongPress,inHand=true,compact=false}) {
  const { theme } = useTheme();
  if (!player) return null;
  const controls = onPress || onLongPress;
  const status = !player.isActive||(!inHand&&player.stack<=0)?'Out':!inHand?'Ready':player.isFolded?'Folded':player.isAllIn?'All-in':isTurn?(isMe?'Your turn':'To act'):'';
  const badges=[isDealer?'D':null,isSB?'SB':null,isBB?'BB':null].filter(Boolean);
  return <Pressable disabled={!controls} onPress={onPress||onLongPress} onLongPress={onLongPress}
    accessibilityRole={controls?'button':undefined}
    accessibilityLabel={`${player.displayName}${isMe?', you':''}, stack ${player.stack} chips, bet ${player.currentStreetBet}, ${status}, ${badges.join(', ')}${isChipLeader?', chip leader':''}${toCall>0?`, ${Math.min(toCall,player.stack)} to call`:''}${controls?', player controls':''}`}
    style={({pressed}) => [styles.seat,{opacity:pressed?0.72:player.isFolded||!player.isActive?0.55:1}]}>
    <View style={styles.identity}>
      <View style={[styles.avatar,compact&&styles.smallAvatar,{borderColor:isTurn?theme.tableAccent:theme.railLight,backgroundColor:avatarColorFor(player.displayName,theme.tableAvatarPalette)}]}>
        {player.photoURL?<Image source={{uri:player.photoURL}} style={styles.photo} />:<Text style={{color:theme.tableAvatarText,fontFamily:displayFont,fontSize:compact?20:25}}>{player.displayName.trim().charAt(0).toUpperCase()||'?'}</Text>}
      </View>
      {badges.length>0 && <View style={[styles.badges,{backgroundColor:theme.surfaceAlt,borderColor:theme.border}]}><Text style={{color:isBB?theme.badgeBB:isSB?theme.badgeSB:theme.text,fontFamily:monoFont,fontSize:10}}>{badges.join('·')}</Text></View>}
      {!!controls && <Text style={[styles.menu,{color:theme.textSecondary}]}>•••</Text>}
    </View>
    <Text numberOfLines={1} style={{color:theme.text,fontFamily:displayFont,fontSize:compact?14:16,lineHeight:compact?18:21,maxWidth:'100%'}}>{player.displayName}</Text>
    <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={{color:theme.text,fontFamily:monoFont,fontSize:compact?20:23,lineHeight:compact?24:27,fontWeight:'700',maxWidth:'100%'}}>{player.stack}</Text>
    {!!status && <Text numberOfLines={1} style={{color:isTurn?theme.tableAccent:player.isAllIn?theme.red:theme.textSecondary,fontSize:11,lineHeight:13}}>{status}</Text>}
  </Pressable>;
}
const styles=StyleSheet.create({
  seat:{width:'100%',minHeight:89,alignItems:'center',justifyContent:'flex-start'},
  identity:{alignItems:'center',justifyContent:'center',minHeight:38,marginBottom:1},
  avatar:{width:44,height:44,borderRadius:22,borderWidth:2,overflow:'hidden',alignItems:'center',justifyContent:'center'},
  smallAvatar:{width:34,height:34,borderRadius:17},photo:{width:'100%',height:'100%'},
  badges:{position:'absolute',right:-12,bottom:0,borderRadius:8,borderWidth:1,paddingHorizontal:3,paddingVertical:1},
  menu:{position:'absolute',left:'100%',marginLeft:13,top:6,fontSize:11},
});
