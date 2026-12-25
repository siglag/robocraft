import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  BrowserPort,
  defineAdapter,
  definePlugin,
  defineTool,
  type PageSnapshot,
  type PageTarget,
  SpeechPort,
  shareableFile,
  withMedia,
} from '@friday/adapter-kit';
import { z } from 'zod';
import {
  DISCORD_LOGIN_HELP,
  discordInbox,
  discordMessages,
  discordOpen,
  discordReady,
  discordSend,
  gmailList,
  gmailRead,
  LOGIN_HELP,
  openChat,
  readChat,
  sendEmail,
  sendFile,
  sendText,
  type Webmail,
  whatsappInbox,
  whatsappState,
} from './apps.js';
import { PlaywrightBrowser } from './browser.js';

export { composeUrl, type Webmail } from './apps.js';
export { normalizeUrl, PlaywrightBrowser } from './browser.js';

/** One browser per tenant + config: tenants never share cookies, WhatsApp, Gmail or Discord sessions. */
const browsers = new Map<string, PlaywrightBrowser>();

const target = z
  .object({
    ref: z
      .string()
      .optional()
      .describe('The ref of an element from the last page you read, e.g. "e12"'),
    text: z.string().optional().describe("The element's visible text or label, if you have no ref"),
  })
  .refine((t) => t.ref || t.text, 'Give a ref or the visible text');

const page = z.object({
  url: z.string(),
  title: z.string(),
  text: z.string(),
  elements: z.array(z.object({ ref: z.string(), role: z.string(), label: z.string() })),
});

const view = (p: PageSnapshot) => ({ ...p, elements: [...p.elements] });
const toTarget = (t: { ref?: string | undefined; text?: string | undefined }): PageTarget => ({
  ...(t.ref ? { ref: t.ref } : {}),
  ...(t.text ? { text: t.text } : {}),
});
/** Buttons that complete a purchase or payment: they need the money approval, not a plain click. */
export const spendsMoney = (label: string) =>
  /\b(pay|place (your )?order|buy|purchase|complete (order|purchase|payment)|confirm (order|payment|purchase)|subscribe|donate)\b|ادفع|دفع|اشتر|شراء|تأكيد الطلب/i.test(
    label,
  );
/** 13 to 19 digits that pass the Luhn check: a payment card number. */
export const looksLikeCard = (text: string) =>
  (text.match(/(?:\d[ -]?){13,19}/g) ?? []).some((m) => {
    const digits = m.replace(/\D/g, '');
    let sum = 0;
    for (let i = 0; i < digits.length; i++) {
      let d = Number(digits[digits.length - 1 - i]);
      if (i % 2 === 1) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
      sum += d;
    }
    return digits.length >= 13 && sum % 10 === 0;
  });
const quote = (s: string, n = 90) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

