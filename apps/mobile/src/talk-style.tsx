import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useClient } from './client';
import { theme as t, type } from './theme';
import { Button, Field, Section } from './ui';

/** How Friday talks to you: your own words first, then what it noticed from your messages. */
export function TalkStyleSection() {
  const { api } = useClient();
  const queryClient = useQueryClient();
  const style = useQuery({ queryKey: ['talk-style'], queryFn: api.talkStyle });
  const [custom, setCustom] = useState('');
  useEffect(() => {
    if (style.data) setCustom(style.data.custom);
  }, [style.data]);
  const done = (d: Awaited<ReturnType<typeof api.talkStyle>>) =>
    queryClient.setQueryData(['talk-style'], d);
  const save = useMutation({ mutationFn: () => api.setTalkStyle({ custom }), onSuccess: done });
  const relearn = useMutation({ mutationFn: api.relearnTalkStyle, onSuccess: done });
  const forget = useMutation({ mutationFn: api.forgetTalkStyle, onSuccess: done });
  const learned = (style.data?.learned ?? '').split('\n').filter(Boolean);
  const changed = custom.trim() !== (style.data?.custom ?? '');
  const error = (save.error ?? relearn.error ?? forget.error)?.message;

  return (
    <Section
      title="How Friday talks to you"
      footer="Friday learns how you write from your messages and talks to you, and for you, the same way. Only for this account."
    >
      <View style={{ paddingHorizontal: 16, paddingVertical: 12, gap: 10 }}>
        <Field
          label="In your words (this comes first)"
          value={custom}
          onChangeText={setCustom}
          placeholder="e.g. Keep it short. Don't use my name."
          multiline
          maxLength={2000}
          style={{ minHeight: 80, textAlignVertical: 'top' }}
        />
        {changed && <Button title="Save" busy={save.isPending} onPress={() => save.mutate()} />}
      </View>
      <View style={{ paddingHorizontal: 16, paddingVertical: 12, gap: 8 }}>
        <Text style={[type.body, { color: t.ink }]}>What Friday noticed</Text>
        {learned.length > 0 ? (
          learned.map((l) => (
            <Text key={l} style={[type.callout, { color: t.ink }]}>
              • {l}
            </Text>
          ))
        ) : (
          <Text style={[type.footnote, { color: t.muted }]}>
            After a few more messages, Friday notes how you write and talks to you the same way.
          </Text>
        )}
        {error && <Text style={[type.footnote, { color: t.bad }]}>{error}</Text>}
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
          <Button
            title={relearn.isPending ? 'Learning…' : 'Learn again'}
            kind="secondary"
            busy={relearn.isPending}
            onPress={() => relearn.mutate()}
            style={{ flex: 1 }}
          />
          {learned.length > 0 && (
            <Button
              title="Forget"
              kind="ghost"
              disabled={forget.isPending}
              onPress={() => forget.mutate()}
            />
          )}
        </View>
      </View>
    </Section>
  );
}
