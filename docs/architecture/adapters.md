# The Adapter & Plugin System

Goal: adding ElevenLabs, Twilio, WhatsApp, a different LLM, or any business integration means **writing one package and enabling it in config**. You never edit the core.

## 1. Vocabulary

| Term | Meaning | Example |
|---|---|---|
| **Port** | A capability the system needs, as a TypeScript interface plus a token. Defined in `packages/adapter-kit`. | `LlmPort`, `TtsPort`, `PushPort` |
| **Adapter** | One implementation of a port for one vendor | `AnthropicLlmAdapter`, `CartesiaTtsAdapter` |
| **Adapter factory** | Creates adapter instances from a validated config | `anthropicLlmFactory` |
| **Plugin** | A package that registers one or more factories and/or agent tools | `@friday/plugin-anthropic` |
| **Registry** | Holds every registered factory, keyed by `port + adapterId` | `AdapterRegistry` |
| **Resolver** | Picks the factory for a `(port, tenant)` pair, builds the adapter, wraps it with decorators, and caches it | `AdapterResolver` |

## 2. How the pieces fit

```mermaid
classDiagram
  direction LR
  class Port~T~ {
    <<interface>>
    +token: PortToken~T~
  }
  class AdapterFactory~T~ {
    <<interface>>
    +port: PortToken~T~
    +id: string
    +configSchema: StandardSchema~C~
    +create(config: C, ctx: AdapterContext) T
    +healthCheck?(instance: T) Health
  }
  class Plugin {
    +id: string
    +version: string
    +factories: AdapterFactory[]
    +tools: ToolDefinition[]
    +onEvents: EventSubscription[]
  }
  class AdapterRegistry {
    +register(factory)
    +get(port, adapterId) AdapterFactory
    +list(port) AdapterFactory[]
  }
  class AdapterResolver {
    +resolve~T~(port, scope: TenantScope) T
    -cache: Map
    -decorate(instance) T
  }
  class ConfigSource {
    <<interface>>
    +bindingFor(port, scope) Binding
  }
  Plugin "1" o-- "*" AdapterFactory
  AdapterRegistry "1" o-- "*" AdapterFactory
  AdapterResolver --> AdapterRegistry
  AdapterResolver --> ConfigSource
  AdapterFactory ..> Port : creates
```

- **Abstract Factory:** every port has a family of factories. The core asks for a port, never for a vendor.
- **Registry:** plugins register factories at boot. The core never `import`s a plugin.
- **Strategy:** the resolver picks the factory at runtime, per tenant, from config.
- **Decorator:** the resolver wraps every instance with `withTimeout`, `withRetry`, `withCircuitBreaker`, `withMetrics` and `withAudit`, so cross-cutting behaviour is written once.
- **Composite:** `FallbackAdapter<T>` implements the same port over an ordered list. For example, TTS tries Cartesia first and falls back to Inworld.

## 3. Ports catalogue

