import {
  DEFAULT_VOICE,
  VOICE_SPEED,
  type VoiceSettings,
  type VoiceSettingsInput,
} from '@friday/contracts';
import { MinusIcon as Minus, PlusIcon as Plus, TrashIcon as Trash2 } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { MailboxesPanel } from '../../components/MailboxesPanel';
import { PageHeader, Row, RowNote, Section } from '../../components/page';
import { TalkStylePanel } from '../../components/TalkStylePanel';
import { VaultPanel } from '../../components/VaultPanel';
import { VoicePicker } from '../../components/VoicePicker';
import { api } from '../../lib/api';
import { useMe } from '../_app';

export const Route = createFileRoute('/_app/settings')({ component: Settings });

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const HOUR_ITEMS = HOURS.map((h) => ({
  value: String(h),
  label: `${String(h).padStart(2, '0')}:00`,
}));
const WATCH_ITEMS = [
  { value: '0', label: "Don't check" },
  { value: '5', label: 'Every 5 minutes' },
  { value: '15', label: 'Every 15 minutes' },
  { value: '60', label: 'Every hour' },
];

function Settings() {
  const queryClient = useQueryClient();
  const me = useMe().data;
  const rules = useQuery({ queryKey: ['rules'], queryFn: api.rules });
  const audit = useQuery({ queryKey: ['audit'], queryFn: api.audit });
  const routines = useQuery({ queryKey: ['routines'], queryFn: api.routines });
  const stopRoutine = useMutation({
    mutationFn: api.removeRoutine,
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['routines'] }),
  });
  const [hour, setHour] = useState(9);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['rules'] });
  const rule = useMutation({
    mutationFn: (v: { id: string; ok: boolean }) =>
      v.ok ? api.confirmRule(v.id) : api.rejectRule(v.id),
    onSuccess: refresh,
  });
  const review = useMutation({
    mutationFn: api.review,
    onSuccess: () =>
      toast.success('Friday is looking over the business now. The report arrives in Chat.'),
  });
  const watch = useQuery({ queryKey: ['inbox-watch'], queryFn: api.inboxWatch });
  const setWatch = useMutation({
    mutationFn: api.setInboxWatch,
    onSuccess: (r) => {
      queryClient.setQueryData(['inbox-watch'], r);
      toast.success(
        r.everyMinutes
          ? `Friday checks your messages every ${r.everyMinutes} minutes.`
          : 'Friday stopped watching your messages.',
      );
    },
  });
  const checkNow = useMutation({
    mutationFn: api.checkInbox,
    onSuccess: (r) =>
      toast.success(
        r.new > 0
          ? `${r.new} new ${r.new === 1 ? 'message' : 'messages'}. Friday's note arrives in Chat.`
          : 'Nothing new.',
      ),
  });
  const daily = useMutation({
    mutationFn: (enabled: boolean) => api.dailyReview(enabled, hour),
    onSuccess: (_, enabled) =>
      toast.success(enabled ? `Daily check scheduled at ${hour}:00.` : 'Daily check turned off.'),
  });

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-10">
      <PageHeader
        title="Settings"
        description="How Friday works for you: what it checks, when, and what it may do alone."
      />

      <Section
        title="Daily check"
        description="Friday looks over the business, does what it may do alone, and asks about the rest."
      >
        <Row
          title="Check now"
          description="The report arrives in Chat."
          control={
            <Button variant="outline" onClick={() => review.mutate()} disabled={review.isPending}>
              {review.isPending ? 'Starting…' : 'Run the check'}
            </Button>
          }
        />
        <Row
          title="Every day"
          description="Friday runs the check on its own at this hour."
          control={
            <>
              <Select
                value={String(hour)}
                onValueChange={(v) => setHour(Number(v))}
                items={HOUR_ITEMS}
              >
                <SelectTrigger className="w-24" aria-label="Hour">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {HOUR_ITEMS.map((h) => (
                    <SelectItem key={h.value} value={h.value}>
                      {h.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button onClick={() => daily.mutate(true)}>Schedule</Button>
              <Button variant="ghost" onClick={() => daily.mutate(false)}>
                Turn off
              </Button>
            </>
          }
        />
      </Section>

      <Section
        title="New messages"
        description="Friday checks WhatsApp and Gmail for unread messages, and Discord for mentions, then handles them the way you told it in setup."
      >
        <Row
          title="How often"
          control={
            <>
              <Select
                value={String(watch.data?.everyMinutes ?? 0)}
                onValueChange={(v) => setWatch.mutate(Number(v))}
                disabled={!watch.data || setWatch.isPending}
                items={WATCH_ITEMS}
              >
                <SelectTrigger className="w-44" aria-label="How often to check">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {WATCH_ITEMS.map((w) => (
                    <SelectItem key={w.value} value={w.value}>
                      {w.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                variant="outline"
                onClick={() => checkNow.mutate()}
                disabled={!watch.data?.everyMinutes || checkNow.isPending}
              >
                {checkNow.isPending ? 'Checking…' : 'Check messages now'}
              </Button>
            </>
          }
        />
      </Section>

      <Section
        title="How Friday talks to you"
        description="Friday learns how you write from your messages and talks to you, and for you, the same way. Only for this account."
      >
        <TalkStylePanel />
      </Section>

      <Section
        title="Mailboxes"
        description="Your email addresses and what each is for. Friday reads and writes from the one that fits: quotes from sales, family from personal."
      >
        <MailboxesPanel />
      </Section>

      <Section
        title="Voice on calls"
        description="Which voice Friday speaks with, and how fast. You can also tell it on a call: “slow down”, “keep it shorter”. It remembers."
      >
        <VoiceOnCalls />
      </Section>

      <Section
        title="Routines"
        description='Ask Friday in chat, e.g. "every evening at 9, send me a summary of the day on WhatsApp".'
      >
        {routines.data?.length === 0 && <RowNote>No routines yet.</RowNote>}
        {routines.data?.map((r) => (
          <Row
            key={r.id}
            title={<span dir="auto">{r.title}</span>}
            description={r.when}
            control={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Stop ${r.title}`}
                onClick={() => stopRoutine.mutate(r.id)}
              >
                <Trash2 aria-hidden />
              </Button>
            }
          />
        ))}
      </Section>

      <Section
        title="Cards and logins"
        description="What Friday may pay with and sign in to on your behalf."
      >
        <VaultPanel />
      </Section>

      <Section
        title="What Friday may do on its own"
        description="Set during the first day, or when Friday asks. Until you confirm, it asks before spending money or writing to anyone."
      >
        {rules.data?.length === 0 && (
          <RowNote>No rules yet: Friday uses the safe defaults.</RowNote>
        )}
        {rules.data?.map((r) => (
          <Row
            key={r.id}
            title={<span dir="auto">{r.sentence ?? `${r.riskTier}: ${r.mode}`}</span>}
            description={<RuleState state={r.state} />}
            control={
              r.state === 'Proposed' && (
                <>
                  <Button size="sm" onClick={() => rule.mutate({ id: r.id, ok: true })}>
                    Confirm
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => rule.mutate({ id: r.id, ok: false })}
                  >
                    Not this
                  </Button>
                </>
              )
            }
          />
        ))}
      </Section>

      <Section title="Activity" description="Everything Friday did, and who decided.">
        <ol className="max-h-96 overflow-y-auto text-sm *:border-b *:border-border/60 *:last:border-b-0">
          {audit.data?.map((a) => (
            <li
              key={`${a.at}-${a.action}-${JSON.stringify(a.data).length}`}
              className="flex items-baseline gap-4 py-2.5"
            >
              <span className="w-16 shrink-0 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                {new Date(a.at).toLocaleTimeString(undefined, {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
              <span className="min-w-0 flex-1 truncate font-mono text-xs" title={a.action}>
                {a.action}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {actorName(a.actor, me?.member.id)}
              </span>
            </li>
          ))}
        </ol>
      </Section>
    </div>
  );
}

/** A rule's state as a word with its dot: never colour alone. */
function RuleState({ state }: { state: string }) {
  const tone =
    state === 'Active' ? 'bg-success' : state === 'Proposed' ? 'bg-warning' : 'bg-muted-foreground';
  const word = state === 'Active' ? 'On' : state === 'Proposed' ? 'Waiting for you' : state;
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className={`size-1.5 rounded-full ${tone}`} />
      {word}
    </span>
  );
}

function VoiceOnCalls() {
  const queryClient = useQueryClient();
  const voice = useQuery({ queryKey: ['voice'], queryFn: api.voiceSettings });
  const set = useMutation({
    mutationFn: (change: VoiceSettingsInput) => api.setVoiceSettings(change),
    onMutate: (change) =>
      queryClient.setQueryData<VoiceSettings>(
        ['voice'],
        (now) =>
          now && {
            speed: change.speed ?? now.speed,
            voice: change.voice ?? now.voice,
          },
      ),
    onSuccess: (v) => queryClient.setQueryData(['voice'], v),
    onError: () => void queryClient.invalidateQueries({ queryKey: ['voice'] }),
  });
  const speed = voice.data?.speed ?? VOICE_SPEED.default;
  const chosen = voice.data?.voice ?? DEFAULT_VOICE;
  const step = (d: number) =>
    set.mutate({ speed: Number((speed + d * VOICE_SPEED.step).toFixed(1)) });
  return (
    <>
      <VoicePicker
        value={chosen}
        disabled={!voice.data}
        onChange={(v) => set.mutate({ voice: v })}
      />
      <Row
        title="Speed"
        description={
          speed < 0.85 ? 'Slower' : speed < 0.95 ? 'Relaxed' : speed < 1.05 ? 'Natural' : 'Faster'
        }
        control={
          <>
            <Button
              variant="outline"
              size="icon"
              aria-label="Speak slower"
              disabled={speed <= VOICE_SPEED.min}
              onClick={() => step(-1)}
            >
              <Minus />
            </Button>
            <span className="w-14 text-center text-sm font-medium tabular-nums">
              {speed.toFixed(1)}×
            </span>
            <Button
              variant="outline"
              size="icon"
              aria-label="Speak faster"
              disabled={speed >= VOICE_SPEED.max}
              onClick={() => step(1)}
            >
              <Plus />
            </Button>
          </>
        }
      />
    </>
  );
}

/** "member:<id>" → a person; "friday" and "system" read as Friday. */
function actorName(actor: string, myId: string | undefined): string {
  if (actor.startsWith('member:')) return actor === `member:${myId}` ? 'You' : 'Team';
  return actor === 'system' ? 'System' : 'Friday';
}
