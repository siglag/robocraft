import { SkillInput } from '@friday/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BookOpenTextIcon as Book,
  LinkIcon,
  PlugsConnectedIcon as Plug,
} from 'phosphor-react-native';
import { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { useClient } from './client';
import { haptic } from './haptics';
import { theme as t, type } from './theme';
import { Button, Field, Row, Section } from './ui';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** How-tos Friday follows: each one a SKILL.md, added from a link. */
export function SkillsSection() {
  const { api } = useClient();
  const qc = useQueryClient();
  const skills = useQuery({ queryKey: ['skills'], queryFn: api.skills });
  const refresh = () => void qc.invalidateQueries({ queryKey: ['skills'] });
  const [adding, setAdding] = useState(false);
  const [url, setUrl] = useState('');
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setAdding(false);
    setUrl('');
    setError(null);
  };
  const add = useMutation({
    mutationFn: api.addSkill,
    onSuccess: () => {
      haptic.success();
      close();
      refresh();
    },
    onError: (e) => setError(message(e)),
  });
  const toggle = useMutation({
    mutationFn: (s: { id: string; enabled: boolean }) =>
      api.patchSkill(s.id, { enabled: !s.enabled }),
    onSuccess: refresh,
  });
  const remove = useMutation({ mutationFn: api.removeSkill, onSuccess: refresh });

  const save = () => {
    const parsed = SkillInput.safeParse({ url: url.trim() });
    if (!parsed.success) return setError('Paste the link to the skill’s SKILL.md.');
    add.mutate(parsed.data);
  };

  return (
    <Section
      title="Skills"
      footer="A skill teaches Friday how to do something: run a till, answer refunds your way. Friday sees each skill's description and reads the whole thing when a task needs it. You can also teach it in chat and ask it to save that as a skill."
    >
      {(skills.data ?? []).map((s) => (
        <Row
          key={s.id}
          icon={Book}
          tint={s.enabled ? t.brand : t.faint}
          title={s.name}
          subtitle={s.enabled ? s.description : `Off · ${s.description}`}
          busy={
            (toggle.isPending && toggle.variables?.id === s.id) ||
            (remove.isPending && remove.variables === s.id)
          }
          onPress={() =>
            Alert.alert(s.name, s.sourceUrl ?? undefined, [
              {
                text: s.enabled ? 'Turn off' : 'Turn on',
                onPress: () => toggle.mutate(s),
              },
              { text: 'Remove', style: 'destructive', onPress: () => remove.mutate(s.id) },
              { text: 'Cancel', style: 'cancel' },
            ])
          }
        />
      ))}
      {skills.data?.length === 0 && !adding && (
        <Row title="No skills yet" subtitle="Add one from a link to its SKILL.md." />
      )}
      {adding ? (
        <View style={{ gap: 12, padding: 16 }}>
          <Field
            label="Link to the skill"
            placeholder="https://…/SKILL.md"
            value={url}
            onChangeText={setUrl}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            autoFocus
          />
          {error && <Text style={[type.footnote, { color: t.bad }]}>{error}</Text>}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button title="Cancel" kind="secondary" style={{ flex: 1 }} onPress={close} />
            <Button title="Add" style={{ flex: 1 }} busy={add.isPending} onPress={save} />
          </View>
        </View>
      ) : (
        <View style={{ padding: 12 }}>
          <Button
            title="Add from a link"
            icon={LinkIcon}
            kind="secondary"
            onPress={() => setAdding(true)}
          />
        </View>
      )}
    </Section>
  );
}

const ago = (iso: string | null) => {
  if (!iso) return 'Not used yet';
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (min < 1) return 'Used just now';
  if (min < 60) return `Used ${min} min ago`;
  const h = Math.round(min / 60);
  return h < 24 ? `Used ${h} h ago` : `Used ${Math.round(h / 24)} d ago`;
};

/** Other systems Friday reaches through their API. Pairing happens in chat with a code. */
export function ConnectionsSection() {
  const { api } = useClient();
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['connections'], queryFn: api.connections });
  const remove = useMutation({
    mutationFn: api.removeConnection,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['connections'] }),
    onError: (e) => Alert.alert('Couldn’t disconnect', message(e)),
  });

  return (
    <Section
      title="Connected systems"
      footer="To connect a system, give Friday its skill link and the pairing code it shows, in chat. Its key is kept sealed and never shown again."
    >
      {(list.data ?? []).map((c) => (
        <Row
          key={c.id}
          icon={Plug}
          tint={t.good}
          title={c.name}
          subtitle={`${c.baseUrl.replace(/^https?:\/\//, '')} · ${ago(c.lastUsedAt)}`}
          busy={remove.isPending && remove.variables === c.id}
          onPress={() =>
            Alert.alert(`Disconnect ${c.name}?`, 'Friday will stop using this system.', [
              { text: 'Disconnect', style: 'destructive', onPress: () => remove.mutate(c.id) },
              { text: 'Cancel', style: 'cancel' },
            ])
          }
        />
      ))}
      {list.data?.length === 0 && (
        <Row title="Nothing connected" subtitle="A till or a booking system, for example." />
      )}
    </Section>
  );
}
