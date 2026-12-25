import type { BrowserPort, PageTarget } from '@friday/adapter-kit';

/**
 * WhatsApp Web and webmail, driven through any BrowserPort. Sites change their markup, so every
 * step lists a few selectors and fails with a message the agent can act on (it can fall back to
 * the plain browser tools).
 */

const css = (...selectors: string[]): PageTarget => ({ selector: selectors.join(', ') });

export const WA = {
  url: 'https://web.whatsapp.com/',
  chats: css('#pane-side', '[aria-label="Chat list"]', '[data-testid="chat-list"]'),
  qr: css('canvas[aria-label*="QR" i]', '[data-ref] canvas', 'div[data-ref]'),
  compose: css(
    'footer div[contenteditable="true"]',
    'div[contenteditable="true"][aria-label^="Type a message"]',
    'div[contenteditable="true"][data-tab="10"]',
  ),
  send: css(
    'button[aria-label="Send"]',
    'span[data-icon="send"]',
    'span[data-icon="wds-ic-send-filled"]',
    'div[role="button"][aria-label="Send"]',
    // With a file attached the button reads "Send 1 selected".
    'div[role="button"][aria-label^="Send "]',
  ),
  attach: css(
    'button[aria-label="Attach"]',
    'div[aria-label="Attach"]',
    'span[data-icon="plus"]',
    'span[data-icon="plus-rounded"]',
    'button[title="Attach"]',
  ),
  document: css(
    'button[role="menuitem"][aria-label="Document"]',
    'div[role="button"][aria-label="Document"]',
    'li[data-testid="mi-attach-document"]',
  ),
  search: css(
    'div[contenteditable="true"][aria-label*="Search" i]',
    'input[aria-label*="Search" i]',
    'div[contenteditable="true"][data-tab="3"]',
  ),
  invalid: { text: 'Phone number shared via url is invalid' } as PageTarget,
  rows: '#main [role="row"]',
};

export type WhatsAppState = 'ready' | 'needs-login' | 'loading';

export async function whatsappState(browser: BrowserPort): Promise<WhatsAppState> {
  const page = await browser.snapshot();
  if (!page.url.startsWith(WA.url)) await browser.open(WA.url);
  if (await browser.waitFor(WA.chats, 20_000)) return 'ready';
  if (await browser.exists(WA.qr)) return 'needs-login';
  const text = (await browser.snapshot()).text.toLowerCase();
  if (/scan|link with phone|log in|steps to log in/.test(text)) return 'needs-login';
  return 'loading';
}

export const LOGIN_HELP =
  'WhatsApp is not linked yet. Ask the owner to open WhatsApp on their phone, go to Settings → Linked devices → Link a device, and scan the QR code shown here (or in the Friday browser window). Then try again.';

/** Opens the chat with a phone number (digits, with country code) or a saved contact's name. */
export async function openChat(browser: BrowserPort, to: string): Promise<void> {
  const digits = to.replace(/[^\d]/g, '');
  if (digits.length >= 8 && /^[+\d\s()-]+$/.test(to.trim())) {
    await browser.open(`${WA.url}send?phone=${digits}`);
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      if (await browser.exists(WA.compose)) return;
      if (await browser.exists(WA.invalid))
        throw new Error(`${to} is not on WhatsApp, or the number is wrong`);
      await new Promise((r) => setTimeout(r, 700));
    }
    throw new Error(`WhatsApp didn't open a chat with ${to}`);
  }
  if (!(await browser.waitFor(WA.search, 10_000)))
    throw new Error("Couldn't find WhatsApp's search box");
  await browser.type(WA.search, to, { clear: true });
  const name = to.replace(/"/g, '');
  const match = css(`#pane-side span[title="${name}"]`, `#pane-side span[title*="${name}" i]`);
  if (!(await browser.waitFor(match, 8000)))
    throw new Error(`No WhatsApp chat or contact called "${to}". Ask for their number.`);
  await browser.click(match);
  if (!(await browser.waitFor(WA.compose, 10_000)))
    throw new Error(`Opened ${to}, but the message box didn't appear`);
}

export async function sendText(browser: BrowserPort, text: string): Promise<void> {
  // Line breaks would send early in WhatsApp; keep them as spaces.
  await browser.type(WA.compose, text.replace(/\s*\n+\s*/g, ' '), { clear: true });
  if (await browser.exists(WA.send)) await browser.click(WA.send);
  else await browser.press('Enter');
}

export async function sendFile(browser: BrowserPort, filePath: string): Promise<void> {
  if (!(await browser.exists(WA.attach))) throw new Error("Couldn't find WhatsApp's attach button");
  await browser.click(WA.attach);
  const menuItem = (await browser.waitFor(WA.document, 5000)) ? WA.document : { text: 'Document' };
  await browser.upload(menuItem, filePath);
  if (!(await browser.waitFor(WA.send, 20_000)))
    throw new Error('The file was attached, but the send button never appeared');
  await browser.click(WA.send);
}

