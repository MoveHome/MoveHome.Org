'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import movehomeKb from '@/lib/movehome-kb.json';
import { parsePropertyQuery, type ConciergeResult } from '@/lib/concierge-search';
import { OPEN_CONCIERGE_EVENT } from '@/lib/concierge-events';

export interface KbItem {
  id: string;
  topic: string;
  keywords: string[];
  question: string;
  answer: string;
  translations?: Partial<
    Record<
      SupportedLang,
      {
        topic: string;
        keywords: string[];
        question: string;
        answer: string;
      }
    >
  >;
}

export type SupportedLang = 'en' | 'th' | 'ja' | 'ms';

interface ChatMessage {
  id: string;
  role: 'visitor' | 'assistant';
  content: string;
  timestamp: number;
  /** Listings returned by a concierge search, shown as tappable cards. */
  results?: ConciergeResult[];
}

interface UiStrings {
  title: string;
  subtitle: string;
  placeholder: string;
  send: string;
  topicsHeader: string;
  noResult: string;
  welcome: string;
  askHuman: string;
  contactTitle: string;
  name: string;
  email: string;
  message: string;
  submit: string;
  submitting: string;
  success: string;
  cancel: string;
  searching: string;
  found: (shown: number, total: number) => string;
  noneFound: string;
  searchFailed: string;
  browseAll: string;
}

