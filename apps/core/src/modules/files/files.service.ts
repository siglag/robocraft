import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import {
  defineTool,
  MEDIA_KEY,
  mediaType,
  shareableFile,
  type ToolMedia,
} from '@friday/adapter-kit';
import type { Attachment } from '@friday/contracts';
import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { z } from 'zod';
import { ToolCatalog } from '../../platform/agent-extensions.js';
import { APP_CONFIG, type AppConfig } from '../../platform/config.js';
import { TenantContext } from '../../platform/tenant-context.js';
import { vaultKey } from '../vault/vault.crypto.js';

/** The most one upload or one attached file may be. */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

interface Meta {
  readonly name: string;
  readonly mime: string;
  readonly size: number;
  readonly createdAt: string;
}

const ID = /^[0-9a-f-]{36}$/;

/** A file name safe to show and to put in a URL path. */
const cleanName = (name: string) =>
  basename(name.replace(/\\/g, '/'))
    .split('')
    .filter((c) => c.charCodeAt(0) >= 32 && !'"<>|'.includes(c))
    .join('')
    .slice(0, 160) || 'file';

/**
 * Chat pictures and files: kept on disk per tenant, each reachable by a signed URL so an <img>
 * can load it without a token. Also gives Friday a tool to show files in chat.
 */
@Injectable()
export class FilesService implements OnModuleInit {
  readonly #log = new Logger('Files');
  #key: Buffer | undefined;

  constructor(
    private readonly tenant: TenantContext,
    private readonly tools: ToolCatalog,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onModuleInit(): void {
    this.#registerTools();
  }

  get #root(): string {
    return this.config.FILES_DIR ?? join(homedir(), '.friday', 'files');
  }

