import {
  BrowserIcon,
  ChatsCircleIcon,
  CubeIcon,
  DiscordLogoIcon,
  EnvelopeSimpleIcon,
  type Icon,
  LightningIcon,
  StorefrontIcon,
  TerminalWindowIcon,
  VaultIcon,
  WhatsappLogoIcon,
} from 'phosphor-react-native';

/** What a tool family is called on screen, and its icon (the website's lib/format.ts). */
const FAMILIES: Record<string, { label: string; icon: Icon }> = {
  whatsapp: { label: 'WhatsApp', icon: WhatsappLogoIcon },
  gmail: { label: 'Email', icon: EnvelopeSimpleIcon },
  email: { label: 'Email', icon: EnvelopeSimpleIcon },
  mail: { label: 'Email', icon: EnvelopeSimpleIcon },
  discord: { label: 'Discord', icon: DiscordLogoIcon },
  browser: { label: 'Websites', icon: BrowserIcon },
  web: { label: 'Web search', icon: BrowserIcon },
  market: { label: 'Clients', icon: StorefrontIcon },
  inventory: { label: 'Stock', icon: CubeIcon },
  stock: { label: 'Stock', icon: CubeIcon },
  terminal: { label: 'Computer', icon: TerminalWindowIcon },
  desktop: { label: 'Computer', icon: TerminalWindowIcon },
  claude: { label: 'Claude Code', icon: TerminalWindowIcon },
  vault: { label: 'Vault', icon: VaultIcon },
  chat: { label: 'Chat', icon: ChatsCircleIcon },
};

export function family(toolIdOrFamily: string): { label: string; icon: Icon } {
  const key = toolIdOrFamily.split('.')[0]?.toLowerCase() ?? toolIdOrFamily;
  const known = FAMILIES[key];
  if (known) return known;
  return { label: key.charAt(0).toUpperCase() + key.slice(1), icon: LightningIcon };
}

/** "now", "4m", "3h", "2d". */
export function ago(iso: string, now = Date.now()): string {
  const s = Math.max(0, (now - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86_400)}d`;
}

/** 0.784 → "78%"; null → "—". */
export const pct = (v: number | null): string => (v === null ? '—' : `${Math.round(v * 100)}%`);
