import manrope from '@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2?url';
import { type QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRootRouteWithContext, HeadContent, Outlet, Scripts } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { appearanceScript } from '@/lib/appearance';
import stylesheet from '../styles.css?url';

// In development the stylesheet gets a new address each time the server starts, so no copy a
// browser or Cloudflare kept from an earlier run is ever used. Built files are content-hashed.
const css = import.meta.env.DEV ? `${stylesheet}?v=${Date.now()}` : stylesheet;

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
      { name: 'theme-color', content: '#0a0b0e' },
      { name: 'color-scheme', content: 'dark light' },
      { title: 'Friday' },
      {
        name: 'description',
        content: 'Friday, the AI business partner that calls you when it matters.',
      },
    ],
    links: [
      // Fetched with the stylesheet, not after it: the text's font arrives before first paint.
      { rel: 'preload', href: manrope, as: 'font', type: 'font/woff2', crossOrigin: 'anonymous' },
      { rel: 'stylesheet', href: css },
      { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' },
      { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
      { rel: 'manifest', href: '/manifest.webmanifest' },
    ],
  }),
  shellComponent: Shell,
  component: Root,
});

function Root() {
  const { queryClient } = Route.useRouteContext();
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delay={300}>
        <Outlet />
        <Toaster position="bottom-right" />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Sets the theme before first paint, so a dark page never flashes light. */}
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: a constant from our own code, no input */}
        <script dangerouslySetInnerHTML={{ __html: appearanceScript }} />
        <HeadContent />
      </head>
      <body className="min-h-dvh text-sm">
        {children}
        <Scripts />
      </body>
    </html>
  );
}
