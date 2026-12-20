/** A parsed SKILL.md: front matter (name, description) and the Markdown after it. */
export interface SkillFile {
  readonly name: string;
  readonly description: string;
  readonly body: string;
}

export const SKILL_NAME = /^[a-z0-9][a-z0-9-]{1,63}$/;

/** "Shop Till" → "shop-till". */
export function slug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

const unquote = (v: string) => {
  const t = v.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'")))
    return t.slice(1, -1);
  return t;
};

/**
 * Reads the YAML front matter keys a skill uses: plain `key: value`, quoted values, and folded or
 * literal blocks (`>-`, `|`). Anything else in the front matter is ignored.
 */
export function parseSkill(markdown: string): SkillFile {
  const text = markdown.replace(/^﻿/, '').replace(/\r\n/g, '\n');
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
  if (!m) throw new Error('A skill starts with front matter: ---, name:, description:, ---');
  const [, head = '', body = ''] = m;
  const fields = new Map<string, string>();
  const lines = head.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (!kv) continue;
    const [, key = '', value = ''] = kv;
    if (/^[>|][+-]?$/.test(value.trim())) {
      const block: string[] = [];
      while (i + 1 < lines.length && /^(\s+|$)/.test(lines[i + 1] ?? '') && lines[i + 1] !== '') {
        block.push((lines[++i] ?? '').trim());
      }
      fields.set(key, block.join(value.trim().startsWith('>') ? ' ' : '\n'));
    } else fields.set(key, unquote(value));
  }
  const name = slug(fields.get('name') ?? '');
  const description = (fields.get('description') ?? '').trim();
  if (!SKILL_NAME.test(name)) throw new Error('The skill needs a name in its front matter');
  if (description.length < 10)
    throw new Error('The skill needs a description that says when to use it');
  if (!body.trim()) throw new Error('The skill has no instructions after its front matter');
  return { name, description: description.slice(0, 1000), body: body.trim() };
}

/** A GitHub page link to a file → its raw text. */
export function rawUrl(url: string): string {
  const gh = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/(.+)$/.exec(url);
  return gh ? `https://raw.githubusercontent.com/${gh[1]}/${gh[2]}/${gh[3]}` : url;
}
