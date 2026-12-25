import { Logger } from '@nestjs/common';
import { createApp } from './bootstrap.js';
import { buildComposition, withWindowsPath } from './composition/index.js';
import { loadConfig } from './platform/config.js';

const config = loadConfig();
// Under a service PATH (systemd), WSL lacks Windows' folders, which computer use needs.
const path = withWindowsPath(process.env.PATH);
if (path !== undefined) process.env.PATH = path;
const composition = buildComposition(config);
const app = await createApp(config, composition);
app.enableShutdownHooks();
await app.listen(config.PORT);
const log = new Logger('Friday');
log.log(`Core listening on :${config.PORT} (${config.NODE_ENV})`);
const model = process.env.FRIDAY__LLM__ADAPTER || composition.defaults?.llm?.[0]?.adapterId;
if (model === 'demo')
  log.warn(
    'Friday is on the offline demo model: install the Antigravity CLI (`agy`), Codex CLI (`codex`), or Claude Code CLI (`claude`), set FRIDAY__LLM__ADAPTER, or set ANTHROPIC_API_KEY.',
  );
else log.log(`Model: ${model ?? 'from FRIDAY__LLM__*'}`);
