interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_API_URL?: string;
  /** "1" active les packs audio d'entraînement. Absent = désactivé. */
  readonly VITE_TRAINING_AUDIO_PACKS?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module '*.css';
