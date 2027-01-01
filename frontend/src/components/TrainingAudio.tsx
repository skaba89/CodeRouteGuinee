/** Interface des packs audio d'entraînement. Affichée seulement si l'option est activée. */
import { useEffect, useRef, useState } from 'react';
import { SUPPORTED_LOCALES, type Locale } from '../i18n';
import {
  PackError, clipsFor, installPack, installedPack, onPurge, purgePacks,
  type InstalledPack, type PackErrorCode,
} from '../trainingAudioPack';

const MESSAGES: Record<PackErrorCode, string> = {
  not_available: 'Aucun audio approuvé dans cette langue pour le moment. Les questions restent affichées en français.',
  offline: 'Téléchargement interrompu. Réessayez avec du réseau : il reprendra où il s’est arrêté.',
  invalid_pack: 'Ce pack audio est invalide. Il n’a pas été installé.',
  corrupt_file: 'Un fichier audio est abîmé. Il ne sera pas lu. Téléchargez le pack de nouveau.',
  storage_full: 'Espace insuffisant sur cet appareil. Le pack n’a pas été installé.',
  older_version: 'Le pack proposé est plus ancien que le vôtre. Le vôtre est conservé.',
  unsupported: 'Ce navigateur ne permet pas l’audio hors ligne.',
};

const codeOf = (error: unknown): PackErrorCode => (error instanceof PackError ? error.code : 'unsupported');
const languageName = (locale: Locale) => SUPPORTED_LOCALES.find(l => l.code === locale)?.label ?? locale;

export function TrainingPackPanel({ locale }: { locale: Locale }) {
  const [pack, setPack] = useState<InstalledPack | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    let current = true;
    setPack(null); setMessage('');
    installedPack(locale)
      .then(found => { if (current) setPack(found); })
      .catch(error => { if (current) setMessage(MESSAGES[codeOf(error)]); });
    const off = onPurge(() => abort.current?.abort());
    return () => { current = false; off(); abort.current?.abort(); };
  }, [locale]);

  async function install() {
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true); setMessage('Téléchargement…');
    try {
      const installed = await installPack(
        locale, (done, total) => { if (!controller.signal.aborted) setMessage(`Téléchargement : ${done} sur ${total}`); },
        controller.signal);
      if (controller.signal.aborted) return;
      setPack(installed); setMessage('Audio prêt, même sans réseau.');
    } catch (error) {
      if (!controller.signal.aborted) setMessage(MESSAGES[codeOf(error)]);
    } finally { setBusy(false); }
  }

  async function remove() {
    await purgePacks(locale);
    setPack(null); setMessage('Audio de cette langue supprimé de cet appareil.');
  }

  return (
    <div className="card" style={{ marginBottom: 16 }} data-testid="training-audio-panel">
      <div className="card-header"><span className="card-title">Audio en {languageName(locale)}</span></div>
      <p style={{ fontSize: 13, color: 'var(--ink2)', margin: '0 0 12px' }}>
        {pack
          ? `${pack.questions} question(s) audio, version ${pack.version}.${pack.synthetic ? ' Voix de synthèse.' : ''}`
          : 'Téléchargez l’audio pour écouter les questions, même sans réseau.'}
      </p>
      <div className="actions">
        <button type="button" className="btn-primary" onClick={() => { void install(); }} disabled={busy}>
          {pack ? 'Mettre à jour l’audio' : 'Télécharger l’audio'}
        </button>
        {pack && !busy && (
          <button type="button" className="secondary-button" onClick={() => { void remove(); }}>Supprimer l’audio</button>
        )}
      </div>
      <p role="status" style={{ fontSize: 13, margin: '10px 0 0' }}>{message}</p>
    </div>
  );
}

/** Lecture à la demande : la question puis toutes les options, toujours dans le même ordre. */
export function TrainingQuestionAudio({ locale, text, options }: { locale: Locale; text: string; options: string[] }) {
  const [clips, setClips] = useState<Blob[] | null>(null);
  const [message, setMessage] = useState('');
  const [playing, setPlaying] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);
  const player = useRef<HTMLAudioElement | null>(null);
  const content = JSON.stringify([text, ...options]);

  function stop() {
    const audio = player.current;
    player.current = null;
    if (audio) { audio.onended = null; audio.onerror = null; audio.pause(); URL.revokeObjectURL(audio.src); }
    setPlaying(null); setPaused(false);
  }

  useEffect(() => {
    let current = true;
    setClips(null); setMessage('');
    clipsFor(locale, text, options)
      .then(found => {
        if (!current) return;
        setClips(found);
        if (!found) setMessage(`Pas d’audio en ${languageName(locale)} pour cette question.`);
      })
      .catch(error => { if (current) setMessage(MESSAGES[codeOf(error)]); });
    return () => { current = false; stop(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- le contenu remplace le tableau d'options
  }, [locale, content]);

  function play(index: number, last: number) {
    stop();
    if (!clips) return;
    const audio = new Audio(URL.createObjectURL(clips[index]));
    player.current = audio;
    setPlaying(index);
    const failed = () => { if (player.current === audio) { stop(); setMessage('Lecture impossible sur cet appareil.'); } };
    audio.onended = () => { if (index < last) play(index + 1, last); else stop(); };
    audio.onerror = failed;
    audio.play().catch(failed);
  }

  function togglePause() {
    const audio = player.current;
    if (!audio) return;
    if (audio.paused) { void audio.play().catch(() => stop()); setPaused(false); } else { audio.pause(); setPaused(true); }
  }

  if (!clips) return <p role="status" style={{ fontSize: 13, color: 'var(--muted)' }}>{message}</p>;
  return (
    <div role="group" aria-label={`Audio en ${languageName(locale)}`} data-testid="training-question-audio"
      data-playing={playing ?? ''} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
      <button type="button" className="btn-primary btn-sm" onClick={() => play(0, clips.length - 1)}>Tout écouter</button>
      <button type="button" className="secondary-button btn-sm" onClick={() => play(0, 0)}>Question</button>
      {options.map((_, i) => (
        <button key={i} type="button" className="secondary-button btn-sm" onClick={() => play(i + 1, i + 1)}
          aria-label={`Écouter la réponse ${String.fromCharCode(65 + i)}`}>{String.fromCharCode(65 + i)}</button>
      ))}
      {playing !== null && (
        <button type="button" className="secondary-button btn-sm" onClick={togglePause}>{paused ? 'Reprendre' : 'Pause'}</button>
      )}
      <span role="status" style={{ fontSize: 13 }}>{message}</span>
    </div>
  );
}
