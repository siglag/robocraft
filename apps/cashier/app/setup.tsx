import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { pairDevice } from '../src/api';
import { DEFAULT_API, useSession } from '../src/session';
import { c } from '../src/theme';
import { Button, ErrorNote, Field, T, useViewport } from '../src/ui';

/** First start: connect this device to the shop's till server with the owner PIN. */
export default function Setup() {
  const { paired, apiUrl } = useSession();
  const { width, compact } = useViewport();
  const wide = width >= 820;
  const [url, setUrl] = useState(apiUrl || DEFAULT_API);
  const [pin, setPin] = useState('');
  const [name, setName] = useState('Counter tablet');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const connect = async () => {
    setBusy(true);
    setError(null);
    try {
      const base = url.trim().replace(/\/+$/, '');
      const res = await pairDevice(base, pin, name.trim() || 'Tablet');
      paired(base, res.token);
      router.replace('/kiosk');
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={
          Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined
        }
      >
        <ScrollView
          contentContainerStyle={[st.wrap, compact && st.wrapCompact, wide && st.wide]}
          keyboardShouldPersistTaps="handled"
        >
          <View style={[st.intro, compact && { gap: 8 }, wide && { flex: 1 }]}>
            <T v={compact ? 'title' : 'display'}>Set up this till</T>
            <T color={c.ink2} style={{ maxWidth: 420 }}>
              Connect this device to your shop. Customers will use it to pay for what they take; you
              open the back office from it with your PIN.
            </T>
          </View>
          <View style={[st.form, compact && st.formCompact, wide && { flex: 1 }]}>
            <Field
              label="Server address"
              value={url}
              onChangeText={setUrl}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
            />
            <Field
              label="Owner PIN"
              value={pin}
              onChangeText={(v) => setPin(v.replace(/\D/g, '').slice(0, 8))}
              keyboardType="number-pad"
              secureTextEntry
              hint="The PIN set on the server when it was installed."
            />
            <Field label="Name for this device" value={name} onChangeText={setName} />
            <ErrorNote error={error} />
            <Button
              label="Connect till"
              kind="primary"
              size="l"
              onPress={connect}
              busy={busy}
              disabled={pin.length < 4 || !url}
            />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  wrap: { padding: 32, gap: 32, flexGrow: 1, justifyContent: 'center' },
  wrapCompact: { padding: 18, gap: 20, justifyContent: 'flex-start', paddingTop: 28 },
  wide: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 72, gap: 72 },
  intro: { gap: 14 },
  form: { gap: 18, backgroundColor: c.surface, borderRadius: 24, padding: 28 },
  formCompact: { gap: 14, borderRadius: 20, padding: 18 },
});
