import {
  MARKET_KINDS,
  type MarketEntryDto,
  type MarketEntryInput,
  type MarketKind,
} from '@friday/contracts';
import {
  ArrowSquareOutIcon as ExternalLink,
  GlobeIcon as Globe,
  CircleNotchIcon as Loader2,
  EnvelopeSimpleIcon as Mail,
  MapPinIcon as MapPin,
  PhoneIcon as Phone,
  PlusIcon as Plus,
  ArrowsClockwiseIcon as RefreshCw,
  MagnifyingGlassIcon as Search,
  SparkleIcon as Sparkles,
  UsersIcon as Users,
} from '@phosphor-icons/react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { type FormEvent, type ReactNode, useEffect, useId, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { EmptyState, PageHeader } from '../../components/page';
import { api } from '../../lib/api';

export const Route = createFileRoute('/_app/market')({ component: Market });

const label = (k: MarketKind) => MARKET_KINDS.find((m) => m.kind === k) ?? MARKET_KINDS[0];

const EMPTY: Record<MarketKind, { title: string; body: string }> = {
  client: {
    title: 'No clients yet',
    body: 'Add the people and businesses you work for, or tell Friday about them in Chat.',
  },
  lead: {
    title: 'No leads yet',
    body: 'Leads are clients you could win. Ask Friday to find some, and say what kind you want.',
  },
  competitor: {
    title: 'No competitors yet',
    body: 'Add the ones you know, or let Friday find others on the web and research what they offer.',
  },
};

function useDebounced<T>(value: T, ms = 250): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function Market() {
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<MarketKind>('client');
  const [q, setQ] = useState('');
  const query = useDebounced(q.trim());
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [finding, setFinding] = useState(false);

  const all = useQuery({ queryKey: ['market', 'all'], queryFn: () => api.market() });
  const list = useQuery({
    queryKey: ['market', kind, query],
    queryFn: () => api.market(kind, query || undefined),
    placeholderData: keepPreviousData,
  });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['market'] });
  const counts = Object.fromEntries(
    MARKET_KINDS.map((m) => [m.kind, (all.data ?? []).filter((e) => e.kind === m.kind).length]),
  ) as Record<MarketKind, number>;

  const add = useMutation({
    mutationFn: (input: MarketEntryInput) => api.addToMarket(input),
    onSuccess: (e) => {
      setAdding(false);
      refresh();
      setOpen(e.id);
    },
  });
  const discover = useMutation({
    mutationFn: (v: { brief: string; count: number }) =>
      api.discover({ kind, count: v.count, ...(v.brief ? { brief: v.brief } : {}) }),
    onSuccess: () => setFinding(false),
  });

  const entries = list.data ?? [];
  const selected = (all.data ?? []).find((e) => e.id === open) ?? null;
  const k = label(kind);

  return (
    <section className="mx-auto max-w-5xl">
      <PageHeader
        title="Market"
        description="Your clients, the leads you could win, and your competitors. Friday researches each on the web and finds new ones when you ask."
      >
        <Button variant="outline" onClick={() => setFinding(true)}>
          <Sparkles aria-hidden />
          Find new
        </Button>
        <Button onClick={() => setAdding(true)}>
          <Plus aria-hidden />
          Add {k?.label.toLowerCase()}
        </Button>
      </PageHeader>

      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div role="tablist" aria-label="Kind" className="inline-flex rounded-lg bg-muted p-1">
          {MARKET_KINDS.map((m) => (
            <button
              key={m.kind}
              type="button"
              role="tab"
              aria-selected={kind === m.kind}
              onClick={() => setKind(m.kind)}
              className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-sm font-medium text-muted-foreground transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                kind === m.kind && 'bg-background text-foreground shadow-sm',
              )}
            >
              {m.plural}
              <span className="text-xs tabular-nums opacity-60">{counts[m.kind] || ''}</span>
            </button>
          ))}
        </div>
        <div className="relative flex-1">
          <Search
            aria-hidden
            className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={`Search ${k?.plural.toLowerCase()} by name, place, notes or tag`}
            aria-label="Search"
            className="ps-8"
            dir="auto"
          />
        </div>
      </div>

      {list.isSuccess && entries.length === 0 && (
        <EmptyState
          icon={query ? <Search /> : <Users />}
          title={query ? `Nothing matches “${query}”` : EMPTY[kind].title}
        >
          {query ? (
            'Try fewer words, or search another tab.'
          ) : (
            <>
              <p>{EMPTY[kind].body}</p>
              <div className="mt-4 flex justify-center gap-2">
                <Button size="sm" variant="outline" onClick={() => setFinding(true)}>
                  <Sparkles aria-hidden />
                  Find {kind === 'client' ? 'leads' : k?.plural.toLowerCase()}
                </Button>
                <Button size="sm" onClick={() => setAdding(true)}>
                  <Plus aria-hidden />
                  Add one
                </Button>
              </div>
            </>
          )}
        </EmptyState>
      )}

      {entries.length > 0 && (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {entries.map((e) => (
            <li key={e.id}>
              <EntryCard entry={e} onOpen={() => setOpen(e.id)} />
            </li>
          ))}
        </ul>
      )}

      {selected && <EntrySheet entry={selected} onClose={() => setOpen(null)} onChange={refresh} />}

      {adding && (
        <Sheet
          title={`Add ${k?.label.toLowerCase()}`}
          description="Just the name is enough. Friday can research the rest."
          onClose={() => setAdding(false)}
        >
          <AddForm
            kind={kind}
            busy={add.isPending}
            error={add.error?.message ?? null}
            onSave={(input) => add.mutate(input)}
          />
        </Sheet>
      )}

      {finding && (
        <Sheet
          title={kind === 'client' ? 'Find new leads' : `Find new ${k?.plural.toLowerCase()}`}
          description={
            kind === 'competitor'
              ? 'Friday searches the web for businesses like yours, saves them here, and tells you in Chat when it’s done.'
              : 'Friday searches the web for businesses that could buy from you, saves them as leads, and tells you in Chat when it’s done.'
          }
          onClose={() => setFinding(false)}
        >
          <FindForm
            kind={kind}
            busy={discover.isPending}
            error={discover.error?.message ?? null}
            onFind={(v) => discover.mutate(v)}
          />
        </Sheet>
      )}
    </section>
  );
}