  get #k(): Buffer {
    this.#key ??= createHmac('sha256', vaultKey(process.env, this.config.NODE_ENV === 'production'))
      .update('friday files')
      .digest();
    return this.#key;
  }

  #sign(tenantId: string, id: string): string {
    return createHmac('sha256', this.#k)
      .update(`${tenantId}/${id}`)
      .digest('base64url')
      .slice(0, 32);
  }

  #dto(tenantId: string, id: string, meta: Meta): Attachment {
    return {
      id,
      name: meta.name,
      mime: meta.mime,
      size: meta.size,
      url: `/files/${id}/${encodeURIComponent(meta.name)}?k=${tenantId}.${this.#sign(tenantId, id)}`,
    };
  }

  /** Stores a file for the current tenant. */
  async save(file: { name: string; mime?: string; bytes: Uint8Array }): Promise<Attachment> {
    if (file.bytes.byteLength > MAX_FILE_BYTES)
      throw new Error(`That file is over ${MAX_FILE_BYTES / 1024 / 1024} MB`);
    const tenantId = this.tenant.tenantId;
    const id = randomUUID();
    const name = cleanName(file.name);
    const meta: Meta = {
      name,
      mime: file.mime && file.mime !== 'application/octet-stream' ? file.mime : mediaType(name),
      size: file.bytes.byteLength,
      createdAt: new Date().toISOString(),
    };
    const dir = join(this.#root, tenantId);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, id), file.bytes);
    await writeFile(join(dir, `${id}.json`), JSON.stringify(meta));
    return this.#dto(tenantId, id, meta);
  }

  /** Copies a local file in (a screenshot a tool took, a file from Downloads). */
  async saveFrom(media: ToolMedia): Promise<Attachment> {
    const info = await stat(media.path);
    if (info.size > MAX_FILE_BYTES) throw new Error(`${media.path} is over 25 MB`);
    return this.save({
      name: media.name ?? basename(media.path),
      ...(media.mime ? { mime: media.mime } : {}),
      bytes: await readFile(media.path),
    });
  }

  async #meta(tenantId: string, id: string): Promise<Meta | null> {
    if (!ID.test(id) || !ID.test(tenantId)) return null;
    try {
      return JSON.parse(await readFile(join(this.#root, tenantId, `${id}.json`), 'utf8')) as Meta;
    } catch {
      return null;
    }
  }

  /** The current tenant's files, by id, in order; unknown ids are left out. */
  async attachments(ids: readonly string[]): Promise<Attachment[]> {
    const tenantId = this.tenant.tenantId;
    const out: Attachment[] = [];
    for (const id of ids) {
      const meta = await this.#meta(tenantId, id);
      if (meta) out.push(this.#dto(tenantId, id, meta));
    }
    return out;
  }

  /** Where the current tenant's file is on disk, for the model to read. */
  pathOf(id: string): string {
    return join(this.#root, this.tenant.tenantId, id);
  }

  /** A signed link's file, or null when the signature doesn't match. */
  async open(id: string, k: string): Promise<{ path: string; meta: Meta } | null> {
    const [tenantId = '', sig = ''] = k.split('.');
    const want = Buffer.from(this.#sign(tenantId, id));
    const got = Buffer.from(sig);
    if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
    const meta = await this.#meta(tenantId, id);
    return meta ? { path: join(this.#root, tenantId, id), meta } : null;
  }

  /**
   * Takes the files out of a tool's output and stores them. Returns the output the model should
   * see (it learns what was shown, not the paths) and the stored attachments.
   */
  async fromToolOutput(output: unknown): Promise<{ output: unknown; attachments: Attachment[] }> {
    if (!output || typeof output !== 'object' || !(MEDIA_KEY in output))
      return { output, attachments: [] };
    const { [MEDIA_KEY]: media, ...rest } = output as Record<string, unknown>;
    const attachments: Attachment[] = [];
    for (const m of Array.isArray(media) ? (media as ToolMedia[]) : []) {
      try {
        attachments.push(await this.saveFrom(m));
      } catch (e) {
        this.#log.warn(`couldn't keep ${m.path}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return {
      output: {
        ...rest,
        shownInChat: attachments.map((a) => a.name),
        ...(attachments.length > 0 && {
          note: 'The owner sees these at the end of your reply. Do not paste links to them.',
        }),
      },
      attachments,
    };
  }

  #registerTools(): void {
    this.tools.register(
      defineTool({
        id: 'chat.attach',
        description:
          'Show the owner a picture or file in this chat, under your reply: a file in a Downloads folder (a report, a photo, a screenshot you saved) or an image or PDF on the web (https URL). Use it whenever seeing the thing beats describing it.',
        risk: 'T0_READ',
        latency: 'fast',
        requires: [],
        input: z.object({
          path: z.string().max(500).optional().describe('A file in a Downloads folder'),
          url: z.url().max(2000).optional().describe('An https link to an image or PDF'),
          name: z.string().max(160).optional().describe('What to call it'),
        }),
        output: z.unknown(),
        run: async ({ path, url, name }) => {
          if (path) {
            const real = await shareableFile(path, MAX_FILE_BYTES);
            return { [MEDIA_KEY]: [{ path: real, ...(name ? { name } : {}) }] };
          }
          if (!url || !/^https:\/\//.test(url))
            throw new Error('Give a Downloads path or an https URL');
          const res = await fetch(url, { signal: AbortSignal.timeout(20_000), redirect: 'follow' });
          if (!res.ok) throw new Error(`The link answered ${res.status}`);
          const mime = (res.headers.get('content-type') ?? '').split(';')[0]?.trim() ?? '';
          if (!/^(image\/|application\/pdf|video\/|audio\/)/.test(mime))
            throw new Error(`That link is ${mime || 'not a file'}, not a picture or PDF`);
          const bytes = new Uint8Array(await res.arrayBuffer());
          const file =
            name ?? (decodeURIComponent(new URL(url).pathname.split('/').pop() ?? '') || 'image');
          if (bytes.byteLength > MAX_FILE_BYTES) throw new Error('That file is over 25 MB');
          const dir = join(tmpdir(), 'friday-downloads');
          await mkdir(dir, { recursive: true });
          const tmp = join(dir, randomUUID());
          await writeFile(tmp, bytes);
          return { [MEDIA_KEY]: [{ path: tmp, name: cleanName(file), mime }] };
        },
      }),
    );
  }
}
