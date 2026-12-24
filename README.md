# Friday (جمعة)

An AI business partner for small businesses. Friday watches the stock list, works out what is running low, prepares supplier orders, and sends them **only after the owner approves**. It uses live context, such as the weather in the business's city. If the owner doesn't answer, it sends a notification and then calls.

- **Technical description** (architecture, tools, model, approval point, cost): [docs/TECHNICAL.md](docs/TECHNICAL.md)
- **Data source statement**: [DATA.md](DATA.md) (synthetic data only)
- Deeper design docs: [docs/architecture/](docs/architecture/README.md), decisions: [docs/adr/](docs/adr/README.md)

Team Ice&Fire · Track: Small & Medium Enterprises · RoboCraft 2.0.0

## Requirements

- **Node.js 24** and **pnpm 12** (`npm i -g pnpm@12`)
- **Docker** (or Podman) for the database, or any PostgreSQL 18
- **An AI model harness** (pick explicitly with `FRIDAY__LLM__ADAPTER=antigravity | codex | claude-code | anthropic | demo`):
  - the **Antigravity CLI** (`agy` on your PATH, signed in with `agy login`): default when installed, no API key needed;
  - the **Codex CLI** (`codex` on your PATH, signed in with `codex login`): no API key needed;
  - the [Claude Code CLI](https://docs.claude.com/en/docs/claude-code) (`claude` on your PATH): no API key needed;
  - or an Anthropic API key: put `ANTHROPIC_API_KEY=...` in `.env`.
- Internet access (model provider, email, weather and exchange-rate services)

Linux, macOS and Windows (WSL) all work. Computer use (browser, WhatsApp Web, desktop apps) is an extra that only turns on under Windows/WSL.

## Run it (about 5 minutes)

```sh
git clone <this repository> friday && cd friday
docker compose up -d --wait                 # PostgreSQL on localhost:54329
cp .env.example .env                        # add ANTHROPIC_API_KEY here if you don't use the Claude Code CLI
pnpm install
pnpm build
pnpm --filter @friday/core db:deploy        # create the tables
pnpm dev                                    # core on :3000, web app on :5173
```

Open **http://localhost:5173**. `curl localhost:3000/health` shows which model adapter is in use (`antigravity`, `codex`, `claude-code`, `anthropic`, or `demo`).

## The demo case (try this first)

1. On the sign-in page, click **Bagel café** under "Or try a sample business". It opens a made-up café with a profile and a stock list in which two items are below their reorder point.
2. **Settings → Run it now** starts the daily review that normally runs on a schedule. Friday, on its own:
   - reads the stock list and finds what is low;
   - checks the **live weather forecast** for the café's city;
   - works out quantities to get back to target levels and gets quotes;
   - tries to place the orders.
3. **The human approval point.** Orders spend money, so they stop. Open **Approvals**: each card shows the action, the supplier, the amount and the risk tier. **Press and hold** "Hold to sign" to approve, or press **Reject**.
   - If you wait about a minute without answering, **Friday calls you** in the browser. You can answer and say or type "yes", but money still has to be signed on screen.
4. After you approve, Friday **emails the purchase order to the supplier**. Open **Stock**: the order is "On the way". Click **See the email sent to …** to check the real sent email.
5. **Chat** has Friday's report: what it checked, the weather, what it ordered, and the email links.

**Where the email goes.** With no SMTP server configured, mail goes through [Ethereal](https://ethereal.email), a real SMTP service that keeps messages instead of delivering them, so every sent order has a public preview page. To deliver real email, set the `FRIDAY__MAIL__*` lines in `.env` (Gmail with an app password works).

## Try your own inputs

Type into **Chat**, in English or Arabic. For example:

- "How is my stock looking? Anything I need to order?"
- "What's the weather this week, and should I order more of anything because of it?"
- "Order 5000 cups right now." (Friday questions an implausible amount instead of blindly ordering)
- "Email my accountant at accounts@numbers.example a summary of what's low." (sending in your name asks for approval first)
- "We just received the coffee beans, update the stock." (marks the delivery received)
- "We also keep oat milk, 6 cartons, reorder at 4, from Levant Dairy at 1.8 JOD." (adds an item)
- "شو الوضع بالمخزون؟"

Or start from scratch: sign in with any name and business. **First day** asks a few questions about the business, and Friday knows only what you tell it. It never assumes the kind of business.

## Offline fallback

Without internet, set `FRIDAY__LLM__ADAPTER=demo` and `FRIDAY__SUPPLIER__ADAPTER=demo` in `.env`. A scripted offline model and an in-memory supplier then run the same flow: policy gate, approvals, escalation and calls. This mode is only for rehearsal and automated tests. The real system is the Claude model with real email.

## Optional extras

- **Computer use (Windows/WSL).** Friday can drive Chrome (its own profile; Edge if Chrome is missing), WhatsApp Web (scan the QR code once), Gmail/Outlook webmail and Windows apps, and send WhatsApp voice notes. It turns on by default when `powershell.exe` is reachable, and `FRIDAY_COMPUTER_USE=off` turns it off.
- **Voice calls (LiveKit).** Put `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` and a `BRAIN_SERVICE_TOKEN` in `.env`. `pnpm dev` then also starts the voice worker, and "Call Friday" becomes a real two-way call: Deepgram listens and Cartesia speaks, both through LiveKit Inference.
- **Messages, routines and the vault.** In Settings, choose how often Friday checks WhatsApp, Gmail and Discord for new messages, see the routines you set up in chat ("every evening at 9, send me a summary on WhatsApp"), and save cards and logins Friday may use. Secrets are stored encrypted and never shown to the model; every payment waits for your hold-to-sign.
- **The Android app** (`apps/mobile`, Expo development build):

  ```sh
  cd apps/mobile
  FRIDAY_API_URL=http://<your-computer-ip>:3000 pnpm android
  ```

  It shows approvals with biometric confirmation and rings for calls. Push while the app is closed needs Firebase (`FRIDAY__PUSH__*`, see `.env.example`).

## Develop

```sh
pnpm check        # lint + dependency rules + typecheck + tests (core tests need Postgres:
                  #   TEST_DATABASE_URL=postgresql://friday:friday@localhost:54329/friday)
pnpm e2e          # browser tests of the demo story (Playwright)
```

## Layout

| Path                                         | What                                                                                                                |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `apps/core`                                  | NestJS core: agent runtime, policy gate, approvals and escalation, inventory, onboarding, calls, scheduled reviews  |
| `apps/web`                                   | Web app (shadcn/ui): chat, approvals, stock, first day, settings, calls                                             |
| `apps/mobile`                                | Android app (Expo)                                                                                                  |
| `apps/voice-worker`                          | LiveKit voice agent: Deepgram and Cartesia for speech, core as the brain                                            |
| `plugins/media-livekit`                      | Starts LiveKit call rooms and sends the voice agent in                                                              |
| `packages/contracts`                         | Zod schemas shared by every app                                                                                     |
| `packages/adapter-kit`                       | Ports, `definePlugin` / `defineAdapter` / `defineTool`, resolver, decorators                                        |
| `packages/test-kit`                          | In-memory fakes for every port, and contract tests                                                                  |
| `plugins/mail-smtp`                          | Email (SMTP or Ethereal) and purchase orders by email                                                               |
| `plugins/open-data`                          | Live weather (Open-Meteo) and exchange rates                                                                        |
| `plugins/llm-*`                              | Antigravity CLI (`agy`), Codex CLI (`codex`), Claude Code CLI (`claude`), Anthropic API, and the offline demo model |
| `plugins/browser`, `plugins/desktop-windows` | Computer use: Chrome, WhatsApp Web, webmail, Windows apps, voice notes                                              |
| `plugins/*` (others)                         | pg-boss queue, push (FCM), ringing, dev sign-in, demo supplier                                                      |
