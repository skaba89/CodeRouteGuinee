/**
 * Moteur audio CodeRoute Guinée
 *
 * Architecture :
 *   - fr / en  → interface écrite normale (pas de TTS auto)
 *   - ff / man / sus / kss / gkp / lom → audio obligatoire pour :
 *       • questions d'examen
 *       • options de réponse
 *       • feedback (correct / incorrect)
 *       • navigation (suivante, précédente, soumettre)
 *
 * Implémentation :
 *   Questions : seul un enregistrement dans la langue exacte est joué automatiquement.
 *              S'il manque, on l'affiche. La voix française du navigateur n'est lue qu'à
 *              la demande, par un bouton qui annonce « français ».
 *
 *   Interface (consignes, résultat, navigation) : voix française du navigateur, car
 *              l'interface est en français.
 *
 * Choix de conception :
 *   Les langues nationales de Guinée (Pular, Malinké, Soussou, Kissi, Kpelle, Toma)
 *   n'ont pas de standard d'écriture largement répandu. L'interface textuelle
 *   reste en français pour la clarté visuelle ; l'audio permet à l'utilisateur
 *   d'entendre la question dans un format accessible même sans alphabétisation.
 */

import { type Locale, getLocale } from './i18n';

// Locales qui nécessitent l'audio pour l'accès aux questions
export const AUDIO_LOCALES: Locale[] = ['ff', 'man', 'sus', 'kss', 'gkp', 'lom'];

// Locales avec interface écrite (fr et en gardent l'interface textuelle normale)
export const TEXT_LOCALES: Locale[] = ['fr', 'en'];

/** Retourne true si la locale active nécessite le mode audio */
export function isAudioLocale(locale?: Locale): boolean {
  return AUDIO_LOCALES.includes(locale ?? getLocale());
}

// ── TTS Engine ────────────────────────────────────────────────────

let _utterance: SpeechSynthesisUtterance | null = null;
let _enabled = true;
let _player: HTMLAudioElement | null = null;
// Augmente à chaque arrêt : une lecture lancée avant ne peut plus démarrer après.
let _generation = 0;

