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
        'inline-flex items-center gap-2 font-semibold tracking-tight',
        size === 'lg' ? 'text-2xl' : 'text-base',
        className,
      )}
    >
      <Mark className={size === 'lg' ? 'size-9' : 'size-7'} />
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
    <header className="mb-10 flex flex-wrap items-end justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="max-w-prose text-sm text-muted-foreground">{description}</p>}
      </div>
      {children && <div className="flex items-center gap-2">{children}</div>}
    </header>
  );
}

/**
 * A titled group of rows separated by hairlines: no box. Sections sit 40px apart, so space,
 * not borders, says where one group ends.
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
  /** No rule under the title: for content that isn't rows (a grid, a form, free text). */
  bare?: boolean;
}) {
  return (
    <section className={cn('flex min-w-0 flex-col', className)}>
      {(title || description || actions) && (
        <header className="flex flex-wrap items-end justify-between gap-3 pb-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            {title && <h2 className="text-sm font-semibold">{title}</h2>}
            {description && (
              <p className="max-w-prose text-[13px] text-muted-foreground">{description}</p>
            )}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </header>
      )}
      <div
        className={cn(
          !bare && 'border-t border-border *:border-b *:border-border/60 *:last:border-b-0',
        )}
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
            {description && <div className="text-[13px] text-muted-foreground">{description}</div>}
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
  return <p className="py-3.5 text-sm text-muted-foreground">{children}</p>;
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
      <span className="text-muted-foreground/70 [&_svg]:size-8">{icon}</span>
      <div className="flex max-w-sm flex-col gap-1">
        <p className="text-sm font-semibold">{title}</p>
        {children && <div className="text-sm text-muted-foreground">{children}</div>}
      </div>
    </div>
  );
}
