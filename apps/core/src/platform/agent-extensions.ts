import { type AnyToolDefinition } from '@friday/adapter-kit';
import { Injectable } from '@nestjs/common';

/** What a tool or context contributor knows about the task it serves. */
export interface TaskInfo {
  readonly taskId: string;
  readonly tenantId: string;
  readonly memberId: string | null;
  readonly origin: 'chat' | 'voice' | 'schedule' | 'trigger' | 'deferred';
  readonly profile: 'voice' | 'chat' | 'background';
  readonly callSessionId: string | null;
}

interface CoreTool {
  readonly tool: AnyToolDefinition;
  readonly available: (task: TaskInfo) => boolean;
}

/**
 * Tools that core modules contribute (onboarding's profile.record, calls' approvals.decide).
 * Modules register here at startup, so agent-runtime doesn't depend on them.
 */
@Injectable()
export class ToolCatalog {
  readonly #tools = new Map<string, CoreTool>();

  register(tool: AnyToolDefinition, available: (task: TaskInfo) => boolean = () => true): void {
    if (this.#tools.has(tool.id)) throw new Error(`Core tool ${tool.id} is already registered`);
    this.#tools.set(tool.id, { tool, available });
  }

  for(task: TaskInfo): AnyToolDefinition[] {
    return [...this.#tools.values()].filter((t) => t.available(task)).map((t) => t.tool);
  }
}

export interface ContextSection {
  readonly title: string;
  readonly lines: readonly string[];
}

type Contributor = (task: TaskInfo) => Promise<ContextSection | null>;

/** Sections modules add to Friday's system prompt (business profile, onboarding brief, pending approvals). */
@Injectable()
export class ContextContributors {
  readonly #list: { order: number; fn: Contributor }[] = [];

  /** Lower `order` comes first. Keep stable sections first so the prompt prefix stays cacheable. */
  register(order: number, fn: Contributor): void {
    this.#list.push({ order, fn });
    this.#list.sort((a, b) => a.order - b.order);
  }

  async collect(task: TaskInfo): Promise<ContextSection[]> {
    const sections = await Promise.all(this.#list.map((c) => c.fn(task)));
    return sections.filter((s): s is ContextSection => s !== null && s.lines.length > 0);
  }
}

type AddressSource = (tenantId: string) => Promise<readonly string[]>;

/**
 * The owner's own addresses (WhatsApp number, email, Discord). A message to one of them is Friday
 * telling the owner something, not speaking in their name, so it doesn't need messaging approval.
 */
@Injectable()
export class OwnAddresses {
  readonly #sources: AddressSource[] = [];

  register(source: AddressSource): void {
    this.#sources.push(source);
  }

  /** True when every recipient in `to` (comma or semicolon separated) is one of the owner's. */
  async covers(tenantId: string, to: string): Promise<boolean> {
    const own = (await Promise.all(this.#sources.map((s) => s(tenantId)))).flat().map(addressKey);
    const wanted = to
      .split(/[,;]/)
      .map((t) => addressKey(t))
      .filter(Boolean);
    return wanted.length > 0 && wanted.every((w) => own.includes(w));
  }
}

/** Emails and names compare case-blind; phone numbers by their last 9 digits. */
export function addressKey(raw: string): string {
  const s = raw.trim().toLowerCase();
  if (/^[+\d\s()-]{8,}$/.test(s)) return `tel:${s.replace(/\D/g, '').slice(-9)}`;
  return s.replace(/^@/, '');
}

type SlotListener = (value: unknown) => Promise<void>;

/** Modules that act when the owner answers something in onboarding (e.g. turn on inbox watching). */
@Injectable()
export class SlotListeners {
  readonly #map = new Map<string, SlotListener[]>();

  on(slot: string, fn: SlotListener): void {
    this.#map.set(slot, [...(this.#map.get(slot) ?? []), fn]);
  }

  async changed(slot: string, value: unknown): Promise<void> {
    for (const fn of this.#map.get(slot) ?? []) await fn(value);
  }
}

/** A tool call that just succeeded. */
export interface ToolDone {
  readonly tenantId: string;
  readonly memberId: string | null;
  readonly toolId: string;
  readonly risk: string;
  readonly input: unknown;
  readonly output: unknown;
  /** The one-line description the owner sees ("WhatsApp to Sara: …"). */
  readonly summary: string;
}

type ToolListener = (done: ToolDone) => Promise<void>;

/**
 * Modules that keep track of what Friday did (a client's history when it messaged them). Listeners
 * run after the result is saved; a failing listener never fails the tool.
 */
@Injectable()
export class ToolEvents {
  readonly #list: ToolListener[] = [];

  on(fn: ToolListener): void {
    this.#list.push(fn);
  }

  async done(event: ToolDone): Promise<void> {
    await Promise.all(this.#list.map((fn) => fn(event).catch(() => {})));
  }
}