/** Vérifie si la synthèse vocale est disponible sur ce navigateur */
export function isTTSAvailable(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

/** Active ou désactive le TTS (bouton muet) */
export function setAudioEnabled(enabled: boolean): void {
  _enabled = enabled;
  if (!enabled) stop();
  try { localStorage.setItem('cr-audio-enabled', enabled ? '1' : '0'); } catch {}
}

/** Lit l'état audio depuis localStorage */
export function getAudioEnabled(): boolean {
  try { return localStorage.getItem('cr-audio-enabled') !== '0'; } catch { return true; }
}

/**
 * Lit un texte à voix haute.
 *
 * @param text      Texte à lire (toujours en français — base commune)
 * @param options   rate : vitesse (0.7 = lent, 1.0 = normal), priority : interrompt si true
 */
export function speak(
  text: string,
  options: { rate?: number; priority?: boolean; onEnd?: () => void } = {}
): void {
  if (!isTTSAvailable() || !_enabled) {
    options.onEnd?.();
    return;
  }

  const { rate = 0.85, priority = false, onEnd } = options;

  // Interrompre la lecture en cours si prioritaire
  if (priority || window.speechSynthesis.speaking) stop();
  const run = _generation;

  // Petit délai pour laisser cancel() prendre effet
  setTimeout(() => {
    if (run !== _generation) return;
    const utt = new SpeechSynthesisUtterance(text);

    // Utiliser une voix française disponible
    const voices = window.speechSynthesis.getVoices();
    const frVoice = voices.find(v => v.lang.startsWith('fr')) ??
                    voices.find(v => v.lang.startsWith('fr-FR')) ??
                    voices[0] ?? null;
    if (frVoice) utt.voice = frVoice;

    utt.lang  = 'fr-FR';
    utt.rate  = rate;
    utt.pitch = 1.0;
    utt.volume = 1.0;

    if (onEnd) utt.onend = onEnd;

    _utterance = utt;
    window.speechSynthesis.speak(utt);
  }, priority ? 150 : 0);
}

/** Arrête la lecture en cours */
export function stop(): void {
  _generation++;
  if (isTTSAvailable()) window.speechSynthesis.cancel();
  _utterance = null;
  _player?.pause();
  _player = null;
}

/** Lit une question complète : texte + options (séquentiellement) */
export function speakQuestion(
  text: string,
  options: string[],
  opts: { rate?: number } = {}
): void {
  if (!isTTSAvailable() || !_enabled) return;

  stop();
  const letters = ['A', 'B', 'C', 'D'];
  const full = [
    text,
    ...options.map((opt, i) => `${letters[i]}. ${opt}`),
  ].join('. ');

  speak(full, { rate: opts.rate ?? 0.82, priority: true });
}

/** Lit le feedback après une réponse */
export function speakFeedback(
  correct: boolean,
  explanation?: string
): void {
  if (!isTTSAvailable() || !_enabled) return;
  const msg = correct
    ? 'Bonne réponse !'
    : `Mauvaise réponse. ${explanation ?? ''}`;
  speak(msg, { rate: 0.88, priority: true });
}

/** Lit une option individuelle au survol/focus */
export function speakOption(letter: string, text: string): void {
  if (!isTTSAvailable() || !_enabled) return;
  speak(`${letter}. ${text}`, { rate: 0.9, priority: true });
}

// ── Préchargement des voix ────────────────────────────────────────
// Les navigateurs chargent la liste des voix de façon asynchrone

let _voicesLoaded = false;

export function preloadVoices(): Promise<void> {
  if (_voicesLoaded || !isTTSAvailable()) return Promise.resolve();
  return new Promise(resolve => {
    const voices = window.speechSynthesis.getVoices();
    if (voices.length > 0) { _voicesLoaded = true; resolve(); return; }
    window.speechSynthesis.addEventListener('voiceschanged', () => {
      _voicesLoaded = true;
      resolve();
    }, { once: true });
    // Fallback si voiceschanged ne se déclenche pas
    setTimeout(resolve, 1500);
  });
}

// ── Audio pré-enregistré (Phase 2) ───────────────────────────────

export type QuestionAudioOutcome = 'playing' | 'blocked' | 'missing' | 'stopped';

/**
 * Joue l'enregistrement d'une question dans la langue demandée, et rien d'autre.
 *
 * Sources, dans l'ordre :
 *   1. audioUrl fourni par le backend (translations[locale].audio_url) ;
 *   2. convention de chemin : /audio/{locale}/{questionId}.mp3.
 *
 * Aucun repli : lire du français à la place ferait croire au candidat qu'il entend sa
 * langue. « blocked » : le navigateur exige un appui avant toute lecture.
 */
export async function playQuestionAudio(
  questionId: string,
  locale: Locale,
  audioUrl?: string | null,
): Promise<QuestionAudioOutcome> {
  stop();
  if (!_enabled) return 'stopped';
  const run = _generation;

  for (const url of [audioUrl, `/audio/${locale}/${questionId}.mp3`]) {
    if (!url) continue;
    const audio = new Audio(url);
    _player = audio;
    try {
      await audio.play();
      // La question a changé pendant le chargement : ne pas parler par-dessus la suivante.
      if (run !== _generation) { audio.pause(); return 'stopped'; }
      return 'playing';
    } catch (error) {
      if (run !== _generation) return 'stopped';
      if (error instanceof DOMException && error.name === 'NotAllowedError') return 'blocked';
    }
  }
  _player = null;
  return 'missing';
}

// ── Initialisation ────────────────────────────────────────────────
// Initialiser l'état audio depuis localStorage
if (typeof window !== 'undefined') {
  _enabled = getAudioEnabled();
  preloadVoices().catch(() => {});
}

// ── Annonces vocales du parcours (au-delà des questions) ─────────────────
//
// Un examen audio dans une interface muette reste inutilisable : un
// candidat non-lecteur doit aussi ENTENDRE les consignes, son résultat et
// les explications. Ces fonctions rendent le parcours complet audible.
//
// Même architecture que les questions : enregistrement natif si disponible
// (via audioUrl), repli automatique sur la synthèse vocale sinon.

/**
 * Annonce un texte d'interface (consigne, message, libellé).
 * @param audioUrl enregistrement natif optionnel ; repli synthèse vocale.
 */
export async function announce(text: string, audioUrl?: string | null): Promise<void> {
  if (!_enabled || !text) return;
  stop();

  if (audioUrl) {
    const audio = new Audio(audioUrl);
    _player = audio;
    const run = _generation;
    try {
      await audio.play();
      if (run !== _generation) audio.pause();
      return;  // enregistrement natif joué
    } catch {
      if (run !== _generation) return;
      // fichier absent/illisible → repli synthèse vocale
    }
  }
  speak(text, { rate: 0.88, priority: true });
}

/**
 * Annonce le RÉSULTAT de l'examen — le point le plus critique.
 * Sans cela, un candidat non-lecteur passe l'examen à l'oreille puis se
 * retrouve devant un écran « ADMIS / NON ADMIS » qu'il ne peut pas lire.
 */
export function announceResult(
  passed: boolean,
  score: number,
  total: number,
  audioUrl?: string | null,
): Promise<void> {
  const verdict = passed ? 'Félicitations, vous êtes admis.' : "Vous n'êtes pas admis.";
  const detail = `Votre score est de ${score} sur ${total}.`;
  const suite = passed
    ? 'Votre attestation est disponible.'
    : 'Vous pouvez vous entraîner et repasser l’examen.';
  return announce(`${verdict} ${detail} ${suite}`, audioUrl);
}

/** Annonce les consignes avant le démarrage de l'examen. */
export function announceInstructions(
  questionCount: number,
  durationMinutes: number,
  threshold: number,
  audioUrl?: string | null,
): Promise<void> {
  const text =
    `Examen du code de la route. ${questionCount} questions. ` +
    `Vous avez ${durationMinutes} minutes. ` +
    `Il faut ${threshold} bonnes réponses pour être admis. ` +
    `Chaque question est lue à voix haute. Bonne chance.`;
  return announce(text, audioUrl);
}

/** Annonce la navigation (numéro de question courant). */
export function announceProgress(current: number, total: number): void {
  if (!_enabled) return;
  speak(`Question ${current} sur ${total}.`, { rate: 0.95 });
}

/**
 * Annonce le bilan d'une session d'entraînement.
 * L'entraînement est le lieu où le candidat apprend SEUL : sans bilan
 * audible, un non-lecteur ne sait pas s'il progresse.
 */
export function announceTrainingSummary(
  correct: number,
  total: number,
  weakCategories: string[] = [],
): Promise<void> {
  const pct = total > 0 ? Math.round((correct / total) * 100) : 0;
  const appreciation =
    pct >= 80 ? 'Excellent.' : pct >= 60 ? 'Vous progressez.' : 'Continuez à réviser.';
  let text = `${appreciation} ${correct} bonnes réponses sur ${total}. ${pct} pour cent.`;
  if (weakCategories.length > 0) {
    text += ` À revoir : ${weakCategories.slice(0, 3).join(', ')}.`;
  }
  return announce(text);
}
