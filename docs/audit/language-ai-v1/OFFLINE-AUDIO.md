# Audio d'entraînement hors ligne (L07)

Entraînement uniquement. **Désactivé** : il faut construire le frontal avec `VITE_TRAINING_AUDIO_PACKS=1`.
L'examen, ses règles, son audio et l'authentification ne changent pas.

## Comportement quand l'option est activée

- En langue nationale, l'écran d'entraînement propose de télécharger l'audio, puis de l'écouter à la demande.
- Chaque fichier est vérifié avant la mise en cache et de nouveau avant la lecture.
- Une coupure n'installe rien ; la reprise garde les fichiers déjà vérifiés.
- Un nouveau pack remplace l'ancien seulement une fois complet. Une version plus ancienne est refusée.
- Pas d'audio exact : un message le dit. La voix française n'est plus utilisée à la place sur cet écran.
- La déconnexion volontaire efface l'audio de l'appareil.

Pack servi par le même site sous `/training-audio/<locale>/`, format : `OFFLINE-PACK-FORMAT.md` (lot L06).

## À régler avant toute activation

1. **Aucune voix autorisée** pour les six langues à ce jour. Il n'existe aucun pack réel.
2. **nginx (`docker-compose.prod.yml`) : corrigé dans le dépôt, non déployé.** Il interdisait tout son et
   servait `sw.js` avec une CSP bloquante. Le déploiement VPS passe par Caddy, sans ce blocage. Un média
   hébergé sur un autre domaine (`MEDIA_PUBLIC_BASE_URL`) devra être ajouté à `media-src`.
3. **Recharger la page sans réseau interrompt l'entraînement** : la session est gardée, mais rien de
   protégé ne s'affiche avant que le serveur ait confirmé l'identité. L'entraînement revient avec le réseau.
4. Les questions doivent avoir été chargées une fois en ligne. L'API en tire 20 au hasard : hors ligne, la
   dernière série est reprise.
5. iPhone et WebKit non essayés : stockage, effacement automatique et lecture restent à mesurer.
6. `frontend/public/sw.js` est écrasé à la construction par le service worker de VitePWA. Il n'est pas livré.

## Examen officiel

NO-GO. Langues et modalités relèvent de la DNTT (#140).

## Retour arrière

Construire sans la variable, ou annuler la PR. Les packs déjà installés sont inertes sans l'option.