| Port | Lives in | Hackathon adapter | Later / alternatives |
|---|---|---|---|
| `LlmPort` | core | `antigravity` (`agy` CLI on the machine's Antigravity login, built-in tools denied via `--settings`); `codex` (`codex exec --json` CLI on the Codex login, read-only ephemeral sandbox); `claude-code` (`claude -p` CLI on the Claude Code login, `--tools ""`); `anthropic` (AI SDK); `demo` (offline, rule-based, refuses production). All CLI harnesses share the `@friday/adapter-kit` text tool protocol so the policy gate still sees every call. | `openai`, `google`, `bedrock`, `openrouter`, local |
| `SttPort` | voice-worker | `deepgram` (direct or via LiveKit Inference) | `assemblyai`, `elevenlabs` |
| `TtsPort` | voice-worker | `cartesia` or `inworld` | `elevenlabs`, `fish-audio` |
| `RealtimeMediaPort` | core + worker | `livekit-cloud` | `livekit-selfhost`, `pipecat` |
| `RingPort` (start a call to a member) | core | `push` (high-priority FCM data push → in-app call notification) | `twilio-pstn`, `whatsapp-calling` (disabled) |
| `PushPort` | core | `fcm` | `unifiedpush`, `webpush`, `apns` |
| `AuthPort` | core | `dev` (development tokens); `clerk` | `better-auth`, `keycloak` |
| `QueuePort` / `SchedulerPort` | core | `pg-boss` | `bullmq`, `temporal`, `inngest` |
| `EventBusPort` | core | `outbox-pgboss` | `nats`, `redis-streams` |
| `MemoryPort` (vector + facts) | core | `pgvector` | `qdrant`, `turbopuffer` |
| `BlobStoragePort` | core | `local-fs` / `s3-compatible` | `r2`, `gcs` |
| `SecretsPort` | core | `env-envelope` (AES-GCM, key from env) | `vault`, `aws-kms` |
| `FeatureFlagPort` | core | `db-flags` | `unleash`, `growthbook` |
| `AppUpdatePort` | core | `none` (default) | `github-releases`, `self-hosted` |
| `ToolProviderPort` (business integrations) | core | `builtin`, `mcp-client` | any MCP server, custom plugins |

Speech-to-text and text-to-speech run in the **voice-worker**, so the worker has its own small resolver built on the same `adapter-kit`. One pattern serves both processes.

## 4. Plugin manifest

A plugin is a plain, framework-free description. The core turns it into a NestJS dynamic module.

```ts
// plugins/tts-cartesia/src/index.ts — illustrative shape only
export default definePlugin({
  id: 'tts-cartesia',
  version: '0.1.0',
  factories: [
    defineAdapter({
      port: TtsPort,
      id: 'cartesia',
      configSchema: z.object({ apiKey: secret(), voiceId: z.string(), model: z.string().default('sonic-3') }),
      create: (cfg, ctx) => new CartesiaTts(cfg, ctx.logger),
      healthCheck: (tts) => tts.ping(),
    }),
  ],
});
```

Business-integration plugins also contribute **agent tools**:

```ts
defineTool({
  id: 'supplier.placeOrder',
  risk: 'T2_FINANCIAL',            // feeds the policy gate
  input: z.object({ sku: z.string(), qty: z.number().int().positive() }),
  output: OrderSchema,
  run: (input, ctx) => ctx.port(SupplierPort).placeOrder(input),
});
```

`secret()` marks fields that are stored encrypted through `SecretsPort` and redacted in logs and audit records.

## 5. Configuration and binding resolution

```mermaid
flowchart LR
  d[Plugin defaults] --> m{merge}
  e[Environment / system config<br/>FRIDAY__TTS__ADAPTER=cartesia] --> m
  t[Tenant overrides<br/>adapter_bindings table] --> m
  m --> v[Validate with factory.configSchema]
  v -->|ok| f[factory.create] --> dec[Decorators] --> c[(Resolver cache<br/>key = port+tenant+configHash)]
  v -->|invalid| x[Fail fast at boot / reject save in settings UI]
```

- `adapter_bindings(tenant_id NULL|uuid, port, adapter_id, config_json, secret_refs, enabled, priority)`. `tenant_id = NULL` is the system default, and `priority` orders fallback chains.
- Changing a binding emits `AdapterBindingChanged`, which clears that tenant's cache entry. There's no restart and no deploy.
- Each adapter's `healthCheck` feeds `/health` and the settings UI, which can show a status like "Cartesia: ✅ 120 ms".

## 6. Contract tests: what makes adapters swappable

Each port ships a **shared test suite** in `packages/test-kit`:

```ts
// every TTS adapter package runs this against itself
describeTtsContract('cartesia', () => createAdapter(testConfig));
```

An adapter is mergeable only when it passes the contract suite. `test-kit` also exports an **in-memory fake** for every port, and the core's unit and e2e tests run against those fakes. As a result, the whole system can be tested with zero vendor accounts.

## 7. Dependency rules (enforced in CI by dependency-cruiser)

```mermaid
flowchart BT
  contracts[packages/contracts]
  kit[packages/adapter-kit]
  plugins[plugins/*]
  core[apps/core]
  worker[apps/voice-worker]
  web[apps/web]
  mobile[apps/mobile]
  kit --> contracts
  plugins --> kit
  core --> kit
  worker --> kit
  web --> contracts
  mobile --> contracts
  core -. "composition root only" .-> plugins
  worker -. "composition root only" .-> plugins
```

- `plugins/*` may import only `adapter-kit`, `contracts` and their own vendor SDK.
- `apps/core/src/modules/**` may **not** import `plugins/*`. Only `apps/core/src/composition/` may.
- `apps/web` and `apps/mobile` may import only `contracts`, plus a generated API client.
