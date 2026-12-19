import { SignInBody, SignUpBody } from '@friday/contracts';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { type FormEvent, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Logo } from '../components/page';
import { api } from '../lib/api';
import { openSample, SAMPLES, type Sample } from '../lib/samples';
import { setToken } from '../lib/session';

export const Route = createFileRoute('/signin')({ component: SignIn });

type Mode = 'sign-in' | 'sign-up';

function SignIn() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>('sign-up');
  const [form, setForm] = useState({ name: '', businessName: '', email: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<string | null>(null);

  const field = (key: keyof typeof form) => ({
    id: key,
    value: form[key],
    onChange: (e: { target: { value: string } }) =>
      setForm((f) => ({ ...f, [key]: e.target.value })),
  });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsed = mode === 'sign-up' ? SignUpBody.safeParse(form) : SignInBody.safeParse(form);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the form');
      return;
    }
    setBusy(true);
    try {
      const session = mode === 'sign-up' ? await api.signUp(form) : await api.signIn(form);
      setToken(session.token);
      void navigate({ to: mode === 'sign-up' ? '/first-day' : '/overview' });
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  const sample = async (s: Sample) => {
    setLoading(s.id);
    setError(null);
    try {
      await openSample(s);
      void navigate({ to: '/stock' });
    } catch (err) {
      setToken(null);
      setError(`Couldn't open the sample: ${(err as Error).message}`);
      setLoading(null);
    }
  };

  return (
    <main className="mx-auto grid min-h-dvh max-w-5xl items-center gap-12 px-5 py-12 md:grid-cols-[1.15fr_1fr] md:gap-16">
      <section className="animate-rise">
        <Logo size="lg" />
        <h1 className="mt-10 text-4xl leading-[1.1] font-semibold tracking-tight text-balance md:text-5xl">
          A partner who minds the business, and calls when it needs your yes.
        </h1>
        <p className="mt-5 max-w-md text-base text-muted-foreground">
          Friday learns how your business runs, handles the routine, and asks before anything that
          costs money or speaks for you.
        </p>
        <p className="mt-4 text-base text-muted-foreground" dir="rtl" lang="ar">
          جمعة، شريكك اللي بيتابع الشغل وبرن عليك لما بدّه موافقتك.
        </p>
      </section>

      <section className="animate-rise md:border-s md:ps-16">
        <header className="mb-6 flex flex-col gap-1">
          <h2 className="text-lg font-semibold">
            {mode === 'sign-up' ? 'Create your account' : 'Welcome back'}
          </h2>
          <p className="text-sm text-muted-foreground">
            {mode === 'sign-up'
              ? "Set up your business, then Friday's first day begins."
              : 'Sign in to pick up where you left off.'}
          </p>
        </header>
        <div>
          <Tabs
            value={mode}
            onValueChange={(v) => {
              setMode(v as Mode);
              setError(null);
            }}
          >
            <TabsList className="mb-5 w-full">
              <TabsTrigger value="sign-up" className="flex-1">
                Create account
              </TabsTrigger>
              <TabsTrigger value="sign-in" className="flex-1">
                Sign in
              </TabsTrigger>
            </TabsList>
            <form onSubmit={(e) => void submit(e)} className="space-y-4" noValidate>
              <TabsContent value="sign-up" className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="name">Your name</Label>
                  <Input {...field('name')} autoComplete="name" dir="auto" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="businessName">Business name</Label>
                  <Input {...field('businessName')} autoComplete="organization" dir="auto" />
                </div>
              </TabsContent>
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input {...field('email')} type="email" autoComplete="email" dir="ltr" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="password">Password</Label>
                <Input
                  {...field('password')}
                  type="password"
                  autoComplete={mode === 'sign-up' ? 'new-password' : 'current-password'}
                  dir="ltr"
                />
                {mode === 'sign-up' && (
                  <p className="text-xs text-muted-foreground">At least 8 characters.</p>
                )}
              </div>
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
              <Button type="submit" size="lg" className="w-full" disabled={busy}>
                {busy ? 'One moment…' : mode === 'sign-up' ? 'Create account' : 'Sign in'}
              </Button>
            </form>
          </Tabs>

          {import.meta.env.DEV && (
            <>
              <Separator className="my-5" />
              <p className="text-sm font-medium">Or try a sample business</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Development only: made-up data with stock running low.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {SAMPLES.map((s) => (
                  <Button
                    key={s.id}
                    variant="outline"
                    size="sm"
                    disabled={loading !== null}
                    onClick={() => void sample(s)}
                  >
                    {loading === s.id ? 'Opening…' : s.label}
                  </Button>
                ))}
              </div>
            </>
          )}
        </div>
      </section>
    </main>
  );
}
