import { definePort } from '../port.js';

/** Something on the page Friday can act on, named the way a person would see it. */
export interface PageElement {
  /** Stable for this snapshot: pass it back to click or type. */
  readonly ref: string;
  /** link | button | textbox | checkbox | option | … */
  readonly role: string;
  readonly label: string;
}

export interface PageSnapshot {
  readonly url: string;
  readonly title: string;
  /** The page's visible text, trimmed. */
  readonly text: string;
  readonly elements: readonly PageElement[];
}

/** What to act on: a ref from the last snapshot, visible text, or a CSS selector (for plugins). */
export interface PageTarget {
  readonly ref?: string;
  readonly text?: string;
  readonly selector?: string;
}

/**
 * A real browser Friday drives on the owner's behalf, in a profile of its own, so logins
 * (WhatsApp Web, webmail, supplier portals) persist between tasks. One working tab.
 */
export interface BrowserPort {
  open(url: string): Promise<PageSnapshot>;
  snapshot(): Promise<PageSnapshot>;
  click(target: PageTarget): Promise<PageSnapshot>;
  type(
    target: PageTarget,
    text: string,
    options?: { readonly clear?: boolean; readonly submit?: boolean },
  ): Promise<PageSnapshot>;
  press(key: string): Promise<PageSnapshot>;
  /** Attaches a local file to a file input. */
  upload(target: PageTarget, filePath: string): Promise<void>;
  /** True if the target appeared within the timeout. */
  waitFor(target: PageTarget, timeoutMs?: number): Promise<boolean>;
  /** Whether the target exists right now (no waiting). */
  exists(target: PageTarget): Promise<boolean>;
  /**
   * The visible text of every match (the last `limit` of them). With `attribute` (e.g. aria-label),
   * that attribute instead, or the element's full text, screen-reader-only parts included.
   */
  texts(target: PageTarget, limit?: number, attribute?: string): Promise<string[]>;
  /** A PNG of what the page shows now (the visible part, or the whole page). Optional. */
  screenshot?(fullPage?: boolean): Promise<Uint8Array>;
  /**
   * Scrolls the scrollable area holding the target (a chat's message list, a feed): to its top
   * or bottom, or a screenful up or down, so a page that loads more as you scroll loads it. False
   * if nothing there scrolls, or it was already at that end. Optional.
   */
  scroll?(target: PageTarget, to: 'top' | 'bottom' | 'up' | 'down'): Promise<boolean>;
  /**
   * Named parts of each match (the last `limit` of them), for lists where one row holds several
   * facts (a message's text, sender and time). A field's selector finds the part inside the match
   * (the match itself without one); its attribute, or else its text, is the value; null when the
   * part isn't there. Optional.
   */
  extract?(
    target: PageTarget,
    limit: number,
    fields: Readonly<Record<string, { readonly selector?: string; readonly attribute?: string }>>,
  ): Promise<Record<string, string | null>[]>;
}
export const BrowserPort = definePort<BrowserPort>('browser');
