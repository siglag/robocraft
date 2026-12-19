import type { MeDto } from '@friday/contracts';
import {
  BellSimpleIcon as Bell,
  GearSixIcon as Gear,
  SignOutIcon as LogOut,
  PhoneIcon as Phone,
} from '@phosphor-icons/react';
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createFileRoute,
  Link,
  Outlet,
  redirect,
  useNavigate,
  useRouterState,
} from '@tanstack/react-router';
import { cn } from 'cn';
import { Logo } from '@/components/page';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { CallOverlay } from '../components/CallOverlay';
import { SlidingIndicator } from '../components/SlidingIndicator';
import { api } from '../lib/api';
import { CallProvider, useCall } from '../lib/call';
import { RealtimeProvider, useRealtime, useServerEvents } from '../lib/realtime';
import { getToken, renewSession, setToken } from '../lib/session';

export const meQuery = queryOptions({ queryKey: ['me'], queryFn: api.me, staleTime: 60_000 });
export const openApprovalsQuery = queryOptions({
  queryKey: ['approvals', 'open'],
  queryFn: () => api.approvals('open'),
});

export const Route = createFileRoute('/_app')({
  beforeLoad: () => {
    if (!getToken()) throw redirect({ to: '/signin' });
    void renewSession(api.refreshSession);
  },
  // Who's signed in is needed by every page: start it with the route, not after the first paint.
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(meQuery);
    void context.queryClient.prefetchQuery(openApprovalsQuery);
  },
  component: AppLayout,
});

export const useMe = () => useQuery(meQuery);

function AppLayout() {
  const token = getToken() ?? '';
  const me = useMe();
  if (me.isError) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center gap-4 p-8 text-center">
        <Logo size="lg" />
        <p className="text-sm text-destructive">Can't reach Friday: {me.error.message}</p>
        <SignOut />
      </main>
    );
  }
  if (!me.data)
    return (
      <main className="flex min-h-dvh items-center justify-center">
        <span className="animate-pulse">
          <Logo size="lg" />
        </span>
      </main>
    );
  return (
    <RealtimeProvider token={token}>
      <CallProvider lang={me.data.member.locale === 'ar' ? 'ar' : 'en'}>
        <Frame me={me.data} />
      </CallProvider>
    </RealtimeProvider>
  );
}

const NAV = [
  { to: '/overview', label: 'Overview' },
  { to: '/chat', label: 'Chat' },
  { to: '/approvals', label: 'Approvals' },
  { to: '/market', label: 'Market' },
  { to: '/stock', label: 'Stock' },
] as const;

