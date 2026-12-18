import { VaultEntryInput } from '@friday/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CreditCardIcon as CreditCard,
  KeyIcon as KeyRound,
  PlusIcon as Plus,
} from 'phosphor-react-native';
import { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { useClient } from './client';
import { haptic } from './haptics';
import { theme as t, type } from './theme';
import { Button, Field, Row, Section } from './ui';

type Kind = 'card' | 'login';
type Form = Record<string, string>;

/**
 * Cards and logins Friday may use. What's typed here goes to the server once and is stored
 * encrypted; it never comes back to the phone or to the model, only a hint like "Visa •••• 4242".
 */
export function VaultSection() {
  const { api } = useClient();
  const queryClient = useQueryClient();
  const entries = useQuery({ queryKey: ['vault'], queryFn: api.vault });
  const [kind, setKind] = useState<Kind | null>(null);
  const [form, setForm] = useState<Form>({});
  const [error, setError] = useState<string | null>(null);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['vault'] });

  const close = () => {
    setKind(null);
    setForm({});
    setError(null);
  };
  const add = useMutation({
    mutationFn: api.addToVault,
    onSuccess: () => {
      haptic.success();
      close();
      refresh();
    },
    onError: (e) => setError(e instanceof Error ? e.message : String(e)),
  });
  const remove = useMutation({ mutationFn: api.removeFromVault, onSuccess: refresh });

  const save = () => {
    const parsed = VaultEntryInput.safeParse({ kind, ...form });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const field = issue?.path[0];
      setError(
        issue?.code === 'too_small' && typeof field === 'string'
          ? `Fill in ${LABELS[field] ?? field}.`
          : (issue?.message ?? 'Check the details.'),
      );
      return;
    }
    setError(null);
    add.mutate(parsed.data);
  };

  const askRemove = (id: string, label: string) =>
    Alert.alert(`Remove ${label}?`, 'Friday will no longer be able to use it.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => remove.mutate(id) },
    ]);

  const field = (key: string, props: Parameters<typeof Field>[0] = {}) => (
    <Field
      label={LABELS[key]}
      value={form[key] ?? ''}
      onChangeText={(v) => setForm((f) => ({ ...f, [key]: v }))}
      autoCorrect={false}
      {...props}
    />
  );

  return (
    <Section
      title="Cards and logins"
      footer="Stored encrypted. Friday uses a login only on its own site, and never sees or says the secret."
    >
      {(entries.data ?? []).map((e) => (
        <Row
          key={e.id}
          icon={e.kind === 'card' ? CreditCard : KeyRound}
          title={e.label}
          subtitle={`${e.hint}${e.site ? ` · ${e.site}` : ''}`}
          busy={remove.isPending && remove.variables === e.id}
          chevron={false}
          onPress={() => askRemove(e.id, e.label)}
        />
      ))}
      {entries.data?.length === 0 && !kind && (
        <Row
          title="Nothing saved yet"
          subtitle="Add a login for a site Friday should sign in to."
        />
      )}
      {kind === null ? (
        <View style={{ flexDirection: 'row', gap: 10, padding: 12 }}>
          <Button
            title="Add login"
            icon={Plus}
            kind="secondary"
            style={{ flex: 1 }}
            onPress={() => setKind('login')}
          />
          <Button
            title="Add card"
            icon={Plus}
            kind="secondary"
            style={{ flex: 1 }}
            onPress={() => setKind('card')}
          />
        </View>
      ) : (
        <View style={{ gap: 12, padding: 16 }}>
          <Text style={[type.headline, { color: t.ink }]}>
            {kind === 'login' ? 'New login' : 'New card'}
          </Text>
          {field('label', {
            placeholder: kind === 'login' ? 'e.g. Work email' : 'e.g. Business card',
          })}
          {kind === 'login' ? (
            <>
              {field('site', {
                placeholder: 'example.com',
                autoCapitalize: 'none',
                keyboardType: 'url',
              })}
              {field('username', { autoCapitalize: 'none', textContentType: 'username' })}
              {field('password', {
                autoCapitalize: 'none',
                secureTextEntry: true,
                textContentType: 'password',
              })}
            </>
          ) : (
            <>
              {field('name', { autoCapitalize: 'words' })}
              {field('number', { keyboardType: 'number-pad', placeholder: '1234 5678 9012 3456' })}
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>{field('expiry', { placeholder: 'MM/YY' })}</View>
                <View style={{ flex: 1 }}>
                  {field('cvc', { keyboardType: 'number-pad', secureTextEntry: true })}
                </View>
              </View>
            </>
          )}
          {error && <Text style={[type.footnote, { color: t.bad }]}>{error}</Text>}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button title="Cancel" kind="secondary" style={{ flex: 1 }} onPress={close} />
            <Button title="Save" style={{ flex: 1 }} busy={add.isPending} onPress={save} />
          </View>
        </View>
      )}
    </Section>
  );
}

const LABELS: Record<string, string> = {
  label: 'Name it',
  site: 'Website',
  username: 'Username or email',
  password: 'Password',
  name: 'Name on card',
  number: 'Card number',
  expiry: 'Expiry',
  cvc: 'CVC',
};
