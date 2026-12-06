# Production audiovisuelle — catalogue et portes de livraison
Scope : entraînement uniquement, jamais banque officielle. Les cibles 300 photos, 120 vidéos, 50 animations, 1000 questions et sept langues sont des objectifs, pas un inventaire livré.
## Chaîne
Brief pédagogique -> scénario et validation experte -> tournage local ou simulation explicitement documentée -> montage et encodage -> contrôle FFmpeg (media_quality_audit.py) -> revue droits et provenance -> revue pédagogique -> revue linguistique native (audio) -> manifeste versionné -> publication en recette après accord.
## Manifeste
JSON {schema_version:1,scope:"training_only",assets:[...]}. Chaque asset : id stable, version positive, kind (image/video/animation/audio), topic, path relatif, sha256, source, origin (recorded/licensed/synthetic), rights_reference, official_exam_allowed:false. Audio : language (fr/ff/man/sus/kss/gkp/lom), voice_rights_reference pour voix synthétique. Reviews : technical/pedagogical/rights et linguistic pour audio, chacun {status:"approved",evidence:"référence de preuve réelle"}. Ne jamais fabriquer une approbation. Le validateur vérifie présence des références, pas leur authenticité.
## Commandes
python -m unittest discover -s scripts -p 'test_training_media_release.py'
python scripts/media_quality_audit.py --training-only /chemin/entrainement
python scripts/training_media_release.py /chemin/manifest.json /chemin/entrainement
Le deuxième et troisième contrôles sont indépendants et tous deux requis. PASS du manifeste ne prouve pas décodage, qualité ou homologation. Pas de publication automatique.
## Production par lots
P1 : échantillon de 12 photos, 6 vidéos, 3 animations et 20 questions d'entraînement ; revue de chaque scène et droits.
P2 : voix natives sur le corpus pilote dans les sept langues, prononciations, MOS >=4/5, zéro erreur critique. Préférer studio réel ; provenance synthétique documentée si utilisée.
P3 : extension progressive 100/40/15/300 puis 300/120/50/1000 avec contrôle de couverture, coût et poids des médias.
P4 : recette mobile, réseau lent, offline, versions et régression ; intégration officielle séparée, soumise à EX-01 et DNTT.
## Rollback
Conserver les versions approuvées et leurs preuves ; retirer seulement une version de diffusion non officielle selon procédure. Aucun changement de runtime, de migration, de CI ou de production dans ce lot.
