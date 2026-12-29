import React, { useEffect, useState, useRef } from 'react';
import { View, Text, TouchableOpacity, Share } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { useLiveGame } from '../hooks/useLiveGame';
import { useSessionLink } from '../hooks/useSessionLink';
import LoadState from '../components/LoadState';
import { parseChipAmount } from '../lib/amounts';
import { useAuth } from '../contexts/AuthContext';
import { useDialog } from '../contexts/DialogContext';
import { useTheme } from '../contexts/ThemeContext';
import { captureGameState } from '../lib/pokerLogic';
import { startHand, claimSeat, addGuestPlayer, swapSeats, endSession } from '../lib/firestoreTransactions';
import Button from '../components/Button';
import Sheet from '../components/Sheet';
import { PhonePage, PageHeading, Field, Avatar, Notice, CopyCode } from '../components/PhoneUI';
import { INVITATIONS_ENABLED } from '../lib/features';
import { monoFont, displayFont } from '../theme/fonts';

// Guides players through seats and confirmed buy-ins before the first hand.
export default function LobbyScreen({
  route,
  navigation
}) {
  const {
    gameCode
  } = route.params;
  const {
    user
  } = useAuth();
  const {
    theme
  } = useTheme();
  const {
    alert
  } = useDialog();
  const {
    game,
    players,
    error: loadError,
    retry: retryLoad
  } = useLiveGame(gameCode);
  useSessionLink(user.uid, gameCode, players.some(player => player.id === user.uid));
  const proposedSeatRef = useRef(false);
  const [claimSeatIndex, setClaimSeatIndex] = useState(null);
  const [claimBuyIn, setClaimBuyIn] = useState('');
  const [addModal, setAddModal] = useState(null); // { seatIndex }
  const [addName, setAddName] = useState('');
  const [addBuyIn, setAddBuyIn] = useState('');
  const [shareVisible, setShareVisible] = useState(false);
  const [addingAnother, setAddingAnother] = useState(false);
  const [formError, setFormError] = useState('');
  const [starting, setStarting] = useState(false);
  const [closing,setClosing]=useState(false),closingRef=useRef(false);
  const [seating, setSeating] = useState(false);
  const seatBusyRef = useRef(false);
  const [rearranging, setRearranging] = useState(false);
  const [selectedSeatIndex, setSelectedSeatIndex] = useState(null);
  useEffect(() => {
    if (game?.status === 'complete') navigation.replace('Settlement', {
      gameCode
    });else if (game?.status === 'active') {
      navigation.replace('GameTable', {
        gameCode
      });
    }
  }, [game?.status]);

  // Proposes one available seat and its buy-in once after a playing member enters the lobby.
  useEffect(() => {
    if (!route.params?.wantsSeat || proposedSeatRef.current || game?.status !== 'lobby' || !players.length) return;
    const member = players.find(player => player.id === user.uid);
    if (!member) return;
    proposedSeatRef.current = true;
    if (member.seatIndex != null) return;
    const seat = Array.from({
      length: game.seatCount
    }, (_, i) => i).find(i => !players.some(p => p.seatIndex === i));
    if (seat != null) {
      setClaimBuyIn(member.stack > 0 ? '0' : String(game.defaultBuyIn));
      setClaimSeatIndex(seat);
    }
  }, [game, players, user.uid, route.params?.wantsSeat]);
  if (loadError || !game) return <LoadState error={loadError} message="Loading game…" onRetry={retryLoad} onHome={() => navigation.navigate('Home')} />;
  const isHost = game.hostUid === user.uid;
  const me = players.find(p => p.id === user.uid);
  const seatedCount = players.filter(p => p.seatIndex != null).length;
  const seats = Array.from({
    length: game.seatCount
  }, (_, i) => i);
  const occupantOf = seatIndex => players.find(p => p.seatIndex === seatIndex);

  // A player who left mid-session (or was reset for some other reason) keeps their frozen stack on their doc —
  // rejoining shouldn't force a fresh buy-in on top of chips they never cashed out.
  const hasBankedStack = (me?.stack || 0) > 0;
  const isSeated = me?.seatIndex !== null && me?.seatIndex !== undefined;

  // Opens the claim-seat modal for an empty seat, defaulting the buy-in to the game's configured default (or to
  // 0 if the player already has banked chips to sit back down with).
  const openClaimSeat = seatIndex => {
    if (me?.seatIndex !== null && me?.seatIndex !== undefined) return;
    setFormError('');
    setClaimBuyIn(hasBankedStack ? '0' : String(game.defaultBuyIn));
    setClaimSeatIndex(seatIndex);
  };

  // Confirms the local player's seat choice and buy-in, writing their player doc.
  const confirmClaimSeat = async () => {
    let amt;
    try {
      amt = parseChipAmount(claimBuyIn, {
        allowZero: hasBankedStack,
        label: 'Buy-in'
      });
    } catch (e) {
      setFormError(e.message);
      return;
    }
    if (amt <= 0 && !hasBankedStack) {
      setFormError('Enter a buy-in amount greater than 0.');
      return;
    }
    if (amt < 0) {
      setFormError('Buy-in cannot be negative.');
      return;
    }
    if (occupantOf(claimSeatIndex)) {
      setFormError('Someone just took that seat. Choose another.');
      setClaimSeatIndex(null);
      return;
    }
    if (seatBusyRef.current) return;
    seatBusyRef.current = true;
    setSeating(true);
    try {
      await claimSeat(gameCode, user.uid, claimSeatIndex, amt);
      setClaimSeatIndex(null);
    } catch (e) {
      setFormError(e.message);
    } finally {
      seatBusyRef.current = false;
      setSeating(false);
    }
  };

  // Opens the host's add-guest-player modal for a chosen empty seat.
  const openAddPlayer = seatIndex => {
    setFormError('');
    setAddName('');
    setAddBuyIn(String(game.defaultBuyIn));
    setAddModal({
      seatIndex
    });
  };

  // Creates a guest player doc (no phone/auth session) directly into the chosen seat.
  const confirmAddPlayer = async () => {
    let amt;
    try {
      amt = parseChipAmount(addBuyIn, {
        label: 'Buy-in'
      });
    } catch (e) {
      setFormError(e.message);
      return;
    }
    if (!addName.trim()) {
      setFormError('Enter a name for this player.');
      return;
    }
    if (!amt || amt <= 0) {
      setFormError('Enter a buy-in amount greater than 0.');
      return;
    }
    if (occupantOf(addModal.seatIndex)) {
      setFormError('Someone just took that seat. Choose another.');
      setAddModal(null);
      return;
    }
    if (seatBusyRef.current) return;
    seatBusyRef.current = true;
    setSeating(true);
    try {
      await addGuestPlayer(gameCode, addModal.seatIndex, addName.trim(), amt);
      if (addingAnother) {
        const next = seats.find(i => i !== addModal.seatIndex && !occupantOf(i));
        if (next != null) {
          setAddName('');
          setAddBuyIn(String(game.defaultBuyIn));
          setAddModal({
            seatIndex: next
          });
        } else setAddModal(null);
      } else setAddModal(null);
    } catch (e) {
      setFormError(e.message);
    } finally {
      seatBusyRef.current = false;
      setSeating(false);
    }
  };

  // Handles a seat tap while the host's "Rearrange Seats" mode is on: first tap on an occupied seat selects it
  // (highlighted), a second tap on any other seat moves that player there — swapping with whoever's already in
  // the target seat if it's occupied, or just relocating if it's empty. Tapping the same seat again deselects.
  const handleRearrangeTap = async seatIndex => {
    if (selectedSeatIndex === null) {
      if (occupantOf(seatIndex)) setSelectedSeatIndex(seatIndex);
      return;
    }
    if (selectedSeatIndex === seatIndex) {
      setSelectedSeatIndex(null);
      return;
    }
    const playerA = occupantOf(selectedSeatIndex);
    const playerB = occupantOf(seatIndex);
    setSelectedSeatIndex(null);
    if (!playerA) {
      alert('Seating changed', 'Select the player again.');
      return;
    }
    if (seatBusyRef.current) return;
    seatBusyRef.current = true;
    setSeating(true);
    try {
      await swapSeats(gameCode, playerA.id, selectedSeatIndex, seatIndex, playerB?.id);
    } catch (e) {
      alert('Could not move seat', e.message);
    } finally {
      seatBusyRef.current = false;
      setSeating(false);
    }
  };

  // Runs the hand-start transaction and flips the game to active; all clients auto-navigate via their game doc listener.
  const handleStartGame = async () => {
    setStarting(true);
    try {
      const seatedIds = players.filter(p => p.seatIndex != null).map(p => p.id);
      await startHand(gameCode, seatedIds, captureGameState(game));
    } catch (e) {
      alert('Could not start game', e.message);
    } finally {
      setStarting(false);
    }
  };
  // Lets a host close an unused lobby so an abandoned setup cannot prevent account deletion later.
  const confirmCloseTable=()=>alert('Close this table?','The table will finish with its current stacks. No cards have been played, and existing buy-ins remain visible in Results.',[{text:'Keep table',style:'cancel'},{text:'Close table',style:'destructive',onPress:async()=>{
    if(closingRef.current)return;closingRef.current=true;setClosing(true);
    try{await endSession(gameCode,captureGameState(game));}catch(error){alert('Could not close table',error.message);}finally{closingRef.current=false;setClosing(false);}
  }}]);
  const emptySeats = seats.filter(i => !occupantOf(i));
  // Opens the native share sheet with the table code and app link.
  const shareGame = () => Share.share({
    message: `Join my ChipTally table. Code: ${gameCode}\nchiptally://join/${gameCode}`
  }).catch(e => alert('Could not share', e.message));
  return <PhonePage footer={isHost ? <><Notice message={seatedCount < 2 ? 'Seat at least two players to start.' : rearranging ? 'Tap a player, then their destination seat.' : `${seatedCount} players ready for the first hand.`} /><Button label={rearranging ? 'Finish arranging seats' : 'Start first hand'} busy={starting} disabled={seating || closing || !rearranging && seatedCount < 2} onPress={rearranging ? () => {
      setRearranging(false);
      setSelectedSeatIndex(null);
    } : handleStartGame} /></> : <Notice message="Your host will start when everyone is seated." />}>
    <PageHeading eyebrow="STEP 2 OF 2" title="Bring everyone in" detail={`${seatedCount} of ${game.seatCount} seats filled · Blinds ${game.smallBlind}/${game.bigBlind}`} />
    <Button variant="secondary" label={`Invite to table ${gameCode}`} onPress={() => setShareVisible(true)} style={{
      marginBottom: 20
    }} />
    {!isSeated && <View style={{
      backgroundColor: theme.accentSoft,
      padding: 18,
      borderRadius: 16,
      marginBottom: 20,
      gap: 12
    }}><Text style={{
        color: theme.text,
        fontFamily: displayFont,
        fontSize: 20
      }}>{emptySeats.length ? 'Confirm your seat' : 'The table is full'}</Text><Text style={{
        color: theme.textSecondary,
        lineHeight: 21
      }}>{emptySeats.length ? isHost && !route.params?.wantsSeat ? 'Hosting only? You can leave your seat open, or join below.' : 'Choose a seat below. Your buy-in is confirmed before chips are added.' : 'You can watch while you wait for a seat to open.'}</Text>{emptySeats.length > 0 && <Button label="Choose my seat" onPress={() => openClaimSeat(emptySeats[0])} />}</View>}
    {isHost && <View style={{
      flexDirection: 'row',
      gap: 10,
      marginBottom: 20
    }}><Button style={{
        flex: 1
      }} variant="secondary" label="Add guest" disabled={!emptySeats.length || seating} onPress={() => {
        setAddingAnother(false);
        openAddPlayer(emptySeats[0]);
      }} /><Button style={{
        flex: 1
      }} variant="secondary" label={rearranging ? 'Cancel arranging' : 'Edit seats'} disabled={seating} onPress={() => {
        setRearranging(!rearranging);
        setSelectedSeatIndex(null);
      }} /></View>}
    {rearranging && <Notice message={selectedSeatIndex == null ? 'Select the player you want to move.' : 'Select their new seat. Occupied seats will swap.'} />}
    {!addModal && claimSeatIndex === null && <Notice error message={formError} />}
    {seats.map(i => {
      const p = occupantOf(i),
        selected = selectedSeatIndex === i;
      return <TouchableOpacity key={i} accessibilityRole="button" accessibilityLabel={`Seat ${i + 1}, ${p ? p.displayName : 'empty'}`} accessibilityState={{
        selected,
        disabled: seating || !rearranging && (!!p || isSeated)
      }} disabled={seating || closing || !rearranging && (!!p || isSeated)} onPress={() => rearranging ? handleRearrangeTap(i) : openClaimSeat(i)} style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        padding: 16,
        minHeight: 80,
        borderRadius: 16,
        marginBottom: 10,
        backgroundColor: p ? theme.surface : theme.surfaceAlt,
        borderWidth: 1,
        borderColor: selected ? theme.accent : theme.border
      }}>
        {p ? <Avatar name={p.displayName} photoURL={p.photoURL} size={42} /> : <View style={{
          width: 42,
          height: 42,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: 21,
          borderWidth: 1,
          borderColor: theme.border
        }}><Text style={{
            color: theme.textSecondary,
            fontFamily: monoFont
          }}>{i + 1}</Text></View>}
        <View style={{
          flex: 1
        }}><Text numberOfLines={1} style={{
            color: theme.text,
            fontFamily: displayFont,
            fontSize: 17
          }}>{p ? `${p.displayName}${p.id === user.uid ? ' · you' : ''}` : `Seat ${i + 1}`}</Text><Text style={{
            color: theme.textSecondary,
            fontSize: 13,
            marginTop: 5
          }}>{p ? <Text style={{
              fontFamily: monoFont
            }}>Buy-in {p.totalBuyIn} · Stack {p.stack}</Text> : rearranging ? 'Available destination' : 'Available'}</Text></View>
        {!p && !isSeated && !rearranging && <Text style={{
          color: theme.accent
        }}>Select</Text>}
      </TouchableOpacity>;
    })}
    {isHost && <Button variant="danger" label="Close this table" busy={closing} disabled={seating||starting} onPress={confirmCloseTable} style={{marginTop:20}} />}
    <Sheet visible={shareVisible} title="Invite your table" onClose={() => setShareVisible(false)} footer={<Button label="Share game code" onPress={shareGame} />}>{INVITATIONS_ENABLED && isHost && <Button variant="secondary" label="Invite friends or a group" onPress={()=>{setShareVisible(false);navigation.navigate('Invite',{kind:'game',targetId:gameCode,targetName:`Table ${gameCode}`});}} />}<CopyCode code={gameCode} /><Text selectable style={{
        color: theme.accent,
        fontFamily: monoFont,
        fontSize: 36,
        textAlign: 'center',
        letterSpacing: 5
      }}>{gameCode}</Text><View style={{
        alignSelf: 'center',
        backgroundColor: theme.qrBackground,
        padding: 16,
        borderRadius: 16
      }}><QRCode value={`chiptally://join/${gameCode}`} size={160} backgroundColor={theme.qrBackground} /></View><Text style={{
        color: theme.textSecondary,
        lineHeight: 21,
        textAlign: 'center'
      }}>Friends can scan this code with their camera, or enter the game code in ChipTally.</Text></Sheet>
    <Sheet visible={claimSeatIndex !== null} title="Your seat & buy-in" onClose={() => {
      if (!seating) setClaimSeatIndex(null);
    }} footer={<Button label="Confirm seat & buy-in" busy={seating} onPress={confirmClaimSeat} />}>
      <Text style={{
        color: theme.textSecondary
      }}>Choose your seat</Text><View style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8
      }}>{emptySeats.map(i => <Button key={i} variant={claimSeatIndex === i ? 'primary' : 'secondary'} label={`${i + 1}`} onPress={() => setClaimSeatIndex(i)} />)}</View><Field numeric label="Buy-in · chips" value={claimBuyIn} onChangeText={setClaimBuyIn} keyboardType="number-pad" />
      <Text style={{
        color: theme.textSecondary,
        fontFamily: monoFont
      }}>Current {me?.stack || 0} + added {Number(claimBuyIn) || 0} = stack {(me?.stack || 0) + (Number(claimBuyIn) || 0)}</Text><Notice message={hasBankedStack ? 'Your existing chips stay with you. Enter 0 to sit back down without adding more.' : null} /><Notice error message={formError} />
    </Sheet>
    <Sheet visible={!!addModal} title="Add a guest" onClose={() => {
      if (!seating) setAddModal(null);
    }} footer={<Button label={addingAnother ? 'Add & continue' : 'Add guest'} busy={seating} onPress={confirmAddPlayer} />}>
      <Text style={{
        color: theme.textSecondary
      }}>Guests don’t need an account. You manage their turns.</Text><Field label="Player name" value={addName} onChangeText={setAddName} autoComplete="name" /><Field numeric label="Buy-in · chips" value={addBuyIn} onChangeText={setAddBuyIn} keyboardType="number-pad" /><Text style={{
        color: theme.textSecondary
      }}>Seat {addModal ? addModal.seatIndex + 1 : ''}</Text><Button variant="secondary" label={addingAnother ? 'Add another afterward: on' : 'Add another afterward: off'} onPress={() => setAddingAnother(!addingAnother)} /><Notice error message={formError} />
    </Sheet>
  </PhonePage>;
}
