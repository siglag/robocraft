import type { SkillDto } from '@friday/contracts';
import { BookOpenTextIcon, LinkIcon, TrashIcon } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { api } from '../lib/api';
import { Row, RowNote } from './page';

/**
 * How-tos Friday follows. Each skill is a SKILL.md: a name and a line on when to use it, then the
 * steps. Friday always knows which skills it has and reads one in full when a task needs it.
 */
export function SkillsPanel() {
  const qc = useQueryClient();
  const skills = useQuery({ queryKey: ['skills'], queryFn: api.skills });
  const [mode, setMode] = useState<'link' | 'paste' | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ['skills'] });
  const add = useMutation({
    mutationFn: api.addSkill,
    onSuccess: (s) => {
      setMode(null);
      setError(null);
      setOpen(s.id);
      refresh();
    },
    onError: (e) => setError(e instanceof Error ? e.message : String(e)),
  });
  const toggle = useMutation({
    mutationFn: (s: SkillDto) => api.patchSkill(s.id, { enabled: !s.enabled }),
    onSuccess: refresh,
  });
  const remove = useMutation({ mutationFn: api.removeSkill, onSuccess: refresh });

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    add.mutate(
      mode === 'link'
        ? { url: String(f.get('url') ?? '').trim() }
        : { markdown: String(f.get('markdown') ?? '') },
    );
  };

  return (
    <>
      {skills.data?.length === 0 && mode === null && (
        <RowNote>No skills yet. Add one from a link, or paste it in.</RowNote>
      )}
      {skills.data?.map((s) => (
        <Row
          key={s.id}
          leading={
            <BookOpenTextIcon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
          }
          title={s.name}
          description={
            <>
              {s.description}
              {s.sourceUrl ? (
                <span className="block truncate text-ink-3">{s.sourceUrl}</span>
              ) : null}
            </>
          }
          control={
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setOpen(open === s.id ? null : s.id)}
              >
                {open === s.id ? 'Hide' : 'Read'}
              </Button>
              <Switch
                checked={s.enabled}
                onCheckedChange={() => toggle.mutate(s)}
                aria-label={s.enabled ? `Turn off ${s.name}` : `Turn on ${s.name}`}
              />
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Remove ${s.name}`}
                onClick={() => remove.mutate(s.id)}
              >
                <TrashIcon aria-hidden />
              </Button>
            </div>
          }
        >
          {open === s.id ? (
            <pre className="max-h-96 overflow-auto rounded-xl bg-white p-4 font-sans text-[13px] leading-relaxed whitespace-pre-wrap text-ink-2">
              {s.body}
            </pre>
          ) : null}
        </Row>
      ))}

      {mode === null ? (
        <div className="flex flex-wrap gap-2 py-3.5">
          <Button variant="outline" onClick={() => setMode('link')}>
            <LinkIcon aria-hidden /> Add from a link
          </Button>
          <Button variant="outline" onClick={() => setMode('paste')}>
            <BookOpenTextIcon aria-hidden /> Paste a skill
          </Button>
        </div>
      ) : (
        <form onSubmit={submit} className="grid gap-4 py-4">
          {mode === 'link' ? (
            <div className="space-y-2">
              <Label htmlFor="skill-url">Link to the skill</Label>
              <Input
                id="skill-url"
                name="url"
                type="url"
                required
                placeholder="https://…/SKILL.md"
              />
              <p className="text-xs text-muted-foreground">
                A SKILL.md file, or its page on GitHub.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="skill-md">The skill</Label>
              <Textarea
                id="skill-md"
                name="markdown"
                required
                rows={12}
                className="font-mono text-[13px]"
                placeholder={
                  '---\nname: my-skill\ndescription: When Friday should use it\n---\n\nThe steps, in plain words.'
                }
              />
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit" disabled={add.isPending}>
              {add.isPending ? 'Adding…' : 'Add skill'}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setMode(null);
                setError(null);
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}
    </>
  );
}
