import {
  MARKET_KINDS,
  type MarketEntryDto,
  type MarketEventKind,
  type MarketKind,
} from '@friday/contracts';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import {
  GlobeIcon as Globe,
  EnvelopeSimpleIcon as Mail,
  MapPinIcon as MapPin,
  PhoneIcon as Phone,
  PlusIcon as Plus,
  ArrowsClockwiseIcon as RefreshCw,
  MagnifyingGlassIcon as Search,
  SparkleIcon as Sparkles,
  UsersIcon as Users,
  XIcon as X,
} from 'phosphor-react-native';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Linking,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useClient, useServerEvents } from '../../src/client';
import { haptic } from '../../src/haptics';
import { font, radius, theme as t, themed, type } from '../../src/theme';
import { Backdrop, Button, EmptyState, Field, IconButton, Press, Screen } from '../../src/ui';

const EMPTY: Record<MarketKind, { title: string; body: string }> = {
  client: {
    title: 'No clients yet',
    body: 'Add the people and businesses you work for, or tell Friday about them in Chat.',
  },
  lead: {
    title: 'No leads yet',
    body: 'Leads are clients you could win. Tap “Find new” and say what kind you want.',
  },
  competitor: {
    title: 'No competitors yet',
    body: 'Add the ones you know, or let Friday find others on the web and research them.',
  },
};

const host = (url: string) => url.replace(/^https?:\/\//, '').replace(/\/$/, '');
const href = (url: string) => (/^https?:\/\//.test(url) ? url : `https://${url}`);
const kindLabel = (k: MarketKind) => MARKET_KINDS.find((m) => m.kind === k) ?? MARKET_KINDS[0];

/** Clients, leads and competitors: search them, add them, have Friday research or find more. */
export default function Market() {
  const { api } = useClient();
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<MarketKind>('client');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'add' | 'find' | null>(null);

  useEffect(() => {
    const id = setTimeout(() => setQuery(q.trim()), 250);
    return () => clearTimeout(id);
  }, [q]);

  const all = useQuery({ queryKey: ['market', 'all'], queryFn: () => api.market() });
  const list = useQuery({
    queryKey: ['market', kind, query],
    queryFn: () => api.market(kind, query || undefined),
    placeholderData: keepPreviousData,
  });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['market'] });
  useServerEvents((e) => {
    if (e.type === 'market.updated') refresh();
  });
  useFocusEffect(
    useCallback(() => {
      void queryClient.invalidateQueries({ queryKey: ['market'] });
    }, [queryClient]),
  );

  const entries = list.data ?? [];
  const selected = (all.data ?? []).find((e) => e.id === open) ?? null;
  const count = (k: MarketKind) => (all.data ?? []).filter((e) => e.kind === k).length;

  return (
    <Screen>
      <View style={{ paddingHorizontal: 16, paddingTop: 8, gap: 12 }}>
        <View style={styles.segments} accessibilityRole="tablist">
          {MARKET_KINDS.map((m) => {
            const on = kind === m.kind;
            const n = count(m.kind);
            return (
              <Press
                key={m.kind}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                onPress={() => {
                  haptic.tick();
                  setKind(m.kind);
                }}
                style={[styles.segment, on && { borderBottomColor: t.ink }]}
              >
                <Text
                  style={[
                    type.footnote,
                    { color: on ? t.ink : t.muted, fontFamily: font.semibold },
                  ]}
                >
                  {m.plural}
                  {n > 0 ? <Text style={{ color: t.faint }}> {n}</Text> : null}
                </Text>
              </Press>
            );
          })}
        </View>
        <View style={styles.search}>
          <Search size={17} color={t.faint} />
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder={`Search ${kindLabel(kind)?.plural.toLowerCase()}`}
            placeholderTextColor={t.faint}
            selectionColor={t.brand}
            returnKeyType="search"
            style={[type.callout, { flex: 1, color: t.ink, paddingVertical: 10 }]}
            accessibilityLabel="Search"
          />
          {q.length > 0 && <IconButton icon={X} label="Clear" size={30} onPress={() => setQ('')} />}
        </View>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button
            title="Find new"
            icon={Sparkles}
            kind="secondary"
            style={{ flex: 1 }}
            onPress={() => setSheet('find')}
          />
          <Button
            title={`Add ${kindLabel(kind)?.label.toLowerCase()}`}
            icon={Plus}
            style={{ flex: 1 }}
            onPress={() => setSheet('add')}
          />
        </View>
      </View>

      <FlatList
        data={entries}
        keyExtractor={(e) => e.id}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 96, flexGrow: 1 }}
        refreshControl={
          <RefreshControl
            refreshing={list.isRefetching && !list.isPlaceholderData}
            onRefresh={refresh}
            tintColor={t.muted}
            colors={[t.brand]}
          />
        }
        ListEmptyComponent={
          list.isSuccess ? (
            query ? (
              <EmptyState
                icon={Search}
                title={`Nothing matches “${query}”`}
                body="Try fewer words, or another tab."
              />
            ) : (
              <EmptyState icon={Users} title={EMPTY[kind].title} body={EMPTY[kind].body} />
            )
          ) : (
            <ActivityIndicator color={t.muted} style={{ marginTop: 40 }} />
          )
        }
        renderItem={({ item }) => <EntryCard entry={item} onPress={() => setOpen(item.id)} />}
      />

      <Modal
        visible={selected !== null}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setOpen(null)}
      >
        {selected && (
          <EntryDetail entry={selected} onClose={() => setOpen(null)} onChange={refresh} />
        )}
      </Modal>
      <Modal
        visible={sheet !== null}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setSheet(null)}
      >
        {sheet === 'add' && (
          <AddEntry
            kind={kind}
            onClose={() => setSheet(null)}
            onAdded={(e) => {
              setSheet(null);
              refresh();
              setOpen(e.id);
            }}
          />
        )}
        {sheet === 'find' && <FindNew kind={kind} onClose={() => setSheet(null)} />}
      </Modal>
    </Screen>
  );
}

