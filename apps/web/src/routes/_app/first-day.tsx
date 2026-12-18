import {
  CHAPTERS,
  copyFor,
  type OnboardingProgressDto,
  type Question,
  questionById,
} from '@friday/contracts';
import {
  CaretRightIcon as CaretRight,
  CheckIcon as Check,
  PhoneIcon as Phone,
} from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { type FormEvent, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { cn } from '@/lib/utils';
import { PageHeader } from '../../components/page';
import { api } from '../../lib/api';
import { useCall } from '../../lib/call';
import { useMe } from '../_app';

export const Route = createFileRoute('/_app/first-day')({ component: FirstDay });

type Lang = 'en' | 'ar';

function FirstDay() {
  const me = useMe().data;
  const queryClient = useQueryClient();
  const call = useCall();
  const progress = useQuery({ queryKey: ['onboarding'], queryFn: api.onboarding });
  const [lang, setLang] = useState<Lang>(me?.member.locale === 'ar' ? 'ar' : 'en');
  const set = (p: OnboardingProgressDto) => queryClient.setQueryData(['onboarding'], p);

  const answer = useMutation({
    mutationFn: (v: { id: string; value: unknown }) => api.answer(v.id, v.value),
    onSuccess: (p, v) => {
      set(p);
      if (v.id === 'boss.language' && (v.value === 'ar' || v.value === 'en')) setLang(v.value);
    },
  });
  const skip = useMutation({ mutationFn: (id: string) => api.skip(id, 'later'), onSuccess: set });
  const rule = useMutation({
    mutationFn: (v: { id: string; ok: boolean }) =>
      v.ok ? api.confirmRule(v.id) : api.rejectRule(v.id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['onboarding'] }),
  });

  const p = progress.data;
  if (!p) return <p className="text-sm text-muted-foreground">Loading…</p>;
  const nextId = p.next[0];
  const question = nextId ? questionById(nextId) : undefined;
  const chapter = CHAPTERS.find((c) => c.id === question?.chapter);

  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-8">
      <PageHeader
        title="Friday's First Day"
        description="Teach Friday about you and the business. A few quick questions; stop whenever you like."
      />

      <TrustMeter percent={p.trustPercent} />

      <ol className="-mx-4 -mt-4 flex gap-5 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
        {p.chapters.map((c) => {
          const meta = CHAPTERS.find((x) => x.id === c.id);
          const current = c.id === chapter?.id;
          return (
            <li
              key={c.id}
              title={c.done ? meta?.badge[lang] : undefined}
              aria-current={current ? 'step' : undefined}
              className={cn(
                'flex shrink-0 items-center gap-1.5 text-xs',
                current ? 'font-medium text-foreground' : 'text-muted-foreground',
              )}
            >
              {c.done ? (
                <Check className="size-3.5 text-success" aria-hidden />
              ) : (
                <span className="text-xs tabular-nums">
                  {c.answered}/{c.total}
                </span>
              )}
              <span dir="auto">{meta?.title[lang]}</span>
            </li>
          );
        })}
      </ol>

      {question ? (
        <QuestionCard
          key={question.id}
          question={question}
          lang={lang}
          humor={p.humorLevel}
          currency={me?.tenant.currency ?? 'JOD'}
          chapterTitle={chapter?.title[lang] ?? ''}
          busy={answer.isPending || skip.isPending}
          error={answer.error?.message ?? null}
          onAnswer={(value) => answer.mutate({ id: question.id, value })}
          onSkip={() => skip.mutate(question.id)}
          onLang={setLang}
        />
      ) : (
        <div className="animate-rise border-t py-12 text-center">
          <Check className="mx-auto mb-3 size-8 text-success" aria-hidden />
          <p className="text-lg font-semibold">Friday's first day is done.</p>
          <p className="mt-1 text-sm text-muted-foreground">
            It will still ask the odd question when a task needs it.
          </p>
        </div>
      )}

      {p.proposedRules.length > 0 && (
        <div className="animate-rise" data-testid="proposed-rules">
          <h2 className="text-sm font-semibold">Confirm what Friday may do</h2>
          <p className="mt-0.5 mb-3 text-[13px] text-muted-foreground">
            Nothing changes until you confirm. Answers on a call never switch these on by
            themselves.
          </p>
          <ul className="border-t *:border-b *:border-border/60 *:last:border-b-0">
            {p.proposedRules.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-3 py-3.5 text-sm">
                <span className="min-w-0 flex-1 basis-56" dir="auto">
                  {r.sentence}
                </span>
                <Button
                  size="sm"
                  disabled={rule.isPending}
                  onClick={() => rule.mutate({ id: r.id, ok: true })}
                >
                  Confirm
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={rule.isPending}
                  onClick={() => rule.mutate({ id: r.id, ok: false })}
                >
                  Not this
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Button
        variant="ghost"
        className="mx-auto flex text-muted-foreground"
        onClick={() => void call.startCall()}
      >
        <Phone aria-hidden />
        Rather talk? Do the interview on a call
      </Button>
    </section>
  );
}

function TrustMeter({ percent }: { percent: number }) {
  const label =
    percent < 20
      ? 'Intern on day one'
      : percent < 50
        ? 'Getting the hang of it'
        : percent < 85
          ? 'Trusted colleague'
          : 'Basically family';
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between text-sm">
        <span className="font-medium">Trust</span>
        <span className="text-muted-foreground">
          {label}, <span className="tabular-nums">{Math.round(percent)}%</span>
        </span>
      </div>
      <Progress
        value={Math.max(2, percent)}
        aria-label="Trust meter"
        className="[&>[data-slot=progress-indicator]]:bg-brand"
      />
    </div>
  );
}

function QuestionCard(props: {
  question: Question;
  lang: Lang;
  humor: OnboardingProgressDto['humorLevel'];
  currency: string;
  chapterTitle: string;
  busy: boolean;
  error: string | null;
  onAnswer: (value: unknown) => void;
  onSkip: () => void;
  onLang: (l: Lang) => void;
}) {
  const { question: q, lang } = props;
  const slider = q.slider;
  const [text, setText] = useState('');
  const [num, setNum] = useState(
    slider ? Math.round((slider.min + slider.max) / 4 / slider.step) * slider.step : 0,
  );
  const [invalid, setInvalid] = useState<string | null>(null);

  const submit = (value: unknown) => {
    const parsed = q.value.safeParse(value);
    if (!parsed.success) {
      setInvalid(lang === 'ar' ? 'هاي الإجابة مش زابطة' : "That answer doesn't fit. Try again?");
      return;
    }
    props.onAnswer(parsed.data);
  };
  const onText = (e: FormEvent) => {
    e.preventDefault();
    submit(text);
  };
  const unit = slider?.unit === 'currency' ? props.currency : (slider?.unit ?? '');

  return (
    <article
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className="animate-rise border-t pt-8"
      data-testid="question"
      data-question={q.id}
    >
      <div className="mb-4 flex items-center justify-between">
        <span className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
          {props.chapterTitle}
        </span>
        <Button
          variant="outline"
          size="xs"
          onClick={() => props.onLang(lang === 'en' ? 'ar' : 'en')}
        >
          {lang === 'en' ? 'عربي' : 'English'}
        </Button>
      </div>
      <h2 className="text-xl leading-snug font-semibold tracking-tight text-balance">
        {copyFor(q, lang, props.humor)}
      </h2>

      <div className="mt-6">
        {q.options ? (
          <div className="border-t *:border-b *:border-border/60 *:last:border-b-0">
            {q.options.map((o) => (
              <button
                key={o.value}
                type="button"
                disabled={props.busy}
                onClick={() => submit(o.value)}
                className="group flex w-full items-center justify-between gap-3 py-3.5 text-start text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:opacity-50"
              >
                <span className="group-hover:underline">{o.label[lang]}</span>
                <CaretRight aria-hidden className="size-3.5 text-faint rtl:rotate-180" />
              </button>
            ))}
          </div>
        ) : slider ? (
          <div>
            <div className="mb-3 text-center text-4xl font-semibold tracking-tight tabular-nums">
              {num.toLocaleString()} <span className="text-base text-muted-foreground">{unit}</span>
            </div>
            <input
              type="range"
              aria-label={copyFor(q, lang, 'off')}
              min={slider.min}
              max={slider.max}
              step={slider.step}
              value={num}
              onChange={(e) => {
                setNum(Number(e.target.value));
                setInvalid(null);
              }}
              className="w-full accent-[var(--brand)]"
            />
            <Button
              size="lg"
              disabled={props.busy}
              onClick={() => submit(num)}
              className="mt-5 w-full"
            >
              {lang === 'ar' ? 'تمام' : "That's it"}
            </Button>
          </div>
        ) : (
          <form onSubmit={onText} className="flex gap-2">
            <Input
              aria-label={copyFor(q, lang, 'off')}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setInvalid(null);
              }}
              dir="auto"
              className="h-9 flex-1"
            />
            <Button type="submit" size="lg" disabled={props.busy || !text.trim()}>
              {lang === 'ar' ? 'جاوب' : 'Answer'}
            </Button>
          </form>
        )}
      </div>

      {(invalid ?? props.error) && (
        <p className="mt-3 text-sm text-destructive">{invalid ?? props.error}</p>
      )}
      <Button
        variant="link"
        disabled={props.busy}
        onClick={props.onSkip}
        className="mt-4 px-0 text-muted-foreground"
      >
        {lang === 'ar' ? 'بعدين' : 'Ask me later'}
      </Button>
    </article>
  );
}