const browserTools = [
  defineTool({
    id: 'browser.open',
    description:
      "Open a web page in Friday's browser (a window on the owner's computer, with its own saved logins) and read it. Use it to look things up, check a supplier's site, or start any task on a website. Returns the page text and the elements you can click or type in, each with a ref.",
    risk: 'T0_READ',
    latency: 'fast',
    requires: [BrowserPort],
    input: z.object({ url: z.string().min(3).describe('A full URL or a domain like example.com') }),
    output: page,
    run: async ({ url }, ctx) => view(await (await ctx.port(BrowserPort)).open(url)),
  }),
  defineTool({
    id: 'browser.screenshot',
    description:
      "Take a picture of the page open in Friday's browser and show it to the owner in chat. Use it when seeing the page helps: a product, a form you filled, a result, an error.",
    risk: 'T0_READ',
    latency: 'fast',
    requires: [BrowserPort],
    input: z.object({
      fullPage: z.boolean().default(false).describe('The whole page, not just what is on screen'),
    }),
    output: z.unknown(),
    run: async ({ fullPage }, ctx) => {
      const browser = await ctx.port(BrowserPort);
      if (!browser.screenshot) throw new Error("This browser can't take pictures");
      const png = await browser.screenshot(fullPage);
      const { title, url } = await browser.snapshot();
      const dir = join(tmpdir(), 'friday-shots');
      await mkdir(dir, { recursive: true });
      const path = join(dir, `${randomUUID()}.png`);
      await writeFile(path, png);
      const host = url.replace(/^https?:\/\//, '').split('/')[0] ?? 'page';
      return withMedia({ title, url }, [{ path, name: `${host}.png`, mime: 'image/png' }]);
    },
  }),
  defineTool({
    id: 'browser.read',
    description:
      'Read the page that is open in the browser right now (after the owner or a site changed it).',
    risk: 'T0_READ',
    latency: 'fast',
    requires: [BrowserPort],
    input: z.object({}),
    output: page,
    run: async (_, ctx) => view(await (await ctx.port(BrowserPort)).snapshot()),
  }),
  defineTool({
    id: 'browser.click',
    description:
      'Click a link, button or other element on the open page. Read the page first and pass the ref. To message or email people, use the WhatsApp and email tools, not raw clicks.',
    risk: 'T1_REVERSIBLE',
    latency: 'fast',
    requires: [BrowserPort],
    input: target,
    output: page,
    run: async (t, ctx) => {
      const browser = await ctx.port(BrowserPort);
      const [label = ''] = t.ref ? await browser.texts(toTarget(t), 1) : [];
      if (spendsMoney(`${t.text ?? ''} ${label}`))
        throw new Error(
          'That button spends money. Use browser.purchase with the amount, so the owner approves it first.',
        );
      return view(await browser.click(toTarget(t)));
    },
    describe: async (t) => `Click "${t.text ?? t.ref}" in the browser`,
  }),
  defineTool({
    id: 'browser.purchase',
    description:
      'Press the final button that spends money on a website (Place order, Pay, Buy now, Subscribe) after the cart and checkout are filled in. Give the exact total shown on the page. The owner approves the amount first. To enter a saved card, use browser.pay instead.',
    risk: 'T2_FINANCIAL',
    latency: 'slow',
    requires: [BrowserPort],
    input: z.object({
      button: target,
      merchant: z.string().min(2).max(80).describe('The shop or site, e.g. "Amazon"'),
      amount: z.number().positive().describe('The total shown on the page'),
      currency: z.string().length(3).describe('ISO code, e.g. USD or JOD'),
      what: z.string().min(2).max(200).describe('What is being bought'),
    }),
    output: page,
    spend: async ({ amount, currency }) => ({ amount, currency: currency.toUpperCase() }),
    run: async ({ button }, ctx) =>
      view(await (await ctx.port(BrowserPort)).click(toTarget(button))),
    describe: async ({ merchant, amount, currency, what }) =>
      `Buy ${quote(what, 80)} from ${merchant} for ${amount} ${currency.toUpperCase()}`,
  }),
  defineTool({
    id: 'browser.type',
    description:
      'Type into a field on the open page (search boxes, forms). Set submit to press Enter after. Never type passwords or card numbers: use browser.signIn and browser.pay with what the owner saved.',
    risk: 'T1_REVERSIBLE',
    latency: 'fast',
    requires: [BrowserPort],
    input: z.object({
      field: target,
      text: z.string().max(5000),
      submit: z.boolean().default(false),
    }),
    output: page,
    run: async ({ field, text, submit }, ctx) => {
      if (looksLikeCard(text))
        throw new Error(
          'That looks like a card number. Use browser.pay with a saved card instead.',
        );
      return view(await (await ctx.port(BrowserPort)).type(toTarget(field), text, { submit }));
    },
    describe: async ({ text }) => `Type "${quote(text, 60)}" in the browser`,
  }),
  defineTool({
    id: 'browser.press',
    description: 'Press a key on the open page, e.g. Enter, Escape, Tab, PageDown.',
    risk: 'T1_REVERSIBLE',
    latency: 'fast',
    requires: [BrowserPort],
    input: z.object({ key: z.string().min(1).max(40) }),
    output: page,
    run: async ({ key }, ctx) => view(await (await ctx.port(BrowserPort)).press(key)),
  }),
];

/** Attachments: files in a Downloads folder (Windows paths are fine). */
const files = z
  .array(z.string().min(3).max(500))
  .max(5)
  .optional()
  .describe(
    'Files to attach, from a Downloads folder, e.g. C:\\Users\\name\\Downloads\\invoice.pdf',
  );

const names = (paths: readonly string[]) => paths.map((p) => p.split(/[\\/]/).pop()).join(', ');

const to = z
  .string()
  .min(2)
  .max(80)
  .describe('A phone number with country code (+962…), or the exact name of a saved WhatsApp chat');

const whatsappTools = [
  defineTool({
    id: 'whatsapp.status',
    description:
      "Check whether WhatsApp is linked in Friday's browser. If it isn't, captures and shows the QR code image in chat so the owner can scan it directly from their phone.",
    risk: 'T0_READ',
    latency: 'fast',
    requires: [BrowserPort],
    input: z.object({}),
    output: z.unknown(),
    run: async (_, ctx) => {
      const browser = await ctx.port(BrowserPort);
      const state = await whatsappState(browser);
      if (state !== 'needs-login') return { state };
      if (browser.screenshot) {
        try {
          const png = await browser.screenshot(false);
          const dir = join(tmpdir(), 'friday-shots');
          await mkdir(dir, { recursive: true });
          const path = join(dir, `wa-qr-${randomUUID()}.png`);
          await writeFile(path, png);
          return withMedia({ state, help: LOGIN_HELP }, [
            { path, name: 'whatsapp-qr.png', mime: 'image/png' },
          ]);
        } catch {
          // Fall back to text-only instructions if screenshot fails.
        }
      }
      return { state, help: LOGIN_HELP };
    },
  }),
  defineTool({
    id: 'whatsapp.send',
    description:
      "Send a WhatsApp message from the owner's WhatsApp to a person or business. Write it the way the owner would, in the language the recipient uses.",
    risk: 'T1_MESSAGE',
    latency: 'slow',
    requires: [BrowserPort],
    input: z.object({ to, text: z.string().min(1).max(4000) }),
    output: z.object({ sent: z.literal(true), to: z.string() }),
    run: async ({ to, text }, ctx) => {
      const browser = await ctx.port(BrowserPort);
      if ((await whatsappState(browser)) !== 'ready') throw new Error(LOGIN_HELP);
      await openChat(browser, to);
      await sendText(browser, text);
      return { sent: true as const, to };
    },
    describe: async ({ to, text }) => `WhatsApp ${to}: "${quote(text)}"`,
  }),
  defineTool({
    id: 'whatsapp.sendFile',
    description:
      "Send a file (a document, photo, app or anything else) on WhatsApp, with an optional note before it. The file must be in a Downloads folder on the owner's computer; a Windows path like C:\\Users\\name\\Downloads\\file.pdf is fine.",
    risk: 'T1_MESSAGE',
    latency: 'slow',
    requires: [BrowserPort],
    input: z.object({
      to,
      path: z.string().min(3).max(500).describe('Where the file is'),
      note: z.string().max(1000).optional().describe('A short message sent before the file'),
    }),
    output: z.object({ sent: z.literal(true), to: z.string(), file: z.string() }),
    run: async ({ to, path, note }, ctx) => {
      const file = await shareableFile(path);
      const browser = await ctx.port(BrowserPort);
      if ((await whatsappState(browser)) !== 'ready') throw new Error(LOGIN_HELP);
      await openChat(browser, to);
      if (note) await sendText(browser, note);
      await sendFile(browser, file);
      return { sent: true as const, to, file: file.split('/').pop() ?? file };
    },
    describe: async ({ to, path }) => `Send ${path.split(/[\\/]/).pop()} to ${to} on WhatsApp`,
  }),
  defineTool({
    id: 'whatsapp.sendVoice',
    description:
      'Send a voice message on WhatsApp: Friday speaks the text and sends the recording. Use it when the owner asks for a voice note, or for someone who prefers listening.',
    risk: 'T1_MESSAGE',
    latency: 'slow',
    requires: [BrowserPort, SpeechPort],
    input: z.object({
      to,
      text: z.string().min(1).max(1500).describe('What the voice message says'),
      lang: z.enum(['en', 'ar']).default('en'),
    }),
    output: z.object({ sent: z.literal(true), to: z.string(), seconds: z.number().nullable() }),
    run: async ({ to, text, lang }, ctx) => {
      const browser = await ctx.port(BrowserPort);
      if ((await whatsappState(browser)) !== 'ready') throw new Error(LOGIN_HELP);
      const clip = await (await ctx.port(SpeechPort)).synthesize(text, lang);
      await openChat(browser, to);
      await sendFile(browser, clip.path);
      return {
        sent: true as const,
        to,
        seconds: clip.durationMs === null ? null : Math.round(clip.durationMs / 1000),
      };
    },
    describe: async ({ to, text }) => `Voice message to ${to}: "${quote(text)}"`,
  }),
  defineTool({
    id: 'whatsapp.inbox',
    description:
      'See which WhatsApp chats have unread messages (or, if none, the latest chats), with a preview of each. Use whatsapp.read to open one.',
    risk: 'T0_READ',
    latency: 'slow',
    requires: [BrowserPort],
    input: z.object({
      limit: z.number().int().min(1).max(30).default(10),
      unreadOnly: z.boolean().default(false).describe('Only chats with unread messages'),
    }),
    output: z.object({ chats: z.array(z.string()) }),
    run: async ({ limit, unreadOnly }, ctx) => {
      const browser = await ctx.port(BrowserPort);
      if ((await whatsappState(browser)) !== 'ready') throw new Error(LOGIN_HELP);
      return { chats: await whatsappInbox(browser, limit, unreadOnly) };
    },
  }),
  defineTool({
    id: 'whatsapp.read',
    description:
      'Read a WhatsApp chat: its latest messages, oldest first, each with when it was sent and who sent it. Ask for as many as you need to understand the conversation (up to 500); it scrolls back through older messages to get them. For the whole story with someone, ask for more rather than guessing.',
    risk: 'T0_READ',
    latency: 'slow',
    requires: [BrowserPort],
    input: z.object({
      chat: to,
      limit: z
        .number()
        .int()
        .min(1)
        .max(500)
        .default(40)
        .describe('How many of the latest messages to read'),
    }),
    output: z.object({ chat: z.string(), count: z.number(), messages: z.array(z.string()) }),
    run: async ({ chat, limit }, ctx) => {
      const browser = await ctx.port(BrowserPort);
      if ((await whatsappState(browser)) !== 'ready') throw new Error(LOGIN_HELP);
      await openChat(browser, chat);
      const messages = await readChat(browser, limit);
      return { chat, count: messages.length, messages };
    },
  }),
];

const emailTools = [
  defineTool({
    id: 'email.send',
    description:
      "Send an email from the owner's webmail (Gmail or Outlook), in Friday's browser where the owner signed in once, with files attached if asked. Use the service the owner said they use; if you don't know it, ask.",
    risk: 'T1_MESSAGE',
    latency: 'slow',
    requires: [BrowserPort],
    input: z.object({
      service: z.enum(['gmail', 'outlook', 'outlook-work']),
      to: z.string().min(3).max(300).describe('One or more addresses, comma separated'),
      cc: z.string().max(300).optional(),
      from: z
        .string()
        .max(200)
        .optional()
        .describe("Gmail only: which of the owner's addresses to send from (see Mailboxes)"),
      subject: z.string().min(1).max(200),
      body: z.string().min(1).max(20_000),
      files,
    }),
    output: z.object({ sent: z.literal(true), to: z.string(), attached: z.number() }),
    run: async ({ service, to, cc, from, subject, body, files = [] }, ctx) => {
      const paths = await Promise.all(files.map((f) => shareableFile(f, 25 * 1024 * 1024)));
      await sendEmail(await ctx.port(BrowserPort), service as Webmail, {
        to,
        cc,
        from,
        subject,
        body,
        files: paths,
      });
      return { sent: true as const, to, attached: paths.length };
    },
    describe: async ({ to, subject, files = [] }) =>
      `Email ${to}: "${quote(subject, 70)}"${files.length ? ` + ${names(files)}` : ''}`,
  }),
];

const gmailTools = [
  defineTool({
    id: 'email.inbox',
    description:
      'List emails in the owner\'s Gmail inbox (in Friday\'s browser, signed in once): sender, subject, preview, time and whether unread. Pass a Gmail search like "is:unread", "from:supplier.com" or "newer_than:1d" to filter.',
    risk: 'T0_READ',
    latency: 'slow',
    requires: [BrowserPort],
    input: z.object({
      search: z.string().max(200).optional(),
      limit: z.number().int().min(1).max(30).default(10),
      account: z
        .string()
        .max(200)
        .optional()
        .describe("Which of the owner's Gmail addresses; the first one when left out"),
    }),
    output: z.object({ emails: z.array(z.object({ unread: z.boolean(), text: z.string() })) }),
    run: async ({ search, limit, account }, ctx) => ({
      emails: await gmailList(await ctx.port(BrowserPort), search, limit, account),
    }),
  }),
  defineTool({
    id: 'email.read',
    description:
      'Open and read the newest email in the owner\'s Gmail that matches a search (e.g. "from:anna subject:invoice").',
    risk: 'T0_READ',
    latency: 'slow',
    requires: [BrowserPort],
    input: z.object({
      search: z.string().min(1).max(200),
      account: z
        .string()
        .max(200)
        .optional()
        .describe("Which of the owner's Gmail addresses; the first one when left out"),
    }),
    output: z.object({ subject: z.string(), text: z.string() }),
    run: async ({ search, account }, ctx) =>
      gmailRead(await ctx.port(BrowserPort), search, account),
  }),
];

const where = z
  .string()
  .min(1)
  .max(300)
  .describe('A discord.com/channels/… link, or the exact name of a channel, server or friend');

const discordTools = [
  defineTool({
    id: 'discord.send',
    description:
      "Send a Discord message from the owner's account (in Friday's browser, signed in once) to a channel or a friend, with files attached if asked (10 MB each at most).",
    risk: 'T1_MESSAGE',
    latency: 'slow',
    requires: [BrowserPort],
    input: z.object({ to: where, text: z.string().max(2000).default(''), files }),
    output: z.object({ sent: z.literal(true), to: z.string(), attached: z.number() }),
    run: async ({ to, text, files = [] }, ctx) => {
      if (!text && files.length === 0) throw new Error('Nothing to send: give a message or a file');
      // Discord's own limit for accounts without Nitro.
      const paths = await Promise.all(files.map((f) => shareableFile(f, 10 * 1024 * 1024)));
      const browser = await ctx.port(BrowserPort);
      if (!(await discordReady(browser))) throw new Error(DISCORD_LOGIN_HELP);
      await discordOpen(browser, to);
      await discordSend(browser, text, paths);
      return { sent: true as const, to, attached: paths.length };
    },
    describe: async ({ to, text, files = [] }) =>
      `Discord ${to}: "${quote(text)}"${files.length ? ` + ${names(files)}` : ''}`,
  }),
  defineTool({
    id: 'discord.inbox',
    description:
      'See which Discord servers and direct messages have mentions waiting for the owner, e.g. "2 mentions, Team server". Use discord.read to open one.',
    risk: 'T0_READ',
    latency: 'slow',
    requires: [BrowserPort],
    input: z.object({ limit: z.number().int().min(1).max(30).default(10) }),
    output: z.object({ waiting: z.array(z.string()) }),
    run: async ({ limit }, ctx) => {
      const browser = await ctx.port(BrowserPort);
      if (!(await discordReady(browser))) throw new Error(DISCORD_LOGIN_HELP);
      return { waiting: await discordInbox(browser, limit) };
    },
  }),
  defineTool({
    id: 'discord.read',
    description: 'Read the latest messages in a Discord channel or conversation.',
    risk: 'T0_READ',
    latency: 'slow',
    requires: [BrowserPort],
    input: z.object({ from: where, limit: z.number().int().min(1).max(40).default(15) }),
    output: z.object({ messages: z.array(z.string()) }),
    run: async ({ from, limit }, ctx) => {
      const browser = await ctx.port(BrowserPort);
      if (!(await discordReady(browser))) throw new Error(DISCORD_LOGIN_HELP);
      await discordOpen(browser, from);
      return { messages: await discordMessages(browser, limit) };
    },
  }),
];

export default definePlugin({
  id: 'browser',
  version: '0.1.0',
  factories: [
    defineAdapter({
      port: BrowserPort,
      id: 'playwright',
      decorate: false,
      configSchema: z.object({
        mode: z.enum(['windows', 'local']).default('local'),
        port: z.coerce.number().int().min(1024).max(65535).default(9333),
        executable: z.string().optional(),
        profileDir: z.string().optional(),
        headless: z
          .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
          .default(false),
      }),
      create: (cfg, ctx) => {
        const scope = ctx.tenantId ?? 'system';
        const key = `${scope}:${cfg.mode}:${cfg.port}:${cfg.profileDir ?? ''}:${cfg.headless ? '1' : '0'}`;
        let browser = browsers.get(key);
        if (!browser) {
          browser = new PlaywrightBrowser({
            mode: cfg.mode,
            port: cfg.port,
            headless: cfg.headless,
            tenantId: ctx.tenantId,
            logger: ctx.logger,
            ...(cfg.executable ? { executable: cfg.executable } : {}),
            ...(cfg.profileDir ? { profileDir: cfg.profileDir } : {}),
          });
          browsers.set(key, browser);
        }
        return browser;
      },
      dispose: async (instance) => {
        for (const [k, v] of browsers.entries()) {
          if (v === instance) browsers.delete(k);
        }
        if (instance instanceof PlaywrightBrowser) await instance.close();
      },
    }),
  ],
  tools: [...browserTools, ...whatsappTools, ...emailTools, ...gmailTools, ...discordTools],
});
