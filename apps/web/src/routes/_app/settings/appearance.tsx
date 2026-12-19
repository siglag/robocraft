import { CheckIcon } from '@phosphor-icons/react';
import { createFileRoute } from '@tanstack/react-router';
import { Row, Section } from '@/components/page';
import { Switch } from '@/components/ui/switch';
import { setAppearance, type ThemeChoice, useAppearance } from '@/lib/appearance';
import { cn } from '@/lib/utils';

export const Route = createFileRoute('/_app/settings/appearance')({ component: Appearance });

const THEMES: { value: ThemeChoice; label: string; note: string }[] = [
  { value: 'light', label: 'Light', note: 'Bright, for daytime' },
  { value: 'dark', label: 'Dark', note: 'Easy on the eyes at night' },
  { value: 'system', label: 'System', note: 'Follows this device' },
];

function Appearance() {
  const { theme, backdrop } = useAppearance();
  return (
    <>
      <Section title="Theme" description="How the site looks in this browser." bare>
        <div role="radiogroup" aria-label="Theme" className="grid gap-3 pt-1 sm:grid-cols-3">
          {THEMES.map((t) => {
            const on = theme === t.value;
            return (
              // biome-ignore lint/a11y/useSemanticElements: a card-sized radio with a preview inside
              <button
                key={t.value}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setAppearance({ theme: t.value })}
                className={cn(
                  'group flex flex-col gap-3 rounded-[22px] p-2 pb-3 text-start transition-[box-shadow,background-color,transform] duration-150 active:scale-[0.98]',
                  on ? 'bg-white shadow-raised' : 'hover:bg-well',
                )}
              >
                <ThemePreview kind={t.value} />
                <span className="flex items-center justify-between gap-2 px-1.5">
                  <span className="flex flex-col">
                    <span className="text-sm font-medium">{t.label}</span>
                    <span className="text-xs text-ink-2">{t.note}</span>
                  </span>
                  <span
                    className={cn(
                      'flex size-5 items-center justify-center rounded-full border transition-colors duration-150',
                      on ? 'border-ink bg-ink text-white' : 'border-ink/25',
                    )}
                  >
                    {on && <CheckIcon weight="bold" className="size-3" />}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </Section>

      <Section title="Background">
        <Row
          title="Soft light backdrop"
          description="Gentle colour pooling in from the corners. Off gives a plain, flat ground."
          control={
            <Switch
              checked={backdrop}
              onCheckedChange={(on) => setAppearance({ backdrop: on })}
              aria-label="Soft light backdrop"
            />
          }
        />
      </Section>
    </>
  );
}

/** A tiny drawing of the dashboard in that theme: ground, top bar, two panels. */
function ThemePreview({ kind }: { kind: ThemeChoice }) {
  const half = (dark: boolean) => (
    <div
      className="flex h-full flex-col gap-1.5 p-2.5"
      style={{
        background: dark ? 'var(--aura-dark), #0b0d12' : 'var(--aura-light), #eef1f6',
      }}
    >
      <div className="flex items-center gap-1">
        <span
          className="size-2.5 rounded-full"
          style={{ background: dark ? '#eceef2' : '#15171c' }}
        />
        <span
          className="mx-auto h-2.5 w-12 rounded-full"
          style={{ background: dark ? 'rgb(35 38 46 / 90%)' : 'rgb(255 255 255 / 90%)' }}
        />
      </div>
      <div className="grid flex-1 grid-cols-[2fr_1fr] gap-1.5">
        {[0, 1].map((i) => (
          <span
            key={i}
            className="rounded-lg"
            style={{ background: dark ? 'rgb(22 24 31 / 80%)' : 'rgb(250 251 253 / 80%)' }}
          />
        ))}
      </div>
    </div>
  );
  return (
    <div className="h-24 overflow-hidden rounded-2xl shadow-[inset_0_0_0_1px_var(--hairline)]">
      {kind === 'system' ? (
        <div className="grid h-full grid-cols-2">
          {half(false)}
          {half(true)}
        </div>
      ) : (
        half(kind === 'dark')
      )}
    </div>
  );
}
