import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { api } from '../lib/api';
import { Row, RowNote } from './page';

/**
 * How Friday talks to you: your own words first, then what it noticed from your messages.
 * Both stay in this account.
 */
export function TalkStylePanel() {
  const queryClient = useQueryClient();
  const style = useQuery({ queryKey: ['talk-style'], queryFn: api.talkStyle });
  const [custom, setCustom] = useState('');
  useEffect(() => {
    if (style.data) setCustom(style.data.custom);
  }, [style.data]);
  const done = (data: Awaited<ReturnType<typeof api.talkStyle>>) =>
    queryClient.setQueryData(['talk-style'], data);
  const save = useMutation({
    mutationFn: () => api.setTalkStyle({ custom }),
    onSuccess: (d) => {
      done(d);
      toast.success('Saved. Friday talks this way from your next message.');
    },
    onError: (e) => toast.error(e.message),
  });
  const relearn = useMutation({
    mutationFn: api.relearnTalkStyle,
    onSuccess: done,
    onError: (e) => toast.error(e.message),
  });
  const forget = useMutation({
    mutationFn: api.forgetTalkStyle,
    onSuccess: done,
    onError: (e) => toast.error(e.message),
  });
  const learned = (style.data?.learned ?? '').split('\n').filter(Boolean);
  const changed = custom.trim() !== (style.data?.custom ?? '');

  return (
    <>
      <Row
        title="In your words"
        description="Anything about how Friday should talk to you, or write for you. This comes first."
      >
        <Textarea
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          placeholder="e.g. Keep it short. Don't use my name. Reply in Arabic unless I write in English."
          maxLength={2000}
          rows={3}
          dir="auto"
          aria-label="How Friday should talk to you"
        />
        <div className="flex justify-end">
          <Button size="sm" disabled={!changed || save.isPending} onClick={() => save.mutate()}>
            Save
          </Button>
        </div>
      </Row>
      <Row
        title="What Friday noticed"
        description={
          style.data?.learnedAt
            ? `From your messages, ${new Date(style.data.learnedAt).toLocaleDateString(undefined, { dateStyle: 'medium' })}. It learns again as you chat.`
            : 'After a few more messages, Friday notes how you write and talks to you the same way.'
        }
        control={
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={relearn.isPending}
              onClick={() => relearn.mutate()}
            >
              {relearn.isPending ? 'Learning…' : 'Learn again'}
            </Button>
            {learned.length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                disabled={forget.isPending}
                onClick={() => forget.mutate()}
              >
                Forget
              </Button>
            )}
          </>
        }
      >
        {learned.length > 0 ? (
          <ul className="flex list-disc flex-col gap-1 ps-5 text-sm" dir="auto">
            {learned.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        ) : null}
      </Row>
      {style.isError && <RowNote>Couldn't load this right now.</RowNote>}
    </>
  );
}
