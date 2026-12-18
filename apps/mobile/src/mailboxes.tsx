import { MailboxInput } from '@friday/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { EnvelopeSimpleIcon as Mail, PlusIcon as Plus } from 'phosphor-react-native';
import { useCallback, useState } from 'react';
import { Alert, Linking, Text, View } from 'react-native';
import { useClient } from './client';
import { haptic } from './haptics';
import { theme as t, type } from './theme';
import { Button, Field, Row, Section } from './ui';

const STATUS = {
  connected: 'Connected',
  browser: 'Through the browser',
  reconnect: 'Sign in again',
} as const;

/** The owner's email addresses, each with what it's for; Gmail sign-in for each. */
export function MailboxesSection() {
  const { api } = useClient();
  const queryClient = useQueryClient();
  const boxes = useQuery({ queryKey: ['mailboxes'], queryFn: api.mailboxes });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['mailboxes'] });
  const [adding, setAdding] = useState(false);
  const [address, setAddress] = useState('');
  const [purpose, setPurpose] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Back from Google's sign-in in the browser: show the new status.
  useFocusEffect(
    useCallback(() => {
      void queryClient.invalidateQueries({ queryKey: ['mailboxes'] });
    }, [queryClient]),
  );

  const close = () => {
    setAdding(false);
    setAddress('');
    setPurpose('');
    setError(null);
  };
  const add = useMutation({
    mutationFn: api.addMailbox,
    onSuccess: () => {
      haptic.success();
      close();
      refresh();
    },
    onError: (e) => setError(e instanceof Error ? e.message : String(e)),
  });
  const remove = useMutation({ mutationFn: api.removeMailbox, onSuccess: refresh });
  const connect = useMutation({
    mutationFn: api.connectMailbox,
    onSuccess: ({ url }) => void Linking.openURL(url),
    onError: (e) => Alert.alert('Can’t sign in yet', e instanceof Error ? e.message : String(e)),
  });

  const save = () => {
    const parsed = MailboxInput.safeParse({ address, purpose });
    if (!parsed.success) {
      setError(
        parsed.error.issues[0]?.path[0] === 'address'
          ? 'That doesn’t look like an email address.'
          : 'Say what this address is for.',
      );
      return;
    }
    add.mutate(parsed.data);
  };

  const canConnect = boxes.data?.canConnect ?? false;
  const options = (id: string, label: string, connected: boolean) =>
    Alert.alert(label, undefined, [
      ...(canConnect && !connected
        ? [{ text: 'Sign in with Google', onPress: () => connect.mutate(id) }]
        : []),
      { text: 'Remove', style: 'destructive' as const, onPress: () => remove.mutate(id) },
      { text: 'Cancel', style: 'cancel' as const },
    ]);

  return (
    <Section
      title="Mailboxes"
      footer={
        canConnect
          ? 'Sign in once per address and Friday reads, drafts and sends through Gmail directly. Until then it uses Gmail in its browser.'
          : 'Friday reads and writes from the address whose purpose fits, using Gmail in its browser.'
      }
    >
      {(boxes.data?.mailboxes ?? []).map((m) => (
        <Row
          key={m.id}
          icon={Mail}
          tint={m.status === 'connected' ? t.good : m.status === 'reconnect' ? t.warn : t.brand}
          title={m.address}
          subtitle={`${m.purpose} · ${STATUS[m.status]}`}
          busy={
            (remove.isPending && remove.variables === m.id) ||
            (connect.isPending && connect.variables === m.id)
          }
          onPress={() => options(m.id, m.address, m.status === 'connected')}
        />
      ))}
      {boxes.data?.mailboxes.length === 0 && !adding && (
        <Row title="No addresses yet" subtitle="Add each address and what it's for." />
      )}
      {adding ? (
        <View style={{ gap: 12, padding: 16 }}>
          <Field
            label="Email address"
            placeholder="name@gmail.com"
            value={address}
            onChangeText={setAddress}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            autoFocus
          />
          <Field
            label="What it's for"
            placeholder="Orders and suppliers, personal…"
            value={purpose}
            onChangeText={setPurpose}
          />
          {error && <Text style={[type.footnote, { color: t.bad }]}>{error}</Text>}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button title="Cancel" kind="secondary" style={{ flex: 1 }} onPress={close} />
            <Button title="Save" style={{ flex: 1 }} busy={add.isPending} onPress={save} />
          </View>
        </View>
      ) : (
        <View style={{ padding: 12 }}>
          <Button
            title="Add address"
            icon={Plus}
            kind="secondary"
            onPress={() => setAdding(true)}
          />
        </View>
      )}
    </Section>
  );
}