function EntryCard({ entry: e, onPress }: { entry: MarketEntryDto; onPress: () => void }) {
  return (
    <Press onPress={onPress} style={styles.card} scaleTo={0.985}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
        <Text style={[type.headline, { color: t.ink, flex: 1 }]} numberOfLines={2}>
          {e.name}
        </Text>
        {e.researching ? (
          <View style={styles.pill}>
            <ActivityIndicator size="small" color={t.brand} />
            <Text style={[type.caption, { color: t.brand }]}>Researching</Text>
          </View>
        ) : e.stage ? (
          <View style={styles.pill}>
            <Text style={[type.caption, { color: t.muted }]}>{e.stage}</Text>
          </View>
        ) : null}
      </View>
      {(e.location || e.website) && (
        <Text style={[type.footnote, { color: t.faint }]} numberOfLines={1}>
          {[e.location, e.website && host(e.website)].filter(Boolean).join(' · ')}
        </Text>
      )}
      <Text style={[type.callout, { color: t.muted }]} numberOfLines={3}>
        {e.summary ?? e.notes ?? (e.researchedAt ? 'Nothing found yet.' : 'Not researched yet.')}
      </Text>
    </Press>
  );
}

function SheetHeader({
  title,
  subtitle,
  onClose,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
}) {
  return (
    <View style={styles.sheetHeader}>
      <View style={{ flex: 1 }}>
        <Text style={[type.title, { color: t.ink }]} numberOfLines={2}>
          {title}
        </Text>
        {subtitle && <Text style={[type.footnote, { color: t.muted }]}>{subtitle}</Text>}
      </View>
      <IconButton icon={X} label="Close" onPress={onClose} />
    </View>
  );
}

