import React, { useState, useCallback, useRef } from 'react';
import { View, Text, TouchableOpacity, Share } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import LoadState from '../components/LoadState';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from '../contexts/AuthContext';
import { useDialog } from '../contexts/DialogContext';
import { useTheme } from '../contexts/ThemeContext';
import Button from '../components/Button';
import Sheet from '../components/Sheet';
import { PhonePage, PageHeading, Field, Avatar, Notice, CopyCode, BottomNav } from '../components/PhoneUI';
import { INVITATIONS_ENABLED } from '../lib/features';
import { displayFont, monoFont } from '../theme/fonts';
import { ensureFriendCode, findUidByFriendCode } from '../lib/friendCode';
import { listMyFriendships, sendFriendRequest, respondToFriendRequest, removeFriendship } from '../lib/friendships';

// Presents invitations, requests and friends with consistent avatars and phone-sized controls.
export default function FriendsScreen({
  navigation
}) {
  const {
    user
  } = useAuth();
  const {
    theme
  } = useTheme();
  const {
    alert
  } = useDialog();
  const [addVisible, setAddVisible] = useState(false);
  const [personMenu, setPersonMenu] = useState(null);
  const [message, setMessage] = useState('');
  const [requestError, setRequestError] = useState('');
  const [friendCode, setFriendCode] = useState(null);
  const [codeInput, setCodeInput] = useState('');
  const [sending, setSending] = useState(false);
  const [friendships, setFriendships] = useState([]);
  const [profiles, setProfiles] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const busyRef = useRef(false);

  // Reloads the friendships list plus a display-name/photo lookup for everyone involved in them.
  const loadFriendships = useCallback(async () => {
    if (!user) return;
    const list = await listMyFriendships(user.uid);
    setFriendships(list);
    const otherUids = [...new Set(list.map(f => f.members.find(m => m !== user.uid)))];
    const entries = await Promise.all(otherUids.map(async uid => {
      const snap = await getDoc(doc(db, 'publicProfiles', uid));
      return [uid, snap.data() || {}];
    }));
    setProfiles(Object.fromEntries(entries));
  }, [user]);
  useFocusEffect(useCallback(() => {
    if (!user || user.isAnonymous) {
      setLoading(false);
      return undefined;
    }
    setLoading(true);
    setLoadError(null);
    (async () => {
      try {
        setFriendCode(await ensureFriendCode(user.uid));
        await loadFriendships();
      } catch (e) {
        setLoadError(e);
      } finally {
        setLoading(false);
      }
    })();
  }, [user?.uid, user?.isAnonymous, loadFriendships, attempt]));
  const handleSendRequest = async () => {
    if (!codeInput.trim()) {
      setRequestError('Enter your friend’s code.');
      return;
    }
    if (busyRef.current) return;
    busyRef.current = true;
    setSending(true);
    setRequestError('');
    try {
      const otherUid = await findUidByFriendCode(codeInput);
      if (!otherUid) {
        setRequestError('No account with that code. Check with your friend.');
        return;
      }
      if (otherUid === user.uid) {
        setRequestError('That’s your code. Share it with a friend instead.');
        return;
      }
      const created = await sendFriendRequest(user.uid, otherUid);
      setCodeInput('');
      await loadFriendships();
      setAddVisible(false);
      setMessage(created ? 'Request sent. Your friend can accept it in Friends.' : 'You’re already connected or have a pending request.');
    } catch (e) {
      setRequestError(e.message);
    } finally {
      busyRef.current = false;
      setSending(false);
    }
  };

  // Runs a friendship mutation once and reports failures before refreshing the list.
  const runFriendAction = async action => {
    if (busyRef.current) return;
    busyRef.current = true;
    setSending(true);
    try {
      await action();
      await loadFriendships();
    } catch (e) {
      alert('Could not update friendship', e.message);
    } finally {
      busyRef.current = false;
      setSending(false);
    }
  };
  // Accepts a pending request using the shared failure handling.
  const handleAccept = friendshipId => runFriendAction(() => respondToFriendRequest(friendshipId, true));
  // Declines a pending request using the shared failure handling.
  const handleDecline = friendshipId => runFriendAction(() => respondToFriendRequest(friendshipId, false));
  // Confirms removal before deleting a friendship.
  const handleRemove = (friendshipId, name) => {
    alert('Remove Friend', `Remove ${name} from your friends?`, [{
      text: 'Cancel',
      style: 'cancel'
    }, {
      text: 'Remove',
      style: 'destructive',
      onPress: () => runFriendAction(() => removeFriendship(friendshipId))
    }]);
  };
  if (user?.isAnonymous) return <PhonePage footer={<BottomNav navigation={navigation} active="Friends" />}><PageHeading title="Keep your people close" detail="Create an account so friends can find you and compare the nights you’ve played together." /><Button label="Create account" onPress={() => navigation.navigate('Profile', {
      createAccount: true
    })} /><Button variant="secondary" label="Back to Home" onPress={() => navigation.navigate('Home')} style={{
      marginTop: 12
    }} /></PhonePage>;
  if (loadError && !friendships.length) return <LoadState error={loadError} onRetry={() => setAttempt(n => n + 1)} />;
  const incoming = friendships.filter(f => f.status === 'pending' && f.requestedBy !== user.uid);
  const outgoing = friendships.filter(f => f.status === 'pending' && f.requestedBy === user.uid);
  const accepted = friendships.filter(f => f.status === 'accepted');
  const nameOf = f => profiles[f.members.find(m => m !== user.uid)]?.displayName || 'Unknown';
  const otherUidOf = f => f.members.find(m => m !== user.uid);

  // Shares the user's invitation code through the native phone share sheet.
  const shareCode = () => Share.share({
    message: `Add me on ChipTally. My friend code is ${friendCode}.`
  }).catch(e => alert('Could not share', e.message));
  // Opens the friend's saved shared-session history without claiming direct winnings from them.
  const openFriend = f => navigation.navigate('FriendProfile', {
    friendUid: otherUidOf(f),
    name: nameOf(f),
    photoURL: profiles[otherUidOf(f)]?.photoURL || null
  });
  // Renders one identity row with a full-size context action.
  const personRow = (f, kind) => <View key={f.id} style={{
    padding: 16,
    borderRadius: 16,
    backgroundColor: theme.surface,
    marginBottom: 10,
    gap: 14
  }}><View style={{
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12
    }}><Avatar name={nameOf(f)} photoURL={profiles[otherUidOf(f)]?.photoURL} /><TouchableOpacity accessibilityRole="button" accessibilityLabel={`View ${nameOf(f)} profile`} disabled={kind !== 'accepted'} onPress={() => openFriend(f)} style={{
        flex: 1,
        minHeight: 48,
        justifyContent: 'center'
      }}><Text numberOfLines={1} style={{
          color: theme.text,
          fontFamily: displayFont,
          fontSize: 18
        }}>{nameOf(f)}</Text>{kind === 'outgoing' && <Text style={{
          color: theme.textSecondary,
          marginTop: 4
        }}>Request pending</Text>}</TouchableOpacity>{kind === 'accepted' && <Button variant="secondary" label="•••" hint={`Options for ${nameOf(f)}`} onPress={() => setPersonMenu(f)} />}</View>{kind === 'incoming' && <View style={{
      flexDirection: 'row',
      gap: 10
    }}><Button style={{
        flex: 1
      }} variant="secondary" label="Decline" disabled={sending} onPress={() => handleDecline(f.id)} /><Button style={{
        flex: 1
      }} label="Accept" disabled={sending} onPress={() => handleAccept(f.id)} /></View>}</View>;
  return <PhonePage footer={<BottomNav navigation={navigation} active="Friends" />}>
    <PageHeading title="Your people" detail="Invite friends. Keep a record of the nights you share." />
    <View style={{
      padding: 20,
      backgroundColor: theme.surface,
      borderRadius: 18,
      gap: 14
    }}><Text style={{
        color: theme.textSecondary
      }}>Your friend code</Text><Text selectable style={{
        color: theme.accent,
        fontFamily: monoFont,
        fontSize: 32,
        letterSpacing: 4
      }}>{friendCode || '…'}</Text><CopyCode code={friendCode} /><Button variant="secondary" label="Share your code" disabled={!friendCode} onPress={shareCode} /><Button label="Add a friend" onPress={() => setAddVisible(true)} /></View>
    {INVITATIONS_ENABLED && <View style={{gap:10,marginTop:14}}><Button variant="secondary" label="Poker groups" onPress={()=>navigation.navigate('Groups')} /><Button variant="secondary" label="Invitation inbox" onPress={()=>navigation.navigate('Inbox')} /></View>}
    <Button variant="secondary" label="Friends leaderboard" onPress={() => navigation.navigate('Leaderboard')} style={{
      marginTop: 14
    }} />
    <Notice message={loading ? 'Refreshing your friends…' : message} /><Notice error message={loadError ? 'Could not refresh. Showing your last loaded friends.' : null} />
    {incoming.length > 0 && <><SectionTitle label="Friend requests" />{incoming.map(f => personRow(f, 'incoming'))}</>}
    {outgoing.length > 0 && <><SectionTitle label="Sent requests" />{outgoing.map(f => personRow(f, 'outgoing'))}</>}
    <SectionTitle label={`Friends${accepted.length ? ` · ${accepted.length}` : ''}`} />
    {accepted.length ? accepted.map(f => personRow(f, 'accepted')) : !loading && <Notice message="Your next poker night starts with an invitation. Share your code or add a friend above." />}
    <Sheet visible={addVisible} title="Add a friend" onClose={() => {
      if (!sending) setAddVisible(false);
    }} footer={<Button label="Send friend request" busy={sending} onPress={handleSendRequest} />}><Field numeric label="Friend code" value={codeInput} onChangeText={setCodeInput} autoCapitalize="characters" placeholder="ABCD" error={requestError} /></Sheet>
    <Sheet visible={!!personMenu} title={personMenu ? nameOf(personMenu) : 'Friend options'} onClose={() => setPersonMenu(null)}><Button variant="secondary" label="View shared history" onPress={() => {
        openFriend(personMenu);
        setPersonMenu(null);
      }} /><Button variant="danger" label="Remove friend" disabled={sending} onPress={() => {
        handleRemove(personMenu.id, nameOf(personMenu));
        setPersonMenu(null);
      }} /></Sheet>
  </PhonePage>;
}
// Separates request and friend groups with a readable section heading.
function SectionTitle({
  label
}) {
  const {
    theme
  } = useTheme();
  return <Text style={{
    color: theme.text,
    fontFamily: displayFont,
    fontSize: 23,
    marginTop: 24,
    marginBottom: 16
  }}>{label}</Text>;
}
