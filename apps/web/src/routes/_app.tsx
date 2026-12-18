import type { MeDto } from '@friday/contracts';
import {
  SignOutIcon as LogOut,
  ChatCircleIcon as MessageSquare,
  PackageIcon as Package,
  PencilLineIcon as PenLine,
  PhoneIcon as Phone,
  SlidersHorizontalIcon as Settings2,
  SparkleIcon as Sparkles,
  UsersIcon as Users,
} from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createFileRoute,
  Link,
  Outlet,
  redirect,
  useNavigate,
  useRouterState,
} from '@tanstack/react-router';
import { Logo } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from '@/components/ui/sidebar';
import { CallOverlay } from '../components/CallOverlay';
import { api } from '../lib/api';
import { CallProvider, useCall } from '../lib/call';
import { RealtimeProvider, useRealtime, useServerEvents } from '../lib/realtime';
import { getToken, renewSession, setToken } from '../lib/session';

export const Route = createFileRoute('/_app')({
  beforeLoad: () => {
    if (!getToken()) throw redirect({ to: '/signin' });
    void renewSession(api.refreshSession);
  },
  component: AppLayout,
});

export const useMe = () => useQuery({ queryKey: ['me'], queryFn: api.me, staleTime: 60_000 });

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
  { to: '/chat', label: 'Chat', icon: MessageSquare },
  { to: '/approvals', label: 'Approvals', icon: PenLine },
  { to: '/market', label: 'Market', icon: Users },
  { to: '/stock', label: 'Stock', icon: Package },
  { to: '/first-day', label: 'First day', icon: Sparkles },
  { to: '/settings', label: 'Settings', icon: Settings2 },
] as const;

function Frame({ me }: { me: MeDto }) {
  const queryClient = useQueryClient();
  const { connected } = useRealtime();
  const call = useCall();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const approvals = useQuery({
    queryKey: ['approvals', 'open'],
    queryFn: () => api.approvals('open'),
  });

  useServerEvents((e) => {
    if (e.type.startsWith('approval.'))
      void queryClient.invalidateQueries({ queryKey: ['approvals'] });
    if (e.type === 'onboarding.updated') queryClient.setQueryData(['onboarding'], e.progress);
    if (e.type === 'inventory.updated')
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
    if (e.type === 'market.updated') void queryClient.invalidateQueries({ queryKey: ['market'] });
  });

  const open = approvals.data?.length ?? 0;
  const canCall = call.phase === 'idle' || call.phase === 'ended';
  const current = NAV.find((n) => path.startsWith(n.to));

  return (
    <SidebarProvider>
      <Sidebar collapsible="icon">
        <SidebarHeader className="px-3 pt-4 pb-2">
          <div className="flex items-center gap-2 overflow-hidden">
            <Logo className="shrink-0" />
          </div>
          <p className="truncate px-0.5 text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">
            {me.tenant.name}
          </p>
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu aria-label="Main">
                {NAV.map((n) => (
                  <SidebarMenuItem key={n.to}>
                    <SidebarMenuButton asChild isActive={current?.to === n.to} tooltip={n.label}>
                      <Link to={n.to}>
                        <n.icon aria-hidden />
                        <span>{n.label}</span>
                      </Link>
                    </SidebarMenuButton>
                    {n.to === '/approvals' && open > 0 && (
                      <SidebarMenuBadge className="bg-warning text-warning-foreground">
                        {open}
                      </SidebarMenuBadge>
                    )}
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter className="gap-3 p-3">
          <div className="flex items-center gap-2.5 overflow-hidden rounded-lg border bg-card px-2.5 py-2 group-data-[collapsible=icon]:hidden">
            <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-md bg-secondary text-xs font-semibold uppercase">
              {me.member.displayName.slice(0, 2)}
            </span>
            <div className="min-w-0 flex-1 leading-tight">
              <div className="truncate text-sm font-medium">{me.member.displayName}</div>
              <div className="truncate text-xs text-muted-foreground capitalize">
                {me.member.role}
              </div>
            </div>
            <SignOut compact />
          </div>
        </SidebarFooter>
      </Sidebar>

      <SidebarInset className="min-w-0">
        <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background px-4">
          <SidebarTrigger className="-ms-1" />
          <Separator orientation="vertical" className="mx-1 h-4 data-vertical:self-center" />
          <span className="text-sm font-medium">{current?.label ?? 'Friday'}</span>
          <div className="ms-auto flex items-center gap-3">
            <Status connected={connected} />
            <Button size="sm" onClick={() => void call.startCall()} disabled={!canCall}>
              <Phone aria-hidden />
              Call Friday
            </Button>
          </div>
        </header>
        <div className="flex-1 px-4 py-6 md:px-8 md:py-8">
          <Outlet />
        </div>
      </SidebarInset>
      <CallOverlay />
    </SidebarProvider>
  );
}

function Status({ connected }: { connected: boolean }) {
  return (
    <span className="hidden items-center gap-1.5 text-xs text-muted-foreground sm:flex">
      <span
        className={`size-1.5 rounded-full ${connected ? 'bg-success' : 'animate-pulse bg-warning'}`}
      />
      {connected ? 'Online' : 'Reconnecting…'}
    </span>
  );
}

function SignOut({ compact }: { compact?: boolean }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const out = () => {
    setToken(null);
    queryClient.clear();
    void navigate({ to: '/signin' });
  };
  if (compact)
    return (
      <Button variant="ghost" size="icon-sm" aria-label="Sign out" onClick={out}>
        <LogOut aria-hidden />
      </Button>
    );
  return (
    <Button variant="outline" onClick={out}>
      <LogOut aria-hidden />
      Sign out
    </Button>
  );
}
