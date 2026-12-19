import {
  CHAPTERS,
  copyFor,
  type OnboardingProgressDto,
  type Question,
  questionById,
} from '@friday/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CaretRightIcon as CaretRight, SealCheckIcon as SealCheck } from 'phosphor-react-native';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useCall } from '../src/call';
import { useClient } from '../src/client';
import { font, themed, useTheme } from '../src/theme';
import { Block, Button, Screen } from '../src/ui';

type Lang = 'en' | 'ar';

export default function FirstDay() {
  const t = useTheme();
  const { api } = useClient();
  const call = useCall();
  const queryClient = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: api.me });
  const progress = useQuery({ queryKey: ['onboarding'], queryFn: api.onboarding });
  const [lang, setLang] = useState<Lang>(me.data?.member.locale === 'ar' ? 'ar' : 'en');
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
  if (!p) return <Screen>{null}</Screen>;
  const nextId = p.next[0];
  const question = nextId ? questionById(nextId) : undefined;
  const chapter = CHAPTERS.find((c) => c.id === question?.chapter);

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ padding: 16, gap: 16 }}
        keyboardShouldPersistTaps="handled"
      >
        <TrustMeter percent={p.trustPercent} />
        <View style={styles.chapters}>
          {p.chapters.map((c) => {
            const meta = CHAPTERS.find((x) => x.id === c.id);
            return (
              <View key={c.id} style={styles.chapter}>
                <Text
                  style={{
                    color: c.id === chapter?.id ? t.ink : t.muted,
                    fontFamily: c.id === chapter?.id ? font.semibold : font.regular,
                    fontSize: 13,
                  }}
                >
                  {meta?.title[lang]}
                </Text>
                <Text style={{ color: c.done ? t.good : t.faint, fontSize: 12 }}>
                  {c.done ? 'Done' : `${c.answered} of ${c.total}`}
                </Text>
              </View>
            );
          })}
        </View>

        {question ? (
          <QuestionCard
            key={question.id}
            question={question}
            lang={lang}
            humor={p.humorLevel}
            currency={me.data?.tenant.currency ?? 'JOD'}
            chapterTitle={chapter?.title[lang] ?? ''}
            busy={answer.isPending || skip.isPending}
            error={answer.error?.message ?? null}
            onAnswer={(value) => answer.mutate({ id: question.id, value })}
            onSkip={() => skip.mutate(question.id)}
            onLang={setLang}
          />
        ) : (
          <Block style={{ alignItems: 'center', gap: 8 }}>
            <SealCheck size={32} color={t.good} />
            <Text style={{ color: t.ink, fontSize: 18, fontFamily: font.semibold }}>
              Friday's first day is done.
            </Text>
            <Text style={{ color: t.muted }}>
              It will still ask the odd question when a task needs it.
            </Text>
          </Block>
        )}

        {p.proposedRules.length > 0 && (
          <Block style={{ gap: 10 }}>
            <Text style={{ color: t.ink, fontFamily: font.bold, fontSize: 16 }}>
              Friday wants to confirm these rules
            </Text>
            <Text style={{ color: t.muted }}>Nothing changes until you confirm.</Text>
            {p.proposedRules.map((r) => (
              <View key={r.id} style={{ gap: 8 }}>
                <Text style={{ color: t.ink }}>{r.sentence}</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Button
                    title="Confirm"
                    busy={rule.isPending}
                    onPress={() => rule.mutate({ id: r.id, ok: true })}
                    style={{ flex: 1 }}
                  />
                  <Button
                    title="No"
                    kind="secondary"
                    disabled={rule.isPending}
                    onPress={() => rule.mutate({ id: r.id, ok: false })}
                  />
                </View>
              </View>
            ))}
          </Block>
        )}

        <Button
          title="📞 Do the interview on a call"
          kind="secondary"
          onPress={() => void call.startCall()}
        />
      </ScrollView>
    </Screen>
  );
}

