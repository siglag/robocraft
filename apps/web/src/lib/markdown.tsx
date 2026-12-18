import { CheckIcon, CopyIcon } from '@phosphor-icons/react';
import { Fragment, type ReactNode, useState } from 'react';
import { fileSrc, useViewer } from '../components/Media';

type Block =
  | { kind: 'p'; lines: string[] }
  | { kind: 'ul' | 'ol'; lines: string[] }
  | { kind: 'h'; level: number; text: string }
  | { kind: 'code'; lang: string; text: string }
  | { kind: 'quote'; text: string }
  | { kind: 'table'; lines: string[] }
  | { kind: 'image'; alt: string; src: string }
  | { kind: 'hr' };

const IMAGE = /^!\[([^\]]*)\]\(((?:https?:\/\/|\/files\/)[^\s)]+)\)$/;

/** Friday's markdown, line by line: fenced code keeps its blank lines. */
function parse(text: string): Block[] {
  const lines = text.replace(/\r\n/g, '\n').trim().split('\n');
  const out: Block[] = [];
  let i = 0;
  const push = (kind: 'p' | 'ul' | 'ol' | 'table', line: string) => {
    const last = out.at(-1);
    if (last && last.kind === kind) last.lines.push(line);
    else out.push({ kind, lines: [line] });
  };
  while (i < lines.length) {
    const line = lines[i] ?? '';
    const fence = /^\s*```\s*([\w+-]*)/.exec(line);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i] ?? '')) body.push(lines[i++] ?? '');
      i++;
      out.push({ kind: 'code', lang: fence[1] ?? '', text: body.join('\n') });
      continue;
    }
    i++;
    if (!line.trim()) {
      out.push({ kind: 'p', lines: [] }); // a break between paragraphs
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    const img = IMAGE.exec(line.trim());
    if (h) out.push({ kind: 'h', level: h[1]?.length ?? 1, text: h[2] ?? '' });
    else if (img) out.push({ kind: 'image', alt: img[1] ?? '', src: img[2] ?? '' });
    else if (/^\s*([-*_])\s*\1\s*\1[\s1]*$/.test(line)) out.push({ kind: 'hr' });
    else if (/^\s*>/.test(line)) {
      const last = out.at(-1);
      const body = line.replace(/^\s*>\s?/, '');
      if (last?.kind === 'quote') last.text += `\n${body}`;
      else out.push({ kind: 'quote', text: body });
    } else if (/^\s*\|.*\|\s*$/.test(line)) push('table', line);
    else if (/^\s*[-*•]\s+/.test(line)) push('ul', line);
    else if (/^\s*\d+[.)]\s+/.test(line)) push('ol', line);
    else push('p', line);
  }
  return out.filter((b) => b.kind !== 'p' || b.lines.length > 0);
}

/**
 * The markdown Friday writes (headings, lists, quotes, tables, code, pictures, links, bold,
 * italics) as React elements. No HTML is ever injected.
 */
export function Markdown({ text }: { text: string }) {
  const blocks = parse(text);
  return (
    <>
      {blocks.map((b, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: blocks of a message never reorder
        <BlockView key={i} block={b} />
      ))}
    </>
  );
}

function BlockView({ block: b }: { block: Block }) {
  switch (b.kind) {
    case 'h': {
      const H = b.level <= 2 ? 'h3' : 'h4';
      return (
        <H
          className={
            b.level <= 2
              ? 'mt-5 mb-2 text-base font-semibold first:mt-0'
              : 'mt-4 mb-1.5 font-semibold first:mt-0'
          }
        >
          {inline(b.text)}
        </H>
      );
    }
    case 'code':
      return <CodeBlock lang={b.lang} text={b.text} />;
    case 'quote':
      return (
        <blockquote className="my-3 border-s-2 border-border ps-3 text-muted-foreground">
          <Markdown text={b.text} />
        </blockquote>
      );
    case 'hr':
      return <hr className="my-4 border-border" />;
    case 'image':
      return <InlineImage src={b.src} alt={b.alt} block />;
    case 'table':
      return <Table lines={b.lines} />;
    case 'ul':
    case 'ol':
      return (
        <b.kind
          className={`my-2 space-y-1 ps-5 marker:text-muted-foreground ${b.kind === 'ol' ? 'list-decimal' : 'list-disc'}`}
        >
          {b.lines.map((l, j) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: lines of a message never reorder
            <li key={j}>{inline(l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, ''))}</li>
          ))}
        </b.kind>
      );
    default:
      return (
        <p className="my-2 first:mt-0 last:mb-0">
          {b.lines.map((l, j) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: lines of a message never reorder
            <Fragment key={j}>
              {j > 0 && <br />}
              {inline(l)}
            </Fragment>
          ))}
        </p>
      );
  }
}

function CodeBlock({ lang, text }: { lang: string; text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="group/code my-3 overflow-hidden rounded-xl bg-bubble">
      <div className="flex h-8 items-center justify-between px-3 text-xs text-muted-foreground">
        <span className="font-mono">{lang || 'text'}</span>
        <button
          type="button"
          aria-label="Copy code"
          onClick={() => {
            void navigator.clipboard.writeText(text);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          {copied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="overflow-x-auto px-3 pb-3 font-mono text-[13px] leading-relaxed">
        <code>{text}</code>
      </pre>
    </div>
  );
}

function Table({ lines }: { lines: string[] }) {
  const cells = (l: string) =>
    l
      .trim()
      .replace(/^\||\|$/g, '')
      .split('|')
      .map((c) => c.trim());
  const rows = lines.filter((l) => !/^\s*\|[\s:|-]+\|\s*$/.test(l)).map(cells);
  const [head, ...body] = rows;
  return (
    <div className="my-3 overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr>
            {(head ?? []).map((c, j) => (
              <th
                // biome-ignore lint/suspicious/noArrayIndexKey: cells of a message never reorder
                key={j}
                className="border-b px-2 py-1.5 text-start font-medium text-muted-foreground first:ps-0"
              >
                {inline(c)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.map((r, j) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: rows of a message never reorder
            <tr key={j} className="border-b border-border/60">
              {r.map((c, k) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: cells of a message never reorder
                <td key={k} className="px-2 py-1.5 align-top first:ps-0">
                  {inline(c)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function InlineImage({ src, alt, block }: { src: string; alt: string; block?: boolean }) {
  const view = useViewer();
  const url = fileSrc(src);
  return (
    <button
      type="button"
      onClick={() => view([{ src: url, name: alt || 'Picture' }], 0)}
      aria-label={`Open ${alt || 'picture'}`}
      className={`${block ? 'my-3 block' : 'mx-0.5 inline-block align-middle'} overflow-hidden rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring`}
    >
      <img
        src={url}
        alt={alt}
        loading="lazy"
        className={block ? 'block max-h-80 max-w-full bg-bubble' : 'block max-h-40 max-w-60'}
      />
    </button>
  );
}

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re =
    /(!\[[^\]]*\]\((?:https?:\/\/|\/files\/)[^\s)]+\)|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s)<>]+[^\s)<>.,;:!?'"]|\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g;
  let last = 0;
  let n = 0;
  for (const m of text.matchAll(re)) {
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    const t = m[0];
    const k = `${n++}`;
    const img = IMAGE.exec(t);
    const md = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(t);
    if (img) out.push(<InlineImage key={k} src={img[2] ?? ''} alt={img[1] ?? ''} />);
    else if (md || /^https?:\/\//.test(t)) {
      const href = md ? (md[2] ?? '') : t;
      out.push(
        <a
          key={k}
          href={href}
          target="_blank"
          rel="noreferrer"
          className="font-medium text-brand-text underline decoration-brand-text/40 underline-offset-4 break-all hover:decoration-brand-text"
        >
          {md
            ? md[1]
            : href.replace(/^https?:\/\//, '').slice(0, 48) + (href.length > 56 ? '…' : '')}
        </a>,
      );
    } else if (t.startsWith('**'))
      out.push(
        <strong key={k} className="font-semibold">
          {t.slice(2, -2)}
        </strong>,
      );
    else if (t.startsWith('`'))
      out.push(
        <code key={k} className="rounded-md bg-bubble px-1.5 py-0.5 font-mono text-[0.88em]">
          {t.slice(1, -1)}
        </code>,
      );
    else out.push(<em key={k}>{t.slice(1, -1)}</em>);
    last = at + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
