# Pack audio d'entraînement hors ligne, format 1

Entraînement uniquement. Aucun pack réel n'existe : aucune voix utilisable commercialement n'a été
trouvée pour les six langues (voir `docs/language-ai/v1/LICENSE-EVIDENCE.md` dans dsig-ai-gateway).

## Fabrication

```
python scripts/training_audio_pack.py manifeste.json plan.json medias/ sortie/pack --training-only
```

1. `training_media_batch` contrôle le lot : droits, quatre revues, décodage FFmpeg, inventaire strict.
2. Le plan associe chaque texte français affiché à un clip pour la question et **un pour chaque option**.
3. Le pack est écrit dans un dossier temporaire puis renommé. Un échec ne laisse rien. Rien n'est publié.

Plan : `{pack_id, version, language, items: [{text, options, clips: {question, A, B, …}}]}`.
Tout autre champ est refusé, donc aussi `correct_answer` et `explanation`.

## Contenu de `pack.json`

| Champ | Sens |
|---|---|
| `schema_version`, `scope` | `1`, `training_only` |
| `pack_id`, `version` | identité ; revenir en arrière = republier l'ancien contenu avec une version supérieure |
| `locale` | variante exacte : `sus-Latn`, `fuf-Latn`, `emk-Latn`, `kqs-Latn`, `gkp-Latn`, `tod-Latn`, `fra-Latn` |
| `synthetic` | au moins une voix de synthèse : l'interface doit le dire |
| `items[].text_sha256` | SHA-256 du JSON compact `[texte, option A, option B, …]` en UTF-8 |
| `items[].clips[]` | `role`, `path`, `sha256`, `bytes`, `mime` |

Si le texte ou l'ordre des options change, l'empreinte ne correspond plus et l'audio n'est pas joué.
Limites : 500 questions, 60 Mio.

## Limites connues

- Pas de signature : l'intégrité repose sur HTTPS, la même origine et les empreintes. Une signature sera
  nécessaire si un centre redistribue le pack.
- Le manifeste vérifie la présence des revues, pas leur authenticité.
- CodeRoute utilise `kss` et `lom` pour `kqs-Latn` et `tod-Latn`. Variantes à confirmer par un linguiste.
- Le banc DSIG AI Gateway produira le manifeste d'entrée quand une voix sera autorisée.

## Retour arrière

Annuler la PR : aucun script existant, aucune route et aucune donnée ne sont modifiés.
