import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Friday's mark: an F whose middle arm is a dot, Friday live and talking. Same as the app icon. */
export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 1024 1024" aria-hidden className={cn('shrink-0', className)}>
      <rect width="1024" height="1024" rx="232" className="fill-brand" />
      <path
        d="M629.6 352.4 L415.4 352.4 L415.4 671.6"
        fill="none"
        stroke="currentColor"
        strokeWidth="100.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="text-brand-foreground"
      />
      <circle cx="587.6" cy="520.4" r="56.7" className="fill-brand-foreground" />
    </svg>
  );
}

export function Logo({ size = 'md', className }: { size?: 'md' | 'lg'; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-2.5 font-medium tracking-[-0.01em]',
        size === 'lg' ? 'text-2xl' : 'text-lg',
        className,
      )}
    >
      <Mark className={size === 'lg' ? 'size-10' : 'size-8'} />
      Friday
    </span>
  );
}

/** A page title row: title, optional description and actions. */
export function PageHeader({
  title,
  description,
  children,
}: {
  title: string;
  description?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="text-[26px] leading-tight font-normal tracking-[-0.02em]">{title}</h1>
        {description && <p className="max-w-prose text-[13px] text-ink-2">{description}</p>}
      </div>
      {children && <div className="flex items-center gap-2">{children}</div>}
    </header>
  );
}

/**
 * A titled panel of rows separated by hairlines. Panels sit 16px apart on the ground; the title
 * row sits inside, like the dashboard's panels.
 */
export function Section({
  title,
  description,
  actions,
  children,
  className,
  bare,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  /** No rules between children: for content that isn't rows (a grid, a form, free text). */
  bare?: boolean;
}) {
  return (
    <section className={cn('panel flex min-w-0 flex-col px-6 pt-5 pb-3', className)}>
      {(title || description || actions) && (
        <header className="flex flex-wrap items-start justify-between gap-3 pb-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            {title && <h2 className="text-[17px] font-medium tracking-[-0.01em]">{title}</h2>}
            {description && <p className="max-w-prose text-xs text-ink-2">{description}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </header>
      )}
      <div
        className={cn(!bare && '*:border-b *:border-hairline *:last:border-b-0', bare && 'pb-3')}
      >
        {children}
      </div>
    </section>
  );
}

/** One row: what it is on the left (title, description), its control on the right. */
export function Row({
  title,
  description,
  control,
  leading,
  children,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  control?: ReactNode;
  leading?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('@container/row flex flex-col gap-3 py-3.5', className)}>
      <div className="flex flex-col gap-3 @min-[32rem]/row:flex-row @min-[32rem]/row:items-center @min-[32rem]/row:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          {leading}
          <div className="flex min-w-0 flex-col gap-0.5">
            <div className="text-sm font-medium">{title}</div>
            {description && <div className="text-xs text-ink-2">{description}</div>}
          </div>
        </div>
        {control && <div className="flex shrink-0 flex-wrap items-center gap-2">{control}</div>}
      </div>
      {children}
    </div>
  );
}

/** A row's quiet note when a section has nothing in it yet. */
export function RowNote({ children }: { children: ReactNode }) {
  return <p className="py-3.5 text-[13px] text-ink-2">{children}</p>;
}

/** An empty place: what it's for and the next step. No frame around it. */
export function EmptyState({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
      <span className="flex size-14 items-center justify-center rounded-full bg-white text-ink-2 shadow-raised [&_svg]:size-6">
        {icon}
      </span>
      <div className="flex max-w-sm flex-col gap-1">
        <p className="text-[15px] font-medium">{title}</p>
        {children && <div className="text-[13px] text-ink-2">{children}</div>}
      </div>
    </div>
  );
}
