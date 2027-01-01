interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_API_URL?: string;
  /** "1" active les packs audio d'entraînement. Absent = désactivé. */
  readonly VITE_TRAINING_AUDIO_PACKS?: string;
  /** Clés publiques Ed25519 brutes (hex, 32 octets), 1 active + 1 transition. */
  readonly VITE_TRAINING_AUDIO_SIGNING_KEYS?: string;
  /** Version minimale des packs signés; entier positif. */
  readonly VITE_TRAINING_AUDIO_MIN_SIGNED_VERSION?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module '*.css';
