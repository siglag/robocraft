import type { ReactNode } from 'react';
import { Linking, ScrollView, Text, type TextStyle, View } from 'react-native';
import { Photo, useFileUri, useViewer } from './media';
import { font, radius, theme as t, type } from './theme';

/** A picture Friday put in its words, shown in place; tap for full screen. */
function ReplyPhoto({ src, alt }: { src: string; alt: string }) {
  const uri = useFileUri()(src);
  const view = useViewer();
  const picture = {
    uri,
    name: alt || decodeURIComponent(src.split('?')[0]?.split('/').pop() ?? ''),
  };
  return <Photo picture={picture} onPress={() => view([picture], 0)} />;
}

/**
 * The Markdown Friday writes, drawn natively: headings, **bold**, *italic*, `code`, links,
 * bullet and numbered lists, quotes, code blocks and tables (which scroll sideways).
 */
export function RichText({ text, style }: { text: string; style?: TextStyle }) {
  return <View style={{ gap: 8 }}>{blocks(text.replace(/\r/g, ''), style)}</View>;
}

type Block =
  | { kind: 'p'; text: string }
  | { kind: 'h'; level: number; text: string }
  | { kind: 'li'; marker: string; text: string; depth: number }
  | { kind: 'quote'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'table'; rows: string[][] }
  | { kind: 'img'; alt: string; src: string }
  | { kind: 'hr' };

function parse(src: string): Block[] {
  const lines = src.split('\n');
  const out: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push({ kind: 'p', text: para.join(' ') });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    if (/^\s*```/.test(line)) {
      flush();
      const body: string[] = [];
      for (i++; i < lines.length && !/^\s*```/.test(lines[i] ?? ''); i++) body.push(lines[i] ?? '');
      out.push({ kind: 'code', text: body.join('\n') });
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      flush();
      const rows: string[][] = [];
      for (; i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i] ?? ''); i++) {
        const cells = (lines[i] ?? '')
          .trim()
          .slice(1, -1)
          .split('|')
          .map((c) => c.trim());
        if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells);
      }
      i--;
      out.push({ kind: 'table', rows });
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    // A picture on a line of its own: a web address, or a file Friday keeps (/files/…).
    const img = /^\s*!\[([^\]]*)\]\((https:\/\/\S+|\/files\/\S+)\)\s*$/.exec(line);
    if (img) {
      flush();
      out.push({ kind: 'img', alt: img[1] ?? '', src: img[2] ?? '' });
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      flush();
      out.push({ kind: 'h', level: h[1]?.length ?? 1, text: h[2] ?? '' });
      continue;
    }
    if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(line)) {
      flush();
      out.push({ kind: 'hr' });
      continue;
    }
    const li = /^(\s*)([-•*]|\d+[.)])\s+(.*)$/.exec(line);
    if (li) {
      flush();
      const m = li[2] ?? '-';
      out.push({
        kind: 'li',
        marker: /\d/.test(m) ? `${m.replace(')', '.')}` : '•',
        text: li[3] ?? '',
        depth: Math.min(3, Math.floor((li[1]?.length ?? 0) / 2)),
      });
      continue;
    }
    const q = /^\s*>\s?(.*)$/.exec(line);
    if (q) {
      flush();
      out.push({ kind: 'quote', text: q[1] ?? '' });
      continue;
    }
    para.push(line.trim());
  }
  flush();
  return out;
}

