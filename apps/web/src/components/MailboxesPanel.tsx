import type { MailboxDto } from '@friday/contracts';
import {
  CheckIcon as Check,
  GlobeIcon as Globe,
  LinkIcon as Link2,
  EnvelopeSimpleIcon as Mail,
  PlusIcon as Plus,
  TrashIcon as Trash2,
  WarningIcon as TriangleAlert,
} from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '../lib/api';
import { Row } from './page';

const STATUS: Record<MailboxDto['status'], { label: string; icon: typeof Check; tone: string }> = {
  connected: { label: 'Connected', icon: Check, tone: 'text-teal-text' },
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
    <>
      {list.map((m) => {
        const s = STATUS[m.status];
        return (
          <Row
            key={m.id}
            leading={<Mail aria-hidden className="size-5 shrink-0 text-muted-foreground" />}
            title={<span className="block truncate">{m.address}</span>}
            description={
              <span className="flex flex-wrap items-center gap-x-2">
                <span dir="auto">{m.purpose}</span>
                <span className={`inline-flex items-center gap-1 ${s.tone}`}>
                  <s.icon aria-hidden className="size-3" />
                  {s.label}
                </span>
              </span>
            }
            control={
              <>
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
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`Remove ${m.address}`}
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(m.id)}
                >
                  <Trash2 aria-hidden />
                </Button>
              </>
            }
          />
        );
      })}

      <div className="flex flex-col gap-2 py-3.5">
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
          <Button type="submit" variant="outline" disabled={add.isPending}>
            <Plus aria-hidden />
            Add mailbox
          </Button>
        </form>
        {(add.error ?? connect.error ?? remove.error) && (
          <p role="alert" className="text-sm text-destructive">
            {(add.error ?? connect.error ?? remove.error)?.message}
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          {canConnect
            ? 'Sign in once per address and Friday reads, drafts and sends through Gmail directly. Until then it uses Gmail in its browser.'
            : 'Friday uses Gmail in its browser for these. Direct Gmail sign-in turns on when the server has a Google sign-in client.'}
        </p>
      </div>
    </>
  );
}