const host = (url: string) => url.replace(/^https?:\/\//, '').replace(/\/$/, '');
const href = (url: string) => (/^https?:\/\//.test(url) ? url : `https://${url}`);

function EntryCard({ entry: e, onOpen }: { entry: MarketEntryDto; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex h-full w-full flex-col gap-2 rounded-xl border bg-card p-4 text-start transition-colors outline-none hover:border-foreground/20 hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex items-start justify-between gap-2">
        <span className="font-medium leading-snug" dir="auto">
          {e.name}
        </span>
        {e.researching ? (
          <Badge variant="secondary" className="shrink-0 gap-1">
            <Loader2 aria-hidden className="size-3 animate-spin" />
            Researching
          </Badge>
        ) : (
          e.stage && (
            <Badge variant="outline" className="shrink-0">
              {e.stage}
            </Badge>
          )
        )}
      </div>
      {(e.location || e.website) && (
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {e.location && (
            <span className="inline-flex items-start gap-1">
              <MapPin aria-hidden className="mt-0.5 size-3 shrink-0" />
              {e.location}
            </span>
          )}
          {e.website && (
            <span className="inline-flex min-w-0 items-center gap-1">
              <Globe aria-hidden className="size-3 shrink-0" />
              <span className="truncate">{host(e.website)}</span>
            </span>
          )}
        </div>
      )}
      <p className="line-clamp-3 text-sm text-muted-foreground" dir="auto">
        {e.summary ?? e.notes ?? (e.researchedAt ? 'Nothing found yet.' : 'Not researched yet.')}
      </p>
      {e.tags.length > 0 && (
        <div className="mt-auto flex flex-wrap gap-1 pt-1">
          {e.tags.slice(0, 4).map((t) => (
            <Badge key={t} variant="secondary" className="font-normal">
              {t}
            </Badge>
          ))}
        </div>
      )}
    </button>
  );
}

function EntrySheet({
  entry: e,
  onClose,
  onChange,
}: {
  entry: MarketEntryDto;
  onClose: () => void;
  onChange: () => void;
}) {
  const [notes, setNotes] = useState(e.notes ?? '');
  const [stage, setStage] = useState(e.stage ?? '');
  const [tags, setTags] = useState(e.tags.join(', '));
  const dirty =
    notes !== (e.notes ?? '') || stage !== (e.stage ?? '') || tags !== e.tags.join(', ');
  const save = useMutation({
    mutationFn: () =>
      api.patchMarket(e.id, {
        notes: notes.trim() || null,
        stage: stage.trim() || null,
        tags: tags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
      }),
    onSuccess: onChange,
  });
  const research = useMutation({ mutationFn: () => api.research(e.id), onSuccess: onChange });
  const move = useMutation({
    mutationFn: (kind: MarketKind) => api.patchMarket(e.id, { kind }),
    onSuccess: onChange,
  });
  const remove = useMutation({
    mutationFn: () => api.removeFromMarket(e.id),
    onSuccess: () => {
      onClose();
      onChange();
    },
  });
  const busy = save.isPending || research.isPending || move.isPending || remove.isPending;
  const error = (save.error ?? research.error ?? move.error ?? remove.error)?.message;

  return (
    <Sheet title={e.name} description={label(e.kind)?.label} onClose={onClose} wide>
      <div className="max-h-[70vh] space-y-5 overflow-y-auto pe-1">
        {(e.website || e.phone || e.email || e.location) && (
          <div className="flex flex-wrap gap-2">
            {e.website && (
              <Button asChild size="sm" variant="outline">
                <a href={href(e.website)} target="_blank" rel="noreferrer">
                  <ExternalLink aria-hidden />
                  {host(e.website)}
                </a>
              </Button>
            )}
            {e.phone && (
              <Button asChild size="sm" variant="outline">
                <a href={`tel:${e.phone}`}>
                  <Phone aria-hidden />
                  {e.phone}
                </a>
              </Button>
            )}
            {e.email && (
              <Button asChild size="sm" variant="outline">
                <a href={`mailto:${e.email}`}>
                  <Mail aria-hidden />
                  {e.email}
                </a>
              </Button>
            )}
            {e.location && (
              <span className="inline-flex h-8 items-center gap-1 px-2 text-sm text-muted-foreground">
                <MapPin aria-hidden className="size-3.5" />
                {e.location}
              </span>
            )}
          </div>
        )}

        <div className="rounded-lg border bg-muted/30 p-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">What Friday found</h3>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy || e.researching}
              onClick={() => research.mutate()}
            >
              {e.researching ? (
                <Loader2 aria-hidden className="animate-spin" />
              ) : (
                <RefreshCw aria-hidden />
              )}
              {e.researching ? 'Researching…' : e.researchedAt ? 'Research again' : 'Research'}
            </Button>
          </div>
          {e.summary ? (
            <p className="text-sm leading-relaxed" dir="auto">
              {e.summary}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              {e.researching
                ? 'Friday is looking this up on the web. It’ll tell you in Chat when it’s done.'
                : 'Nothing yet. Research looks up what they do, their prices, reviews and contacts.'}
            </p>
          )}
          {e.facts.length > 0 && (
            <dl className="mt-3 grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
              {e.facts.map((f) => (
                <div key={`${f.label}:${f.value}`} className="contents">
                  <dt className="font-medium text-muted-foreground">{f.label}</dt>
                  <dd dir="auto">{f.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {e.researchedAt && (
            <p className="mt-3 text-xs text-muted-foreground">
              Researched {new Date(e.researchedAt).toLocaleDateString()}
            </p>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Stage" hint="talking, signed, lost…">
            {(id) => (
              <Input id={id} value={stage} onChange={(x) => setStage(x.target.value)} dir="auto" />
            )}
          </Field>
          <Field label="Tags" hint="comma separated">
            {(id) => (
              <Input id={id} value={tags} onChange={(x) => setTags(x.target.value)} dir="auto" />
            )}
          </Field>
          <Field label="Your notes" className="sm:col-span-2">
            {(id) => (
              <Textarea
                id={id}
                rows={3}
                value={notes}
                onChange={(x) => setNotes(x.target.value)}
                dir="auto"
              />
            )}
          </Field>
        </div>

        {error && <p className="text-sm text-destructive">{error}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t pt-4">
        <Button disabled={busy || !dirty} onClick={() => save.mutate()}>
          Save
        </Button>
        {e.kind === 'lead' && (
          <Button variant="outline" disabled={busy} onClick={() => move.mutate('client')}>
            Won: make it a client
          </Button>
        )}
        <Button
          variant="ghost"
          className="ms-auto text-destructive hover:text-destructive"
          disabled={busy}
          onClick={() => remove.mutate()}
        >
          Remove
        </Button>
      </div>
    </Sheet>
  );
}

function AddForm({
  kind,
  busy,
  error,
  onSave,
}: {
  kind: MarketKind;
  busy: boolean;
  error: string | null;
  onSave: (input: MarketEntryInput) => void;
}) {
  const [f, setF] = useState({
    name: '',
    website: '',
    phone: '',
    email: '',
    location: '',
    notes: '',
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!f.name.trim()) return;
    const opt = (v: string) => v.trim() || null;
    onSave({
      kind,
      name: f.name.trim(),
      website: opt(f.website),
      phone: opt(f.phone),
      email: opt(f.email),
      location: opt(f.location),
      notes: opt(f.notes),
    });
  };
  return (
    <form onSubmit={submit} className="grid grid-cols-2 gap-4">
      <Field label="Name" className="col-span-2">
        {(id) => (
          <Input id={id} value={f.name} onChange={set('name')} dir="auto" required autoFocus />
        )}
      </Field>
      <Field label="Website">
        {(id) => <Input id={id} value={f.website} onChange={set('website')} inputMode="url" />}
      </Field>
      <Field label="Location">
        {(id) => <Input id={id} value={f.location} onChange={set('location')} dir="auto" />}
      </Field>
      <Field label="Phone">
        {(id) => <Input id={id} value={f.phone} onChange={set('phone')} inputMode="tel" />}
      </Field>
      <Field label="Email">
        {(id) => <Input id={id} value={f.email} onChange={set('email')} inputMode="email" />}
      </Field>
      <Field label="Notes" className="col-span-2">
        {(id) => <Textarea id={id} rows={2} value={f.notes} onChange={set('notes')} dir="auto" />}
      </Field>
      {error && <p className="col-span-2 text-sm text-destructive">{error}</p>}
      <Button type="submit" size="lg" className="col-span-2" disabled={busy || !f.name.trim()}>
        Add
      </Button>
    </form>
  );
}

function FindForm({
  kind,
  busy,
  error,
  onFind,
}: {
  kind: MarketKind;
  busy: boolean;
  error: string | null;
  onFind: (v: { brief: string; count: number }) => void;
}) {
  const [brief, setBrief] = useState('');
  const [count, setCount] = useState(5);
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        onFind({ brief: brief.trim(), count });
      }}
    >
      <Field label="What to look for" hint="optional">
        {(id) => (
          <Textarea
            id={id}
            rows={3}
            value={brief}
            onChange={(e) => setBrief(e.target.value)}
            placeholder={
              kind === 'competitor'
                ? 'Where, how big, what they sell…'
                : 'What kind of business, where, how big…'
            }
            dir="auto"
          />
        )}
      </Field>
      <div className="space-y-2">
        <Label>How many</Label>
        <div className="flex gap-2">
          {[3, 5, 10].map((n) => (
            <Button
              key={n}
              type="button"
              variant={count === n ? 'default' : 'outline'}
              aria-pressed={count === n}
              onClick={() => setCount(n)}
            >
              {n}
            </Button>
          ))}
        </div>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <Button type="submit" size="lg" className="w-full" disabled={busy}>
        <Sparkles aria-hidden />
        Start looking
      </Button>
    </form>
  );
}

function Sheet({
  title,
  description,
  wide,
  onClose,
  children,
}: {
  title: string;
  description?: string | undefined;
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={wide ? 'sm:max-w-2xl' : 'sm:max-w-lg'}>
        <DialogHeader>
          <DialogTitle dir="auto">{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

function Field({
  label,
  hint,
  className,
  children,
}: {
  label: string;
  hint?: string;
  className?: string;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className={cn('space-y-2', className)}>
      <div className="flex items-baseline justify-between">
        <Label htmlFor={id}>{label}</Label>
        {hint && (
          <span aria-hidden className="text-xs text-muted-foreground">
            {hint}
          </span>
        )}
      </div>
      {children(id)}
    </div>
  );
}