function EntryDetail({
  entry: e,
  onClose,
  onChange,
}: {
  entry: MarketEntryDto;
  onClose: () => void;
  onChange: () => void;
}) {
  const { api } = useClient();
  const [notes, setNotes] = useState(e.notes ?? '');
  const [stage, setStage] = useState(e.stage ?? '');
  const dirty = notes !== (e.notes ?? '') || stage !== (e.stage ?? '');
  const save = useMutation({
    mutationFn: () =>
      api.patchMarket(e.id, { notes: notes.trim() || null, stage: stage.trim() || null }),
    onSuccess: () => {
      haptic.success();
      onChange();
    },
  });
  const research = useMutation({
    mutationFn: () => api.research(e.id),
    onSuccess: () => {
      haptic.success();
      onChange();
    },
  });
  const won = useMutation({
    mutationFn: () => api.patchMarket(e.id, { kind: 'client' }),
    onSuccess: onChange,
  });
  const remove = useMutation({
    mutationFn: () => api.removeFromMarket(e.id),
    onSuccess: () => {
      onClose();
      onChange();
    },
  });
  const askRemove = () =>
    Alert.alert(`Remove ${e.name}?`, 'Friday forgets what it found about them.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => remove.mutate() },
    ]);
  const error = (save.error ?? research.error ?? won.error ?? remove.error)?.message;

  const links = [
    e.website && { icon: Globe, text: host(e.website), url: href(e.website) },
    e.phone && { icon: Phone, text: e.phone, url: `tel:${e.phone}` },
    e.email && { icon: Mail, text: e.email, url: `mailto:${e.email}` },
    e.location && { icon: MapPin, text: e.location, url: null },
  ].filter(Boolean) as { icon: typeof Globe; text: string; url: string | null }[];

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: t.paper }}>
      <Backdrop />
      <SheetHeader title={e.name} subtitle={kindLabel(e.kind)?.label} onClose={onClose} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 48 }}>
        {links.length > 0 && (
          <View style={styles.box}>
            {links.map((l) => (
              <Press
                key={l.text}
                disabled={!l.url}
                onPress={() => l.url && void Linking.openURL(l.url)}
                style={styles.link}
              >
                <l.icon size={17} color={l.url ? t.brand : t.faint} />
                <Text style={[type.callout, { color: l.url ? t.ink : t.muted, flex: 1 }]}>
                  {l.text}
                </Text>
              </Press>
            ))}
          </View>
        )}

        <View style={[styles.box, { paddingTop: 16, gap: 10 }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={[type.headline, { color: t.ink, flex: 1 }]}>What Friday found</Text>
            {e.researching ? (
              <ActivityIndicator color={t.brand} />
            ) : (
              <IconButton
                icon={RefreshCw}
                label={e.researchedAt ? 'Research again' : 'Research'}
                disabled={research.isPending}
                onPress={() => research.mutate()}
              />
            )}
          </View>
          <Text style={[type.callout, { color: e.summary ? t.ink : t.muted }]}>
            {e.summary ??
              (e.researching
                ? 'Friday is looking this up on the web. It’ll tell you in Chat when it’s done.'
                : 'Nothing yet. Tap research and Friday looks up what they do, prices, reviews and contacts.')}
          </Text>
          {e.facts.map((f) => (
            <View key={`${f.label}:${f.value}`} style={{ gap: 2 }}>
              <Text style={[type.footnote, { color: t.muted, fontFamily: font.semibold }]}>
                {f.label}
              </Text>
              <Text style={[type.callout, { color: t.ink }]}>{f.value}</Text>
            </View>
          ))}
          {e.researchedAt && (
            <Text style={[type.caption, { color: t.faint }]}>
              Researched {new Date(e.researchedAt).toLocaleDateString()}
            </Text>
          )}
        </View>

        <History entryId={e.id} />

        <Field
          label="Stage"
          placeholder="talking, signed, lost…"
          value={stage}
          onChangeText={setStage}
        />
        <Field
          label="Your notes"
          value={notes}
          onChangeText={setNotes}
          multiline
          style={{ minHeight: 90, textAlignVertical: 'top' }}
        />
        {error && <Text style={[type.footnote, { color: t.bad }]}>{error}</Text>}
        <Button
          title="Save"
          disabled={!dirty}
          busy={save.isPending}
          onPress={() => save.mutate()}
        />
        {e.kind === 'lead' && (
          <Button
            title="Won: make it a client"
            kind="secondary"
            busy={won.isPending}
            onPress={() => won.mutate()}
          />
        )}
        <Button title="Remove" kind="ghost" busy={remove.isPending} onPress={askRemove} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const EVENT_LABEL: Record<MarketEventKind, string> = {
  note: 'Note',
  message: 'Message',
  call: 'Call',
  order: 'Order',
  payment: 'Payment',
  meeting: 'Meeting',
  other: 'Other',
};

/** What was said and done with them, newest first; add a line yourself. */
function History({ entryId }: { entryId: string }) {
  const { api } = useClient();
  const queryClient = useQueryClient();
  const events = useQuery({
    queryKey: ['market', 'events', entryId],
    queryFn: () => api.marketEvents(entryId),
  });
  const [text, setText] = useState('');
  const add = useMutation({
    mutationFn: () => api.addMarketEvent(entryId, { kind: 'note', text: text.trim() }),
    onSuccess: () => {
      setText('');
      haptic.tick();
      void queryClient.invalidateQueries({ queryKey: ['market', 'events', entryId] });
    },
  });
  const list = events.data ?? [];
  return (
    <View style={[styles.box, { paddingTop: 16, gap: 10 }]}>
      <Text style={[type.headline, { color: t.ink }]}>History</Text>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
        <View style={{ flex: 1 }}>
          <Field
            value={text}
            onChangeText={setText}
            placeholder="Add a note: a call, an order…"
            accessibilityLabel="Add to their history"
          />
        </View>
        <Button
          title="Add"
          kind="secondary"
          disabled={!text.trim()}
          busy={add.isPending}
          onPress={() => add.mutate()}
        />
      </View>
      {list.length === 0 ? (
        <Text style={[type.footnote, { color: t.muted }]}>
          {events.isLoading
            ? 'Loading…'
            : 'Nothing yet. Friday adds to it when it messages them or something happens.'}
        </Text>
      ) : (
        list.map((ev) => (
          <View key={ev.id} style={styles.event}>
            <Text style={[type.caption, { color: t.muted }]}>
              {EVENT_LABEL[ev.kind]} ·{' '}
              {new Date(ev.at).toLocaleString(undefined, {
                dateStyle: 'medium',
                timeStyle: 'short',
              })}{' '}
              ·{' '}
              {ev.source === 'owner'
                ? 'by you'
                : ev.source === 'auto'
                  ? 'sent by Friday'
                  : 'by Friday'}
            </Text>
            <Text style={[type.callout, { color: t.ink }]} selectable>
              {ev.text}
            </Text>
          </View>
        ))
      )}
    </View>
  );
}

function AddEntry({
  kind,
  onClose,
  onAdded,
}: {
  kind: MarketKind;
  onClose: () => void;
  onAdded: (e: MarketEntryDto) => void;
}) {
  const { api } = useClient();
  const [f, setF] = useState({
    name: '',
    website: '',
    location: '',
    phone: '',
    email: '',
    notes: '',
  });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const opt = (v: string) => v.trim() || null;
  const add = useMutation({
    mutationFn: () =>
      api.addToMarket({
        kind,
        name: f.name.trim(),
        website: opt(f.website),
        location: opt(f.location),
        phone: opt(f.phone),
        email: opt(f.email),
        notes: opt(f.notes),
      }),
    onSuccess: (e) => {
      haptic.success();
      onAdded(e);
    },
    onError: () => haptic.error(),
  });
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: t.paper }}>
      <Backdrop />
      <SheetHeader
        title={`Add ${kindLabel(kind)?.label.toLowerCase()}`}
        subtitle="Just the name is enough. Friday can research the rest."
        onClose={onClose}
      />
      <ScrollView
        contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 48 }}
        keyboardShouldPersistTaps="handled"
      >
        <Field label="Name" value={f.name} onChangeText={set('name')} autoFocus />
        <Field
          label="Website"
          value={f.website}
          onChangeText={set('website')}
          autoCapitalize="none"
          keyboardType="url"
        />
        <Field label="Location" value={f.location} onChangeText={set('location')} />
        <Field label="Phone" value={f.phone} onChangeText={set('phone')} keyboardType="phone-pad" />
        <Field
          label="Email"
          value={f.email}
          onChangeText={set('email')}
          autoCapitalize="none"
          keyboardType="email-address"
        />
        <Field
          label="Notes"
          value={f.notes}
          onChangeText={set('notes')}
          multiline
          style={{ minHeight: 80, textAlignVertical: 'top' }}
        />
        {add.error && <Text style={[type.footnote, { color: t.bad }]}>{add.error.message}</Text>}
        <Button
          title="Add"
          size="lg"
          disabled={!f.name.trim()}
          busy={add.isPending}
          onPress={() => add.mutate()}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function FindNew({ kind, onClose }: { kind: MarketKind; onClose: () => void }) {
  const { api } = useClient();
  const [brief, setBrief] = useState('');
  const [count, setCount] = useState(5);
  const find = useMutation({
    mutationFn: () =>
      api.discover({ kind, count, ...(brief.trim() ? { brief: brief.trim() } : {}) }),
    onSuccess: () => {
      haptic.success();
      onClose();
    },
    onError: () => haptic.error(),
  });
  const what = kind === 'client' ? 'leads' : (kindLabel(kind)?.plural.toLowerCase() ?? '');
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: t.paper }}>
      <Backdrop />
      <SheetHeader
        title={`Find new ${what}`}
        subtitle="Friday searches the web, saves what it finds here, and tells you in Chat when it’s done."
        onClose={onClose}
      />
      <ScrollView
        contentContainerStyle={{ padding: 16, gap: 16 }}
        keyboardShouldPersistTaps="handled"
      >
        <Field
          label="What to look for (optional)"
          placeholder={
            kind === 'competitor'
              ? 'Where, how big, what they sell…'
              : 'What kind of business, where…'
          }
          value={brief}
          onChangeText={setBrief}
          multiline
          style={{ minHeight: 90, textAlignVertical: 'top' }}
        />
        <View style={{ gap: 6 }}>
          <Text style={[type.footnote, { color: t.muted, fontFamily: font.medium }]}>How many</Text>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {[3, 5, 10].map((n) => (
              <Button
                key={n}
                title={String(n)}
                kind={count === n ? 'primary' : 'secondary'}
                style={{ flex: 1 }}
                onPress={() => setCount(n)}
              />
            ))}
          </View>
        </View>
        {find.error && <Text style={[type.footnote, { color: t.bad }]}>{find.error.message}</Text>}
        <Button
          title="Start looking"
          icon={Sparkles}
          size="lg"
          busy={find.isPending}
          onPress={() => find.mutate()}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = themed(() => ({
  // Underline tabs: the chosen one gets a line under it, nothing gets a box.
  segments: {
    flexDirection: 'row',
    gap: 20,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: t.line,
  },
  segment: {
    alignItems: 'center',
    paddingVertical: 10,
    marginBottom: -StyleSheet.hairlineWidth,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingStart: 12,
    paddingEnd: 4,
    backgroundColor: t.card,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: t.line,
  },
  card: {
    gap: 6,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: t.line,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: t.raised,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 16,
    paddingTop: 20,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: t.line,
  },
  box: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: t.line,
  },
  event: {
    gap: 3,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: t.line,
  },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: t.line,
  },
}));