/** The latest messages in the open chat, oldest first. */
export function lastMessages(browser: BrowserPort, limit: number): Promise<string[]> {
  return browser.texts({ selector: WA.rows }, limit);
}

type ChatRow = Record<string, string | null>;

/** The parts of a message row: its id, text, "[time, date] Name: " and which side's tail. */
const ROW_PARTS = {
  id: { selector: '[data-id]', attribute: 'data-id' },
  text: {},
  meta: { selector: '[data-pre-plain-text]', attribute: 'data-pre-plain-text' },
  tail: { selector: '[data-icon="tail-out"], [data-icon="tail-in"]', attribute: 'data-icon' },
} as const;

/**
 * Up to `limit` of the open chat's latest messages, oldest first, each as
 * "[time, date] Name: text" (or "Owner:" / "Them:" when WhatsApp doesn't say who). WhatsApp only
 * draws the messages on screen, so this scrolls up a screen at a time and keeps each message as it
 * goes by, until it has enough or the chat has no older ones.
 */
export async function readChat(browser: BrowserPort, limit: number): Promise<string[]> {
  if (!browser.extract || !browser.scroll) return lastMessages(browser, limit);
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const seen = new Map<string, ChatRow>();
  const collect = async () => {
    const rows = await browser.extract?.({ selector: WA.rows }, 100_000, ROW_PARTS);
    const order: string[] = [];
    for (const r of rows ?? []) {
      if (!r.id) continue;
      order.push(r.id);
      // Keep the version drawn on screen: off screen, a row's text is empty.
      if (!seen.has(r.id) || (r.text && !seen.get(r.id)?.text)) seen.set(r.id, r);
    }
    return order;
  };
  // A chat that just opened fills in over a second or so: wait until it stops growing.
  let order = await collect();
  for (let i = 0; i < 8; i++) {
    await pause(500);
    const now = await collect();
    if (now.length === order.length && now.length > 0) break;
    order = now;
  }
  await browser.scroll({ selector: WA.rows }, 'bottom');
  let stuck = 0;
  const written = () => [...seen.values()].filter((r) => r.text).length;
  for (let round = 0; written() < limit && stuck < 4 && round < 300; round++) {
    const moved = await browser.scroll({ selector: WA.rows }, 'up');
    // At the top WhatsApp fetches older messages; give it a moment.
    await pause(moved ? 350 : 1200);
    const before = written();
    order = await collect();
    stuck = moved || written() > before ? 0 : stuck + 1;
  }
  // Back to the newest messages, where the owner expects the chat to be.
  await browser.scroll({ selector: WA.rows }, 'bottom');

  let side = '';
  const lines: string[] = [];
  for (const id of order) {
    const r = seen.get(id);
    if (!r) continue;
    if (r.tail) side = r.tail === 'tail-out' ? 'Owner' : 'Them';
    if (!r.text) continue;
    const head = r.meta?.trim() || (side ? `${side}:` : '');
    lines.push(`${head} ${r.text}`.trim());
  }
  return lines.slice(-limit);
}

// ── webmail ───────────────────────────────────────────────────────────────

export type Webmail = 'gmail' | 'outlook' | 'outlook-work';

export interface Email {
  readonly to: string;
  readonly subject: string;
  readonly body: string;
  readonly cc?: string | undefined;
  /** Gmail only: which of the signed-in accounts sends it (its address). */
  readonly from?: string | undefined;
  /** Local paths, already checked with shareableFile. */
  readonly files?: readonly string[] | undefined;
}

const q = encodeURIComponent;

export function composeUrl(provider: Webmail, e: Email): string {
  if (provider === 'gmail')
    return `${gmailBase(e.from)}?view=cm&fs=1&to=${q(e.to)}&su=${q(e.subject)}&body=${q(e.body)}${e.cc ? `&cc=${q(e.cc)}` : ''}`;
  const host = provider === 'outlook' ? 'outlook.live.com' : 'outlook.office.com';
  return `https://${host}/mail/deeplink/compose?to=${q(e.to)}&subject=${q(e.subject)}&body=${q(e.body)}${e.cc ? `&cc=${q(e.cc)}` : ''}`;
}

const SEND: Record<Webmail, PageTarget> = {
  gmail: css('div[role="button"][aria-label^="Send"]', 'div[role="button"][data-tooltip^="Send"]'),
  outlook: css('button[aria-label="Send"]', 'button[title^="Send"]'),
  'outlook-work': css('button[aria-label="Send"]', 'button[title^="Send"]'),
};

