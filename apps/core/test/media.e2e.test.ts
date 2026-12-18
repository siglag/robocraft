import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { LlmRequest } from '@friday/adapter-kit';
import type { Attachment, MeDto, MessageDto, ServerToClient } from '@friday/contracts';
import { callTool, say } from '@friday/test-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Harness, startHarness } from './harness.js';

type Event = ServerToClient;

/** A 1×1 PNG. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

describe('pictures and files in chat', () => {
  let h: Harness;
  let token: string;
  let me: MeDto;
  const seen: LlmRequest[] = [];
  const downloads = join(mkdtempSync(join(tmpdir(), 'friday-media-')), 'Downloads');
  mkdirSync(downloads);
  writeFileSync(join(downloads, 'chart.png'), PNG);

  beforeAll(async () => {
    h = await startHarness(async (req) => {
      seen.push(req);
      const last = req.messages.at(-1);
      if (last?.role === 'user' && last.text.startsWith('show me the chart'))
        return callTool('chat.attach', { path: join(downloads, 'chart.png') });
      if (last?.role === 'tool') return say('Here it is.');
      return say('A small picture.');
    });
    token = h.fakes.auth.issue({
      userId: 'u-m',
      orgId: 'org-m',
      orgName: 'Media Co',
      name: 'Rana',
    });
    me = await h.http<MeDto>(token, 'GET', '/me');
  });
  afterAll(async () => {
    await h?.close();
  });

  async function upload(name: string, bytes: Buffer, type: string): Promise<Attachment> {
    const res = await fetch(`${h.baseUrl}/files`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/octet-stream',
        'x-file-name': encodeURIComponent(name),
        'x-file-type': type,
      },
      body: bytes,
    });
    expect(res.status).toBe(201);
    return (await res.json()) as Attachment;
  }

  it('keeps an upload and serves it only by its signed link', async () => {
    const a = await upload('photo of shelf.png', PNG, 'image/png');
    expect(a).toMatchObject({ name: 'photo of shelf.png', mime: 'image/png', size: PNG.length });
    const ok = await fetch(`${h.baseUrl}${a.url}`);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-type')).toBe('image/png');
    expect(Buffer.from(await ok.arrayBuffer()).equals(PNG)).toBe(true);
    const bare = await fetch(`${h.baseUrl}/files/${a.id}`);
    expect(bare.status).toBe(404);
    const forged = await fetch(
      `${h.baseUrl}${a.url.replace(/k=[^&]+/, `k=${a.url.split('k=')[1]?.split('.')[0]}.forged`)}`,
    );
    expect(forged.status).toBe(404);
    const noToken = await fetch(`${h.baseUrl}/files`, { method: 'POST', body: PNG });
    expect(noToken.status).toBe(401);
  });

  it('sends a picture with no text: kept on the message, and shown to the model', async () => {
    const a = await upload('shelf.png', PNG, 'image/png');
    const ws = await h.connect('/ws', token);
    const threadId = me.defaultThreadId;
    ws.send({
      type: 'message.send',
      threadId,
      clientMessageId: 'p1',
      text: '',
      attachments: [a.id],
    });
    const accepted = await ws.next<Event>((e) => e.type === 'message.accepted');
    expect(accepted).toMatchObject({ message: { text: '', attachments: [{ id: a.id }] } });
    await ws.next<Event>((e) => e.type === 'message.done');
    const user = seen
      .flatMap((r) => r.messages)
      .find((m) => m.role === 'user' && m.text.includes('shelf.png'));
    expect(user?.role).toBe('user');
    if (user?.role !== 'user') throw new Error();
    expect(user.text).toContain('[attached: shelf.png (image/png)]');
    expect(user.media).toEqual([
      { name: 'shelf.png', mime: 'image/png', path: expect.stringContaining(a.id) },
    ]);
    const history = await h.http<MessageDto[]>(token, 'GET', `/threads/${threadId}/messages`);
    expect(history.find((m) => m.role === 'user')?.attachments?.[0]?.url).toBe(a.url);
    ws.close();
  });

  it("shows a file Friday attaches under its reply, and tells the model it's shown", async () => {
    const ws = await h.connect('/ws', token);
    ws.send({
      type: 'message.send',
      threadId: me.defaultThreadId,
      clientMessageId: 'p2',
      text: 'show me the chart',
    });
    const done = await ws.next<Event>((e) => e.type === 'message.done', 10_000);
    if (done.type !== 'message.done') throw new Error();
    expect(done.message.text).toBe('Here it is.');
    expect(done.message.attachments).toMatchObject([{ name: 'chart.png', mime: 'image/png' }]);
    const toolResult = seen.flatMap((r) => r.messages).find((m) => m.role === 'tool');
    expect(JSON.stringify(toolResult)).toContain('shownInChat');
    expect(JSON.stringify(toolResult)).not.toContain('_media');
    const file = await fetch(`${h.baseUrl}${done.message.attachments?.[0]?.url}`);
    expect(file.status).toBe(200);
    ws.close();
  });

  it('refuses a message with neither text nor files', async () => {
    const ws = await h.connect('/ws', token);
    ws.send({
      type: 'message.send',
      threadId: me.defaultThreadId,
      clientMessageId: 'p3',
      text: ' ',
    });
    const err = await ws.next<Event>((e) => e.type === 'error');
    expect(err.type).toBe('error');
    ws.close();
  });
});
