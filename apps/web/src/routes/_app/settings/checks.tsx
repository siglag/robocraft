import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';
import { toast } from 'sonner';
import { Row, Section } from '@/components/page';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { api } from '@/lib/api';

export const Route = createFileRoute('/_app/settings/checks')({ component: Checks });

const HOUR_ITEMS = Array.from({ length: 24 }, (_, h) => ({
  value: String(h),
  label: `${String(h).padStart(2, '0')}:00`,
}));
const WATCH_ITEMS = [
  { value: '0', label: "Don't check" },
  { value: '5', label: 'Every 5 minutes' },
  { value: '15', label: 'Every 15 minutes' },
  { value: '60', label: 'Every hour' },
];

function Checks() {
  const queryClient = useQueryClient();
  const [hour, setHour] = useState(9);
  const review = useMutation({
    mutationFn: api.review,
    onSuccess: () =>
      toast.success('Friday is looking over the business now. The report arrives in Chat.'),
  });
  const daily = useMutation({
    mutationFn: (enabled: boolean) => api.dailyReview(enabled, hour),
    onSuccess: (_, enabled) =>
      toast.success(enabled ? `Daily check scheduled at ${hour}:00.` : 'Daily check turned off.'),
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

  return (
    <>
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
                <SelectTrigger className="w-28" aria-label="Hour">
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
    </>
  );
}
