import {
  DEFAULT_VOICE,
  VOICE_SPEED,
  type VoiceSettings,
  type VoiceSettingsInput,
} from '@friday/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Minus, Plus, Trash2 } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { MailboxesPanel } from '../../components/MailboxesPanel';
import { PageHeader } from '../../components/page';
import { VaultPanel } from '../../components/VaultPanel';
import { VoicePicker } from '../../components/VoicePicker';
import { api } from '../../lib/api';
import { useMe } from '../_app';

export const Route = createFileRoute('/_app/settings')({ component: Settings });

const HOURS = Array.from({ length: 24 }, (_, h) => h);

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
    <section className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="Settings"
        description="How Friday works for you: what it checks, when, and what it may do alone."
      />

      <Panel
        title="Daily check"
        description="Friday looks over the business, does what it may do alone, and asks about the rest."
      >
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => review.mutate()} disabled={review.isPending}>
            Run it now
          </Button>
          <Separator
            orientation="vertical"
            className="mx-1 hidden h-6 data-vertical:self-center sm:block"
          />
          <span className="text-sm text-muted-foreground">Every day at</span>
          <Select value={String(hour)} onValueChange={(v) => setHour(Number(v))}>
            <SelectTrigger className="w-24" aria-label="Hour">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {HOURS.map((h) => (
                <SelectItem key={h} value={String(h)}>
                  {String(h).padStart(2, '0')}:00
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" onClick={() => daily.mutate(true)}>
            Schedule
          </Button>
          <Button variant="ghost" onClick={() => daily.mutate(false)}>
            Turn off
          </Button>
        </div>
      </Panel>

      <Panel
        title="Mailboxes"
        description="Your email addresses and what each is for. Friday reads and writes from the one that fits: quotes from sales, family from personal."
      >
        <MailboxesPanel />
      </Panel>

      <Panel
        title="Voice on calls"
        description="Which voice Friday speaks with, and how fast. You can also tell it on a call: “slow down”, “keep it shorter”. It remembers."
      >
        <VoiceOnCalls />
      </Panel>

      <Panel
        title="New messages"
        description="Friday checks WhatsApp and Gmail for unread messages, and Discord for mentions, then handles them the way you told it in setup."
      >
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={String(watch.data?.everyMinutes ?? 0)}
            onValueChange={(v) => setWatch.mutate(Number(v))}
            disabled={!watch.data || setWatch.isPending}
          >
            <SelectTrigger className="w-48" aria-label="How often to check">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="0">Don't check</SelectItem>
              <SelectItem value="5">Every 5 minutes</SelectItem>
              <SelectItem value="15">Every 15 minutes</SelectItem>
              <SelectItem value="60">Every hour</SelectItem>
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            onClick={() => checkNow.mutate()}
            disabled={!watch.data?.everyMinutes || checkNow.isPending}
          >
            {checkNow.isPending ? 'Checking…' : 'Check now'}
          </Button>
        </div>
      </Panel>

      <Panel
        title="Routines"
        description='Ask Friday in chat, e.g. "every evening at 9, send me a summary of the day on WhatsApp".'
      >
        <ul className="divide-y rounded-lg border">
          {routines.data?.length === 0 && (
            <li className="px-3 py-3 text-sm text-muted-foreground">No routines yet.</li>
          )}
          {routines.data?.map((r) => (
            <li key={r.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
              <span className="min-w-0 flex-1" dir="auto">
                <span className="font-medium">{r.title}</span>
                <span className="ms-2 text-muted-foreground">{r.when}</span>
              </span>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Stop ${r.title}`}
                onClick={() => stopRoutine.mutate(r.id)}
              >
                <Trash2 aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel
        title="Cards and logins"
        description="What Friday may pay with and sign in to on your behalf."
      >
        <VaultPanel />
      </Panel>

      <Panel
        title="What Friday may do on its own"
        description="Set during the first day, or when Friday asks. Until you confirm, it asks before spending money or writing to anyone."
      >
        <ul className="divide-y rounded-lg border">
          {rules.data?.length === 0 && (
            <li className="px-3 py-3 text-sm text-muted-foreground">
              No rules yet: Friday uses the safe defaults.
            </li>
          )}
          {rules.data?.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm">
              <Badge
                variant={
                  r.state === 'Active'
                    ? 'success'
                    : r.state === 'Proposed'
                      ? 'warning'
                      : 'secondary'
                }
              >
                {r.state}
              </Badge>
              <span className="min-w-0 flex-1 basis-56" dir="auto">
                {r.sentence ?? `${r.riskTier}: ${r.mode}`}
              </span>
              {r.state === 'Proposed' && (
                <>
                  <Button size="sm" onClick={() => rule.mutate({ id: r.id, ok: true })}>
                    Confirm
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => rule.mutate({ id: r.id, ok: false })}
                  >
                    No
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
      </Panel>

      <Panel title="Activity" description="Everything Friday did, and who decided.">
        <ScrollArea className="h-80 rounded-lg border">
          <ul className="divide-y text-sm">
            {audit.data?.map((a) => (
              <li
                key={`${a.at}-${a.action}-${JSON.stringify(a.data).length}`}
                className="flex gap-4 px-3 py-2"
              >
                <span className="w-16 shrink-0 whitespace-nowrap text-muted-foreground tabular-nums">
                  {new Date(a.at).toLocaleTimeString(undefined, {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
                <span className="min-w-0 flex-1 truncate font-mono text-xs leading-5">
                  {a.action}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {actorName(a.actor, me?.member.id)}
                </span>
              </li>
            ))}
          </ul>
        </ScrollArea>
      </Panel>
    </section>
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
    <div className="flex flex-col gap-4">
      <VoicePicker
        value={chosen}
        disabled={!voice.data}
        onChange={(v) => set.mutate({ voice: v })}
      />
      <div className="flex items-center gap-3">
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
        <span className="text-sm text-muted-foreground">
          {speed < 0.85 ? 'Slower' : speed < 0.95 ? 'Relaxed' : speed < 1.05 ? 'Natural' : 'Faster'}
        </span>
      </div>
    </div>
  );
}

/** "member:<id>" → a person; "friday" and "system" read as Friday. */
function actorName(actor: string, myId: string | undefined): string {
  if (actor.startsWith('member:')) return actor === `member:${myId}` ? 'You' : 'Team';
  return actor === 'system' ? 'System' : 'Friday';
}

function Panel({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}
