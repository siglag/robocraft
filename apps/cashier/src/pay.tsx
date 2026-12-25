import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  CheckCircle,
  Coins,
  DeviceMobile,
  NotePencil,
  Star,
  X,
} from 'phosphor-react-native';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { ApiError, type Checkout, useApi } from './api';
import { money } from './format';
import { PinPad } from './pin-pad';
import { c, f, r, t } from './theme';
import type { Method, Product, Sale, Shop } from './types';
import { Button, ErrorNote, Field, Press, Sheet, T, useViewport } from './ui';

type Step = 'choose' | Method | 'done';

/** Paying for the basket: cash in the box, a CliQ transfer, or on the customer's tab. */
export function PaySheet({
  open,
  lines,
  total,
  shop,
  onClose,
  onPaid,
}: {
  open: boolean;
  lines: { p: Product; qty: number }[];
  total: number;
  shop: Shop | undefined;
  onClose: () => void;
  onPaid: () => void;
}) {
  const api = useApi();
  const qc = useQueryClient();
  const { compact } = useViewport();
  const currency = shop?.currency ?? 'JOD';
  const [step, setStep] = useState<Step>('choose');
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [reference, setReference] = useState('');
  const [found, setFound] = useState<
    { id: string; firstName: string; tabRoom: number } | null | 'none'
  >(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [sale, setSale] = useState<Sale | null>(null);

  const lookupSeq = useRef(0);

  useEffect(() => {
    if (open) return;
    lookupSeq.current++;
    const id = setTimeout(() => {
      setStep('choose');
      setPhone('');
      setName('');
      setReference('');
      setFound(null);
      setError(null);
      setSale(null);
    }, 250);
    return () => clearTimeout(id);
  }, [open]);

  const pay = async (method: Method, customer?: Checkout['customer']) => {
    setBusy(true);
    setError(null);
    try {
      const done = await api.checkout({
        items: lines.map((l) => ({ productId: l.p.id, qty: l.qty })),
        method,
        ...(customer ? { customer } : {}),
        ...(reference.trim() ? { reference: reference.trim() } : {}),
      });
      setSale(done);
      setStep('done');
      onPaid();
      void qc.invalidateQueries({ queryKey: ['catalog'] });
    } catch (e) {
      setError(e);
      if (e instanceof ApiError && e.status === 409)
        void qc.invalidateQueries({ queryKey: ['catalog'] });
    } finally {
      setBusy(false);
    }
  };

  const lookup = async (digits: string) => {
    const seq = ++lookupSeq.current;
    setPhone(digits);
    setFound(null);
    setError(null);
    if (digits.length < 10) return;
    try {
      const res = await api.lookup(digits);
      if (lookupSeq.current !== seq) return;
      setFound(res.found ? res : 'none');
    } catch (e) {
      if (lookupSeq.current !== seq) return;
      setError(e);
    }
  };

  const closeBtn = (
    <Press onPress={onClose} accessibilityLabel="Close" style={st.close} hitSlop={10}>
      <X size={20} color={c.ink2} />
    </Press>
  );

  const stepBar = step !== 'choose' && step !== 'done' && (
    <View style={st.topRow}>
      <Pressable
        onPress={() => {
          lookupSeq.current++;
          setError(null);
          setStep('choose');
        }}
        style={st.back}
        hitSlop={8}
      >
        <ArrowLeft size={18} color={c.ink2} />
        <T v="label" color={c.ink2}>
          Other ways to pay
        </T>
      </Pressable>
      {closeBtn}
    </View>
  );

  return (
    <Sheet open={open} onClose={onClose} width={step === 'choose' ? 760 : 560}>
      {step === 'choose' ? (
        <View style={{ gap: compact ? 16 : 22 }}>
          <View style={st.topRow}>
            <View style={{ gap: 2, flex: 1 }}>
              <T v="label" color={c.ink2}>
                To pay, {currency}
              </T>
              <Text
                style={[
                  t.hero,
                  compact && { fontSize: 44, lineHeight: 48, letterSpacing: -1.6 },
                  { color: c.ink },
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {money(total, currency)}
              </Text>
            </View>
            {closeBtn}
          </View>
          <T v="heading">How are you paying?</T>
          <View style={[st.options, compact && st.optionsCompact]}>
            <Option
              compact={compact}
              icon={<Coins size={compact ? 24 : 30} color={c.ink} />}
              title="Cash"
              body="Put the money in the cash box"
              onPress={() => setStep('cash')}
            />
            <Option
              compact={compact}
              icon={<DeviceMobile size={compact ? 24 : 30} color={c.ink} />}
              title="CliQ"
              body={shop?.cliqAlias ? `Send it to ${shop.cliqAlias}` : 'Send it from your bank app'}
              onPress={() => setStep('cliq')}
            />
            <Option
              compact={compact}
              icon={<NotePencil size={compact ? 24 : 30} color={c.ink} />}
              title="On my tab"
              body="Pay later. Needs your phone number"
              onPress={() => setStep('tab')}
            />
          </View>
        </View>
      ) : null}

      {step === 'cash' ? (
        <View style={{ gap: compact ? 16 : 20 }}>
          {stepBar}
          <T
            v={compact ? 'heading' : 'title'}
            style={compact ? { fontSize: 22, lineHeight: 28 } : undefined}
          >
            Put {money(total, currency)} in the cash box
          </T>
          <T color={c.ink2}>Then tap Done. Change is in the tray next to it.</T>
          <ErrorNote error={error} />
          <Button
            label="Done, I've paid"
            kind="primary"
            size="l"
            busy={busy}
            onPress={() => pay('cash')}
          />
        </View>
      ) : null}

      {step === 'cliq' ? (
        <View style={{ gap: compact ? 16 : 20 }}>
          {stepBar}
          <T
            v={compact ? 'heading' : 'title'}
            style={compact ? { fontSize: 22, lineHeight: 28 } : undefined}
          >
            Send {money(total, currency)} {currency} by CliQ
          </T>
          <View style={[st.alias, compact && { padding: 16 }]}>
            <T v="label" color={c.ink2}>
              CliQ alias
            </T>
            <Text
              style={[
                t.display,
                compact && { fontSize: 28, lineHeight: 34, letterSpacing: -0.8 },
                { color: c.ink },
              ]}
              selectable
              adjustsFontSizeToFit
              numberOfLines={1}
            >
              {shop?.cliqAlias ?? 'Ask at the counter'}
            </Text>
            {shop?.cliqName ? (
              <T v="small" color={c.ink2}>
                Shows as {shop.cliqName}
              </T>
            ) : null}
          </View>
          <Field
            label="Transfer reference (optional)"
            value={reference}
            onChangeText={setReference}
            placeholder="From your bank app"
            autoCapitalize="characters"
          />
          <ErrorNote error={error} />
          <Button
            label="I've sent it"
            kind="primary"
            size="l"
            busy={busy}
            onPress={() => pay('cliq')}
          />
        </View>
      ) : null}

      {step === 'tab' ? (
        <View style={{ gap: compact ? 12 : 16 }}>
          {stepBar}
          <T
            v={compact ? 'heading' : 'title'}
            style={compact ? { fontSize: 22, lineHeight: 28 } : undefined}
          >
            Your phone number
          </T>
          <View style={[st.phone, compact && { paddingVertical: 10 }]}>
            <Text
              style={[
                t.display,
                compact && { fontSize: 28, lineHeight: 34 },
                { color: phone ? c.ink : c.ink3, letterSpacing: 1 },
              ]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {phone || '07…'}
            </Text>
          </View>
          {found === null ? (
            <>
              <PinPad value={phone} onChange={lookup} max={10} />
              <ErrorNote error={error} />
            </>
          ) : found === 'none' ? (
            <View style={{ gap: 14 }}>
              <T color={c.ink2}>New here? Tell us your name and we'll open a tab for you.</T>
              <Field
                label="Your name"
                value={name}
                onChangeText={setName}
                autoFocus
                autoCapitalize="words"
              />
              <ErrorNote error={error} />
              <View style={[st.row, compact && st.rowStack]}>
                {compact ? (
                  <>
                    <Button
                      label="Open my tab and pay"
                      kind="primary"
                      size="l"
                      busy={busy}
                      disabled={name.trim().length < 2}
                      onPress={() => pay('tab', { phone, name: name.trim() })}
                    />
                    <Button label="Change number" kind="ghost" onPress={() => lookup('')} />
                  </>
                ) : (
                  <>
                    <Button label="Change number" kind="ghost" onPress={() => lookup('')} />
                    <Button
                      label="Open my tab and pay"
                      kind="primary"
                      size="l"
                      style={{ flex: 1 }}
                      busy={busy}
                      disabled={name.trim().length < 2}
                      onPress={() => pay('tab', { phone, name: name.trim() })}
                    />
                  </>
                )}
              </View>
            </View>
          ) : (
            <View style={{ gap: 14 }}>
              <T v="heading">Hi {found.firstName}.</T>
              <T color={found.tabRoom >= total ? c.ink2 : c.bad}>
                {found.tabRoom >= total
                  ? `You can put up to ${money(found.tabRoom, currency)} more on your tab.`
                  : `Your tab has ${money(found.tabRoom, currency)} left. Please pay by cash or CliQ, or settle your tab first.`}
              </T>
              <ErrorNote error={error} />
              <View style={[st.row, compact && st.rowStack]}>
                {compact ? (
                  <>
                    <Button
                      label="Put it on my tab"
                      kind="primary"
                      size="l"
                      busy={busy}
                      disabled={found.tabRoom < total}
                      onPress={() => pay('tab', { id: found.id })}
                    />
                    <Button label="Not me" kind="ghost" onPress={() => lookup('')} />
                  </>
                ) : (
                  <>
                    <Button label="Not me" kind="ghost" onPress={() => lookup('')} />
                    <Button
                      label="Put it on my tab"
                      kind="primary"
                      size="l"
                      style={{ flex: 1 }}
                      busy={busy}
                      disabled={found.tabRoom < total}
                      onPress={() => pay('tab', { id: found.id })}
                    />
                  </>
                )}
              </View>
            </View>
          )}
        </View>
      ) : null}

      {step === 'done' && sale ? <Done sale={sale} currency={currency} onClose={onClose} /> : null}
    </Sheet>
  );
}

function Option({
  compact,
  icon,
  title,
  body,
  onPress,
}: {
  compact: boolean;
  icon: ReactNode;
  title: string;
  body: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [
        st.option,
        compact && st.optionCompact,
        pressed && { backgroundColor: c.accentSoft, borderColor: c.accent },
      ]}
    >
      <View style={compact ? st.iconBox : undefined}>{icon}</View>
      <View style={compact ? { flex: 1, gap: 2 } : { gap: 6 }}>
        <T v={compact ? 'strong' : 'heading'} style={compact ? { fontSize: 17 } : undefined}>
          {title}
        </T>
        <T v="small" color={c.ink2}>
          {body}
        </T>
      </View>
    </Pressable>
  );
}

/** Thanks, and one tap to say how it went. Closes by itself so the next person can start. */
function Done({ sale, currency, onClose }: { sale: Sale; currency: string; onClose: () => void }) {
  const api = useApi();
  const { compact } = useViewport();
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [sent, setSent] = useState(false);
  const [left, setLeft] = useState(20);

  useEffect(() => {
    const id = setInterval(() => setLeft((n) => n - 1), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    if (left <= 0) onClose();
  }, [left, onClose]);

  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
    },
    [],
  );

  const send = async () => {
    setSent(true);
    try {
      await api.feedback(rating, comment.trim() || undefined, sale.id);
    } catch {
      // Feedback is a nicety: never hold the counter up for it.
    }
    closeTimer.current = setTimeout(onClose, 1400);
  };

  const how = { cash: 'paid in cash', cliq: 'paid by CliQ', tab: 'on your tab' }[sale.method];
  return (
    <View style={{ gap: compact ? 14 : 18, alignItems: 'center' }}>
      <CheckCircle size={compact ? 54 : 64} color={c.good} weight="fill" />
      <T
        v={compact ? 'heading' : 'title'}
        style={[{ textAlign: 'center' }, compact && { fontSize: 22 }]}
      >
        {sale.customer ? `Thanks, ${sale.customer.name.split(' ')[0]}` : 'Thank you'}
      </T>
      <T color={c.ink2} style={{ textAlign: 'center' }}>
        {money(sale.total, currency)} {currency} {how}. Sale #{sale.number}.
      </T>
      {sent ? (
        <T v="strong" color={c.good}>
          Thanks for telling us.
        </T>
      ) : (
        <>
          <T v="strong">How was it today?</T>
          <View style={{ flexDirection: 'row', gap: compact ? 4 : 6 }}>
            {[1, 2, 3, 4, 5].map((n) => (
              <Pressable
                key={n}
                onPress={() => setRating(n)}
                accessibilityRole="button"
                accessibilityLabel={`${n} of 5`}
                hitSlop={4}
                style={{ padding: 4 }}
              >
                <Star
                  size={compact ? 38 : 44}
                  color={n <= rating ? '#e8a400' : c.line}
                  weight="fill"
                />
              </Pressable>
            ))}
          </View>
          {rating > 0 ? (
            <View style={{ alignSelf: 'stretch', gap: 12 }}>
              <TextInput
                value={comment}
                onChangeText={setComment}
                placeholder={rating <= 3 ? 'What should we fix?' : 'Anything to add? (optional)'}
                placeholderTextColor={c.ink3}
                style={st.comment}
                multiline
              />
              <Button label="Send" kind="primary" onPress={send} />
            </View>
          ) : null}
        </>
      )}
      <Pressable onPress={onClose} hitSlop={8}>
        <T v="label" color={c.ink3}>
          Done · closes in {Math.max(0, left)}s
        </T>
      </Pressable>
    </View>
  );
}

const st = StyleSheet.create({
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  close: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: c.sunk,
    alignItems: 'center',
    justifyContent: 'center',
  },
  options: { flexDirection: 'row', gap: 14, flexWrap: 'wrap' },
  optionsCompact: { flexDirection: 'column', gap: 10 },
  option: {
    flex: 1,
    minWidth: 190,
    gap: 8,
    padding: 22,
    borderRadius: r.m,
    borderWidth: 2,
    borderColor: c.line,
    backgroundColor: c.surface,
  },
  optionCompact: {
    flex: 0,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 15,
    borderWidth: 1.5,
  },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: r.s,
    backgroundColor: c.sunk,
    alignItems: 'center',
    justifyContent: 'center',
  },
  back: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingVertical: 6,
  },
  alias: { backgroundColor: c.sunk, borderRadius: r.m, padding: 20, gap: 4 },
  phone: {
    backgroundColor: c.sunk,
    borderRadius: r.m,
    paddingVertical: 14,
    paddingHorizontal: 12,
    alignItems: 'center',
  },
  row: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  rowStack: { flexDirection: 'column', alignItems: 'stretch' },
  comment: {
    minHeight: 80,
    borderRadius: r.s,
    borderWidth: 1,
    borderColor: c.line,
    padding: 12,
    fontFamily: f.regular,
    fontSize: 16,
    color: c.ink,
    textAlignVertical: 'top',
  },
});
