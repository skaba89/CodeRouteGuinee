# CodeRoute Guinée — C11/C12 design premium DSIG Consulting
Proposition de cadrage 2026-12-06, non homologuée.
## Direction
Institutionnel contemporain, vert #087F5B, nuit #101827, or #E8BE63, violet DSIG #6D28D9, surface #F8FAFC, danger #DC2626. Or décoratif uniquement si contraste insuffisant. Signature discrète « Une solution DSIG Consulting ». Aucun sceau officiel ni partenariat non approuvé. Icônes SVG, typographie système ou police locale autorisée, clair/sombre, sans emoji décoratifs.
## Parcours
Public : accueil, information, vérification certificat. Candidat : connexion, inscription, identité, réservation, paiement, convocation, entraînement séparé, examen, résultat. Centre : planning, contrôle QR, postes, incidents, Edge. Auto-école : élèves et progression. DNTT : tableau de bord territorial, filtres, rapports, audit et alertes. Administration : banque, homologation, finance et rôles.
## Plan avant implémentation
Inventorier routes, styles, composants, captures authentifiées et tests existants. Proposer trois directions visuelles puis sélectionner une. Lot UI-A : tokens CSS isolés et composants primitifs (bouton, champ, carte, focus, état). UI-B : accueil/connexion sans changement auth. UI-C : shell et dashboards par rôle. UI-D : parcours candidat hors examen. UI-E : centre et DNTT. UI-F : écran examen après EX-01 et validation explicite ; aucun changement timer, autosave, correction, gardes, permissions ou API. Fichiers exacts à confirmer à l'inventaire avant code.
## Critères
Responsive 360/390/768/1024/1440 px, clavier, focus visible, contrastes WCAG AA vérifiés, lecteur d'écran, zoom 200 %, reduced motion, chargement/erreur/vide, réseau lent. Aucun contenu officiel de démonstration présenté comme homologué. Pas de correction exposée. Tests visuels et E2E par rôle, typecheck/build, comparaison des contrats, contrôle du poids des assets. Aucun ajout de dépendance sans justification.
## Risques et rollback
Styles globaux, sélecteurs E2E, contrastes, latence, distraction en examen : isoler tokens/composants, préserver sélecteurs ou les migrer avec preuves, captures et tests authentifiés. Revert du lot visuel sans modifier données ou backend. Pas de fusion/déploiement sans accord.
