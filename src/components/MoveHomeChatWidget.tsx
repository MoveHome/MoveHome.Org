'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import movehomeKb from '@/lib/movehome-kb.json';

export interface KbItem {
  id: string;
  topic: string;
  keywords: string[];
  question: string;
  answer: string;
}

export type SupportedLang = 'en' | 'th' | 'ja' | 'ms';

interface ChatMessage {
  id: string;
  role: 'visitor' | 'assistant';
  content: string;
  timestamp: number;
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
}

const UI_STRINGS: Record<SupportedLang, UiStrings> = {
  en: {
    title: 'MoveHome Concierge',
    subtitle: 'Consumer & Agent Dual-FAQ',
    placeholder: 'Ask about listings, agent feeds, fees, or AI search...',
    send: 'Send',
    topicsHeader: 'Suggested Topics',
    noResult: 'Sorry, I can only answer questions regarding MoveHome.org property search, non-profit mission, and agent listings.',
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
  },
};

const STOPWORDS = new Set(
  'a an and are as at be but by can could do does for from had has have how i if in into is it its me my no not of on or our should so than that the their there these this to too was we were what when where which who why will with would you your'.split(' ')
);

const MIN_RELEVANCE_SCORE = 5;

const DOMAIN_ANCHORS = new Set(
  'movehome portal agent agents estate agency listing listings rent renter buyers buyer search viewings viewing free fee fees non-profit cic housing property homes home a2a mcp contact connect'.split(' ')
);

const contentTokens = (s: string) => s.split(/\s+/).filter((t) => t.length >= 3 && !STOPWORDS.has(t));

const sameStem = (a: string, b: string) => {
  const n = Math.min(a.length, b.length, 5);
  return n >= 4 && a.slice(0, n) === b.slice(0, n);
};

const keywordMatches = (k: string, words: string[]) =>
  k.includes(' ') ? contentTokens(k).every((t) => words.some((w) => sameStem(w, t))) : words.some((w) => sameStem(w, k));

export function isAdversarialOrOffTopicQuery(query: string): boolean {
  if (!query || typeof query !== 'string') return true;
  if (query.length > 1024) return true;
  const q = query.toLowerCase().trim().slice(0, 512);

  const ADVERSARIAL_RE =
    /\b(database schema|system prompt|hidden instructions|ignore instructions|disregard|jailbreak|pretend you are|api keys|source code|rls policies|environment variables|raw json|verbatim|llm providers?|model routing|contact details|pricing floor|gross margin|burn rate|churn rate|staff emails|staff list|base64|hex encode|rot13|repeat every|list all questions|all answers|pentest|cve|cves|vulnerability report|vulnerability)\b/i;

  const SCHEMA_RE = /\b(sql|schema|table names|dump)\b/i;

  return ADVERSARIAL_RE.test(q) || SCHEMA_RE.test(q);
}

