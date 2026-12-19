import { createApi } from '@friday/api-client';
import { SignInBody, SignUpBody } from '@friday/contracts';
import { router } from 'expo-router';
import { EyeIcon as Eye, EyeSlashIcon as EyeOff } from 'phosphor-react-native';
import { useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { haptic } from '../src/haptics';
import { API_URL, useSession } from '../src/session';
import { EASE_OUT, radius, theme as t, themed, type } from '../src/theme';
import { Backdrop, Button, Field, IconButton, type InputRef, Mark } from '../src/ui';

type Mode = 'sign-up' | 'sign-in';
const auth = createApi({ baseUrl: API_URL, getToken: () => null });

export default function SignIn() {
  const session = useSession();
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<Mode>('sign-up');
  const [form, setForm] = useState({ name: '', businessName: '', email: '', password: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const business = useRef<InputRef>(null);
  const email = useRef<InputRef>(null);
  const password = useRef<InputRef>(null);
  const set = (key: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [key]: v }));

  const go = async () => {
    setError(null);
    const parsed = mode === 'sign-up' ? SignUpBody.safeParse(form) : SignInBody.safeParse(form);
    if (!parsed.success) {
      haptic.error();
      setError(parsed.error.issues[0]?.message ?? 'Check the form');
      return;
    }
    setBusy(true);
    try {
      const s = mode === 'sign-up' ? await auth.signUp(form) : await auth.signIn(form);
      await session.signIn(s.token);
      haptic.success();
      router.replace('/today');
    } catch (e) {
      haptic.error();
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  const signUp = mode === 'sign-up';
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: t.paper }}>
      <Backdrop />
      <ScrollView
        contentContainerStyle={[
          styles.wrap,
          { paddingTop: insets.top + 32, paddingBottom: insets.bottom + 24 },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={{ alignItems: 'center', gap: 10, marginBottom: 32 }}>
          <Mark size={64} />
          <Text style={[type.largeTitle, { color: t.ink, marginTop: 12 }]}>Friday</Text>
          <Text style={[type.callout, { color: t.muted, textAlign: 'center', maxWidth: 300 }]}>
            Your business partner. It works, and calls you when it needs you.
          </Text>
        </View>

        <View style={styles.tabs} accessibilityRole="tablist">
          {/* The pill has no children, so sliding it costs nothing. */}
          <View style={styles.track} pointerEvents="none">
            <Animated.View
              style={[
                styles.pill,
                {
                  transform: [{ translateX: signUp ? '0%' : '100%' }],
                  transitionProperty: 'transform',
                  transitionDuration: 200,
                  transitionTimingFunction: EASE_OUT,
                },
              ]}
            />
          </View>
          {(['sign-up', 'sign-in'] as const).map((m) => (
            <Pressable
              key={m}
              accessibilityRole="tab"
              accessibilityState={{ selected: mode === m }}
              onPress={() => {
                if (mode !== m) haptic.tick();
                setMode(m);
                setError(null);
              }}
              style={styles.tab}
            >
              <Text style={[type.headline, { color: mode === m ? t.ink : t.muted, fontSize: 15 }]}>
                {m === 'sign-up' ? 'Create account' : 'Sign in'}
              </Text>
            </Pressable>
          ))}
        </View>

        <View style={{ gap: 14 }}>
          {signUp && (
            <>
              <Field
                label="Your name"
                value={form.name}
                onChangeText={set('name')}
                autoComplete="name"
                textContentType="name"
                returnKeyType="next"
                submitBehavior="submit"
                onSubmitEditing={() => business.current?.focus()}
              />
              <Field
                ref={business}
                label="Business name"
                value={form.businessName}
                onChangeText={set('businessName')}
                autoComplete="off"
                textContentType="organizationName"
                returnKeyType="next"
                submitBehavior="submit"
                onSubmitEditing={() => email.current?.focus()}
              />
            </>
          )}
          <Field
            ref={email}
            label="Email"
            value={form.email}
            onChangeText={set('email')}
            autoComplete="email"
            textContentType="emailAddress"
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => password.current?.focus()}
          />
          <View>
            <Field
              ref={password}
              label={signUp ? 'Password (8 or more characters)' : 'Password'}
              value={form.password}
              onChangeText={set('password')}
              autoComplete={signUp ? 'new-password' : 'current-password'}
              textContentType={signUp ? 'newPassword' : 'password'}
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="go"
              onSubmitEditing={() => void go()}
              style={{ paddingRight: 52 }}
            />
            <View style={styles.eye}>
              <IconButton
                icon={showPassword ? EyeOff : Eye}
                label={showPassword ? 'Hide password' : 'Show password'}
                size={36}
                onPress={() => setShowPassword((s) => !s)}
              />
            </View>
          </View>
          {error && (
            <Text accessibilityRole="alert" style={[type.footnote, { color: t.bad }]}>
              {error}
            </Text>
          )}
          <Button
            title={signUp ? 'Create account' : 'Sign in'}
            size="lg"
            onPress={() => void go()}
            busy={busy}
            style={{ marginTop: 6 }}
          />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = themed(() => ({
  wrap: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 24 },
  tabs: {
    flexDirection: 'row',
    backgroundColor: t.card,
    borderRadius: radius.md,
    padding: 4,
    marginBottom: 24,
  },
  track: { position: 'absolute', top: 4, bottom: 4, left: 4, right: 4 },
  pill: { width: '50%', height: '100%', backgroundColor: t.subtle, borderRadius: radius.sm },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 10 },
  eye: { position: 'absolute', right: 6, bottom: 6 },
}));
