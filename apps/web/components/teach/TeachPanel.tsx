'use client';

import { useState } from 'react';
import type { TeachPreview } from '@orbit/shared';
import { api, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { Composer } from '@/components/ui/Convo';
import { Glass } from '@/components/ui/Ui';
import { TeachCard } from './TeachCard';
import './teach.css';

/** Teach Orbit: say what changed in your own words (type or hold the mic), see it, then Save. */
export function TeachPanel({ onSaved }: { onSaved?: () => void }) {
  const { t, lang } = useI18n();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<TeachPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [spoken, setSpoken] = useState(false);

  async function go() {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError(null);
    setPreview(null);
    try {
      setPreview(await api<TeachPreview>('/teach', { body: { text: text.trim(), source: spoken ? 'voice' : 'app', language: lang } }));
    } catch (err) {
      setError((err as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Glass className="tc-box" data-testid="teach-panel">
      <h2>{t('teach.title')}</h2>
      <p>{t('teach.hint')}</p>
      <Composer testId="teach" value={text} onChange={(v) => { setText(v); if (!v) setSpoken(false); }} onSend={go} onListening={(on) => on && setSpoken(true)} lang={lang} busy={busy} label={t('teach.title')} placeholder={t('teach.placeholder')} />
      {error && <p className="u-err">{error}</p>}
      {preview && <TeachCard key={preview.id} id={preview.id} initial={preview} onDone={() => { setText(''); onSaved?.(); }} />}
    </Glass>
  );
}