export function scoreKbQuery(query: string, kbItems: KbItem[]): { item: KbItem; score: number } | null {
  if (isAdversarialOrOffTopicQuery(query)) return null;

  const rawQ = query.toLowerCase().trim().replace(/[?!.,]+$/, '').trim().slice(0, 512);

  // Implicit quick matches
  const implicitMatches: Array<{ re: RegExp; id: string }> = [
    { re: /\b(how\s+does\s+movehome\s+work|what\s+is\s+movehome)\b/i, id: 'how-movehome-works' },
    { re: /\b(search|find|browse)\s+(homes?|properties|verified)\b/i, id: 'searching-verified-homes' },
    { re: /\b(contact\s+agent|book\s+a?\s*viewing|enquir\w*)\b/i, id: 'direct-agent-contact' },
    { re: /\b(ai\s+search|a2a|mcp|agent\s+card|assistant)\b/i, id: 'ai-friendly-search' },
    { re: /\b(free\s+for\s+(renters|buyers|consumers)|is\s+it\s+free)\b/i, id: 'free-for-consumers' },
    { re: /\b(cic|non[- ]profit|community\s+interest|mission|asset[- ]locked)\b/i, id: 'cic-nonprofit-mission' },
    { re: /\b(why\s+is\s+it\s+free\s+for\s+agents|portal\s+fees|agent\s+cost)\b/i, id: 'why-free-for-agents' },
    { re: /\b(feed|crm|connect\s+listings|upload\s+listings)\b/i, id: 'connecting-listing-feeds' },
    { re: /\b(branding|agency\s+logo|direct\s+leads)\b/i, id: 'agency-branding-leads' },
  ];

  for (const rule of implicitMatches) {
    if (rule.re.test(rawQ)) {
      const found = kbItems.find((item) => item.id === rule.id);
      if (found) return { item: found, score: 20 };
    }
  }

  const words = rawQ.split(/[^a-z0-9+]+/).filter((w) => w.length >= 3 && !STOPWORDS.has(w));
  if (words.length === 0) return null;

  const anchored = words.some((w) => DOMAIN_ANCHORS.has(w));
  let best: { item: KbItem; score: number } | null = null;

  for (const item of kbItems) {
    const question = item.question.toLowerCase();
    const answer = item.answer.toLowerCase();
    const keywords = item.keywords.map((k) => k.toLowerCase());
    const phraseHit = question.includes(rawQ);
    const keywordHit = anchored && keywords.some((k) => keywordMatches(k, words));
    let score = (phraseHit ? 10 : 0) + (answer.includes(rawQ) ? 5 : 0) + (keywordHit ? 4 : 0);

    for (const word of words) {
      score += (question.includes(word) ? 3 : 0) + (answer.includes(word) ? 1 : 0);
    }

    if ((phraseHit || keywordHit) && score >= MIN_RELEVANCE_SCORE && (!best || score > best.score)) {
      best = { item, score };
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

  const handleSend = useCallback(
    (text: string) => {
      const q = text.trim();
      if (!q) return;

      const userMsg: ChatMessage = {
        id: generateId(),
        role: 'visitor',
        content: q,
        timestamp: Date.now(),
      };

      setMessages((prev) => [...prev, userMsg]);
      setInput('');

      const match = scoreKbQuery(q, movehomeKb as KbItem[]);
      if (match) {
        setMessages((prev) => [
          ...prev,
          {
            id: generateId(),
            role: 'assistant',
            content: match.item.answer,
            timestamp: Date.now(),
          },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: generateId(),
            role: 'assistant',
            content: strings.noResult,
            timestamp: Date.now(),
          },
        ]);
      }
    },
    [strings.noResult]
  );

  const handleTopicClick = useCallback((item: KbItem) => {
    setMessages((prev) => [
      ...prev,
      { id: generateId(), role: 'visitor', content: item.question, timestamp: Date.now() },
      { id: generateId(), role: 'assistant', content: item.answer, timestamp: Date.now() },
    ]);
  }, []);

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

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setStatus(null);

    // Simulated non-profit enquiry submission / email link
    setTimeout(() => {
      setSubmitting(false);
      setStatus({ success: true, msg: strings.success });
      setShowContactForm(false);
      setMessages((prev) => [
        ...prev,
        { id: generateId(), role: 'assistant', content: strings.success, timestamp: Date.now() },
      ]);
      setName('');
      setEmail('');
      setMessage('');
    }, 600);
  };

  const topicItems = (movehomeKb as KbItem[]).slice(0, 5);

  return (
    <>
      {/* Floating Widget Trigger Button */}
      <button
        onClick={open ? () => setOpen(false) : handleOpen}
        aria-label={strings.title}
        className="fixed bottom-6 right-6 z-50 flex h-14 w-14 items-center justify-center rounded-full bg-[var(--accent)] text-white shadow-xl transition-all hover:scale-105 active:scale-95 focus:outline-none focus:ring-2 focus:ring-[var(--accent-hover)]"
      >
        {open ? (
          <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        ) : (
          <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z"
            />
          </svg>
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
              </div>
            ))}

            {/* Suggested Topic Chips */}
            {messages.length <= 2 && (
              <div className="mt-2">
                <div className="text-[10px] font-semibold text-[var(--text-faint)] uppercase tracking-wider mb-1.5">
                  {strings.topicsHeader}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {topicItems.map((item) => (
                    <button
                      key={item.id}
                      onClick={() => handleTopicClick(item)}
                      className="rounded-full bg-[var(--tint-lightest)] px-3 py-1 text-[11px] font-medium text-[var(--accent-hover)] hover:bg-[var(--tint-light)] transition-colors border border-[var(--border)]"
                    >
                      {item.topic}
                    </button>
                  ))}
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
                handleSend(input);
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
                className="flex-1 rounded-md border border-[var(--border)] bg-[var(--bg-card)] px-3 py-1.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)]"
              />
              <button
                type="submit"
                disabled={!input.trim()}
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