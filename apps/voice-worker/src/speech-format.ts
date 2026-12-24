/**
 * Smooths LLM text for TTS prosody before it reaches Cartesia / Inworld.
 *
 * TTS engines treat every comma as an audible pause (200–400 ms). In written English, vocative
 * and opener commas ("Hi, Motch. How you doing?", "Sure, let me check.") look normal on screen
 * but sound robotic aloud ("Hi [silence] Motch [silence] how you doing?").
 *
 * Dropping those specific commas keeps greetings and short reactions flowing naturally while
 * leaving real clause commas ("cups, lids, and milk") and `<expr .../>` voice markers intact.
 */

// Single-word greetings and conversational openers where a following comma creates an awkward
// mid-phrase pause in TTS. Only matched at the start of text or after sentence punctuation / an
// `<expr .../>` marker so mid-sentence clauses aren't touched.
const OPENER_COMMA_RE =
  /(^|[.!?؟\n]\s+|>\s+)(hi|hey|hello|yo|morning|evening|afternoon|thanks|thank you|bye|goodbye|good morning|good afternoon|good evening|yeah|yep|yup|nah|nope|okay|ok|sure|right|alright|all right|well|oh|ah|mm|hmm|أهلاً|أهلا|مرحبا|مرحباً|هلا|يسعد صباحك|صباح الخير|مساء الخير|تمام|طيب|أوكي|ماشي)[,،](?=\s+\S)/giu;

/** Removes unnatural greeting/opener commas from a complete string. */
export function smoothForSpeech(text: string): string {
  return text.replace(OPENER_COMMA_RE, '$1$2');
}

const HOLD_TAIL_RE =
  /(^|[.!?؟\n]\s+|>\s+)(?:hi|hey|hello|yo|morning|evening|afternoon|thanks|thank|thank you|bye|goodbye|good|good morning|good afternoon|good evening|yeah|yep|yup|nah|nope|okay|ok|sure|right|alright|all|all right|well|oh|ah|mm|hmm|أهلاً|أهلا|مرحبا|مرحباً|هلا|يسعد|يسعد صباحك|صباح|صباح الخير|مساء|مساء الخير|تمام|طيب|أوكي|ماشي)[,،]?\s*$/iu;

/**
 * Streaming wrapper around `smoothForSpeech`: holds back only a short tail when a chunk ends
 * mid-greeting, mid-comma, or mid-XML tag, so streamed tokens are smoothed identically to a full
 * string without adding noticeable latency.
 */
export async function* smoothSpeechStream(source: AsyncIterable<string>): AsyncIterable<string> {
  let buf = '';
  for await (const chunk of source) {
    if (!chunk) continue;
    buf += chunk;
    const cleaned = smoothForSpeech(buf);
    // Keep any unclosed `<expr ...` tag or a trailing greeting/opener awaiting a comma/next word.
    const openTag = cleaned.lastIndexOf('<');
    const closeTag = cleaned.lastIndexOf('>');
    if (openTag > closeTag) {
      if (openTag > 0) yield cleaned.slice(0, openTag);
      buf = cleaned.slice(openTag);
      continue;
    }
    const hold = HOLD_TAIL_RE.exec(cleaned);
    if (hold) {
      const cut = hold.index + (hold[1]?.length ?? 0);
      if (cut > 0) yield cleaned.slice(0, cut);
      buf = cleaned.slice(cut);
      continue;
    }
    yield cleaned;
    buf = '';
  }
  if (buf) yield smoothForSpeech(buf);
}
