import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DeviceTablet, Sparkle } from 'phosphor-react-native';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useApi } from '../../src/api';
import { when } from '../../src/format';
import { list, Page } from '../../src/page';
import { c, r, t } from '../../src/theme';
import type { PairingCode } from '../../src/types';
import { Button, Card, ErrorNote, T, useViewport } from '../../src/ui';

/** Pairing Friday (or any system) with the till, and seeing what it did. */
export default function Friday() {
  const api = useApi();
  const qc = useQueryClient();
  const { compact, tablet } = useViewport();
  const stack = !tablet;
  const [code, setCode] = useState<PairingCode | null>(null);
  const [now, setNow] = useState(Date.now());
  const keys = useQuery({ queryKey: ['keys'], queryFn: api.keys });
  const activity = useQuery({ queryKey: ['activity', 60], queryFn: () => api.activity(60) });
  const make = useMutation({ mutationFn: api.pairingCode, onSuccess: setCode });
  const revoke = useMutation({
    mutationFn: api.revoke,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['keys'] }),
  });

  useEffect(() => {
    if (!code) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [code]);

  const integrations = (keys.data ?? []).filter((k) => k.kind === 'integration');
  const devices = (keys.data ?? []).filter((k) => k.kind === 'device');
  const left = code ? Math.max(0, Math.round((Date.parse(code.expiresAt) - now) / 1000)) : 0;
  // A new pairing shows up as a connected system: the code has done its job.
  const pairedSince =
    code &&
    integrations.some((k) => Date.parse(k.createdAt) > Date.parse(code.expiresAt) - 600_000);
  useEffect(() => {
    if (pairedSince) setCode(null);
  }, [pairedSince]);
  const fridays = (activity.data ?? []).filter((a) => a.actorKind === 'integration').slice(0, 12);

  return (
    <Page title="Friday" note="Let Friday run the till with you: stock, tabs, salaries, numbers.">
      <View
        style={{
          flexDirection: stack ? 'column' : 'row',
          gap: stack ? 12 : 14,
          flexWrap: stack ? 'nowrap' : 'wrap',
          alignItems: stack ? 'stretch' : 'flex-start',
        }}
      >
        <Card style={stack ? { width: '100%' } : { flex: 3, minWidth: 340 }}>
          {code && left > 0 ? (
            <>
              <T v="label" color={c.ink2}>
                Pairing code
              </T>
              <Text
                style={[
                  t.hero,
                  {
                    fontSize: compact ? 52 : 88,
                    lineHeight: compact ? 58 : 92,
                    color: c.ink,
                    letterSpacing: compact ? 3 : 4,
                  },
                ]}
                selectable
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {code.code.slice(0, 3)} {code.code.slice(3)}
              </Text>
              <View
                style={{ height: 6, borderRadius: 3, backgroundColor: c.sunk, overflow: 'hidden' }}
              >
                <View
                  style={{
                    width: `${Math.min(100, (left / 600) * 100)}%`,
                    height: 6,
                    backgroundColor: c.accent,
                  }}
                />
              </View>
              <T color={c.ink2}>
                Works once, for {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')} more.
                Tell Friday:
              </T>
              <View
                style={{
                  backgroundColor: c.accentSoft,
                  borderRadius: r.m,
                  padding: compact ? 14 : 16,
                }}
              >
                <T v="strong" color={c.accent}>
                  "Connect to my till at {code.baseUrl.replace(/^https?:\/\//, '')}. The code is{' '}
                  {code.code}."
                </T>
              </View>
              <T v="small" color={c.ink2}>
                Friday learns how to use the till from its skill. If it doesn't have it yet, add
                this link in Friday's Settings → Skills, or send it to Friday: {code.skillUrl}
              </T>
              <Button
                label="Cancel"
                kind="ghost"
                onPress={() => setCode(null)}
                style={{ alignSelf: 'flex-start' }}
              />
            </>
          ) : (
            <>
              <Sparkle size={compact ? 30 : 36} color={c.friday} weight="fill" />
              <T v={compact ? 'heading' : 'title'}>
                {integrations.length ? 'Friday is connected' : 'Connect Friday'}
              </T>
              <T color={c.ink2}>
                {integrations.length
                  ? 'It can see and change the till the way you can here, except your PIN and these connections. Everything it does shows up below and on the counter.'
                  : 'Show a one-time code here, then tell Friday the code. Friday gets its own key; you can disconnect it here at any time.'}
              </T>
              <ErrorNote error={make.error} />
              <Button
                label={integrations.length ? 'Show a new code' : 'Show a pairing code'}
                kind="primary"
                size="l"
                busy={make.isPending}
                onPress={() => make.mutate()}
                style={compact ? undefined : { alignSelf: 'flex-start' }}
              />
            </>
          )}
        </Card>
        <Card
          style={[stack ? { width: '100%' } : { flex: 2, minWidth: 280 }, { padding: 0, gap: 0 }]}
        >
          <T v="heading" style={{ padding: compact ? 16 : 20, paddingBottom: 8 }}>
            Connected
          </T>
          {[...integrations, ...devices].map((k) => (
            <View key={k.id} style={[list.row, compact && list.rowCompact]}>
              {k.kind === 'integration' ? (
                <Sparkle size={20} color={c.friday} weight="fill" />
              ) : (
                <DeviceTablet size={20} color={c.ink2} />
              )}
              <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                <T v="strong" lines={1}>
                  {k.name}
                </T>
                <T v="small" color={c.ink2} lines={1}>
                  {k.lastUsedAt ? `Active ${when(k.lastUsedAt)}` : `Added ${when(k.createdAt)}`}
                </T>
              </View>
              <Button
                label="Disconnect"
                kind="ghost"
                style={compact ? { paddingHorizontal: 10, minHeight: 38 } : undefined}
                busy={revoke.isPending && revoke.variables === k.id}
                onPress={() => revoke.mutate(k.id)}
              />
            </View>
          ))}
          <ErrorNote error={revoke.error} />
        </Card>
      </View>
      <Card style={{ padding: 0, gap: 0 }}>
        <T v="heading" style={{ padding: compact ? 16 : 20, paddingBottom: 8 }}>
          What Friday did
        </T>
        {fridays.length === 0 ? (
          <T color={c.ink3} style={{ padding: compact ? 16 : 20, paddingTop: 0 }}>
            Nothing yet.
          </T>
        ) : (
          fridays.map((a) =>
            compact ? (
              <View
                key={a.id}
                style={[
                  list.row,
                  list.rowCompact,
                  { flexDirection: 'column', alignItems: 'stretch', gap: 3 },
                ]}
              >
                <T v="small">{a.summary}</T>
                <T v="small" color={c.ink3} style={{ fontSize: 12 }}>
                  {when(a.at)}
                </T>
              </View>
            ) : (
              <View key={a.id} style={list.row}>
                <T style={{ flex: 1 }}>{a.summary}</T>
                <T v="small" color={c.ink3}>
                  {when(a.at)}
                </T>
              </View>
            ),
          )
        )}
      </Card>
    </Page>
  );
}
