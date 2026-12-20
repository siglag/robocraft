/** Builds a request URL that stays on the connection's own server and under its base path. */
export function buildUrl(
  baseUrl: string,
  path: string,
  query?: Record<string, string | number | boolean>,
): URL {
  if (!path.startsWith('/') || path.startsWith('//') || /(^|\/)\.\.(\/|$)|[\\#]/.test(path))
    throw new Error('Give a path that starts with "/", like /v1/products');
  const base = new URL(baseUrl);
  const prefix = base.pathname.replace(/\/+$/, '');
  const url = new URL(`${prefix}${path}`, base.origin);
  if (url.origin !== base.origin || !url.pathname.startsWith(prefix))
    throw new Error('That path leaves the connected server');
  for (const [k, v] of Object.entries(query ?? {})) url.searchParams.set(k, String(v));
  return url;
}

export const MAX_RESPONSE = 20_000;

export interface ApiReply {
  readonly status: number;
  readonly ok: boolean;
  /** JSON when the server sent JSON and it fits; otherwise text, cut to MAX_RESPONSE characters. */
  readonly body: unknown;
  readonly truncated: boolean;
}

/** Reads a response for the model: parsed JSON when small enough, else trimmed text. */
export async function readReply(res: Response): Promise<ApiReply> {
  const text = await res.text();
  const json = /json/i.test(res.headers.get('content-type') ?? '');
  if (json && text.length <= MAX_RESPONSE) {
    try {
      return { status: res.status, ok: res.ok, body: JSON.parse(text), truncated: false };
    } catch {
      // fall through to text
    }
  }
  return {
    status: res.status,
    ok: res.ok,
    body: text.slice(0, MAX_RESPONSE),
    truncated: text.length > MAX_RESPONSE,
  };
}

/** The key from a pairing reply: `token`, `apiKey` or `key`, at the top or under `data`. */
export function pairedKey(body: unknown): string | null {
  const pick = (o: unknown): string | null => {
    if (!o || typeof o !== 'object') return null;
    const r = o as Record<string, unknown>;
    for (const k of ['token', 'apiKey', 'key']) if (typeof r[k] === 'string' && r[k]) return r[k];
    return null;
  };
  return pick(body) ?? pick((body as { data?: unknown } | null)?.data);
}