function blocks(src: string, style?: TextStyle): ReactNode[] {
  return parse(src).map((b, i) => {
    const key = `${i}:${b.kind}`;
    switch (b.kind) {
      case 'p':
        return <Inline key={key} text={b.text} style={style} />;
      case 'img':
        return <ReplyPhoto key={key} src={b.src} alt={b.alt} />;
      case 'h':
        return (
          <Inline
            key={key}
            text={b.text}
            style={{
              ...(b.level <= 2 ? type.headline : type.callout),
              fontFamily: font.bold,
              marginTop: 4,
              ...style,
            }}
          />
        );
      case 'li':
        return (
          <View key={key} style={{ flexDirection: 'row', gap: 8, paddingLeft: 2 + b.depth * 16 }}>
            <Text style={[type.body, style, { color: t.muted, minWidth: 16 }]}>{b.marker}</Text>
            <View style={{ flex: 1 }}>
              <Inline text={b.text} style={style} />
            </View>
          </View>
        );
      case 'quote':
        return (
          <View key={key} style={{ borderLeftWidth: 3, borderLeftColor: t.line, paddingLeft: 10 }}>
            <Inline text={b.text} style={{ color: t.muted, ...style }} />
          </View>
        );
      case 'code':
        return (
          <ScrollView
            key={key}
            horizontal
            style={{ backgroundColor: t.card, borderRadius: radius.sm }}
          >
            <Text
              selectable
              style={{
                fontFamily: 'monospace',
                fontSize: 13,
                lineHeight: 19,
                color: t.ink,
                padding: 12,
              }}
            >
              {b.text}
            </Text>
          </ScrollView>
        );
      case 'hr':
        return <View key={key} style={{ height: 1, backgroundColor: t.line, marginVertical: 4 }} />;
      default: // table
        return <Table key={key} rows={b.rows} />;
    }
  });
}

function Table({ rows }: { rows: string[][] }) {
  const cols = Math.max(...rows.map((r) => r.length));
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
      <View
        style={{ borderWidth: 1, borderColor: t.line, borderRadius: radius.sm, overflow: 'hidden' }}
      >
        {rows.map((r, ri) => (
          <View
            // biome-ignore lint/suspicious/noArrayIndexKey: rows of one fixed table
            key={ri}
            style={{
              flexDirection: 'row',
              backgroundColor: ri === 0 ? t.card : 'transparent',
              borderTopWidth: ri ? 1 : 0,
              borderTopColor: t.line,
            }}
          >
            {Array.from({ length: cols }, (_, ci) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: cells of one fixed row
              <View key={ci} style={{ width: 150, paddingHorizontal: 10, paddingVertical: 8 }}>
                <Inline
                  text={r[ci] ?? ''}
                  style={{ ...type.footnote, ...(ri === 0 ? { fontFamily: font.bold } : {}) }}
                />
              </View>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const INLINE =
  /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\)|https?:\/\/[^\s)]+|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g;

function Inline({ text, style }: { text: string; style?: TextStyle }) {
  const parts = text.split(INLINE).filter(Boolean);
  return (
    <Text style={[type.body, { color: t.ink }, style]} selectable>
      {parts.map((p, i) => {
        const k = i;
        if (p.startsWith('**') && p.endsWith('**'))
          return (
            <Text key={k} style={{ fontFamily: font.bold }}>
              {p.slice(2, -2)}
            </Text>
          );
        if (p.startsWith('`') && p.endsWith('`'))
          return (
            <Text
              key={k}
              style={{ fontFamily: 'monospace', backgroundColor: t.card, fontSize: 14 }}
            >
              {` ${p.slice(1, -1)} `}
            </Text>
          );
        const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(p);
        if (link || /^https?:\/\//.test(p)) {
          const url = link?.[2] ?? p;
          return (
            <Text
              key={k}
              style={{ color: t.brand, textDecorationLine: 'underline' }}
              onPress={() => void Linking.openURL(url)}
            >
              {link?.[1] ?? p.replace(/^https?:\/\//, '')}
            </Text>
          );
        }
        if ((p.startsWith('*') && p.endsWith('*')) || (p.startsWith('_') && p.endsWith('_')))
          return (
            <Text key={k} style={{ fontStyle: 'italic' }}>
              {p.slice(1, -1)}
            </Text>
          );
        return p;
      })}
    </Text>
  );
}
