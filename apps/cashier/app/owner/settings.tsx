import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useApi } from '../../src/api';
import { Page } from '../../src/page';
import { useSession } from '../../src/session';
import { c } from '../../src/theme';
import { Button, Card, ErrorNote, Field, T, useFlash, useViewport } from '../../src/ui';

export default function Settings() {
  const api = useApi();
  const qc = useQueryClient();
  const { compact, tablet } = useViewport();
  const stack = !tablet;
  const { apiUrl, forget, lock } = useSession();
  const shop = useQuery({ queryKey: ['shop'], queryFn: api.shop });
  const [f, setF] = useState({ name: '', currency: '', cliqAlias: '', cliqName: '', tabLimit: '' });
  const [pin, setPin] = useState({ current: '', next: '' });
  const [flash, setFlash] = useFlash();
  useEffect(() => {
    if (shop.data)
      setF({
        name: shop.data.name,
        currency: shop.data.currency,
        cliqAlias: shop.data.cliqAlias ?? '',
        cliqName: shop.data.cliqName ?? '',
        tabLimit: String(shop.data.tabLimit),
      });
  }, [shop.data]);
  const save = useMutation({
    mutationFn: () =>
      api.patchShop({
        name: f.name.trim(),
        currency: f.currency.trim(),
        cliqAlias: f.cliqAlias.trim() || null,
        cliqName: f.cliqName.trim() || null,
        tabLimit: Number(f.tabLimit) || 0,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['shop'] });
      setFlash('Saved');
    },
  });
  const changePin = useMutation({
    mutationFn: () => api.changePin(pin.current, pin.next),
    onSuccess: () => {
      setPin({ current: '', next: '' });
      setFlash('PIN changed');
    },
  });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const digits = (v: string) => v.replace(/\D/g, '').slice(0, 8);

  return (
    <Page title="Settings" note={flash ?? undefined}>
      <View
        style={{
          flexDirection: stack ? 'column' : 'row',
          gap: stack ? 12 : 14,
          flexWrap: stack ? 'nowrap' : 'wrap',
          alignItems: stack ? 'stretch' : 'flex-start',
        }}
      >
        <Card style={stack ? { width: '100%' } : { flex: 1, minWidth: 320 }}>
          <T v="heading">The shop</T>
          <Field label="Name" value={f.name} onChangeText={set('name')} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Field
              label="Currency"
              value={f.currency}
              onChangeText={set('currency')}
              autoCapitalize="characters"
              style={{ width: compact ? 96 : 120 }}
            />
            <Field
              label={compact ? 'Tab limit' : 'Tab limit per customer'}
              value={f.tabLimit}
              onChangeText={set('tabLimit')}
              keyboardType="decimal-pad"
              style={{ flex: 1 }}
            />
          </View>
          <Field
            label="CliQ alias"
            value={f.cliqAlias}
            onChangeText={set('cliqAlias')}
            autoCapitalize="characters"
            hint="Customers send CliQ payments here."
          />
          <Field label="Name the alias shows" value={f.cliqName} onChangeText={set('cliqName')} />
          <ErrorNote error={save.error} />
          <Button
            label="Save"
            kind="primary"
            busy={save.isPending}
            onPress={() => save.mutate()}
            style={compact ? undefined : { alignSelf: 'flex-start' }}
          />
        </Card>
        <View style={stack ? { width: '100%', gap: 12 } : { flex: 1, minWidth: 300, gap: 14 }}>
          <Card>
            <T v="heading">Owner PIN</T>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Field
                label="Current PIN"
                value={pin.current}
                onChangeText={(v) => setPin((p) => ({ ...p, current: digits(v) }))}
                keyboardType="number-pad"
                secureTextEntry
                style={{ flex: 1 }}
              />
              <Field
                label="New PIN"
                value={pin.next}
                onChangeText={(v) => setPin((p) => ({ ...p, next: digits(v) }))}
                keyboardType="number-pad"
                secureTextEntry
                style={{ flex: 1 }}
                hint="4 to 8 digits"
              />
            </View>
            <ErrorNote error={changePin.error} />
            <Button
              label="Change PIN"
              busy={changePin.isPending}
              disabled={pin.current.length < 4 || pin.next.length < 4}
              onPress={() => changePin.mutate()}
              style={compact ? undefined : { alignSelf: 'flex-start' }}
            />
          </Card>
          <Card>
            <T v="heading">This device</T>
            <T v="small" color={c.ink2}>
              Connected to {apiUrl}
            </T>
            <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
              <Button
                label="Lock"
                onPress={() => {
                  lock();
                  router.replace('/kiosk');
                }}
              />
              <Button
                label="Disconnect"
                kind="danger"
                onPress={() => {
                  forget();
                  router.replace('/setup');
                }}
              />
            </View>
          </Card>
        </View>
      </View>
    </Page>
  );
}
