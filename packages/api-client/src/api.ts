import type {
  ApprovalDto,
  Attachment,
  CallJoinDto,
  ConnectionDto,
  ConnectionInput,
  InventoryDto,
  MailboxDto,
  MailboxesDto,
  MailboxInput,
  MailboxPatch,
  MarketDiscoverInput,
  MarketEntryDto,
  MarketEntryInput,
  MarketEntryPatch,
  MarketEventDto,
  MarketEventInput,
  MarketKind,
  MeDto,
  MemoryDto,
  MemoryInput,
  MessageDto,
  OnboardingProgressDto,
  OverviewDto,
  PurchaseOrderDto,
  RegisterDeviceBody,
  ServerToClient,
  SessionDto,
  SignInBody,
  SignUpBody,
  SkillDto,
  SkillInput,
  SkillPatch,
  StockItemDto,
  StockItemInput,
  StockItemPatch,
  TalkStyleDto,
  TalkStyleInput,
  UpdateProfileBody,
  VaultEntryDto,
  VaultEntryInput,
  VoiceSettings,
  VoiceSettingsInput,
} from '@friday/contracts';

/** Work Friday does on a schedule the owner asked for. */
export interface RoutineDto {
  readonly id: string;
  readonly title: string;
  readonly instruction: string;
  readonly when: string;
  readonly lastRunAt: string | null;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface PolicyRuleDto {
  readonly id: string;
  readonly riskTier: string;
  readonly mode: string;
  readonly spendLimit: number | null;
  readonly currency: string | null;
  readonly state: 'Proposed' | 'Active' | 'Retired';
  readonly source: string;
  readonly sentence?: string;
}

export interface AuditEntryDto {
  readonly action: string;
  readonly at: string;
  readonly actor: string;
  readonly data: unknown;
}

export interface ApiOptions {
  readonly baseUrl: string;
  /** Read on every request, so sign-in and sign-out apply at once. */
  readonly getToken: () => string | null;
  readonly fetch?: typeof fetch;
}

/** The core's REST API, typed with the shared contracts. Works in browsers, React Native and Node. */
export function createApi(options: ApiOptions) {
  const http = options.fetch ?? fetch;

  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await http(`${options.baseUrl}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${options.getToken() ?? ''}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    if (!res.ok) {
      let message = text;
      try {
        message = (JSON.parse(text) as { message?: string }).message ?? text;
      } catch {
        // Not JSON: keep the raw text.
      }
      throw new ApiError(res.status, message || `HTTP ${res.status}`);
    }
    return (text ? JSON.parse(text) : undefined) as T;
  }

  /**
   * Uploads one file for chat (a Blob, a File, or React Native's { uri } through fetch) and
   * returns it as an attachment to send with a message.
   */
  async function upload(body: Blob, name: string, type: string): Promise<Attachment> {
    const res = await http(`${options.baseUrl}/files`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${options.getToken() ?? ''}`,
        'content-type': 'application/octet-stream',
        'x-file-name': encodeURIComponent(name),
        'x-file-type': type || 'application/octet-stream',
      },
      body,
    });
    const text = await res.text();
    if (!res.ok) {
      let message = text;
      try {
        message = (JSON.parse(text) as { message?: string }).message ?? text;
      } catch {
        // Not JSON: keep the raw text.
      }
      throw new ApiError(res.status, message || `HTTP ${res.status}`);
    }
    return JSON.parse(text) as Attachment;
  }

  return {
    upload,
    /** A file's full address, from the path an attachment carries. */
    fileUrl: (a: Pick<Attachment, 'url'>) => `${options.baseUrl}${a.url}`,
    signUp: (body: SignUpBody) => call<SessionDto>('POST', '/auth/sign-up', body),
    signIn: (body: SignInBody) => call<SessionDto>('POST', '/auth/sign-in', body),
    /** Swaps a valid session for a fresh one, so people who keep using Friday stay signed in. */
    refreshSession: () => call<SessionDto>('POST', '/auth/refresh'),
    memories: () => call<MemoryDto[]>('GET', '/memories'),
    addMemory: (body: MemoryInput) => call<MemoryDto>('POST', '/memories', body),
    editMemory: (id: string, body: MemoryInput) =>
      call<MemoryDto>('PATCH', `/memories/${id}`, body),
    forgetMemory: (id: string) => call<void>('DELETE', `/memories/${id}`),
    voiceSettings: () => call<VoiceSettings>('GET', '/settings/voice'),
    /** How Friday talks to the signed-in person. */
    talkStyle: () => call<TalkStyleDto>('GET', '/settings/style'),
    setTalkStyle: (body: TalkStyleInput) => call<TalkStyleDto>('PUT', '/settings/style', body),
    relearnTalkStyle: () => call<TalkStyleDto>('POST', '/settings/style/learn'),
    forgetTalkStyle: () => call<TalkStyleDto>('DELETE', '/settings/style/learned'),
    setVoiceSettings: (body: VoiceSettingsInput) =>
      call<VoiceSettings>('PUT', '/settings/voice', body),
    me: () => call<MeDto>('GET', '/me'),
    updateProfile: (body: UpdateProfileBody) => call<MeDto>('PATCH', '/me', body),
    overview: () => call<OverviewDto>('GET', '/overview'),
    registerDevice: (body: RegisterDeviceBody) => call<void>('POST', '/me/devices', body),
    messages: (threadId: string) => call<MessageDto[]>('GET', `/threads/${threadId}/messages`),
    /** Friday's turn in progress on the thread, or null. */
    turn: (threadId: string) =>
      call<{ turn: Extract<ServerToClient, { type: 'turn.snapshot' }> | null }>(
        'GET',
        `/threads/${threadId}/turn`,
      ),
    approvals: (state: 'open' | 'all' = 'open') =>
      call<ApprovalDto[]>('GET', `/approvals?state=${state}`),
    approval: (id: string) => call<ApprovalDto>('GET', `/approvals/${id}`),
    decide: (id: string, decision: 'approve' | 'reject', channel: 'app' | 'web' = 'web') =>
      call<ApprovalDto>('POST', `/approvals/${id}/decision`, { decision, channel }),
    confirm: (id: string, decision: 'approve' | 'reject' = 'approve') =>
      call<ApprovalDto>('POST', `/approvals/${id}/confirm`, { decision }),
    onboarding: () => call<OnboardingProgressDto>('GET', '/onboarding'),
    answer: (questionId: string, value: unknown, channel: 'card' | 'chat' | 'voice' = 'card') =>
      call<OnboardingProgressDto>('POST', '/onboarding/answers', { questionId, value, channel }),
    skip: (questionId: string, mode: 'later' | 'never' = 'later') =>
      call<OnboardingProgressDto>('POST', '/onboarding/skip', { questionId, mode }),
    rules: () => call<PolicyRuleDto[]>('GET', '/policy/rules'),
    confirmRule: (id: string) => call<void>('POST', `/policy/rules/${id}/confirm`),
    rejectRule: (id: string) => call<void>('POST', `/policy/rules/${id}/reject`),
    review: () => call<{ queued: boolean }>('POST', '/autonomy/review', {}),
    dailyReview: (enabled: boolean, hour: number) =>
      call<void>('POST', '/autonomy/daily-review', { enabled, hour }),
    routines: () => call<RoutineDto[]>('GET', '/autonomy/routines'),
    inboxWatch: () => call<{ everyMinutes: number | null }>('GET', '/autonomy/inbox-watch'),
    setInboxWatch: (everyMinutes: number) =>
      call<{ everyMinutes: number | null }>('POST', '/autonomy/inbox-watch', { everyMinutes }),
    checkInbox: () => call<{ new: number }>('POST', '/autonomy/inbox-watch/check'),
    removeRoutine: (id: string) => call<void>('DELETE', `/autonomy/routines/${id}`),
    /** What happened with a client, lead or competitor, newest first. */
    marketEvents: (id: string) => call<MarketEventDto[]>('GET', `/market/${id}/events`),
    addMarketEvent: (id: string, body: MarketEventInput) =>
      call<MarketEventDto>('POST', `/market/${id}/events`, body),
    market: (kind?: MarketKind, q?: string) => {
      const params = new URLSearchParams();
      if (kind) params.set('kind', kind);
      if (q?.trim()) params.set('q', q.trim());
      const qs = params.toString();
      return call<MarketEntryDto[]>('GET', `/market${qs ? `?${qs}` : ''}`);
    },
    addToMarket: (entry: MarketEntryInput) => call<MarketEntryDto>('POST', '/market', entry),
    patchMarket: (id: string, patch: MarketEntryPatch) =>
      call<MarketEntryDto>('PATCH', `/market/${id}`, patch),
    removeFromMarket: (id: string) => call<void>('DELETE', `/market/${id}`),
    research: (id: string) => call<MarketEntryDto>('POST', `/market/${id}/research`),
    discover: (input: MarketDiscoverInput) =>
      call<{ started: boolean }>('POST', '/market/discover', input),
    mailboxes: () => call<MailboxesDto>('GET', '/mailboxes'),
    addMailbox: (input: MailboxInput) => call<MailboxDto>('POST', '/mailboxes', input),
    patchMailbox: (id: string, patch: MailboxPatch) =>
      call<MailboxDto>('PATCH', `/mailboxes/${id}`, patch),
    removeMailbox: (id: string) => call<void>('DELETE', `/mailboxes/${id}`),
    connectMailbox: (id: string) => call<{ url: string }>('POST', `/mailboxes/${id}/connect`),
    vault: () => call<VaultEntryDto[]>('GET', '/vault'),
    addToVault: (entry: VaultEntryInput) => call<VaultEntryDto>('POST', '/vault', entry),
    removeFromVault: (id: string) => call<void>('DELETE', `/vault/${id}`),
    skills: () => call<SkillDto[]>('GET', '/skills'),
    addSkill: (input: SkillInput) => call<SkillDto>('POST', '/skills', input),
    patchSkill: (id: string, patch: SkillPatch) => call<SkillDto>('PATCH', `/skills/${id}`, patch),
    removeSkill: (id: string) => call<void>('DELETE', `/skills/${id}`),
    connections: () => call<ConnectionDto[]>('GET', '/connections'),
    addConnection: (input: ConnectionInput) => call<ConnectionDto>('POST', '/connections', input),
    removeConnection: (id: string) => call<void>('DELETE', `/connections/${id}`),
    startCall: () => call<CallJoinDto>('POST', '/calls'),
    answerCall: (id: string) => call<CallJoinDto>('POST', `/calls/${id}/answer`),
    declineCall: (id: string) => call<void>('POST', `/calls/${id}/decline`),
    endCall: (id: string) => call<void>('POST', `/calls/${id}/end`),
    audit: () => call<AuditEntryDto[]>('GET', '/audit'),
    inventory: () => call<InventoryDto>('GET', '/inventory'),
    saveItems: (items: StockItemInput[]) =>
      call<StockItemDto[]>('POST', '/inventory/items', { items }),
    patchItem: (id: string, patch: StockItemPatch) =>
      call<void>('PATCH', `/inventory/items/${id}`, patch),
    removeItem: (id: string) => call<void>('DELETE', `/inventory/items/${id}`),
    orderItem: (sku: string, qty: number) =>
      call<PurchaseOrderDto>('POST', '/inventory/orders', { sku, qty }),
    receiveOrder: (id: string) => call<PurchaseOrderDto>('POST', `/inventory/orders/${id}/receive`),
    cancelOrder: (id: string) => call<void>('POST', `/inventory/orders/${id}/cancel`),
  };
}
export type FridayApi = ReturnType<typeof createApi>;

/** The socket URL for a path on the core, with the token as a query parameter. */
export const socketUrl = (baseUrl: string, path: string, token: string): string =>
  `${baseUrl.replace(/^http/, 'ws')}${path}?token=${encodeURIComponent(token)}`;
