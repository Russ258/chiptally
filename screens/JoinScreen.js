import React, { useState, useRef } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { joinGameByCode } from '../lib/gameCode';
import { saveProfile } from '../lib/profile';
import { rememberSession } from '../lib/sessions';
import { PhonePage, PageHeading, Field, Notice } from '../components/PhoneUI';
import Button from '../components/Button';

// Uses one phone form for both typed game codes and QR links, preserving existing membership.
export default function JoinScreen({
  route,
  navigation
}) {
  const {
    user,
    refreshUser
  } = useAuth();
  const [code, setCode] = useState(String(route.params?.gameCode || '').toUpperCase());
  const [name, setName] = useState(user.displayName || '');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState({});
  const busyRef = useRef(false);
  // Confirms the code and identity once before opening seat selection or completed results.
  const join = async () => {
    const validation = {};
    if (!code.trim()) validation.code = 'Enter the code shared by your host.';
    if (!name.trim()) validation.name = 'Enter the name your friends know you by.';
    setErrors(validation);
    if (Object.keys(validation).length || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const gameCode = code.trim().toUpperCase();
    try {
      const status = await joinGameByCode(gameCode, user.uid, name.trim(), user.photoURL);
      if (!user.displayName) {
        try {
          await saveProfile({
            displayName: name.trim(),
            photoURL: user.photoURL || null
          });
          await refreshUser();
        } catch (_) {}
      }
      rememberSession(user.uid, gameCode);
      navigation.replace(status === 'complete' ? 'Settlement' : 'Lobby', {
        gameCode,
        wantsSeat: true
      });
    } catch (e) {
      setErrors({
        general: e.message
      });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  return <PhonePage footer={<Button label="Continue to table" onPress={join} busy={busy} />}>
    <PageHeading eyebrow="JOIN YOUR FRIENDS" title="There’s a seat for you" detail="Enter the game code, then confirm your seat and buy-in." />
    <Field numeric label="Game code" value={code} onChangeText={setCode} autoCapitalize="characters" error={errors.code} placeholder="ABCD" />
    <Field label="Your name" value={name} onChangeText={setName} autoComplete="name" error={errors.name} onSubmitEditing={join} />
    <Notice error message={errors.general} />
  </PhonePage>;
}