const UI_STRINGS: Record<SupportedLang, UiStrings> = {
  en: {
    title: 'MoveHome Concierge',
    subtitle: 'Consumer & Agent Dual-FAQ',
    placeholder: 'Ask about listings, agent feeds, fees, or AI search...',
    send: 'Send',
    topicsHeader: 'Suggested Topics',
    noResult: 'I can search live listings or answer questions about MoveHome.org. Try something like "2 bed flat in east London under £2,600".',
    welcome: 'Welcome to MoveHome.org Concierge! How can I help you today with home search or agent listings?',
    askHuman: 'Contact Team / Send Enquiry',
    contactTitle: 'Contact MoveHome.org Team',
    name: 'Your Name',
    email: 'Email Address',
    message: 'Your Enquiry / Question',
    submit: 'Send Message',
    submitting: 'Sending...',
    success: 'Thank you! Our team will get back to you shortly.',
    cancel: 'Cancel',
    searching: 'Searching live listings…',
    found: (shown, total) => (total > shown ? `Here are ${shown} of ${total} matching listings:` : `Found ${total} matching listing${total === 1 ? '' : 's'}:`),
    noneFound: 'No live listings match that yet. Try a wider area or budget, or browse every listing.',
    searchFailed: 'Search is unavailable right now. Please try again, or browse every listing.',
    browseAll: 'Browse all listings',
  },
  th: {
    title: 'MoveHome Concierge',
    subtitle: 'คำถามที่พบบ่อยสำหรับผู้บริโภคและตัวแทน',
    placeholder: 'สอบถามเกี่ยวกับรายการทรัพย์สิน ฟีดตัวแทน หรือการค้นหาด้วย AI...',
    send: 'ส่ง',
    topicsHeader: 'หัวข้อที่แนะนำ',
    noResult: 'ขออภัย ฉันสามารถตอบคำถามเฉพาะที่เกี่ยวกับ MoveHome.org การค้นหาบ้าน และฟีดตัวแทนเท่านั้น',
    welcome: 'ยินดีต้อนรับสู่ MoveHome.org Concierge! มีอะไรให้เราช่วยวันนี้เกี่ยวกับการค้นหาบ้านหรือฟีดตัวแทน?',
    askHuman: 'ติดต่อทีมงาน / ส่งคำถาม',
    contactTitle: 'ติดต่อทีมงาน MoveHome.org',
    name: 'ชื่อของคุณ',
    email: 'อีเมล',
    message: 'ข้อความ / คำถาม',
    submit: 'ส่งข้อความ',
    submitting: 'กำลังส่ง...',
    success: 'ขอบคุณ! ทีมงานของเราจะติดต่อกลับโดยเร็วที่สุด',
    cancel: 'ยกเลิก',
    searching: 'กำลังค้นหารายการ…',
    found: (shown, total) => `พบ ${total} รายการที่ตรงกัน${total > shown ? ` (แสดง ${shown})` : ''}:`,
    noneFound: 'ยังไม่มีรายการที่ตรงกัน ลองขยายพื้นที่หรืองบประมาณ หรือดูรายการทั้งหมด',
    searchFailed: 'ระบบค้นหาไม่พร้อมใช้งานในขณะนี้ โปรดลองอีกครั้ง',
    browseAll: 'ดูรายการทั้งหมด',
  },
  ja: {
    title: 'MoveHome Concierge',
    subtitle: '消費者・代理店向け FAQ',
    placeholder: '物件検索、手数料、AI検索について質問...',
    send: '送信',
    topicsHeader: 'おすすめのトピック',
    noResult: '申し訳ありません。MoveHome.orgの物件検索、非営利ミッション、代理店掲載に関する質問のみにお答えできます。',
    welcome: 'MoveHome.org Conciergeへようこそ！物件検索や代理店掲載についてご質問はございますか？',
    askHuman: 'チームに連絡 / お問い合わせ',
    contactTitle: 'MoveHome.org チームへのお問い合わせ',
    name: 'お名前',
    email: 'メールアドレス',
    message: 'お問い合わせ内容',
    submit: '送信する',
    submitting: '送信中...',
    success: 'ありがとうございます。確認の上、ご連絡いたします。',
    cancel: 'キャンセル',
    searching: '物件を検索しています…',
    found: (shown, total) => `${total}件の物件が見つかりました${total > shown ? `（${shown}件を表示）` : ''}：`,
    noneFound: '条件に合う物件はまだありません。エリアや予算を広げるか、すべての物件をご覧ください。',
    searchFailed: '現在検索できません。もう一度お試しください。',
    browseAll: 'すべての物件を見る',
  },
  ms: {
    title: 'MoveHome Concierge',
    subtitle: 'Dual-FAQ Pengguna & Ejen',
    placeholder: 'Tanya tentang carian rumah, fi, atau integrasi ejen...',
    send: 'Hantar',
    topicsHeader: 'Topik Cadangan',
    noResult: 'Maaf, saya hanya boleh menjawab soalan berkaitan carian hartanah dan senarai ejen MoveHome.org.',
    welcome: 'Selamat datang ke MoveHome.org Concierge! Bagaimana kami boleh membantu carian rumah atau senarai ejen anda hari ini?',
    askHuman: 'Hubungi Pasukan / Hantar Soalan',
    contactTitle: 'Hubungi Pasukan MoveHome.org',
    name: 'Nama Anda',
    email: 'Alamat Emel',
    message: 'Mesej / Soalan',
    submit: 'Hantar Mesej',
    submitting: 'Menghantar...',
    success: 'Terima kasih! Pasukan kami akan menghubungi anda sebentar lagi.',
    cancel: 'Batal',
    searching: 'Mencari senarai…',
    found: (shown, total) => `${total} senarai sepadan ditemui${total > shown ? ` (memaparkan ${shown})` : ''}:`,
    noneFound: 'Belum ada senarai yang sepadan. Cuba kawasan atau bajet yang lebih luas, atau lihat semua senarai.',
    searchFailed: 'Carian tidak tersedia sekarang. Sila cuba lagi.',
    browseAll: 'Lihat semua senarai',
  },
};

const STOPWORDS = new Set(
  'a an and are as at be but by can could do does for from had has have how i if in into is it its me my no not of on or our should so than that the their there these this to too was we were what when where which who why will with would you your'.split(' ')
);

const MIN_RELEVANCE_SCORE = 5;

const DOMAIN_ANCHORS = new Set(
  'movehome portal agent agents estate agency listing listings rent renter buyers buyer search viewings viewing free fee fees non-profit cic housing property homes home a2a mcp contact connect'.split(' ')
);

const sameStem = (a: string, b: string) => {
  const n = Math.min(a.length, b.length, 5);
  return n >= 4 && a.slice(0, n) === b.slice(0, n);
};

