import React from 'react';
import { View, Text, ScrollView, Image, StyleSheet } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useTableEffects } from '../hooks/useTableEffects';
import { displayFont, monoFont } from '../theme/fonts';
import { buildTableLayout } from '../lib/tableLayout';
import Seat from './Seat';
import PotDisplay from './PotDisplay';
import TableSurface from './TableSurface';
import { ChipFlight, Dealer, TurnLight } from './TableMotion';

function TableBoard({ game, players, width, height, userId, chipLeaderId, onGuestPress, confirmed, sound }) {
  const { theme } = useTheme();
  const reduced = useReducedMotion();
  const events = useTableEffects(game, players, confirmed, sound);
  const viewer = players.find(p => p.id === userId)?.seatIndex ?? 0;
  const boardWidth = Math.max(320, width);
  const boardHeight = Math.max(width < 560 || height > width ? 380 : 248, height);
  const { positions, seatWidth, seatHeight, portrait, compact } =
    buildTableLayout(game.seatCount, boardWidth, boardHeight, viewer);
  const insetX = boardWidth * (portrait ? 0.075 : 0.068);
  const insetY = portrait ? 33 : Math.min(42, boardHeight * 0.105);
  const center = { x: boardWidth / 2, y: boardHeight / 2 };
  const coords = index => positions.find(p => p.index === index);
  const turn = coords(game.currentTurnSeatIndex);
  const dealer = coords(game.dealerSeatIndex);
  const bySeat = new Map(players.map(p => [p.seatIndex, p]));
  const anchor = pos => ({ x: pos.left + seatWidth / 2, y: pos.top + seatHeight / 2 });
  const winners = events.filter(e => e.type === 'award').map(e => e.seat);
  const winner = winners.length === 1 && bySeat.get(winners[0]);

  return <ScrollView horizontal scrollEnabled={width < boardWidth} bounces={false} style={styles.fill}>
    <ScrollView bounces={false} style={{ width: boardWidth }}>
      <View style={{ width: boardWidth, height: boardHeight }}>
        <View pointerEvents="none" style={{ position: 'absolute', left: insetX, top: insetY }}>
          <TableSurface width={boardWidth - insetX * 2} height={boardHeight - insetY * 2} />
        </View>
        {turn && <TurnLight {...anchor(turn)} />}
        <View pointerEvents="none" style={styles.pot}>
          {winners.length ? <View style={styles.celebration} accessibilityLiveRegion="polite">
            <Image source={require('../assets/chip-stack.png')} resizeMode="contain" style={styles.prize} />
            <Text numberOfLines={1} style={[styles.winner, { color: theme.tableAccent }]}>
              {winner ? winner.id === userId ? 'You won' : `${winner.displayName} won` : 'Pot split'}
            </Text>
          </View> : <PotDisplay pot={game.pot} compact={boardHeight < 288}
            currentBetToMatch={game.currentStreet && turn ? game.currentBetToMatch : 0} />}
        </View>
        {positions.map(({ index, left, top, betLeft, betTop }) => {
          const player = bySeat.get(index);
          return <React.Fragment key={index}>
            <View style={{ position: 'absolute', left, top, width: seatWidth, height: seatHeight }}>
              {player ? <Seat player={player} compact={compact} narrow={seatWidth < 112} small={seatWidth < 88}
                inHand={!!game.currentStreet} isDealer={game.dealerSeatIndex === index}
                isSB={game.sbSeatIndex === index} isBB={game.bbSeatIndex === index}
                isTurn={game.currentTurnSeatIndex === index} awarded={winners.includes(index)}
                isMe={player.id === userId} isChipLeader={player.id === chipLeaderId}
                toCall={game.currentStreet ? Math.max(0, game.currentBetToMatch - player.currentStreetBet) : 0}
                onGuestPress={onGuestPress} />
                : <View style={[styles.empty, { borderColor: theme.railLight, backgroundColor: theme.surface }]}>
                  <Text style={{ color: theme.textSecondary, fontFamily: monoFont, fontSize: 12 }}>Seat {index + 1}</Text>
                </View>}
            </View>
            {!!player?.currentStreetBet && !player.isFolded && <View pointerEvents="none"
              style={[styles.bet, { left: betLeft, top: betTop, backgroundColor: theme.seatGlass }]}>
              {player.currentStreetBet < 1000 && <Image source={require('../assets/spade.png')} style={styles.chip} />}
              <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.betText, { color: theme.text }]}>{player.currentStreetBet}</Text>
            </View>}
          </React.Fragment>;
        })}
        {dealer && <Dealer x={dealer.left + 2} y={dealer.top} />}
        {!reduced && events.map(({ type, seat }) => {
          const pos = coords(seat);
          if (!pos) return null;
          const bet = { x: pos.betLeft + 28, y: pos.betTop + 11 };
          const origin = anchor(pos);
          let from = origin, to = bet;
          if (type === 'sweep') { from = bet; to = center; }
          if (type === 'award') { from = center; to = origin; }
          if (type === 'rebuy') { from = { x: origin.x, y: origin.y + 38 }; to = origin; }
          return <ChipFlight key={type + '-' + seat} type={type} from={from} to={to} />;
        })}
      </View>
    </ScrollView>
  </ScrollView>;
}

export default React.memo(TableBoard);

const styles = StyleSheet.create({
  fill: { flex: 1 },
  pot: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  celebration: { alignItems: 'center', maxWidth: 144 },
  prize: { width: 42, height: 38 },
  winner: { fontFamily: displayFont, fontSize: 17 },
  bet: { position: 'absolute', width: 56, height: 22, borderRadius: 12, flexDirection: 'row',
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, gap: 3 },
  chip: { width: 17, height: 17 },
  betText: { flexShrink: 1, fontFamily: monoFont, fontSize: 13 },
  empty: { flex: 1, opacity: 0.78, borderWidth: 1, borderRadius: 16, justifyContent: 'center', alignItems: 'center' },
});
