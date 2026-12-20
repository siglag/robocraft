import { PlugsConnectedIcon, TrashIcon } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api } from '../lib/api';
import { ago } from '../lib/format';
import { Row, RowNote } from './page';

/**
 * Systems Friday uses through their API. Friday pairs with most of them itself, with a one-time
 * code you read off the system; you can also paste a key here. Keys never come back out.
 */
export function ConnectionsPanel() {
  const qc = useQueryClient();
  const rows = useQuery({ queryKey: ['connections'], queryFn: api.connections });
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ['connections'] });
  const add = useMutation({
    mutationFn: api.addConnection,
    onSuccess: () => {
      setAdding(false);
      setError(null);
      refresh();
    },
    onError: (e) => setError(e instanceof Error ? e.message : String(e)),
  });
  const remove = useMutation({ mutationFn: api.removeConnection, onSuccess: refresh });

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    add.mutate({
      name: String(f.get('name') ?? ''),
      baseUrl: String(f.get('baseUrl') ?? ''),
      token: String(f.get('token') ?? ''),
    });
  };

  return (
    <>
      {rows.data?.length === 0 && !adding && (
        <RowNote>
          Nothing connected. Ask Friday to connect to a system (it pairs with a one-time code), or
          add a key here.
        </RowNote>
      )}
      {rows.data?.map((c) => (
        <Row
          key={c.id}
          leading={
            <PlugsConnectedIcon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
          }
          title={c.name}
          description={`${c.baseUrl.replace(/^https?:\/\//, '')} · ${c.via === 'pairing' ? 'paired by Friday' : 'key added here'}${c.lastUsedAt ? ` · used ${ago(c.lastUsedAt)} ago` : ''}`}
          control={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Disconnect ${c.name}`}
              onClick={() => remove.mutate(c.id)}
            >
              <TrashIcon aria-hidden />
            </Button>
          }
        />
      ))}
      {adding ? (
        <form onSubmit={submit} className="grid gap-4 py-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="cn-name">Name</Label>
            <Input id="cn-name" name="name" required placeholder="till" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="cn-url">API address</Label>
            <Input
              id="cn-url"
              name="baseUrl"
              type="url"
              required
              placeholder="https://api.example.com"
            />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="cn-key">Key</Label>
            <Input id="cn-key" name="token" type="password" autoComplete="off" required />
            <p className="text-xs text-muted-foreground">
              Stored encrypted. Friday sends it with each request and never sees it.
            </p>
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive sm:col-span-2">
              {error}
            </p>
          )}
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" disabled={add.isPending}>
              Connect
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setAdding(false);
                setError(null);
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <div className="py-3.5">
          <Button variant="outline" onClick={() => setAdding(true)}>
            <PlugsConnectedIcon aria-hidden /> Add a key
          </Button>
        </div>
      )}
    </>
  );
}
