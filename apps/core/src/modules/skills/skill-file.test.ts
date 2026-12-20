import { describe, expect, it } from 'vitest';
import { parseSkill, rawUrl, slug } from './skill-file.js';

describe('parseSkill', () => {
  it('reads plain and folded front matter', () => {
    const s = parseSkill(
      '---\nname: Shop Till\ndescription: >-\n  Use when the owner asks\n  about the till.\nother: x\n---\n# How\nDo it.\n',
    );
    expect(s).toEqual({
      name: 'shop-till',
      description: 'Use when the owner asks about the till.',
      body: '# How\nDo it.',
    });
  });

  it('reads quoted values', () => {
    const s = parseSkill(
      '---\nname: "refunds"\ndescription: \'How refunds are handled here\'\n---\nBody',
    );
    expect(s.name).toBe('refunds');
    expect(s.description).toBe('How refunds are handled here');
  });

  it('refuses a skill without front matter, description or body', () => {
    expect(() => parseSkill('# Just text')).toThrow(/front matter/);
    expect(() => parseSkill('---\nname: a-b\n---\nBody')).toThrow(/description/);
    expect(() => parseSkill('---\nname: a-b\ndescription: when to use it\n---\n')).toThrow(
      /no instructions/,
    );
  });
});

describe('helpers', () => {
  it('slugs names and turns GitHub links into raw ones', () => {
    expect(slug('  My Skill!! ')).toBe('my-skill');
    expect(rawUrl('https://github.com/a/b/blob/main/x/SKILL.md')).toBe(
      'https://raw.githubusercontent.com/a/b/main/x/SKILL.md',
    );
    expect(rawUrl('https://example.org/SKILL.md')).toBe('https://example.org/SKILL.md');
  });
});
