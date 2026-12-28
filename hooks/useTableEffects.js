import { useEffect, useRef, useState } from 'react';
import { useIsFocused } from '@react-navigation/native';
import { useAudioPlayer } from 'expo-audio';
import { tableEffects } from '../lib/tableEffects';

export function useTableEffects(game, players, confirmed, sound) {
  const focused = useIsFocused();
  const previous = useRef(null);
  const player = useAudioPlayer(sound ? require('../assets/chips.wav') : null);
  const [events, setEvents] = useState([]);
  useEffect(() => {
    // The player collection and game doc can arrive in either order. Only compare balanced revisions.
    if (!focused) {
      previous.current = null;
      return;
    }
    if (!confirmed) return;
    const last = previous.current;
    const next = tableEffects(last, game, players);
    if (last?.game.id === game.id && last.game.stateVersion === game.stateVersion && !next.length) return;
    previous.current = { game, players };
    if (next.length === 0 && last?.game.currentHandNumber === game.currentHandNumber && !game.currentStreet && !last.game.currentStreet) return;
    setEvents(next);
    if (next.length && sound) {
      player.volume = 0.42;
      player.seekTo(0).then(() => player.play()).catch(() => {});
    }
  }, [game, players, confirmed, player, sound, focused]);
  useEffect(() => {
    if (!events.length) return;
    const timer = setTimeout(() => setEvents([]), events.some(e => e.type === 'award') ? 1800 : 500);
    return () => clearTimeout(timer);
  }, [events]);
  return events;
}