const LOGIN = /accounts\.google\.com|login\.live\.com|login\.microsoftonline\.com|signin/i;

export async function sendEmail(browser: BrowserPort, provider: Webmail, e: Email): Promise<void> {
  const page = await browser.open(composeUrl(provider, e));
  if (LOGIN.test(page.url))
    throw new Error(
      `Not signed in to ${provider === 'gmail' ? 'Gmail' : 'Outlook'} in the Friday browser. Ask the owner to sign in once in the Friday browser window on their computer, then try again.`,
    );
  if (!(await browser.waitFor(SEND[provider], 30_000))) {
    const now = await browser.snapshot();
    if (LOGIN.test(now.url))
      throw new Error(
        'Not signed in to webmail in the Friday browser. Ask the owner to sign in once.',
      );
    throw new Error("The compose window opened, but its Send button wasn't found");
  }
  for (const file of e.files ?? []) await attachToEmail(browser, provider, file);
  await browser.click(SEND[provider]);
}

const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;

/** Waits until the file shows by name and no upload progress is left on the page. */
async function uploaded(browser: BrowserPort, path: string, what: string): Promise<void> {
  const name = fileName(path).replace(/"/g, '');
  if (!(await browser.waitFor({ selector: `text="${name}"` }, 60_000)))
    throw new Error(`${name} didn't attach to the ${what}`);
  const deadline = Date.now() + 5 * 60_000;
  while (Date.now() < deadline) {
    if (!(await browser.exists({ selector: '[role="progressbar"]' }))) return;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`${name} is still uploading to the ${what} after five minutes`);
}

async function attachToEmail(browser: BrowserPort, provider: Webmail, path: string) {
  if (provider === 'gmail') {
    // Gmail's compose keeps a hidden file input for attachments.
    await browser.upload({ selector: 'input[type="file"][name="Filedata"]' }, path);
  } else if (await browser.exists({ selector: 'input[type="file"]' })) {
    await browser.upload({ selector: 'input[type="file"]' }, path);
  } else {
    // Outlook: Attach, then "Browse this computer" opens the file chooser.
    await browser.click({ selector: 'button[aria-label^="Attach"], button[title^="Attach"]' });
    await browser.upload({ text: 'Browse this computer' }, path);
  }
  await uploaded(browser, path, 'email');
}

/** Chats with unread messages, newest first; if none are unread, the most recent chats. */
export async function whatsappInbox(
  browser: BrowserPort,
  limit: number,
  unreadOnly = false,
): Promise<string[]> {
  const rows = '#pane-side [role="row"], #pane-side [role="listitem"]';
  const unread = await browser.texts(
    {
      selector: `#pane-side [role="row"]:has([aria-label*="unread" i]), #pane-side [role="listitem"]:has([aria-label*="unread" i])`,
    },
    200,
  );
  const list =
    unread.length > 0 || unreadOnly ? unread : await browser.texts({ selector: rows }, 200);
  return list.slice(0, limit);
}

// ── Gmail inbox ────────────────────────────────────────────────────────────

const GMAIL_ROWS = 'tr.zA';

/**
 * Gmail for one of the signed-in accounts, chosen by address (Gmail redirects /u/<address>/ to
 * that account's slot), or the first account.
 */
export const gmailBase = (account?: string) =>
  `https://mail.google.com/mail/u/${account ? encodeURIComponent(account.trim()) : '0'}/`;

/** Returns true when Gmail's title shows a different signed-in address than the one requested. */
export function isWrongGmailAccount(title: string, requestedAccount: string | undefined): boolean {
  if (!requestedAccount) return false;
  const want = requestedAccount.trim().toLowerCase();
  if (!want.includes('@')) return false;
  const match = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.exec(title);
  return match !== null && match[0].toLowerCase() !== want;
}

async function gmailOpen(browser: BrowserPort, hash: string, account?: string): Promise<void> {
  const page = await browser.open(`${gmailBase(account)}#${hash}`);
  if (
    LOGIN.test(page.url) ||
    !(await browser.waitFor({ selector: `${GMAIL_ROWS}, td.TC` }, 30_000))
  ) {
    const now = await browser.snapshot();
    if (LOGIN.test(now.url) || !now.url.startsWith('https://mail.google.com/mail/u/'))
      throw new Error(
        `Not signed in to ${account ?? 'Gmail'} in Friday's browser. Ask the owner to connect Gmail in Settings → Mailboxes (or sign in to ${account ?? 'Gmail'} in their Friday browser session), then try again.`,
      );
  }
  const finalSnap = await browser.snapshot();
  if (isWrongGmailAccount(finalSnap.title, account)) {
    throw new Error(
      `Not signed in to ${account} in Friday's browser (Gmail opened a different account). Connect ${account} in Settings → Mailboxes instead.`,
    );
  }
}

/** Inbox rows (sender, subject, snippet, time), newest first. `query` uses Gmail search syntax. */
export async function gmailList(
  browser: BrowserPort,
  query: string | undefined,
  limit: number,
  account?: string,
): Promise<{ unread: boolean; text: string }[]> {
  await gmailOpen(browser, query ? `search/${encodeURIComponent(query)}` : 'inbox', account);
  const all = await browser.texts({ selector: GMAIL_ROWS }, 500);
  const unread = new Set(await browser.texts({ selector: 'tr.zA.zE' }, 500));
  return all.slice(0, limit).map((text) => ({ unread: unread.has(text), text }));
}

/** Opens the newest email matching the search and returns its text. */
export async function gmailRead(
  browser: BrowserPort,
  query: string,
  account?: string,
): Promise<{ subject: string; text: string }> {
  await gmailOpen(browser, `search/${encodeURIComponent(query)}`, account);
  if (!(await browser.exists({ selector: GMAIL_ROWS })))
    throw new Error(`No email matches "${query}"`);
  await browser.click({ selector: `${GMAIL_ROWS} >> nth=0` });
  if (!(await browser.waitFor({ selector: 'h2.hP' }, 15_000)))
    throw new Error("The email opened, but its text wasn't found");
  const [subject = ''] = await browser.texts({ selector: 'h2.hP' }, 1);
  const bodies = await browser.texts({ selector: 'div.adn' }, 3);
  return { subject, text: bodies.join('\n---\n').slice(0, 8000) };
}

// ── Discord ────────────────────────────────────────────────────────────────

export const DISCORD = {
  url: 'https://discord.com/channels/@me',
  ready: css('nav[aria-label*="Servers" i]', '[data-list-id="guildsnav"]'),
  compose: css(
    'div[role="textbox"][data-slate-editor="true"]',
    'div[role="textbox"][contenteditable="true"]',
  ),
  switcher: css('input[aria-label="Quick switcher"]', 'div[role="dialog"] input'),
  messages: 'li[id^="chat-messages-"]',
};

export const DISCORD_LOGIN_HELP =
  "Discord isn't signed in. Ask the owner to sign in once in the Friday browser window on their computer, then try again.";

export async function discordReady(browser: BrowserPort): Promise<boolean> {
  const page = await browser.snapshot();
  if (!page.url.startsWith('https://discord.com/channels')) await browser.open(DISCORD.url);
  if (await browser.waitFor(DISCORD.ready, 25_000)) return true;
  return false;
}

/**
 * Servers and direct messages with mentions waiting, from the server list: Discord labels each
 * icon "2 mentions, Name". Plain unread channels without a mention are left out on purpose.
 */
export async function discordInbox(browser: BrowserPort, limit: number): Promise<string[]> {
  const labels = await browser.texts(
    { selector: 'nav [data-list-item-id^="guildsnav___"]' },
    200,
    'aria-label',
  );
  return labels.filter((l) => /\b\d+ mentions?\b/i.test(l)).slice(0, limit);
}

/** Opens a channel or DM: a discord.com/channels/… link, or a name for the quick switcher. */
export async function discordOpen(browser: BrowserPort, where: string): Promise<void> {
  if (/^https:\/\/(ptb\.|canary\.)?discord\.com\/channels\//.test(where.trim())) {
    await browser.open(where.trim());
  } else {
    await browser.press('Control+k');
    if (!(await browser.waitFor(DISCORD.switcher, 8000)))
      throw new Error("Couldn't open Discord's quick switcher");
    await browser.type(DISCORD.switcher, where, { clear: true });
    await new Promise((r) => setTimeout(r, 1200));
    await browser.press('Enter');
  }
  if (!(await browser.waitFor(DISCORD.compose, 15_000)))
    throw new Error(
      `Couldn't open "${where}" on Discord. Use the exact channel or friend name, or paste the channel link.`,
    );
}

export async function discordSend(
  browser: BrowserPort,
  text: string,
  files: readonly string[] = [],
): Promise<void> {
  // The chat's hidden file input; the files wait in the message box until it's sent.
  for (const file of files) {
    await browser.upload({ selector: 'input[type="file"].file-input, input[type="file"]' }, file);
    await uploaded(browser, file, 'Discord message');
  }
  // Shift+Enter would be needed for new lines; keep it one paragraph.
  if (text) await browser.type(DISCORD.compose, text.replace(/\s*\n+\s*/g, ' '), { clear: true });
  else await browser.click(DISCORD.compose);
  await browser.press('Enter');
}

export function discordMessages(browser: BrowserPort, limit: number): Promise<string[]> {
  return browser.texts({ selector: DISCORD.messages }, limit);
}
