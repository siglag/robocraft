import type { VaultEntryInput } from '@friday/contracts';
import {
  CreditCardIcon as CreditCard,
  KeyIcon as KeyRound,
  LockIcon as Lock,
  TrashIcon as Trash2,
} from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input as TextInput } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api } from '../lib/api';
import { Row, RowNote } from './page';

type Kind = 'card' | 'login';

/**
 * Cards and logins Friday may use. What's typed here goes to the server once and is stored
 * encrypted; it never comes back to this screen or to the model, only a hint like "Visa •••• 4242".
 */
export function VaultPanel() {
  const queryClient = useQueryClient();
  const entries = useQuery({ queryKey: ['vault'], queryFn: api.vault });
  const [kind, setKind] = useState<Kind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['vault'] });
  const add = useMutation({
    mutationFn: api.addToVault,
    onSuccess: () => {
      setKind(null);
      setError(null);
      refresh();
    },
    onError: (e) => setError(e instanceof Error ? e.message : String(e)),
  });
  const remove = useMutation({ mutationFn: api.removeFromVault, onSuccess: refresh });

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const entry: VaultEntryInput =
      kind === 'card'
        ? {
            kind: 'card',
            label: f.label ?? '',
            name: f.name ?? '',
            number: f.number ?? '',
            expiry: f.expiry ?? '',
            cvc: f.cvc ?? '',
          }
        : {
            kind: 'login',
            label: f.label ?? '',
            site: f.site ?? '',
            username: f.username ?? '',
            password: f.password ?? '',
          };
    add.mutate(entry);
  };

  return (
    <>
      {entries.data?.length === 0 && kind === null && <RowNote>Nothing saved yet.</RowNote>}
      {entries.data?.map((e) => (
        <Row
          key={e.id}
          leading={
            e.kind === 'card' ? (
              <CreditCard className="size-5 shrink-0 text-muted-foreground" aria-hidden />
            ) : (
              <KeyRound className="size-5 shrink-0 text-muted-foreground" aria-hidden />
            )
          }
          title={e.label}
          description={`${e.hint}${e.site ? ` · ${e.site}` : ''}`}
          control={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Remove ${e.label}`}
              onClick={() => remove.mutate(e.id)}
            >
              <Trash2 aria-hidden />
            </Button>
          }
        />
      ))}

      {kind === null ? (
        <div className="flex flex-wrap gap-2 py-3.5">
          <Button variant="outline" onClick={() => setKind('card')}>
            <CreditCard aria-hidden /> Add a card
          </Button>
          <Button variant="outline" onClick={() => setKind('login')}>
            <KeyRound aria-hidden /> Add a login
          </Button>
        </div>
      ) : (
        <form onSubmit={submit} className="grid gap-4 py-4 sm:grid-cols-2">
          <h3 className="text-sm font-semibold sm:col-span-2">
            {kind === 'card' ? 'New card' : 'New login'}
          </h3>
          <Input
            name="label"
            label="Name it"
            placeholder={kind === 'card' ? 'Business Visa' : 'Supplier portal'}
          />
          {kind === 'card' ? (
            <>
              <Input name="name" label="Name on card" autoComplete="cc-name" />
              <Input
                name="number"
                label="Card number"
                inputMode="numeric"
                autoComplete="cc-number"
              />
              <div className="grid grid-cols-2 gap-3">
                <Input name="expiry" label="Expiry" placeholder="MM/YY" autoComplete="cc-exp" />
                <Input
                  name="cvc"
                  label="CVC"
                  inputMode="numeric"
                  autoComplete="cc-csc"
                  type="password"
                />
              </div>
            </>
          ) : (
            <>
              <Input name="site" label="Website" placeholder="shop.example" />
              <Input name="username" label="Username or email" autoComplete="off" />
              <Input name="password" label="Password" type="password" autoComplete="new-password" />
            </>
          )}
          <p className="flex items-start gap-2 text-xs text-muted-foreground sm:col-span-2">
            <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            Stored encrypted. Friday never sees it: it fills it straight into the page, logins only
            on their own website, and every payment waits for your hold-to-sign.
          </p>
          {error && (
            <p role="alert" className="text-sm text-destructive sm:col-span-2">
              {error}
            </p>
          )}
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" disabled={add.isPending}>
              {kind === 'card' ? 'Save card' : 'Save login'}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setKind(null)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </>
  );
}

function Input({
  name,
  label,
  ...rest
}: { name: string; label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <TextInput id={id} name={name} required {...rest} />
    </div>
  );
}
