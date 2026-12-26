# Cosmo Tracker

Le tracker Valorant de la squad COSMO : une carte par joueur, l'historique complet, et les outils qui vont avec (dashboard, classement, tribunal, duel, compos, roulette).

## Mettre en ligne sur Vercel

1. **Importer ce dépôt** sur Vercel, branche `main`. Rien à régler, `vercel.json` s'en charge.
2. **Ajouter le stockage** : onglet *Storage*, *Upstash for Redis*, l'offre gratuite suffit. Les variables se posent toutes seules.
3. **Ajouter les variables** (*Settings → Environment Variables*), puis redéployer :

| Variable | Rôle |
| --- | --- |
| `HENRIK_KEY` | clé [HenrikDev](https://docs.henrikdev.xyz) commune |
| `REFRESH_TOKEN` | code admin : squad, import, sauvegarde |
| `CRON_SECRET` | secret du minuteur |
| `GOALS_TOKEN` | facultatif, code de la squad pour fixer les objectifs |
| `DISCORD_WEBHOOK_URL` | facultatif, récaps Discord |
| `SITE_URL` | facultatif, adresse affichée dans les récaps |

4. **Reprendre l'ancien site** : *Réglages → Données → Reprendre l'ancien site*. L'import complète sans rien effacer, on peut le relancer.
5. **Brancher le minuteur** : un appel par minute sur `/api/tick?key=CRON_SECRET`, par exemple avec [cron-job.org](https://cron-job.org). Avec Vercel Pro, mettre `* * * * *` dans `vercel.json` suffit.

Sans minuteur, le site se met à jour dès que quelqu'un l'ouvre, puis chaque minute tant qu'une page est ouverte.

## En local

```sh
npm install
cp .env.example .env   # puis remplir
npm run dev
npm test
```

Les données vont dans `.data/`.

## Comment ça marche

- `src/` : l'interface (React, Vite). `src/core/` contient tous les calculs, partagés avec le serveur.
- `server/` : la synchronisation, l'API et les récaps. `api/[route].js` est l'unique fonction Vercel.
- Chaque minute, `sync` demande l'historique RR de chaque membre et ne télécharge une partie que si elle est nouvelle. Le résultat est un seul paquet compressé : c'est tout ce que le navigateur charge.
- Le navigateur garde ce paquet. Il s'affiche tout de suite, puis se remplace dès qu'une nouvelle version existe.
- La clé commune reste sur le serveur et ne sert qu'à la squad. Une clé personnelle reste dans le navigateur de son propriétaire ; elle n'est ni stockée ni journalisée.

Cosmo Tracker n'est pas affilié à Riot Games.
