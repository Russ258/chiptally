import React from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { monoFont } from '../theme/fonts';
import { buildTableLayout } from '../lib/tableLayout';
import { Arrival } from './Motion';
import Seat from './Seat';
import PotDisplay from './PotDisplay';
import TableSurface from './TableSurface';

// Keeps two to nine fixed seats around the felt with separate betting markers and a readable central pot.
function TableBoard({game,players,width,height,userId,chipLeaderId,onGuestPress}) {
  const {theme} = useTheme();
  const boardWidth=Math.max(620,width);
  const inset = Math.min(6, Math.max(0, (height - 248) / 2));
  const boardHeight = Math.max(248, height - inset * 2);
  const {positions,seatWidth,seatHeight}=buildTableLayout(game.seatCount,boardWidth,boardHeight);
  const compact=boardHeight<300;
  return <ScrollView horizontal scrollEnabled={width<620} bounces={false} style={{flex:1}} contentContainerStyle={{flexGrow:1}}>
    <ScrollView bounces={false} style={{width:boardWidth}} contentContainerStyle={{minHeight:boardHeight}}>
      <View style={{width:boardWidth,height:boardHeight,marginVertical:inset}}>
        <View pointerEvents="none" style={{position:'absolute',left:seatWidth/2,top:seatHeight*0.4,right:seatWidth/2,bottom:seatHeight*0.4}}><TableSurface /></View>
        <View pointerEvents="none" style={styles.pot}><PotDisplay pot={game.pot} street={game.currentStreet}
          currentBetToMatch={game.currentStreet && game.currentTurnSeatIndex != null ? game.currentBetToMatch : 0} compact={compact} /></View>
        {positions.map((position,index) => {
          const player=players.find((item) => item.seatIndex===index);
          return <React.Fragment key={index}>
            <View style={{position:'absolute',left:position.left,top:position.top,width:seatWidth,height:seatHeight}}>
              {player?<Seat compact={compact} player={player} inHand={!!game.currentStreet} isDealer={game.dealerSeatIndex===index}
                isSB={game.sbSeatIndex===index} isBB={game.bbSeatIndex===index} isTurn={game.currentTurnSeatIndex===index}
                isMe={player.id===userId} isChipLeader={player.id===chipLeaderId}
                toCall={game.currentStreet?Math.max(0,game.currentBetToMatch-player.currentStreetBet):0}
                onGuestPress={onGuestPress} />
                :<View style={[styles.empty,{borderColor:theme.border}]}><Text style={{color:theme.textSecondary,fontSize:12}}>Seat {index+1}</Text></View>}
            </View>
            {!!player?.currentStreetBet && <View pointerEvents="none" style={[styles.bet,{left:position.betLeft,top:position.betTop}]}>
              <Arrival change={player.currentStreetBet} style={styles.wager}
                x={(position.left + seatWidth / 2 - position.betLeft - 22) * 0.6}
                y={(position.top + seatHeight / 2 - position.betTop) * 0.6}>
                <View style={[styles.chip, { borderColor: theme.tableAccent, backgroundColor: theme.feltDark }]} />
                <Text style={{ color: theme.text, fontFamily: monoFont, fontSize: 13, fontWeight: '700' }}>{player.currentStreetBet}</Text>
              </Arrival>
            </View>}
          </React.Fragment>;
        })}
      </View>
    </ScrollView>
  </ScrollView>;
}
export default React.memo(TableBoard);

const styles=StyleSheet.create({
  pot:{...StyleSheet.absoluteFillObject,alignItems:'center',justifyContent:'center'},
  bet: {position:'absolute'},
  wager:{flexDirection:'row',alignItems:'center',gap:5,minHeight:22},
  chip:{width:12,height:12,borderRadius:6,borderWidth:2},
  empty:{alignSelf:'center',marginTop:8,minWidth:64,minHeight:44,borderRadius:22,borderWidth:1,justifyContent:'center',alignItems:'center'},
});
