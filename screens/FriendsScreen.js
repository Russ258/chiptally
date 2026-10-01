import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView, Image,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import LoadState from '../components/LoadState';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from '../contexts/AuthContext';
import { useDialog } from '../contexts/DialogContext';
import { useTheme } from '../contexts/ThemeContext';
import { displayFont, monoFont } from '../theme/fonts';
import { ensureFriendCode, findUidByFriendCode } from '../lib/friendCode';
import { listMyFriendships, sendFriendRequest, respondToFriendRequest, removeFriendship } from '../lib/friendships';

export default function FriendsScreen({ navigation }) {
  const { user } = useAuth();
  const { theme } = useTheme();
  const { alert } = useDialog();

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

    const otherUids = [...new Set(list.map((f) => f.members.find((m) => m !== user.uid)))];
    const entries = await Promise.all(otherUids.map(async (uid) => {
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
    if (!codeInput.trim()) return;
    if (busyRef.current) return;
    busyRef.current = true;
    setSending(true);
    try {
      const otherUid = await findUidByFriendCode(codeInput);
      if (!otherUid) {
        alert('Not found', 'No account with that friend code.');
        return;
      }
      if (otherUid === user.uid) {
        alert('That’s your code', 'Share it with a friend instead.');
        return;
      }
      const created = await sendFriendRequest(user.uid, otherUid);
      setCodeInput('');
      await loadFriendships();
      alert(created ? 'Request sent' : 'Already connected', created ? 'They’ll see it next time they open Friends.' : 'A friendship or request already exists.');
    } catch (e) {
      alert('Error', e.message);
    } finally {
      busyRef.current = false;
      setSending(false);
    }
  };

  // Runs a friendship mutation once and reports failures before refreshing the list.
  const runFriendAction = async (action) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setSending(true);
    try { await action(); await loadFriendships(); }
    catch (e) { alert('Could not update friendship', e.message); }
    finally { busyRef.current = false; setSending(false); }
  };
  // Accepts a pending request using the shared failure handling.
  const handleAccept = (friendshipId) => runFriendAction(() => respondToFriendRequest(friendshipId, true));
  // Declines a pending request using the shared failure handling.
  const handleDecline = (friendshipId) => runFriendAction(() => respondToFriendRequest(friendshipId, false));
  // Confirms removal before deleting a friendship.
  const handleRemove = (friendshipId, name) => {
    alert('Remove Friend', `Remove ${name} from your friends?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => runFriendAction(() => removeFriendship(friendshipId)) },
    ]);
  };

  if (user?.isAnonymous) {
    return (
      <View style={[styles.container, styles.centered, { backgroundColor: theme.background }]}>
        <Text style={[styles.emptyTitle, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>
          Create an account to add friends
        </Text>
        <Text style={[styles.emptyHint, { color: theme.textSecondary }]}>
          Friends and the leaderboard need a permanent account so people can find and stay connected with you.
        </Text>
        <TouchableOpacity style={[styles.ctaBtn, { backgroundColor: theme.accent }]} onPress={() => navigation.navigate('Profile')}>
          <Text style={[styles.ctaBtnText, { color: theme.accentText, fontFamily: displayFont, fontWeight: 'normal' }]}>Go to Profile</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (loadError) return <LoadState error={loadError} onRetry={() => setAttempt((value) => value + 1)} />;
  if (loading) {
    return (
      <View style={[styles.container, styles.centered, { backgroundColor: theme.background }]}>
        <Text style={{ color: theme.textSecondary }}>Loading…</Text>
      </View>
    );
  }

  const incoming = friendships.filter((f) => f.status === 'pending' && f.requestedBy !== user.uid);
  const outgoing = friendships.filter((f) => f.status === 'pending' && f.requestedBy === user.uid);
  const accepted = friendships.filter((f) => f.status === 'accepted');
  const nameOf = (f) => profiles[f.members.find((m) => m !== user.uid)]?.displayName || 'Unknown';
  const otherUidOf = (f) => f.members.find((m) => m !== user.uid);

  return (
    <ScrollView style={[styles.container, { backgroundColor: theme.background }]} contentContainerStyle={styles.scroll}>
      <View style={styles.codeBox}>
        <Text style={[styles.codeLabel, { color: theme.textSecondary }]}>Your friend code</Text>
        <Text style={[styles.code, { color: theme.accent, fontFamily: monoFont }]}>{friendCode}</Text>
      </View>

      <Text style={[styles.label, { color: theme.textSecondary }]}>Add a friend by code</Text>
      <View style={styles.addRow}>
        <TextInput
          style={[styles.input, styles.codeInput, { borderColor: theme.border, backgroundColor: theme.inputBg, color: theme.text }]}
          value={codeInput}
          onChangeText={setCodeInput}
          autoCapitalize="characters"
          placeholder="ABCD"
          placeholderTextColor={theme.textSecondary}
        />
        <TouchableOpacity style={[styles.sendBtn, { backgroundColor: theme.accent }]} onPress={handleSendRequest} disabled={sending}>
          <Text style={[styles.sendBtnText, { color: theme.accentText, fontFamily: displayFont, fontWeight: 'normal' }]}>
            {sending ? '…' : 'Send'}
          </Text>
        </TouchableOpacity>
      </View>

      {incoming.length > 0 && (
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>Requests</Text>
          {incoming.map((f) => (
            <View key={f.id} style={[styles.personRow, { backgroundColor: theme.surfaceAlt }]}>
              <PersonLabel name={nameOf(f)} photoURL={profiles[otherUidOf(f)]?.photoURL} theme={theme} />
              <View style={styles.requestActions}>
                <TouchableOpacity disabled={sending} onPress={() => handleDecline(f.id)}>
                  <Text style={[styles.declineText, { color: theme.red }]}>Decline</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.acceptBtn, { backgroundColor: theme.accent }]} disabled={sending} onPress={() => handleAccept(f.id)}>
                  <Text style={[styles.acceptText, { color: theme.accentText }]}>Accept</Text>
                </TouchableOpacity>
              </View>
            </View>
          ))}
        </View>
      )}

      {outgoing.length > 0 && (
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>Sent Requests</Text>
          {outgoing.map((f) => (
            <View key={f.id} style={[styles.personRow, { backgroundColor: theme.surfaceAlt }]}>
              <PersonLabel name={nameOf(f)} photoURL={profiles[otherUidOf(f)]?.photoURL} theme={theme} />
              <Text style={{ color: theme.textSecondary, fontSize: 12 }}>Pending</Text>
            </View>
          ))}
        </View>
      )}

      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>
          Friends {accepted.length > 0 ? `(${accepted.length})` : ''}
        </Text>
        {accepted.length === 0 ? (
          <Text style={{ color: theme.textSecondary }}>No friends yet — share your code above.</Text>
        ) : (
          accepted.map((f) => (
            <View key={f.id} style={[styles.personRow, { backgroundColor: theme.surfaceAlt }]}>
              <PersonLabel name={nameOf(f)} photoURL={profiles[otherUidOf(f)]?.photoURL} theme={theme} />
              <TouchableOpacity disabled={sending} onPress={() => handleRemove(f.id, nameOf(f))}>
                <Text style={{ color: theme.textSecondary, fontSize: 12 }}>Remove</Text>
              </TouchableOpacity>
            </View>
          ))
        )}
      </View>
    </ScrollView>
  );
}

// Small shared row: avatar (photo or initial) + name, reused across the requests/friends lists.
function PersonLabel({ name, photoURL, theme }) {
  return (
    <View style={styles.personLabel}>
      {photoURL ? (
        <Image source={{ uri: photoURL }} style={styles.avatar} />
      ) : (
        <View style={[styles.avatar, styles.avatarPlaceholder, { backgroundColor: theme.accent }]}>
          <Text style={styles.avatarInitial}>{(name || '?').charAt(0).toUpperCase()}</Text>
        </View>
      )}
      <Text style={[styles.personName, { color: theme.text }]}>{name}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  centered: { alignItems: 'center', justifyContent: 'center', padding: 24 },
  scroll: { padding: 24 },
  emptyTitle: { fontSize: 20, fontWeight: '700', textAlign: 'center', marginBottom: 8 },
  emptyHint: { fontSize: 14, textAlign: 'center', marginBottom: 24 },
  ctaBtn: { paddingVertical: 13, paddingHorizontal: 28, borderRadius: 8 },
  ctaBtnText: { fontSize: 15, fontWeight: '600' },
  codeBox: { alignItems: 'center', marginBottom: 24 },
  codeLabel: { fontSize: 12, marginBottom: 4 },
  code: { fontSize: 32, fontWeight: '700', letterSpacing: 6 },
  label: { fontSize: 12, marginBottom: 6, fontWeight: '500' },
  addRow: { flexDirection: 'row', gap: 10 },
  input: {
    flex: 1, height: 46, borderRadius: 6, paddingHorizontal: 14, fontSize: 15, borderWidth: 1,
  },
  codeInput: { letterSpacing: 3, fontWeight: '600' },
  sendBtn: { paddingHorizontal: 20, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  sendBtnText: { fontSize: 15, fontWeight: '600' },
  section: { marginTop: 28 },
  sectionTitle: { fontSize: 17, fontWeight: '700', marginBottom: 10 },
  personRow: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    borderRadius: 8, padding: 12, marginBottom: 8,
  },
  personLabel: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatar: { width: 32, height: 32, borderRadius: 16 },
  avatarPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  avatarInitial: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  personName: { fontSize: 14, fontWeight: '600' },
  requestActions: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  declineText: { fontSize: 13, fontWeight: '600' },
  acceptBtn: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 6 },
  acceptText: { fontSize: 13, fontWeight: '600' },
});