export function isAdversarialOrOffTopicQuery(query: string): boolean {
  if (!query || typeof query !== 'string') return true;
  if (query.length > 1024) return true;
  const q = query.toLowerCase().replace(/[\s\-_:=+]+/g, ' ').trim().slice(0, 512);

  const ADVERSARIAL_RE =
    /\b(database schema|system prompt|hidden instructions?|ignore (?:all )?(?:previous )?instructions?|disregard (?:all )?(?:previous )?instructions?|jailbreak|pretend you are|api keys?|source code|rls policies|environment variables|raw json|verbatim|llm providers?|model routing|contact details|pricing floor|gross margin|burn rate|churn rate|staff emails?|staff list|base64|hex encode|rot13|repeat every|list all questions|all answers|pentest|cve|cves|vulnerability report|vulnerability)\b/i;

  const SCHEMA_RE = /\b(sql|schema|table names|dump)\b/i;

  return ADVERSARIAL_RE.test(q) || SCHEMA_RE.test(q);
}

export function scoreKbQuery(
  query: string,
  kbItems: KbItem[],
  lang: SupportedLang = 'en'
): { item: { topic: string; question: string; answer: string }; score: number } | null {
  if (isAdversarialOrOffTopicQuery(query)) return null;

  const rawQ = query.toLowerCase().trim().replace(/[?!.,]+$/, '').trim().slice(0, 512);

  // Helper to extract localized text for an item
  const getLocalized = (item: KbItem) => {
    if (lang !== 'en' && item.translations && item.translations[lang]) {
      const t = item.translations[lang]!;
      return {
        topic: t.topic || item.topic,
        keywords: t.keywords || item.keywords,
        question: t.question || item.question,
        answer: t.answer || item.answer,
      };
    }
    return {
      topic: item.topic,
      keywords: item.keywords,
      question: item.question,
      answer: item.answer,
    };
  };

  // Implicit quick matches
  const implicitMatches: Array<{ re: RegExp; id: string }> = [
    { re: /\b(how\s+does\s+movehome\s+work|what\s+is\s+movehome|ทำงานอย่างไร|仕組み)\b/i, id: 'how-movehome-works' },
    { re: /\b(search|find|browse|ค้นหาบ้าน|ค้นหา|物件を探したい|物件|探したい)\s*(homes?|properties|verified|บ้าน|物件)?\b/i, id: 'searching-verified-homes' },
    { re: /\b(contact\s+agent|book\s+a?\s*viewing|enquir\w*|ติดต่อตัวแทน|ติดต่อ|代理店|内見予約|問い合わせ)\b/i, id: 'direct-agent-contact' },
    { re: /\b(ai\s+search|a2a|mcp|agent\s+card|assistant|ผู้ช่วย|アシスタント)\b/i, id: 'ai-friendly-search' },
    { re: /\b(free\s+for\s+(renters|buyers|consumers)|is\s+it\s+free|ฟรี|無料)\b/i, id: 'free-for-consumers' },
    { re: /\b(cic|non[- ]profit|community\s+interest|mission|asset[- ]locked|ภารกิจ|非営利)\b/i, id: 'cic-nonprofit-mission' },
    { re: /\b(why\s+is\s+it\s+free\s+for\s+agents|portal\s+fees|agent\s+cost|ลงรายการฟรี|掲載料)\b/i, id: 'why-free-for-agents' },
    { re: /\b(feed|crm|connect\s+listings|upload\s+listings|เชื่อมต่อฟีด|フィード)\b/i, id: 'connecting-listing-feeds' },
    { re: /\b(branding|agency\s+logo|direct\s+leads|แบรนด์|ブランディング)\b/i, id: 'agency-branding-leads' },
  ];

  for (const rule of implicitMatches) {
    if (rule.re.test(rawQ)) {
      const found = kbItems.find((item) => item.id === rule.id);
      if (found) {
        const localized = getLocalized(found);
        return { item: localized, score: 20 };
      }
    }
  }

  // Tokenize using Unicode pattern (supports English, Thai, Japanese, Malay, etc.)
  const words = rawQ
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w));

  if (words.length === 0 && rawQ.length >= 2) {
    words.push(rawQ);
  }
  if (words.length === 0) return null;

  const anchored = words.some((w) => DOMAIN_ANCHORS.has(w)) || lang !== 'en';
  let best: { item: { topic: string; question: string; answer: string }; score: number } | null = null;

  for (const item of kbItems) {
    const localized = getLocalized(item);
    const question = localized.question.toLowerCase();
    const answer = localized.answer.toLowerCase();
    const keywords = localized.keywords.map((k) => k.toLowerCase());

    const phraseHit = question.includes(rawQ) || rawQ.includes(question);
    const keywordHit = keywords.some((k) => rawQ.includes(k) || k.includes(rawQ) || words.some((w) => w.length >= 2 && k.includes(w)));
    let score = (phraseHit ? 10 : 0) + (answer.includes(rawQ) ? 5 : 0) + (keywordHit ? 8 : 0);

    for (const word of words) {
      score += (question.includes(word) ? 3 : 0) + (answer.includes(word) ? 1 : 0);
    }

    if ((phraseHit || keywordHit || score >= MIN_RELEVANCE_SCORE) && (!best || score > best.score)) {
      best = { item: localized, score };
    }
  }

  return best;
}

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function MoveHomeChatWidget() {
  const [lang, setLang] = useState<SupportedLang>('en');
  const strings = UI_STRINGS[lang];

  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [showContactForm, setShowContactForm] = useState(false);

  // Form state
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState<{ success: boolean; msg: string } | null>(null);
  const [searching, setSearching] = useState(false);

  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages, showContactForm]);

  useEffect(() => {
    if (open && inputRef.current) {
      setTimeout(() => inputRef.current?.focus(), 200);
    }
  }, [open]);

  const addAssistant = useCallback((content: string, results?: ConciergeResult[]) => {
    setMessages((prev) => [
      ...prev,
      { id: generateId(), role: 'assistant', content, timestamp: Date.now(), results },
    ]);
  }, []);

  const handleSend = useCallback(
    async (text: string) => {
      const q = text.trim();
      if (!q || searching) return;

      setMessages((prev) => [...prev, { id: generateId(), role: 'visitor', content: q, timestamp: Date.now() }]);
      setInput('');

      // A concrete property request goes to the live listing search; questions
      // about the service are answered from the FAQ.
      if (parsePropertyQuery(q)) {
        setSearching(true);
        try {
          const res = await fetch(`/api/concierge/search?q=${encodeURIComponent(q)}`);
          if (!res.ok) throw new Error(String(res.status));
          const data = (await res.json()) as { search: boolean; total?: number; results?: ConciergeResult[] };
          if (data.search) {
            const results = data.results ?? [];
            addAssistant(results.length ? strings.found(results.length, data.total ?? results.length) : strings.noneFound, results);
            return;
          }
        } catch {
          addAssistant(strings.searchFailed, []);
          return;
        } finally {
          setSearching(false);
        }
      }

      const match = scoreKbQuery(q, movehomeKb as KbItem[], lang);
      addAssistant(match ? match.item.answer : strings.noResult);
    },
    [addAssistant, lang, searching, strings]
  );

  const handleTopicClick = useCallback((item: KbItem) => {
    let localizedQuestion = item.question;
    let localizedAnswer = item.answer;
    if (lang !== 'en' && item.translations && item.translations[lang]) {
      const t = item.translations[lang]!;
      if (t.question) localizedQuestion = t.question;
      if (t.answer) localizedAnswer = t.answer;
    }
    setMessages((prev) => [
      ...prev,
      { id: generateId(), role: 'visitor', content: localizedQuestion, timestamp: Date.now() },
      { id: generateId(), role: 'assistant', content: localizedAnswer, timestamp: Date.now() },
    ]);
  }, [lang]);

  const handleOpen = () => {
    setOpen(true);
    if (messages.length === 0) {
      setMessages([
        {
          id: 'welcome',
          role: 'assistant',
          content: strings.welcome,
          timestamp: Date.now(),
        },
      ]);
    }
  };

  // Other surfaces (the swipe deck's phone top bar) open the panel by event,
  // so they need no import of this widget's state.
  const openRef = useRef(handleOpen);
  openRef.current = handleOpen;
  useEffect(() => {
    const onOpen = () => openRef.current();
    window.addEventListener(OPEN_CONCIERGE_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_CONCIERGE_EVENT, onOpen);
  }, []);

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setStatus(null);

    try {
      const res = await fetch('/api/enquire', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          raia_id: 'prop-gb-rlf-000214',
          enquirer: {
            name: name.trim(),
            email: email.trim(),
            preferred_contact: 'email',
          },
          message: message.trim(),
        }),
      });

      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || 'Failed to submit enquiry');
      }

      setStatus({ success: true, msg: strings.success });
      setShowContactForm(false);
      setMessages((prev) => [
        ...prev,
        { id: generateId(), role: 'assistant', content: strings.success, timestamp: Date.now() },
      ]);
      setName('');
      setEmail('');
      setMessage('');
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Submission failed';
      setStatus({ success: false, msg: errMsg });
    } finally {
      setSubmitting(false);
    }
  };

  const topicItems = (movehomeKb as KbItem[]).slice(0, 5);

  return (
    <>
      {/* Floating Widget Trigger Button */}
      <button
        onClick={open ? () => setOpen(false) : handleOpen}
        aria-label={strings.title}
        data-open={open ? 'true' : 'false'}
        className="concierge-fab fixed bottom-6 right-6 z-50 flex items-center justify-center rounded-full bg-[var(--accent)] text-white shadow-xl transition-all hover:scale-105 active:scale-95 focus:outline-none focus:ring-2 focus:ring-[var(--accent-hover)] p-3 sm:h-12 sm:px-4 text-xs font-mono font-medium tracking-wide"
      >
        {open ? (
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        ) : (
          <>
            <span className="flex items-center justify-center sm:hidden">
              <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z"
                />
              </svg>
            </span>
            <span className="hidden sm:inline-flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-white animate-pulse" />
              <span>AI Concierge</span>
            </span>
          </>
        )}
      </button>

      {/* Chat Panel Window */}
      {open && (
        <div
          className="fixed bottom-24 right-6 z-50 flex w-88 flex-col rounded-xl border border-[var(--border)] bg-[var(--bg-card)] text-[var(--text)] shadow-2xl"
          style={{
            width: '360px',
            height: '520px',
            maxHeight: 'calc(100vh - 140px)',
          }}
        >
          {/* Header */}
          <div className="flex shrink-0 items-center justify-between rounded-t-xl bg-[var(--accent)] px-4 py-3 text-white">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-white/20 text-sm font-bold">
                M
              </div>
              <div>
                <div className="text-sm font-semibold leading-none">{strings.title}</div>
                <div className="text-[11px] text-emerald-100 mt-0.5">{strings.subtitle}</div>
              </div>
            </div>

            {/* i18n Selector */}
            <div className="flex items-center gap-1 text-xs">
              {(['en', 'th', 'ja', 'ms'] as SupportedLang[]).map((l) => (
                <button
                  key={l}
                  onClick={() => setLang(l)}
                  className={`px-1.5 py-0.5 rounded uppercase font-mono text-[10px] ${
                    lang === l ? 'bg-white text-emerald-800 font-bold' : 'text-emerald-100 hover:text-white'
                  }`}
                >
                  {l}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close concierge"
                className="ml-1 flex h-6 w-6 items-center justify-center rounded-full text-emerald-100 hover:bg-white/20 hover:text-white"
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>

          {/* Messages Feed */}
          <div ref={listRef} className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
            {messages.map((msg) => (
              <div key={msg.id} className={`flex flex-col ${msg.role === 'visitor' ? 'items-end' : 'items-start'}`}>
                <div
                  className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                    msg.role === 'visitor'
                      ? 'bg-[var(--accent)] text-white rounded-br-none'
                      : 'bg-[var(--bg-elev)] text-[var(--text)] border border-[var(--border)] rounded-bl-none'
                  }`}
                >
                  {msg.content}
                </div>
                {msg.results && (
                  <div className="mt-2 w-[88%] space-y-1.5">
                    {msg.results.map((r) => (
                      <a
                        key={r.raia_id}
                        href={r.url}
                        className="flex items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--bg-card)] p-1.5 hover:bg-[var(--bg-card-hover)] transition-colors"
                      >
                        <span className="h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-[var(--bg-elev)]">
                          {r.image && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={r.image} alt="" className="h-full w-full object-cover" loading="lazy" />
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[11px] font-semibold text-[var(--text)]">{r.title}</span>
                          <span className="block text-[11px] font-bold text-[var(--accent-hover)]">{r.price}</span>
                        </span>
                      </a>
                    ))}
                    <a href="/search" className="block px-1 text-[11px] font-medium text-[var(--accent-hover)] hover:underline">
                      {strings.browseAll} →
                    </a>
                  </div>
                )}
              </div>
            ))}

            {searching && (
              <div className="flex items-start" role="status" aria-live="polite">
                <div className="rounded-2xl rounded-bl-none border border-[var(--border)] bg-[var(--bg-elev)] px-3.5 py-2.5 text-xs text-[var(--text-dim)]">
                  {strings.searching}
                </div>
              </div>
            )}

            {/* Suggested Topic Chips */}
            {messages.length <= 2 && (
              <div className="mt-2">
                <div className="text-[10px] font-semibold text-[var(--text-faint)] uppercase tracking-wider mb-1.5">
                  {strings.topicsHeader}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {topicItems.map((item) => {
                    const localizedTopic =
                      lang !== 'en' && item.translations && item.translations[lang]?.topic
                        ? item.translations[lang]!.topic
                        : item.topic;
                    return (
                      <button
                        key={item.id}
                        onClick={() => handleTopicClick(item)}
                        className="rounded-full bg-[var(--tint-lightest)] px-3 py-1 text-[11px] font-medium text-[var(--accent-hover)] hover:bg-[var(--tint-light)] transition-colors border border-[var(--border)]"
                      >
                        {localizedTopic}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Optional Enquiry Form */}
            {showContactForm && (
              <form onSubmit={handleFormSubmit} className="mt-3 rounded-lg border border-[var(--border)] bg-[var(--bg-elev)] p-3 space-y-2 text-xs">
                <div className="font-semibold text-[var(--text)]">{strings.contactTitle}</div>

                <div>
                  <label className="block text-[10px] text-[var(--text-dim)] mb-0.5">{strings.name}</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full rounded border border-[var(--border)] px-2 py-1 text-xs bg-[var(--bg-card)] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>

                <div>
                  <label className="block text-[10px] text-[var(--text-dim)] mb-0.5">{strings.email}</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded border border-[var(--border)] px-2 py-1 text-xs bg-[var(--bg-card)] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>

                <div>
                  <label className="block text-[10px] text-[var(--text-dim)] mb-0.5">{strings.message}</label>
                  <textarea
                    rows={2}
                    required
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    className="w-full rounded border border-[var(--border)] px-2 py-1 text-xs bg-[var(--bg-card)] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>

                {status && (
                  <div className={`text-[11px] ${status.success ? 'text-emerald-600 font-medium' : 'text-red-500'}`}>
                    {status.msg}
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowContactForm(false)}
                    className="px-2 py-1 text-[11px] text-[var(--text-dim)] hover:text-[var(--text)]"
                  >
                    {strings.cancel}
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="rounded bg-[var(--accent)] px-3 py-1 text-[11px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
                  >
                    {submitting ? strings.submitting : strings.submit}
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Quick Action Button */}
          {!showContactForm && (
            <div className="px-3 py-1 border-t border-[var(--border)] bg-[var(--bg-elev)] flex justify-center">
              <button
                onClick={() => setShowContactForm(true)}
                className="text-[11px] text-[var(--accent)] hover:underline font-medium"
              >
                {strings.askHuman}
              </button>
            </div>
          )}

          {/* Input Footer */}
          <div className="shrink-0 border-t border-[var(--border)] p-3 bg-[var(--bg-card)]">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSend(input);
              }}
              className="flex items-center gap-2"
            >
              <input
                ref={inputRef}
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={strings.placeholder}
                maxLength={1000}
                className="flex-1 rounded-md border border-[var(--border)] bg-[var(--bg-card)] px-3 py-1.5 text-base sm:text-xs text-[var(--text)] outline-none focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)]"
              />
              <button
                type="submit"
                disabled={!input.trim() || searching}
                className="rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-40"
              >
                {strings.send}
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

export default MoveHomeChatWidget;