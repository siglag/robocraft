import {
  BookOpenTextIcon,
  CalendarCheckIcon,
  ChatTeardropTextIcon,
  ClockCounterClockwiseIcon,
  CreditCardIcon,
  EnvelopeSimpleIcon,
  MicrophoneIcon,
  PaletteIcon,
  PlugsConnectedIcon,
  RepeatIcon,
  ShieldCheckIcon,
  UserIcon,
} from '@phosphor-icons/react';
import { createFileRoute, Link, Outlet, useRouterState } from '@tanstack/react-router';
import { PageHeader } from '@/components/page';
import { SlidingIndicator } from '@/components/SlidingIndicator';
import { cn } from '@/lib/utils';

export const Route = createFileRoute('/_app/settings')({ component: SettingsLayout });

type Page = {
  to:
    | '/settings/profile'
    | '/settings/appearance'
    | '/settings/talk'
    | '/settings/voice'
    | '/settings/checks'
    | '/settings/routines'
    | '/settings/permissions'
    | '/settings/vault'
    | '/settings/mailboxes'
    | '/settings/skills'
    | '/settings/connections'
    | '/settings/activity';
  label: string;
  icon: React.ComponentType<{ className?: string }>;
};

/** Settings, grouped by whose they are: yours, Friday's way of working, what it may touch, the record. */
export const SETTINGS: { group: string; pages: Page[] }[] = [
  {
    group: 'You',
    pages: [
      { to: '/settings/profile', label: 'Profile', icon: UserIcon },
      { to: '/settings/appearance', label: 'Appearance', icon: PaletteIcon },
    ],
  },
  {
    group: 'How Friday works',
    pages: [
      { to: '/settings/talk', label: 'How it talks', icon: ChatTeardropTextIcon },
      { to: '/settings/voice', label: 'Voice on calls', icon: MicrophoneIcon },
      { to: '/settings/checks', label: 'Checks', icon: CalendarCheckIcon },
      { to: '/settings/routines', label: 'Routines', icon: RepeatIcon },
      { to: '/settings/skills', label: 'Skills', icon: BookOpenTextIcon },
    ],
  },
  {
    group: 'Trust',
    pages: [
      { to: '/settings/permissions', label: 'What it may do', icon: ShieldCheckIcon },
      { to: '/settings/vault', label: 'Cards and logins', icon: CreditCardIcon },
      { to: '/settings/mailboxes', label: 'Mailboxes', icon: EnvelopeSimpleIcon },
      { to: '/settings/connections', label: 'Connections', icon: PlugsConnectedIcon },
    ],
  },
  {
    group: 'Records',
    pages: [{ to: '/settings/activity', label: 'Activity', icon: ClockCounterClockwiseIcon }],
  },
];

function SettingsLayout() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const active = SETTINGS.flatMap((g) => g.pages).find((p) => path.startsWith(p.to))?.to;

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6 lg:gap-8">
      <PageHeader
        title="Settings"
        description="How Friday works for you: what it checks, when, and what it may do alone."
      />

      {/* Phones and tablets: one scrolling row of pills. */}
      <nav
        aria-label="Settings"
        className="scroll-quiet relative -mx-4 flex gap-1 overflow-x-auto px-4 pb-1 lg:hidden"
      >
        <SlidingIndicator active={active} className="rounded-full bg-white shadow-raised" />
        {SETTINGS.flatMap((g) => g.pages).map((p) => (
          <Link
            key={p.to}
            to={p.to}
            aria-current={p.to === active ? 'page' : undefined}
            className={cn(
              'relative flex h-9 shrink-0 items-center gap-2 rounded-full px-4 text-[13px] whitespace-nowrap transition-colors duration-200',
              p.to === active ? 'text-ink' : 'text-ink-2 hover:text-ink',
            )}
          >
            <p.icon className="size-4" />
            {p.label}
          </Link>
        ))}
      </nav>

      <div className="grid items-start gap-8 lg:grid-cols-[220px_minmax(0,1fr)]">
        {/* Desktop: a rail grouped by kind, sticky under the top bar. */}
        <nav aria-label="Settings" className="sticky top-32 hidden flex-col gap-5 lg:flex">
          <SlidingIndicator active={active} className="rounded-2xl bg-white shadow-raised" />
          {SETTINGS.map((g) => (
            <div key={g.group} className="flex flex-col gap-0.5">
              <p className="px-3 pb-1.5 text-[11px] font-medium tracking-[0.06em] text-ink-3 uppercase">
                {g.group}
              </p>
              {g.pages.map((p) => (
                <Link
                  key={p.to}
                  to={p.to}
                  aria-current={p.to === active ? 'page' : undefined}
                  className={cn(
                    'relative flex h-10 items-center gap-2.5 rounded-2xl px-3 text-sm transition-colors duration-200',
                    p.to === active ? 'text-ink' : 'text-ink-2 hover:bg-well hover:text-ink',
                  )}
                >
                  <p.icon className="size-[18px]" />
                  {p.label}
                </Link>
              ))}
            </div>
          ))}
        </nav>

        <div className="flex min-w-0 flex-col gap-4">
          <Outlet />
        </div>
      </div>
    </div>
  );
}
