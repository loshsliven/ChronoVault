import { Bug, Check, Coffee, ExternalLink, ImagePlus, Loader2, Send, ShieldCheck, Sparkles, X } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { cvClient } from '../api/client';
import {
  APP_CHANGELOG,
  COFFEE_REDIRECT_BASE,
  FEEDBACK_API_ENDPOINT,
  FEEDBACK_WEB_URL,
  getLifetimeFreedStats,
} from '../utils/gratitude';
import { isAndroidPlatform, isMacPlatform } from '../utils/hotkeys';
import { useI18n } from '../utils/i18n';
import { formatBytesCompact } from './DashboardView';

interface AttachmentItem {
  name: string;
  mimeType: string;
  dataBase64: string;
  previewUrl: string;
}

interface FeedbackChangelogTabProps {
  appVersion: string;
}

function detectPlatformName(): string {
  if (isAndroidPlatform()) return 'Android';
  if (isMacPlatform()) return 'macOS';
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  if (/Linux/i.test(ua) && !/Android/i.test(ua)) return 'Linux';
  return 'Windows';
}

function compressImage(file: File): Promise<AttachmentItem> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        const maxDim = 1600;
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          const ratio = Math.min(maxDim / w, maxDim / h);
          w = Math.round(w * ratio);
          h = Math.round(h * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas unavailable'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const outMime = file.type === 'image/png' && file.size < 900_000 ? 'image/png' : 'image/jpeg';
        const dataUrl = canvas.toDataURL(outMime, 0.84);
        const dataBase64 = dataUrl.split(',')[1] || '';
        resolve({
          name: (file.name || 'screenshot').replace(/\.[^.]+$/, ''),
          mimeType: outMime,
          dataBase64,
          previewUrl: dataUrl,
        });
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export function FeedbackChangelogTab({ appVersion }: FeedbackChangelogTabProps) {
  const { lang } = useI18n();
  const isBg = lang === 'bg';
  const platform = useMemo(() => detectPlatformName(), []);
  const lifetime = useMemo(() => getLifetimeFreedStats(), []);

  const [mode, setMode] = useState<'change' | 'bug'>('change');
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [contact, setContact] = useState('');
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [feedbackStatus, setFeedbackStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const starterChips =
    mode === 'bug'
      ? isBg
        ? ['Нещо изглежда счупено на екрана', 'Проблем при сканиране на папка', 'Проблем с Дубликати / Подобни']
        : ['Something looks off on my screen', 'Folder scan or thumbnail issue', 'Duplicates / Similar Shots bug']
      : isBg
        ? ['По-бързо чистене на снимки', 'Нов филтър или клавишна комбинация', 'Подобрение за Android']
        : ['Add a faster cleanup workflow', 'New filter or keyboard shortcut', 'Android UX improvement'];

  const handleFiles = async (files: FileList | null) => {
    if (!files || !files.length) return;
    const valid = Array.from(files).filter((f) => f.type.startsWith('image/'));
    const room = Math.max(0, 3 - attachments.length);
    const toProcess = valid.slice(0, room);
    const results: AttachmentItem[] = [];
    for (const f of toProcess) {
      try {
        results.push(await compressImage(f));
      } catch {
        // ignore single unreadable image
      }
    }
    if (results.length) {
      setAttachments((prev) => [...prev, ...results].slice(0, 3));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() && !details.trim()) {
      setFeedbackStatus({
        kind: 'err',
        text: isBg ? 'Моля, опиши идеята или проблема преди изпращане.' : 'Please describe your idea or bug before submitting.',
      });
      return;
    }
    setSubmitting(true);
    setFeedbackStatus(null);
    try {
      const res = await fetch(FEEDBACK_API_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: mode,
          title: title.trim(),
          details: details.trim(),
          platform,
          language: isBg ? 'BG' : 'EN',
          contact: contact.trim(),
          version: `v${appVersion}`,
          attachments: attachments.map((a) => ({
            name: a.name,
            mimeType: a.mimeType,
            dataBase64: a.dataBase64,
          })),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (res.ok && data.ok) {
        setFeedbackStatus({
          kind: 'ok',
          text: isBg
            ? 'Благодарим ти! Изпратено е директно при Крис.'
            : 'Thank you! Sent straight to Chris — I read every submission.',
        });
        setTitle('');
        setDetails('');
        setAttachments([]);
      } else {
        setFeedbackStatus({
          kind: 'err',
          text: data.error || (isBg ? 'Неуспешно изпращане. Опитай отново.' : 'Could not send right now. Please try again.'),
        });
      }
    } catch {
      setFeedbackStatus({
        kind: 'err',
        text: isBg
          ? 'Нямаш интернет връзка или сървърът не отговаря. Може да отвориш уеб формата.'
          : 'Offline or server unreachable. You can also open the web form when online.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* 1. Interactive Dual-Action Feedback Hub */}
      <div className="p-4 rounded-xl bg-cv-bg border border-cv-border space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-sm font-bold text-cv-text">
              {isBg ? 'Предложи промяна или докладвай проблем' : 'Request a Change or Report a Bug'}
            </div>
            <div className="text-[11px] text-cv-muted mt-0.5">
              {isBg
                ? 'Избери действие по-долу, напиши текст и по желание прикачи скрийншот.'
                : 'Pick an action below, write a quick note, and optionally attach screenshots.'}
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              void cvClient
                .openExternalUrl(`${FEEDBACK_WEB_URL}?type=${mode}&platform=${encodeURIComponent(platform)}`)
                .catch(() => {})
            }
            className="text-[10.5px] text-cv-muted hover:text-cv-accent inline-flex items-center gap-1 shrink-0"
          >
            <span>{isBg ? 'В браузър' : 'Web form'}</span>
            <ExternalLink className="w-3 h-3" />
          </button>
        </div>

        {/* Interactive Suggested Action Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => setMode('change')}
            className={`relative p-3 rounded-xl border text-left transition flex items-start gap-2.5 ${
              mode === 'change'
                ? 'bg-cv-accent/15 border-cv-accent text-cv-text shadow-sm'
                : 'bg-cv-panel border-cv-border text-cv-muted hover:border-cv-muted hover:text-cv-text'
            }`}
          >
            <div
              className={`p-2 rounded-lg shrink-0 ${
                mode === 'change' ? 'bg-cv-accent/25 text-cv-accent' : 'bg-cv-elevated text-cv-muted'
              }`}
            >
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0 pr-5">
              <div className="font-semibold text-xs text-cv-text">
                {isBg ? 'Предложи промяна' : 'Request a Change'}
              </div>
              <div className="text-[10.5px] text-cv-muted leading-snug mt-0.5">
                {isBg ? 'Нова функция, удобство или по-бързо чистене' : 'New feature, cleanup bucket, or UX tweak'}
              </div>
            </div>
            {mode === 'change' && (
              <span className="absolute top-2.5 right-2.5 w-4 h-4 rounded-full bg-emerald-500 text-white flex items-center justify-center">
                <Check className="w-2.5 h-2.5" />
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setMode('bug')}
            className={`relative p-3 rounded-xl border text-left transition flex items-start gap-2.5 ${
              mode === 'bug'
                ? 'bg-amber-500/15 border-amber-500 text-cv-text shadow-sm'
                : 'bg-cv-panel border-cv-border text-cv-muted hover:border-cv-muted hover:text-cv-text'
            }`}
          >
            <div
              className={`p-2 rounded-lg shrink-0 ${
                mode === 'bug' ? 'bg-amber-500/25 text-amber-400' : 'bg-cv-elevated text-cv-muted'
              }`}
            >
              <Bug className="w-4 h-4" />
            </div>
            <div className="min-w-0 pr-5">
              <div className="font-semibold text-xs text-cv-text">
                {isBg ? 'Докладвай проблем (Бъг)' : 'Report a Bug'}
              </div>
              <div className="text-[10.5px] text-cv-muted leading-snug mt-0.5">
                {isBg ? 'Грешка, забиване или счупен екран' : 'Glitch, crash, or unexpected behavior'}
              </div>
            </div>
            {mode === 'bug' && (
              <span className="absolute top-2.5 right-2.5 w-4 h-4 rounded-full bg-emerald-500 text-white flex items-center justify-center">
                <Check className="w-2.5 h-2.5" />
              </span>
            )}
          </button>
        </div>

        {/* Starter suggestion chips */}
        <div className="flex flex-wrap gap-1.5">
          {starterChips.map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => setTitle(chip)}
              className="px-2.5 py-1 rounded-full text-[10.5px] bg-cv-panel border border-cv-border hover:border-cv-accent text-cv-muted hover:text-cv-text transition"
            >
              + {chip}
            </button>
          ))}
        </div>

        {mode === 'change' && (
          <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-cv-panel border border-cv-border text-[10.5px] text-cv-muted">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>
              {isBg
                ? 'ChronoVault е чисто приложение за подреждане и чистене на дубликати (без фото-редакция).'
                : 'ChronoVault is a pure photo organizer & duplicate cleaner (no photo editing).'}
            </span>
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={140}
              placeholder={
                mode === 'bug'
                  ? isBg
                    ? 'Кратко описание на проблема…'
                    : 'Short summary of the bug…'
                  : isBg
                    ? 'Кратко заглавие на идеята…'
                    : 'Short summary of your idea…'
              }
              className="w-full px-3 py-2 rounded-xl bg-cv-panel border border-cv-border text-xs text-cv-text placeholder:text-cv-muted focus:outline-none focus:border-cv-accent"
            />
            <input
              type="text"
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              maxLength={120}
              placeholder={isBg ? 'Контакт (по желание)' : 'Optional contact (email / Reddit / GitHub)'}
              className="w-full px-3 py-2 rounded-xl bg-cv-panel border border-cv-border text-xs text-cv-text placeholder:text-cv-muted focus:outline-none focus:border-cv-accent"
            />
          </div>

          <textarea
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            maxLength={4000}
            rows={3}
            placeholder={
              mode === 'bug'
                ? isBg
                  ? 'Какво се случи и какво очакваше? Прикачи скрийншот по-долу, ако можеш.'
                  : 'What happened vs. what you expected? Attach a screenshot below if you have one.'
                : isBg
                  ? 'Опиши идеята си — как би ти спестила време?'
                  : 'Describe your idea — how would this save you time?'
            }
            className="w-full px-3 py-2 rounded-xl bg-cv-panel border border-cv-border text-xs text-cv-text placeholder:text-cv-muted focus:outline-none focus:border-cv-accent resize-y"
          />

          {/* Image / Screenshot Picker */}
          <div className="space-y-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                void handleFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <button
                type="button"
                disabled={attachments.length >= 3}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cv-panel border border-dashed border-cv-border hover:border-cv-accent text-[11px] text-cv-text transition disabled:opacity-40"
              >
                <ImagePlus className="w-3.5 h-3.5 text-cv-accent" />
                <span>
                  {isBg
                    ? `Прикачи скрийншот (${attachments.length}/3)`
                    : `Attach screenshots (${attachments.length}/3)`}
                </span>
              </button>
              <span className="text-[10px] text-cv-muted">
                {isBg
                  ? `Платформа: ${platform} · v${appVersion} · Изпраща само написаното`
                  : `Platform: ${platform} · v${appVersion} · Sends only what you write & attach`}
              </span>
            </div>

            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {attachments.map((att, idx) => (
                  <div
                    key={`${att.name}-${idx}`}
                    className="relative w-16 h-16 rounded-lg overflow-hidden border border-cv-border bg-black"
                  >
                    <img src={att.previewUrl} alt={att.name} className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                      className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/80 text-white flex items-center justify-center hover:bg-rose-600"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
            <div className="text-[11px]">
              {feedbackStatus && (
                <span className={feedbackStatus.kind === 'ok' ? 'text-emerald-400 font-medium' : 'text-rose-400 font-medium'}>
                  {feedbackStatus.text}
                </span>
              )}
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cv-accent hover:brightness-110 text-white font-semibold text-xs shadow-sm transition disabled:opacity-50"
            >
              {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              <span>
                {submitting
                  ? isBg
                    ? 'Изпращане…'
                    : 'Sending…'
                  : mode === 'bug'
                    ? isBg
                      ? 'Изпрати сигнал за проблем'
                      : 'Submit Bug Report'
                    : isBg
                      ? 'Изпрати предложение'
                      : 'Submit Change Request'}
              </span>
            </button>
          </div>
        </form>
      </div>

      {/* 2. Warm Human About & Support (Chris) */}
      <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-2.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="font-bold text-cv-text text-xs">
            {isBg ? 'За ChronoVault & Подкрепа' : 'About ChronoVault & Support'}
          </div>
          {lifetime.bytes > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 font-mono text-[10.5px] font-semibold">
              {isBg ? 'Освободено: ' : 'Lifetime freed: '}
              {formatBytesCompact(lifetime.bytes)}
            </span>
          )}
        </div>
        <p className="text-[11.5px] text-cv-text/90 leading-relaxed">
          {isBg
            ? 'Създадено от Крис — независим разработчик, който търсеше бърз и личен начин за чистене на хиляди семейни снимки без абонаменти, реклами или качване в облака. Безплатно завинаги.'
            : 'Built by Chris — an indie developer who needed a fast, private way to clean thousands of family photos without subscriptions, ads, or cloud uploads. Free forever.'}
        </p>
        <button
          type="button"
          onClick={() => void cvClient.openExternalUrl(`${COFFEE_REDIRECT_BASE}?src=app_settings`).catch(() => {})}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold text-xs transition shadow-sm"
        >
          <Coffee className="w-3.5 h-3.5" />
          <span>{isBg ? 'Почерпи Крис с кафе (Ko-fi)' : 'Buy Chris a coffee (Ko-fi)'}</span>
        </button>
      </div>

      {/* 3. In-App Changelog Timeline */}
      <div className="p-4 rounded-xl bg-cv-bg border border-cv-border space-y-3">
        <div className="flex items-center justify-between">
          <div className="font-bold text-cv-text text-xs">
            {isBg ? 'История на промените (Changelog)' : 'Changelog & Release Notes'}
          </div>
          <span className="font-mono text-[10.5px] text-cv-muted">v{appVersion}</span>
        </div>
        <div className="space-y-2.5">
          {APP_CHANGELOG.map((rel) => (
            <div
              key={rel.version}
              className="p-3 rounded-xl bg-cv-panel border border-cv-border space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-xs text-cv-text">v{rel.version}</span>
                  {(isBg ? rel.badgeBg : rel.badgeEn) && (
                    <span className="px-1.5 py-0.5 rounded-full text-[9.5px] font-semibold bg-cv-accent/15 text-cv-accent border border-cv-accent/35">
                      {isBg ? rel.badgeBg : rel.badgeEn}
                    </span>
                  )}
                </div>
                <span className="font-mono text-[10px] text-cv-muted">{rel.date}</span>
              </div>
              <ul className="space-y-1 pl-3.5 list-disc text-[11px] text-cv-muted leading-relaxed">
                {(isBg ? rel.itemsBg : rel.itemsEn).map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
