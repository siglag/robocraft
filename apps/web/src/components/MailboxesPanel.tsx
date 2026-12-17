import type { MailboxDto } from '@friday/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Globe, Link2, Mail, Plus, Trash2, TriangleAlert } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '../lib/api';

const STATUS: Record<MailboxDto['status'], { label: string; icon: typeof Check; tone: string }> = {
  connected: { label: 'Connected', icon: Check, tone: 'text-success' },
  browser: { label: 'Through the browser', icon: Globe, tone: 'text-muted-foreground' },
  reconnect: { label: 'Sign in again', icon: TriangleAlert, tone: 'text-warning' },
};

/** The owner's email addresses, each with what it's for, and Gmail sign-in for each. */
export function MailboxesPanel() {
  const queryClient = useQueryClient();
  const boxes = useQuery({ queryKey: ['mailboxes'], queryFn: api.mailboxes });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['mailboxes'] });
  const [address, setAddress] = useState('');
  const [purpose, setPurpose] = useState('');

  const add = useMutation({
    mutationFn: () => api.addMailbox({ address, purpose }),
    onSuccess: () => {
      setAddress('');
      setPurpose('');
      refresh();
    },
  });
  const remove = useMutation({ mutationFn: api.removeMailbox, onSuccess: refresh });
  const connect = useMutation({
    mutationFn: api.connectMailbox,
    onSuccess: ({ url }) => {
      window.open(url, '_blank', 'noopener');
    },
  });

  // Coming back from Google's tab: show the new status.
  useEffect(() => {
    const onFocus = () => void queryClient.invalidateQueries({ queryKey: ['mailboxes'] });
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [queryClient]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (address.trim() && purpose.trim()) add.mutate();
  };
  const list = boxes.data?.mailboxes ?? [];
  const canConnect = boxes.data?.canConnect ?? false;

  return (
    <div className="space-y-4">
      {list.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {list.map((m) => {
            const s = STATUS[m.status];
            return (
              <li key={m.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-md bg-secondary">
                  <Mail aria-hidden className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{m.address}</div>
                  <div className="truncate text-xs text-muted-foreground" dir="auto">
                    {m.purpose}
                  </div>
                </div>
                <Badge variant="outline" className={`gap-1 font-normal ${s.tone}`}>
                  <s.icon aria-hidden className="size-3" />
                  {s.label}
                </Badge>
                {canConnect && m.status !== 'connected' && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={connect.isPending}
                    onClick={() => connect.mutate(m.id)}
                  >
                    <Link2 aria-hidden />
                    Sign in with Google
                  </Button>
                )}
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Remove ${m.address}`}
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(m.id)}
                >
                  <Trash2 aria-hidden />
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      <form onSubmit={submit} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
        <Input
          type="email"
          inputMode="email"
          autoComplete="off"
          placeholder="name@gmail.com"
          aria-label="Email address"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
        />
        <Input
          placeholder="What it's for: orders, personal…"
          aria-label="What it's for"
          value={purpose}
          onChange={(e) => setPurpose(e.target.value)}
          dir="auto"
        />
        <Button type="submit" disabled={add.isPending || !address.trim() || !purpose.trim()}>
          <Plus aria-hidden />
          Add
        </Button>
      </form>
      {(add.error ?? connect.error ?? remove.error) && (
        <p className="text-sm text-destructive">
          {(add.error ?? connect.error ?? remove.error)?.message}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {canConnect
          ? 'Sign in once per address and Friday reads, drafts and sends through Gmail directly. Until then it uses Gmail in its browser.'
          : 'Friday uses Gmail in its browser for these. Direct Gmail sign-in turns on when the server has a Google sign-in client.'}
      </p>
    </div>
  );
}
