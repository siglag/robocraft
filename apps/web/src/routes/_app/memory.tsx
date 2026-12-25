import type { MemoryDto } from '@friday/contracts';
import {
  BrainIcon as Brain,
  CheckIcon as Check,
  PencilSimpleIcon as Pencil,
  PlusIcon as Plus,
  MagnifyingGlassIcon as Search,
  TrashIcon as Trash2,
  XIcon as X,
} from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { type FormEvent, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { EmptyState, PageHeader, Section } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';

export const Route = createFileRoute('/_app/memory')({ component: MemoryPage });

const KEY = ['memories'] as const;

function MemoryPage() {
  const queryClient = useQueryClient();
  const memories = useQuery({ queryKey: KEY, queryFn: api.memories });
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');

  const refresh = () => void queryClient.invalidateQueries({ queryKey: KEY });

  const add = useMutation({
    mutationFn: (text: string) => api.addMemory({ text }),
    onSuccess: () => {
      setDraft('');
      toast.success('Remembered');
    },
    onError: (err: Error) => toast.error(err.message),
    onSettled: refresh,
  });

  const save = useMutation({
    mutationFn: (v: { id: string; text: string }) => api.editMemory(v.id, { text: v.text }),
    onSuccess: () => {
      setEditingId(null);
      setEditText('');
      toast.success('Updated');
    },
    onError: (err: Error) => toast.error(err.message),
    onSettled: refresh,
  });

  const restore = useMutation({
    mutationFn: (text: string) => api.addMemory({ text }),
    onSettled: refresh,
  });

  const forget = useMutation({
    mutationFn: (m: MemoryDto) => api.forgetMemory(m.id),
    onMutate: (m) => {
      if (editingId === m.id) setEditingId(null);
      queryClient.setQueryData<MemoryDto[]>(KEY, (old = []) => old.filter((x) => x.id !== m.id));
      toast('Forgotten', {
        action: {
          label: 'Undo',
          onClick: () => restore.mutate(m.text),
        },
      });
    },
    onError: (err: Error) => toast.error(err.message),
    onSettled: refresh,
  });

  const all = memories.data ?? [];
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return all;
    return all.filter((m) => m.text.toLowerCase().includes(q));
  }, [all, search]);

  const trimmedDraft = draft.trim();
  const canAdd = trimmedDraft.length >= 3 && !add.isPending;

  const submitAdd = (e: FormEvent) => {
    e.preventDefault();
    if (!canAdd) return;
    add.mutate(trimmedDraft);
  };

  const startEdit = (m: MemoryDto) => {
    setEditingId(m.id);
    setEditText(m.text);
  };

  const submitEdit = (e: FormEvent, m: MemoryDto) => {
    e.preventDefault();
    const next = editText.trim();
    if (next.length < 3 || next === m.text || save.isPending) return;
    save.mutate({ id: m.id, text: next });
  };

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5 px-4 pt-2 pb-16 sm:px-6 lg:px-10">
      <PageHeader
        title="Memory"
        description='Friday brings these into every chat and call. Tell it "remember…" anytime, or manage them here.'
      />

      <Section bare>
        <form onSubmit={submitAdd} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <Textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={500}
              rows={2}
              dir="auto"
              placeholder="Something Friday should always remember about you or the business…"
              aria-label="New memory"
              className="min-h-12 resize-none rounded-2xl bg-raised"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && canAdd) {
                  e.preventDefault();
                  add.mutate(trimmedDraft);
                }
              }}
            />
          </div>
          <Button type="submit" disabled={!canAdd} className="shrink-0">
            <Plus weight="bold" aria-hidden />
            Remember
          </Button>
        </form>
        {trimmedDraft.length > 0 && trimmedDraft.length < 3 && (
          <p className="mt-2 text-xs text-ink-3">A few more words, please.</p>
        )}
      </Section>

      {all.length > 0 && (
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 start-3.5 size-4 -translate-y-1/2 text-ink-3"
            aria-hidden
          />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Filter ${all.length} ${all.length === 1 ? 'memory' : 'memories'}…`}
            aria-label="Filter memories"
            className="bg-panel ps-10"
          />
        </div>
      )}

      {memories.isLoading ? (
        <Section bare>
          <p className="py-8 text-center text-sm text-ink-2">Loading memories…</p>
        </Section>
      ) : all.length === 0 ? (
        <Section bare>
          <EmptyState icon={<Brain />} title="Nothing remembered yet">
            Tell Friday about yourself, your suppliers, and how you like things done. It keeps the
            important parts here.
          </EmptyState>
        </Section>
      ) : filtered.length === 0 ? (
        <Section bare>
          <EmptyState icon={<Search />} title="No matching memories">
            Nothing matched "{search.trim()}".
          </EmptyState>
        </Section>
      ) : (
        <Section
          title="What Friday remembers"
          description={`${filtered.length} of ${all.length} ${all.length === 1 ? 'entry' : 'entries'}`}
        >
          {filtered.map((m) => {
            const isEditing = editingId === m.id;
            const changed = editText.trim().length >= 3 && editText.trim() !== m.text;
            return (
              <div key={m.id} className="py-3.5">
                {isEditing ? (
                  <form onSubmit={(e) => submitEdit(e, m)} className="flex flex-col gap-3">
                    <Textarea
                      value={editText}
                      onChange={(e) => setEditText(e.target.value)}
                      maxLength={500}
                      rows={2}
                      dir="auto"
                      autoFocus
                      className="rounded-2xl bg-raised"
                    />
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        onClick={() => forget.mutate(m)}
                      >
                        <Trash2 aria-hidden />
                        Forget
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setEditingId(null)}
                      >
                        <X aria-hidden />
                        Cancel
                      </Button>
                      <Button type="submit" size="sm" disabled={!changed || save.isPending}>
                        <Check weight="bold" aria-hidden />
                        Save
                      </Button>
                    </div>
                  </form>
                ) : (
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 flex-1 space-y-1">
                      <p dir="auto" className="text-sm leading-relaxed text-ink">
                        {m.text}
                      </p>
                      <p className="text-xs text-ink-3">
                        {m.source === 'owner' ? 'Added by you' : 'Learned in conversation'} ·{' '}
                        {ago(m.updatedAt)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Edit memory"
                        onClick={() => startEdit(m)}
                      >
                        <Pencil aria-hidden />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Forget memory"
                        onClick={() => forget.mutate(m)}
                      >
                        <Trash2 aria-hidden />
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </Section>
      )}
    </div>
  );
}

function ago(iso: string): string {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
