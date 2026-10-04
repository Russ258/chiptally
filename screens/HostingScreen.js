import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAuth } from '../contexts/AuthContext';
import { useHosting } from '../contexts/HostingContext';
import { useTheme } from '../contexts/ThemeContext';
import { canUseStorePurchases, loadHostingOffer, purchaseHosting, restoreHosting, storeHasHosting, hostingErrorMessage } from '../lib/hostingBilling';
import { PhonePage, PageHeading, Notice } from '../components/PhoneUI';
import ChipLogo from '../components/ChipLogo';
import Button from '../components/Button';
import { displayFont, monoFont } from '../theme/fonts';

// Explains the one-time host unlock and offers native purchase, restore and free joining on a portrait phone.
export default function HostingScreen({ navigation }) {
  const { user } = useAuth();
  const { active, refresh } = useHosting();
  const { theme } = useTheme();
  const [pkg, setPackage] = useState(null);
  const [storeOwned, setStoreOwned] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [attempt, setAttempt] = useState(0);
  const busyRef = useRef(false);
  const uidRef = useRef(user.uid);
  uidRef.current = user.uid;
  useEffect(() => {
    if (user.isAnonymous || !canUseStorePurchases) return;
    let current = true;
    setLoading(true);
    setError('');
    loadHostingOffer(user.uid).then(async offer => {
      if (!current) return;
      setPackage(offer.pkg);
      setStoreOwned(storeHasHosting(offer.customerInfo));
      if (storeHasHosting(offer.customerInfo)) await refresh();
    }).catch(e => { if (current) setError(hostingErrorMessage(e)); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [user.uid, user.isAnonymous, attempt, refresh]);

  // Completes one purchase, restore or verification attempt without automatically starting another checkout.
  const run = async kind => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    const uid = user.uid;
    try {
      if (kind === 'purchase') {
        const result = await purchaseHosting(uid, pkg);
        if (uidRef.current !== uid) return;
        if (result.alreadyUnlocked) {
          setMessage('Hosting is already unlocked for your account.');
          return;
        }
        setStoreOwned(storeHasHosting(result.customerInfo));
        if (!storeHasHosting(result.customerInfo)) {
          setMessage('The store has not confirmed hosting yet. If payment is pending, check access after it is approved.');
          return;
        }
      } else if (kind === 'restore') {
        const info = await restoreHosting(uid);
        if (uidRef.current !== uid) return;
        setStoreOwned(storeHasHosting(info));
      }
      const verified = await refresh();
      if (uidRef.current !== uid) return;
      setMessage(verified.active ? 'Hosting unlocked. You’re ready to bring everyone together.'
        : kind === 'restore' ? 'No hosting purchase was found for this account. Use the ChipTally account you bought it with.'
        : 'Hosting has not been confirmed yet. Check again shortly or restore your purchase.');
    } catch (e) {
      if (uidRef.current === uid) {
        if (['20', '6'].includes(String(e.code))) setStoreOwned(true);
        setError(hostingErrorMessage(e));
      }
    } finally {
      busyRef.current = false;
      if (uidRef.current === uid) setBusy(false);
    }
  };

  // Returns a verified host to the existing game-settings flow without adding another setup wizard.
  const startSetup = () => navigation.popTo('Home', { startHosting: true });
  const footer = active ? <><Button label="Create a game" disabled={busy || loading} onPress={startSetup} />
    {canUseStorePurchases && <Button variant="secondary" label="Restore purchase" disabled={busy || loading} onPress={() => run('restore')} />}</>
    : user.isAnonymous ? <><Button label="Create account to continue" onPress={() => navigation.navigate('Profile', { createAccount: true, hosting: true })} />
      <Button variant="secondary" label="Already have an account? Sign in" onPress={() => navigation.navigate('Profile', { createAccount: true, signIn: true, hosting: true })} /></>
    : <><Button label={storeOwned ? 'Check hosting access' : pkg ? `Unlock hosting · ${pkg.product.priceString}` : 'Hosting purchase unavailable'}
      busy={busy} disabled={loading || (!storeOwned && !pkg) || !canUseStorePurchases} onPress={() => run(storeOwned ? 'verify' : 'purchase')} />
      <Button variant="secondary" label="Restore purchase" disabled={busy || loading || !canUseStorePurchases} onPress={() => run('restore')} /></>;
  return <PhonePage footer={footer}>
    <View style={styles.brand}><ChipLogo size={72} /></View>
    <PageHeading eyebrow={active ? 'HOSTING UNLOCKED' : 'BRING YOUR TABLE TOGETHER'} title={active ? 'Your next poker night awaits' : 'Host the whole night'}
      detail={active ? 'Your account can create games. Your friends can join for free.' : 'One purchase lets you create games whenever you play. Everyone else joins for free.'} />
    {!active && <View style={[styles.price, { borderColor: theme.border }]}><Text style={{ fontFamily: monoFont, fontSize: 40, color: theme.text }}>{pkg?.product.priceString || '$5.00'}</Text>
      <Text style={{ color: theme.accent, fontSize: 15, fontWeight: '600', marginTop: 8 }}>One-time hosting unlock</Text>
      <Text style={{ color: theme.textSecondary, lineHeight: 21, marginTop: 8 }}>No subscription. No per-game fee.</Text>
      {!pkg && <Text style={{ color: theme.textSecondary, fontSize: 12, lineHeight: 18, marginTop: 8 }}>Planned US price. Your store shows the final local price before purchase.</Text>}</View>}
    <View style={styles.benefits}>
      <Benefit title="Your table, your rules" detail="Create games with your preferred seats, blinds and buy-ins." />
      <Benefit title="Guests are welcome" detail="Friends join free. You can also manage players who don’t have a phone." />
      <Benefit title="A clear finish" detail="Track the chips, review results and keep your poker nights together." />
    </View>
    {user.isAnonymous && <Notice message="Create a free account first so your hosting purchase stays recoverable. Joining a game does not require this unlock." />}
    {!user.isAnonymous && !canUseStorePurchases && !active && <Notice message="Purchases are not available in this preview yet. You can still join games for free." />}
    {loading && <Notice message="Checking your purchase and store price…" />}
    <Notice error message={error} /><Notice message={message} />
    {!!error && !busy && !loading && canUseStorePurchases && <Button variant="secondary" label="Try again" onPress={() => setAttempt(n => n + 1)} />}
    <Button variant="secondary" label="Join a game for free" disabled={busy} onPress={() => navigation.navigate('Join')} />
  </PhonePage>;
}

// Describes a hosting benefit with readable phone-sized text and a quiet gold marker.
function Benefit({ title, detail }) {
  const { theme } = useTheme();
  return <View style={{ flexDirection: 'row', gap: 14 }}><Text accessible={false} style={{ color: theme.accent, fontSize: 20 }}>✓</Text>
    <View style={{ flex: 1, gap: 6 }}><Text style={{ color: theme.text, fontFamily: displayFont, fontSize: 19 }}>{title}</Text>
      <Text style={{ color: theme.textSecondary, fontSize: 14, lineHeight: 21 }}>{detail}</Text></View></View>;
}
const styles = StyleSheet.create({ brand: { marginBottom: 24 }, price: { paddingVertical: 20, borderTopWidth: 1, borderBottomWidth: 1 }, benefits: { gap: 22, marginVertical: 24 } });
