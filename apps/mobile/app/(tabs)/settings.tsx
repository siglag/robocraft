import { useQuery } from '@tanstack/react-query';
import { type Href, router } from 'expo-router';
import {
  BookOpenTextIcon,
  CalendarCheckIcon,
  ChatTeardropTextIcon,
  CreditCardIcon,
  EnvelopeSimpleIcon,
  GraduationCapIcon as GraduationCap,
  SignOutIcon as LogOut,
  MicrophoneIcon,
  PaletteIcon,
  PlugsConnectedIcon,
  ShieldCheckIcon,
  UserIcon,
} from 'phosphor-react-native';
import { Alert, ScrollView, Text, View } from 'react-native';
import { MemberAvatar } from '../../src/avatar';
import { useClient } from '../../src/client';
import { haptic } from '../../src/haptics';
import { appVersion } from '../../src/push';
import { API_URL, useSession } from '../../src/session';
import { theme as t, type } from '../../src/theme';
import { Press, Row, Screen, Section } from '../../src/ui';

/** Settings, grouped like the website: yours, how Friday works, what it may touch. */
const GROUPS: {
  title: string;
  pages: { href: Href; title: string; icon: typeof UserIcon }[];
}[] = [
  {
    title: 'You',
    pages: [
      { href: '/prefs/profile', title: 'Profile', icon: UserIcon },
      { href: '/prefs/appearance', title: 'Appearance', icon: PaletteIcon },
    ],
  },
  {
    title: 'How Friday works',
    pages: [
      { href: '/prefs/talk', title: 'How it talks', icon: ChatTeardropTextIcon },
      { href: '/prefs/voice', title: 'Voice on calls', icon: MicrophoneIcon },
      { href: '/prefs/checks', title: 'Checks', icon: CalendarCheckIcon },
      { href: '/prefs/skills', title: 'Skills', icon: BookOpenTextIcon },
    ],
  },
  {
    title: 'Trust',
    pages: [
      { href: '/prefs/permissions', title: 'What it may do', icon: ShieldCheckIcon },
      { href: '/prefs/vault', title: 'Cards and logins', icon: CreditCardIcon },
      { href: '/prefs/mailboxes', title: 'Mailboxes', icon: EnvelopeSimpleIcon },
      { href: '/prefs/connections', title: 'Connections', icon: PlugsConnectedIcon },
    ],
  },
];

export default function Settings() {
  const { api } = useClient();
  const session = useSession();
  const me = useQuery({ queryKey: ['me'], queryFn: api.me });
  const onboarding = useQuery({ queryKey: ['onboarding'], queryFn: api.onboarding });
  const learning = (onboarding.data?.next.length ?? 0) > 0;
  const name = me.data?.member.displayName ?? '';

  const signOut = () =>
    Alert.alert('Sign out?', 'Friday stops ringing this phone until you sign in again.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: () => {
          haptic.firm();
          void session.signOut().finally(() => router.replace('/sign-in'));
        },
      },
    ]);

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 28, paddingBottom: 48 }}>
        <Press
          accessibilityLabel={`${name}, profile`}
          onPress={() => router.push('/prefs/profile')}
          scaleTo={0.98}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingTop: 4 }}
        >
          <MemberAvatar member={me.data?.member} size={56} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[type.title, { color: t.ink }]} numberOfLines={1}>
              {name || ' '}
            </Text>
            <Text style={[type.callout, { color: t.muted }]} numberOfLines={1}>
              {me.data ? `${me.data.tenant.name} · ${me.data.member.role}` : ' '}
            </Text>
          </View>
        </Press>

        {learning && (
          <Section footer="A few questions so Friday knows how your business works and what it may do alone.">
            <Row
              icon={GraduationCap}
              title="Teach Friday about your business"
              value={`${onboarding.data?.trustPercent ?? 0}%`}
              onPress={() => router.push('/first-day')}
            />
          </Section>
        )}

        {GROUPS.map((g) => (
          <Section key={g.title} title={g.title}>
            {g.pages.map((p) => (
              <Row
                key={String(p.href)}
                icon={p.icon}
                title={p.title}
                onPress={() => router.push(p.href)}
              />
            ))}
          </Section>
        ))}

        <Section>
          <Row icon={LogOut} title="Sign out" destructive onPress={signOut} />
        </Section>

        <Text style={[type.caption, { color: t.faint, textAlign: 'center' }]}>
          Friday {appVersion()} · {API_URL.replace(/^https?:\/\//, '')}
        </Text>
      </ScrollView>
    </Screen>
  );
}