function TrustMeter({ percent }: { percent: number }) {
  const t = useTheme();
  const label =
    percent < 20
      ? 'Intern on day one'
      : percent < 50
        ? 'Getting the hang of it'
        : percent < 85
          ? 'Trusted colleague'
          : 'Basically family';
  return (
    <View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
        <Text style={{ color: t.ink, fontFamily: font.semibold }}>Trust meter</Text>
        <Text style={{ color: t.muted }}>
          {label} · {Math.round(percent)}%
        </Text>
      </View>
      <View style={{ height: 12, borderRadius: 6, backgroundColor: t.line, overflow: 'hidden' }}>
        <View
          style={{
            height: '100%',
            width: `${percent}%`,
            backgroundColor: t.brand,
            borderRadius: 6,
          }}
        />
      </View>
    </View>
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
  const t = useTheme();
  const { question: q, lang } = props;
  const slider = q.slider;
  const rtl = lang === 'ar';
  const [text, setText] = useState('');
  const [num, setNum] = useState(
    slider ? Math.round((slider.min + slider.max) / 4 / slider.step) * slider.step : 0,
  );
  const [invalid, setInvalid] = useState<string | null>(null);
  const submit = (value: unknown) => {
    const parsed = q.value.safeParse(value);
    if (!parsed.success) {
      setInvalid(rtl ? 'هاي الإجابة مش زابطة' : "That answer doesn't fit. Try again?");
      return;
    }
    props.onAnswer(parsed.data);
  };
  const unit = slider?.unit === 'currency' ? props.currency : (slider?.unit ?? '');
  const align = {
    textAlign: rtl ? ('right' as const) : ('left' as const),
    writingDirection: rtl ? ('rtl' as const) : ('ltr' as const),
  };
  const stepBy = (n: number) =>
    slider && setNum((v) => Math.min(slider.max, Math.max(slider.min, v + n * slider.step)));

  return (
    <Block style={{ gap: 14 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={{ color: t.muted, fontSize: 12 }}>{props.chapterTitle}</Text>
        <Pressable onPress={() => props.onLang(rtl ? 'en' : 'ar')}>
          <Text style={{ color: t.muted, fontSize: 12 }}>{rtl ? 'English' : 'عربي'}</Text>
        </Pressable>
      </View>
      <Text style={[{ color: t.ink, fontSize: 20, fontFamily: font.semibold }, align]}>
        {copyFor(q, lang, props.humor)}
      </Text>

      {q.options ? (
        <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderColor: t.line }}>
          {q.options.map((o) => (
            <Pressable
              key={o.value}
              disabled={props.busy}
              onPress={() => submit(o.value)}
              style={({ pressed }) => [
                styles.option,
                { borderColor: t.line, opacity: pressed ? 0.6 : 1 },
              ]}
            >
              <Text style={[{ color: t.ink, fontSize: 16, flex: 1 }, align]}>{o.label[lang]}</Text>
              <CaretRight size={16} color={t.faint} />
            </Pressable>
          ))}
        </View>
      ) : slider ? (
        <View style={{ gap: 12 }}>
          <Text style={{ color: t.ink, fontSize: 32, fontFamily: font.bold, textAlign: 'center' }}>
            {num.toLocaleString()} <Text style={{ color: t.muted, fontSize: 16 }}>{unit}</Text>
          </Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button title="−10" kind="secondary" onPress={() => stepBy(-10)} style={{ flex: 1 }} />
            <Button title="−" kind="secondary" onPress={() => stepBy(-1)} style={{ flex: 1 }} />
            <Button title="+" kind="secondary" onPress={() => stepBy(1)} style={{ flex: 1 }} />
            <Button title="+10" kind="secondary" onPress={() => stepBy(10)} style={{ flex: 1 }} />
          </View>
          <Button
            title={rtl ? 'تمام' : "That's it"}
            busy={props.busy}
            onPress={() => submit(num)}
          />
        </View>
      ) : (
        <View style={{ gap: 8 }}>
          <TextInput
            value={text}
            onChangeText={(v) => {
              setText(v);
              setInvalid(null);
            }}
            onSubmitEditing={() => submit(text)}
            style={[
              styles.input,
              { borderColor: t.line, color: t.ink, backgroundColor: t.paper },
              align,
            ]}
          />
          <Button
            title={rtl ? 'جاوب' : 'Answer'}
            busy={props.busy}
            disabled={!text.trim()}
            onPress={() => submit(text)}
          />
        </View>
      )}
      {(invalid ?? props.error) && <Text style={{ color: t.bad }}>{invalid ?? props.error}</Text>}
      <Pressable onPress={props.onSkip} disabled={props.busy}>
        <Text style={{ color: t.muted, textDecorationLine: 'underline' }}>
          {rtl ? 'بعدين' : 'Ask me later'}
        </Text>
      </Pressable>
    </Block>
  );
}

const styles = themed(() => ({
  chapters: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 12 },
  chapter: { width: '50%', gap: 2 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 54,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
  },
}));
