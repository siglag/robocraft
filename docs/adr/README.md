# Architecture Decision Records

Each record is short: context, decision, consequences. A record is never edited after it's accepted. To change a decision, write a new record that supersedes the old one.

| # | Decision | Status |
|---|---|---|
| 0001 | Ports & adapters with factory + registry for every external service | Accepted |
| 0002 | Turborepo + pnpm monorepo, TypeScript/ESM everywhere | Accepted |
| 0003 | In-app VoIP calls via LiveKit; no PSTN; Android only | Accepted |
| 0004 | Prisma 8 (RC) contained behind repositories | Superseded by 0010 |
| 0005 | Website + app as channels; WhatsApp deferred | Accepted |
| 0006 | Postgres-only infrastructure (pg-boss, outbox, pgvector) | Accepted |
| 0007 | APK distribution with flag-gated self-updates | Accepted |
| 0008 | Game-style onboarding interview; it proposes policy, never activates it | Proposed |
| 0009 | Voice can reject, but T2/T3 approvals need on-screen confirmation | Proposed |
| 0010 | Use Prisma 7.10 until Prisma 8 is stable (ADR-0004's fallback) | Accepted |
| 0011 | Swappable AI CLI harnesses (Antigravity, Codex, Claude) behind `LlmPort` and `SubagentPort` | Accepted |

---

## 0001 — Ports & adapters with factory + registry

**Context.** Friday must swap or add vendors (LLM, STT, TTS, push, telephony, integrations) per deployment and per tenant. The project will be open source, so others will write adapters.

**Decision.**
- Every external capability is a port in `@friday/adapter-kit`.
- Vendors are adapters created by factories that plugins register.
- A resolver picks the adapter per `(port, tenant)` from layered, schema-validated config, and wraps it in standard decorators.

**Consequences.**
- The core never imports a vendor SDK.
- Each new port needs a contract-test suite and a fake.
- There's a little more boilerplate per vendor, in exchange for no core changes.

## 0002 — Turborepo + pnpm, TypeScript ESM

**Context.** The system has four apps (core, voice-worker, web, mobile) plus shared contracts and plugins, all in TypeScript.

**Decision.**
- pnpm 12 workspaces with Turborepo 2.11.
- ESM-only to match NestJS 12.
- TypeScript 7 if NestJS decorators and Prisma 8 compile with it on day 1; otherwise the last 6.x.

**Consequences.**
- One lockfile, typed contracts shared across apps, and affected-only CI.
- Expo needs Metro configured for the monorepo, using the standard Expo monorepo setup.

## 0003 — In-app VoIP calls, no PSTN, Android only

**Context.** Calls to Jordanian mobiles over the phone network cost about $0.27–0.34/min plus number fees. The app is distributed as an APK.

**Decision.**
- All calls are LiveKit WebRTC calls inside the app.
- "Friday calls me" = FCM high-priority push → self-managed `ConnectionService`.
- Phone-network calling stays possible as a disabled `RingPort` adapter.

**Consequences.**
- About $0.03–0.05/min plus LLM cost instead of about $0.35+.
- Needs a data connection.
- Needs an Android onboarding checklist (battery optimisation, full-screen intent).
- No iOS for now.

## 0004 — Prisma 8 release candidate behind repositories

**Context.** The team wants Prisma 8. As of 2026-11-25, npm's `prisma@latest` is `8.0.0-rc.35`; the latest stable 7.x is `7.10.1`. Prisma 8 changes query syntax (builder style).

**Decision.**
- Use Prisma 8 RC, with exact versions pinned.
- Only `infrastructure/` repositories inside each `core` module touch Prisma. Domain and application code depend on repository interfaces.

**Consequences.**
- A blocking RC bug means falling back to 7.10.x, which rewrites the repositories but nothing else.
- Upgrade to 8.0.0 GA as soon as it ships.

## 0005 — Website and app first; WhatsApp deferred

**Context.**
- WhatsApp service messages are charged per message since 2026-10-01.
- Proactive messages need paid templates.
- Since 2026-01-15, Meta restricts general-purpose AI assistants on the WhatsApp Business Platform.

**Decision.**
- Own channels (app and web) are primary.
- WhatsApp may come later as a narrow notification/calling plugin, after a review of Meta's policy.

**Consequences.** Zero per-message cost and no platform-policy risk to the core product.

## 0006 — Postgres-only infrastructure

**Decision.**
- PostgreSQL 18 holds relational data, pgvector memory, the pg-boss queues/schedules and the transactional outbox.
- Redis, NATS or Temporal are added later only as alternative adapters.

**Consequences.**
- One database to run, back up and test with Testcontainers.
- Throughput is enough for hackathon and early production.

## 0007 — APK distribution with flag-gated self-updates

**Decision.**
- `AppUpdatePort` with `none` (default), `github-releases` and `self-hosted` adapters, controlled by feature flags.
- The GitHub token stays on the server.
- Updates are verified by sha256 and the signing certificate.

**Consequences.**
- Updates can be switched on later without a new app build.
- The keystore must be protected and backed up.

## 0008 — Game-style onboarding that proposes, never activates

**Context.**
- Friday needs a lot of information about the owner and the business before it can act usefully.
- Long settings forms get abandoned, and many owners will hang up or skip on the first call.
- Policy changes must never be assumed (Principle 6). Voice alone can't prove who is speaking.

**Decision.**
- Onboarding is an interview game ("Friday's First Day"): short chapters, mixed question formats, a trust meter, and a humor dial the owner sets. It runs on the first call or in the app.
- Questions are typed data in `packages/contracts`. The LLM phrases them; answers are stored through `profile.*` tools as structured slots.
- Skipped questions come back later through capped, backed-off nudges, or just in time when a task needs the answer.
- Answers that affect money, autonomy or contact rules create `Proposed` policy rules. Only a confirmation in the app makes them `Active`.

**Consequences.**
- Friday can start working after one short chapter, and the profile keeps improving over time.
- Jokes have to be written and reviewed per question, humor level and language (English and Arabic).
- `POLICY_RULE` gains a `state` column, and there's one more module (`onboarding`) in `core`.

See [architecture/onboarding.md](../architecture/onboarding.md).

## 0009 — Voice approvals need on-screen confirmation for money and legal actions

**Context.**
- "Friday calls me" lets the owner decide by voice, which is the core of the product.
- A voice on a call doesn't prove who is speaking. Anyone holding an unlocked, or ringing, phone can say "yes".
- `T2_FINANCIAL` and `T3_LEGAL_IRREVERSIBLE` actions cost money or can't be undone.

**Decision.**
- A spoken "no" always rejects. A spoken "yes" approves `T0`/`T1` actions directly.
- For `T2`/`T3`, a spoken "yes" moves the approval to `Confirming`. The call screen then shows the action with a Confirm button protected by the device's own unlock (`BiometricPrompt` with device-credential fallback). Friday stays on the call while the owner taps it.
- The same rule covers policy answers given during onboarding (ADR-0008).

**Consequences.**
- The demo still works end to end on one call: say yes, tap, done.
- One more approval state (`Confirming`) and one more call-screen component.
- A tenant can't turn this off for now. Revisit if voice biometrics become reliable.

## 0010 — Prisma 7.10 until Prisma 8 is stable

Supersedes 0004's choice of version. The repository boundary from 0004 stays.

**Context.**
- Checked 2026-11-25: Prisma 8 (`prisma@8.0.0-rc.35`) isn't a new major of the same ORM. It's a new one (`@prisma/orm-postgres`, still `8.0.0-rc.25`), with a new "data contract" language and a toolchain built around Prisma's hosted platform.
- There is no `@prisma/client` 8, and the only documentation shipped offline covers the hosting platform, not queries or migrations.
- 0004 planned for this: "A blocking RC bug means falling back to 7.10.x, which rewrites the repositories but nothing else."

**Decision.**
- Use Prisma 7.10.1 with `@prisma/adapter-pg`, exact versions pinned.
- Keep Prisma inside each module's `infrastructure/` repositories, as 0004 required.

**Consequences.**
- The MVP builds on a stable, documented ORM.
- Moving to Prisma 8 after GA rewrites the repositories and the schema file, and nothing else.

## 0011 — Swappable AI CLI harnesses behind `LlmPort` and `SubagentPort`

**Context.**
- Relying on a single vendor CLI (Claude Code) ties Friday to one login and quota pool.
- Teams want to run Friday on Google Antigravity CLI (`agy`), OpenAI Codex CLI (`codex`), or Claude Code CLI (`claude`) by switching an environment variable, without touching core modules.
- All three CLIs speak their own NDJSON stream format, but Friday needs identical single-step tool execution so `ToolPipeline` and the policy gate control every tool call.

**Decision.**
- Extract the shared CLI text tool protocol (`<tool_call>`), prompt serialization, process runner, and streaming step driver into `@friday/adapter-kit` (`llm-cli.ts`).
- Ship one plugin package per CLI harness (`@friday/plugin-llm-antigravity`, `@friday/plugin-llm-codex`, `@friday/plugin-llm-claude-code`), each disabling the CLI's own tools and passing `describeLlmContract`.
- Register matching `SubagentPort` adapters (`antigravity`, `codex`, `claude-code`) in `@friday/plugin-terminal` so `web.research` and helper tasks follow the chosen harness.
- Select the harness from `FRIDAY__LLM__ADAPTER` (`antigravity | codex | claude-code | anthropic | demo`), with auto-detection preferring Antigravity CLI, then Codex CLI, then Claude Code CLI, then Anthropic API, then demo.

**Consequences.**
- Switching AI providers is a single env var change with no core code edits (preserving ADR-0001).
- Adding a future CLI harness means implementing a small line parser and flag builder over `streamCliStep`.