function Frame({ me }: { me: MeDto }) {
  const queryClient = useQueryClient();
  const call = useCall();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const approvals = useQuery(openApprovalsQuery);

  useServerEvents((e) => {
    if (e.type.startsWith('approval.')) {
      void queryClient.invalidateQueries({ queryKey: ['approvals'] });
      void queryClient.invalidateQueries({ queryKey: ['overview'] });
    }
    if (e.type === 'onboarding.updated') queryClient.setQueryData(['onboarding'], e.progress);
    if (e.type === 'inventory.updated')
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
    if (e.type === 'market.updated') {
      void queryClient.invalidateQueries({ queryKey: ['market'] });
      void queryClient.invalidateQueries({ queryKey: ['overview'] });
    }
    if (e.type === 'message.done') void queryClient.invalidateQueries({ queryKey: ['overview'] });
  });

  const open = approvals.data?.length ?? 0;
  const activeNav = NAV.find((n) => path.startsWith(n.to))?.to;
  const canCall = call.phase === 'idle' || call.phase === 'ended';
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-30 grid shrink-0 before:pointer-events-none before:absolute before:inset-0 before:-z-10 before:bg-ground/45 before:backdrop-blur-xl before:[mask-image:linear-gradient(to_bottom,black_65%,transparent)] grid-cols-[1fr_auto] items-center gap-x-4 gap-y-3 px-4 pt-4 pb-3 sm:px-6 lg:grid-cols-[1fr_auto_1fr] lg:px-10 lg:pt-7 lg:pb-5">
        <Link
          to="/overview"
          className="w-fit rounded-full lg:col-start-1 lg:row-start-1"
          aria-label="Friday, overview"
        >
          <Logo />
        </Link>
        <nav
          aria-label="Main"
          className="scroll-quiet col-span-2 row-start-2 -mx-1 flex overflow-x-auto px-1 lg:col-span-1 lg:col-start-2 lg:row-start-1"
        >
          <ul className="relative flex shrink-0 items-center gap-0.5 rounded-full bg-raised/70 p-1.5 shadow-raised backdrop-blur-xl">
            <SlidingIndicator active={activeNav} className="rounded-full bg-white shadow-raised" />
            {NAV.map((n) => {
              const active = n.to === activeNav;
              return (
                <li key={n.to} className="relative">
                  <Link
                    to={n.to}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'relative flex h-10 items-center gap-2 rounded-full px-5 text-sm transition-colors duration-200',
                      active ? 'text-ink' : 'text-ink-2 hover:text-ink',
                    )}
                  >
                    <span>{n.label}</span>
                    {n.to === '/approvals' && open > 0 && (
                      <span className="num inline-flex h-[18px] min-w-[22px] items-center justify-center rounded-full bg-ink px-1.5 text-[10.5px] font-semibold text-white">
                        {open}
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="flex items-center justify-end gap-2.5 lg:col-start-3 lg:row-start-1">
          <Presence />
          <RoundAction
            label={canCall ? 'Call Friday' : 'On a call'}
            onClick={() => void call.startCall()}
            disabled={!canCall}
          >
            <Phone />
          </RoundAction>
          <RoundAction label={open ? `${open} waiting on you` : 'Nothing waiting'} to="/approvals">
            <Bell />
            {open > 0 && (
              <span className="absolute top-2.5 right-3 size-2 rounded-full bg-down ring-2 ring-white" />
            )}
          </RoundAction>
          <RoundAction label="Settings" to="/settings">
            <Gear />
          </RoundAction>
          <Account me={me} />
        </div>
      </header>
      <main className="min-w-0 flex-1 px-4 pb-8 sm:px-6 lg:px-10">
        <Outlet />
      </main>
      <CallOverlay />
    </div>
  );
}

/** A white circular button in the top bar: a link or an action, always with a tooltip. */
function RoundAction({
  label,
  to,
  onClick,
  disabled,
  children,
}: {
  label: string;
  to?: '/approvals' | '/settings';
  onClick?: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  const className =
    'relative size-11 bg-white text-ink shadow-raised hover:bg-raised [&_svg]:size-[18px] sm:size-12';
  const button = to ? (
    <Button
      variant="ghost"
      size="icon"
      className={className}
      nativeButton={false}
      render={<Link to={to} aria-label={label} />}
    >
      {children}
    </Button>
  ) : (
    <Button
      variant="ghost"
      size="icon"
      className={className}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </Button>
  );
  return (
    <Tooltip>
      <TooltipTrigger render={button} />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * A quiet dot: green when Friday is connected, pulsing while it reconnects. Both words sit in one
 * grid cell, so the label is always as wide as the longer one and the buttons beside it never move.
 */
function Presence() {
  const { connected } = useRealtime();
  return (
    <span
      role="status"
      className="me-1 hidden items-center gap-1.5 text-xs text-ink-2 xl:flex"
      title={connected ? 'Friday is online' : 'Reconnecting'}
    >
      <span className={cn('size-2 rounded-full', connected ? 'bg-teal' : 'animate-pulse bg-sky')} />
      <span className="inline-grid *:col-start-1 *:row-start-1">
        <span className={cn(!connected && 'invisible')}>Online</span>
        <span className={cn(connected && 'invisible')}>Reconnecting…</span>
      </span>
    </span>
  );
}

function Account({ me }: { me: MeDto }) {
  const out = useSignOut();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`${me.member.displayName}, account`}
        className="rounded-full shadow-raised transition-transform duration-150 active:scale-[0.97]"
      >
        <MemberAvatar member={me.member} className="size-11 sm:size-12" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        {/* Who is signed in: plain text, not a group label (Base UI wants those inside a group). */}
        <div className="flex items-center gap-3 px-2.5 py-2">
          <MemberAvatar member={me.member} className="size-9 text-xs" />
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="truncate text-sm font-medium text-ink">{me.member.displayName}</span>
            <span className="truncate text-xs font-normal text-ink-2">
              {me.tenant.name} · <span className="capitalize">{me.member.role}</span>
            </span>
          </div>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem render={<Link to="/settings/profile" />}>Profile</DropdownMenuItem>
        <DropdownMenuItem render={<Link to="/settings/appearance" />}>Appearance</DropdownMenuItem>
        <DropdownMenuItem render={<Link to="/first-day" />}>First day setup</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={out}>
          <LogOut />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The person's picture, or their initials on ink when they have none. */
export function MemberAvatar({
  member,
  className,
}: {
  member: Pick<MeDto['member'], 'displayName' | 'avatar'>;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-ink text-sm font-medium text-white uppercase',
        className,
      )}
    >
      {member.avatar ? (
        <img src={member.avatar} alt="" className="size-full object-cover" />
      ) : (
        initials(member.displayName)
      )}
    </span>
  );
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return (
    (parts[0]?.[0] ?? '') +
      (parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : (parts[0]?.[1] ?? '')) || '?'
  );
}

function useSignOut() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  return () => {
    setToken(null);
    queryClient.clear();
    void navigate({ to: '/signin' });
  };
}

function SignOut() {
  const out = useSignOut();
  return (
    <Button variant="outline" onClick={out}>
      <LogOut aria-hidden />
      Sign out
    </Button>
  );
}
