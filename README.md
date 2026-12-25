# COSMO — Valorant Tracker

Tracker Valorant personnalisé pour la squad **COSMO**. Sélectionne un joueur pour
ouvrir son tracker, compare la team, et tranche le débat ultime : **Unlucky or Bad**.

L'app est un site statique (HTML/CSS/JS, sans framework) servi par Netlify, avec une
petite fonction serverless qui sert de proxy vers l'API [HenrikDev](https://docs.henrikdev.xyz/)
afin de garder la clé API **hors du navigateur**.

## ✨ Fonctionnalités

- **Agent select** — une carte par membre de la squad avec le portrait de son agent fétiche et son rang affiché en direct (avec l'icône du palier).
- **Affichage instantané (cache local) + voyant de fraîcheur** — l'app peint l'écran **avant** que l'API réponde, à partir de ce qu'elle savait la dernière fois, puis rafraîchit **systématiquement** en arrière-plan : le cache n'évite jamais un appel, il évite l'écran d'attente. Mesuré en navigateur (API bridée à 1,5 s) : **rangs affichés en 95 ms**, **profil complet en 58 ms**.

  Ce qui est stocké est une projection **mince** — sur 20 parties : 4 134 Ko bruts de l'API, 972 Ko une fois normalisés, **8,9 Ko** en projection. Stocker le normalisé ferait exploser le quota (~5 Mo) dès le 5ᵉ membre ; le détail par round et le scoreboard complet restent donc dehors, de toute façon rechargeables au clic. Le détail du calcul de l'indice contient des fonctions (non sérialisables) : on stocke le **contexte** et on le recalcule à la relecture, donc la modale s'ouvre aussi sur une partie venue du cache. Le cache porte une **version de schéma** : écrit par une version antérieure, il est jeté plutôt que relu de travers. Quota dépassé → éviction des profils les plus anciens ; stockage indisponible (navigation privée) → l'app tourne sans instantané.

  Le **voyant** (en haut à droite de l'accueil et du profil) a quatre états, dont **un seul est actionnable** : 🟢 à jour · 🟡 mise à jour en cours · 🟠 affiché depuis le cache · 🔴 **le dernier rafraîchissement a échoué** (avec la raison, et un clic pour réessayer). Il affiche l'**âge** en toutes lettres (« il y a 3 min »), qui vieillit tout seul — le tic s'arrête quand l'onglet passe en arrière-plan.

  Conséquence la plus utile : **une erreur ne vide plus la page**. En cas de 429 pendant le rafraîchissement, les données restent à l'écran et seul le voyant passe au rouge.
- **Résistance au rate limit** — les appels HenrikDev partent par **paquets de 3** au lieu d'une rafale (les rangs de l'accueil en lançaient 8 d'un coup, c'était la cause des 429), avec **retry et backoff** sur 429/5xx en écoutant l'en-tête `Retry-After` que le proxy relaie désormais. Les erreurs sont dites en français (« trop de requêtes d'un coup côté API Valorant ») au lieu d'un `http 429` brut. La sauvegarde d'historique déclenchée à l'ouverture d'un profil est **différée de 5 s** pour ne pas s'ajouter à la rafale.
- **Profil joueur** — rang actuel (icône + RR), indice COSMO /100, liste des matchs filtrable par mode. Chaque partie classée affiche le **RR gagné/perdu** et le **rang du joueur au moment de la game** ; un clic ouvre sa modale complète. Pour les parties venues du blob (format compact), le scoreboard complet est **chargé à la demande** via l'endpoint match-by-id, et la modale se met à jour toute seule quand il arrive.
- **Progression RR long terme** — un graphique d'**elo** (le MMR qui grimpe à travers les rangs) qui s'appuie sur l'historique MMR **accumulé dans un blob** (`cosmo-rr`) : il grossit jour après jour au lieu d'être plafonné à la courte fenêtre de l'API. Lignes horizontales par **palier de rang** (Gold 2, Gold 3…) avec leur couleur, **infobulle au survol** (date, rang, elo, ±RR), **sélecteur de période** (15 / 50 / Tout) et **filtre par saison/acte** (E8 · A3…).
- **Indice COSMO /100 (v2)** — un score de perf maison sur 6 critères (ACS, **KAST**, KDA, Δ dégâts, ADR, HS%), noté sur une échelle interne où **une partie moyenne en ranked vaut 50**, puis **mis à l'échelle** (courbe `SCORE_GAMMA`) pour être comparable aux autres trackers : une partie moyenne s'affiche ~64, une bonne ~76, une excellente ~86. La courbe est strictement croissante, donc **l'ordre des parties ne change jamais**, et les paliers S/A/B/C/D/F sont décalés d'autant pour que les libellés gardent le même sens. Le **KAST** (% de rounds avec Kill, Assist, Survie ou Trade) est **recalculé à partir des évènements de kill** de la partie — l'API ne le fournit pas, mais les données de round sont déjà dans la réponse, donc **aucun appel supplémentaire**. Sur les parties compactes du blob (sans détail de round), il est remplacé par un critère de survie. Il tient compte du **classement dans le lobby**, de la **victoire/défaite**, et rapproche la note de la moyenne sur les **parties écourtées par forfait** (trop peu de rounds pour juger). **Clique sur n'importe quel indice** (carte du dernier match, liste des matchs, scoreboard) pour voir le **détail complet du calcul** : valeur brute, note /100, poids et points de chaque critère, puis les ajustements.
- **Détail d'une partie (modale unique)** — **cliquer une partie de la liste ouvre tout d'un coup** : plus de scoreboard en bas de page ni de second bouton. La modale réunit un **en-tête** (indice cliquable, résultat, map, agent, durée, ±RR), le **scoreboard complet** (tête d'agent, classement ACS, indice de chaque joueur), un **déroulé** (mi-temps par mi-temps, prolongations, meilleure série de rounds, rounds joués), puis : **timeline round par round** (gagné/perdu, comment le round s'est fini, tes kills, spike posée/désamorcée, badges Ace/Clutch/Flawless/Thrifty) avec le **feed des éliminations** de chaque round au clic ; **faits d'armes** (first bloods/deaths, multikills, clutches avec leur taille, spikes) ; **armes & précision** (kills par arme, répartition exacte tête/corps/jambes) ; **économie & utilitaire** (achat moyen, crédits dépensés par round, répartition eco / demi-achat / full buy **avec le taux de victoire de chaque tranche**, et compétences utilisées dont les ultimates) ; **duels** (dégâts infligés/subis face à chaque adversaire) ; et **lobby** (rang de chacun + groupes détectés via `party_id`). Cliquer l'indice d'un joueur ouvre le **détail du calcul par-dessus**, sans fermer la partie ; `Échap` ne ferme que la modale du dessus. *(Le HS% **par arme** n'est pas exposé par l'API — aucun indicateur de headshot sur un kill ni sur un évènement de dégâts — il n'est donc pas affiché plutôt qu'approximé.)* Tout vient des données de round déjà téléchargées avec la partie — **aucun appel API supplémentaire** — et n'est conservé que sous forme compacte (~28 Ko au lieu des ~460 Ko bruts).
- **Rapports de session** — **uniquement les parties classées** (un deathmatch ou un swiftplay n'a ni le même format ni le même enjeu, et fausserait autant le découpage que les moyennes). Les parties sont regroupées en **sessions** (des parties enchaînées à moins de la *coupure* choisie : 1 h / 2 h / 3 h / 4 h). Le découpage se fait sur l'**écart réel entre la fin d'une partie et le début de la suivante**, jamais sur le jour calendaire : une session du **samedi 23 h au dimanche 2 h reste une seule session**, et **deux sessions le même jour restent séparées**. Chaque session ouvre un rapport complet : **verdict** (croisement perf ↔ résultat, d'où des verdicts comme *« Bien joué, mal payé »* ou *« Session portée »*), bilan chiffré (V-D, RR net, indice, ACS, K/D, ADR, HS%, KAST) **comparé à ta référence** — tes autres parties classées, hors session —, **déroulé partie par partie** en barres (le signal de tilt : première moitié vs seconde), puis **ce qui allait / ce qui n'allait pas / à améliorer**. Chaque constat est **gardé** : sans référence (moins de 6 autres parties) ou sans détail de round, la règle ne se déclenche pas plutôt que d'inventer un jugement.
- **Invités (hors squad)** — ⚙ Paramètres → *Modifier le roster* → section **Invités** : des gens avec qui vous jouez parfois sans qu'ils soient de la squad. Ils apparaissent dans la **composition** (« Trio · SevenDayy, Kevin\* ») et dans le **rapport commun** des sessions, marqués *(invité)*, et **nulle part ailleurs** : ni carte d'accueil, ni leaderboard, ni tribunal, ni alertes, ni rafraîchissement automatique. Comme le cron ne les visite pas, ils n'ont en général pas d'historique stocké — leurs chiffres viennent alors **du scoreboard de la partie**, ce qui suffit pour tout le récent. Un invité déjà membre de la squad est ignoré (pas de doublon), et il peut avoir des anciens pseudos comme un membre.
- **Sessions solo / duo / trio + rapport commun** — la composition est **ancrée sur le roster courant**, à partir de deux sources complémentaires :
  1. les parties au **format complet** (matches v4), qui contiennent tout le lobby avec le **pseudo actuel** de chaque joueur tel que Riot le renvoie — un membre qui **change de pseudo** est donc reconnu immédiatement, sans rien reconfigurer ;
  2. l'**historique stocké** de chaque membre (blobs), indispensable pour les parties anciennes dont on ne garde qu'une version compacte à un joueur.

  Le **puuid**, stable à travers un changement de pseudo, sert de pont entre les deux et rattache les entrées dont le nom a changé. Seuls comptent les membres présents **dans ton équipe** (un membre COSMO en face n'est pas un coéquipier), sans doublon, et la taille est plafonnée à 5 — une équipe Valorant n'en contient pas plus. Quand la partie est au format complet, le **`party_id`** précise en plus la taille réelle du groupe de queue (et donc combien de joueurs hors squad en faisaient partie).

  Une session partagée affiche un **rapport commun** : chaque membre avec ses propres stats **sur les parties de cette session**, classés par indice. Les chiffres viennent de son historique quand on l'a, sinon **du scoreboard de la partie** — un coéquipier dont le blob n'a pas encore été rafraîchi apparaît donc quand même (son ±RR, lui, reste inconnu et s'affiche `—` plutôt qu'approximé). Un onglet *Communes* filtre la liste sur les sessions jouées à plusieurs.

- **Anciens pseudos (changement de nom Riot)** — les blobs sont indexés par `pseudo#tag` : renommer un membre laisse toutes ses données accumulées orphelines sous l'ancienne clé. Pour les **matchs** ce n'est que temporaire (`stored-matches` est rattaché au compte, le cron les ramène), mais la **progression RR est définitivement perdue** : `mmr-history` ne renvoie qu'une fenêtre courte, c'est le blob `cosmo-rr` qui l'accumule au fil des jours.

  Le champ **`alias`** d'un membre (⚙ Paramètres → *Modifier le roster* → *anciens pseudos*, ou `"alias": ["Ancien#tag"]` dans `roster.json`) liste ses anciens `Pseudo#tag`. Le front lit alors **toutes** ses clés et fusionne : historique dédoublonné par `match_id`, série RR par `match_id`/date. La courbe d'elo redevient continue **à travers le renommage**, et l'ancienne progression réapparaît. Le pseudo courant est prioritaire au dédoublonnage, un alias en échec est absorbé sans perdre les données courantes, et une saisie mal formée est **rejetée plutôt que devinée** (jusqu'à 5 alias par membre, validés côté serveur aussi). Rien n'est déplacé ni écrasé : les alias ne servent qu'à la **lecture**.
- **Records de session** — le « best of » d'une période (30 j / 90 j / tout) : meilleure et pire session, plus grosse remontée et plus grosse chute de RR, session la plus longue, meilleure session commune, et la **plus longue série de victoires** — qui, elle, se calcule sur les parties et peut donc **traverser plusieurs sessions**. Meilleure/pire exigent au moins `RECORD_MIN_GAMES` parties : sur une session de deux parties, l'échantillon ne veut rien dire. Un record sans vainqueur n'est pas affiché (pas de « plus grosse remontée » si aucune session n'est positive). Chaque record est cliquable et ouvre le rapport de sa session.
- **Partage d'une session** — bouton *🔗 Copier le lien* dans le rapport. Le lien porte **qui** et **quand** (`?s=Pseudo%23tag&t=<début>&g=<coupure>`) et la page **recalcule** le rapport depuis les mêmes données publiques : pas de stockage, pas de fonction serverless en plus, rien qui expire, et le rapport reste toujours cohérent avec le site. À l'ouverture, le profil se charge et le rapport s'affiche directement — après les historiques de la squad, pour que le **rapport commun** soit complet. La coupure transportée est bornée (une valeur farfelue déplacerait les frontières de session), la cible est retrouvée même si le découpage a un peu bougé depuis, et si la session est introuvable un **message clair** le dit au lieu d'ouvrir un rapport au hasard. Un lien partagé sous un **ancien pseudo** continue de fonctionner (cf. alias). Le site étant déjà public, partager un lien n'expose rien de plus qu'un profil.
- **Alertes de session (accueil)** — un bandeau discret quand une session récente mérite qu'on en parle : *« Yakuza — 7 parties d'affilée hier soir, les 3 dernières bien en dessous (indice 77 → 50). »*. Trois déclencheurs : **session trop longue qui s'effondre** (≥ 6 parties et baisse d'indice entre les deux moitiés), **grosse chute de RR**, et **belle remontée** — pour que le bandeau ne soit pas qu'un rabat-joie.

  Sélection : **une seule alerte, celle de la session la plus récente**, tous membres confondus, et **rien au-delà de 48 h**. Sur cette session, c'est le constat le plus marquant qui sort. Un bandeau qui empile plusieurs évènements de plusieurs jours devient un mur qu'on ne lit plus. Un clic ouvre le rapport de la session.

  Les dates sont dites en **journées de jeu**, qui **coupent à 5 h du matin, pas à minuit** (`DAY_CUTOFF_H`) : une partie jouée dimanche à 2 h appartient à la soirée du **samedi**. Sans ça, à 2 h du matin le bandeau annoncerait « hier soir » une session finie il y a une heure — il dit « ce soir ».

  Déclencheurs et seuils sont **calibrés sur les sessions réelles de la squad** (mesurées : 2 à 7 parties, RR net de −46 à +68) : à ≥ 6 parties et ±40 RR, des soirées à +68 RR ne déclenchaient rien. Un **récapitulatif** est par ailleurs toujours produit pour la session du jour (« 5 parties hier après-midi — 2V-3D, −10 RR, indice 73 ») : sa gravité est sous celle de tous les autres cas, il ne prend donc la place que si rien de plus marquant n'a eu lieu. Et une soirée qui **rapporte du RR** n'est jamais accusée d'être « partie en vrille ».

  > Source : les **blobs d'historique**, donc aucun appel HenrikDev sur l'accueil et aucun risque de rate limit. Le serveur vérifiant **toutes les 5 minutes** qui vient de jouer, la session qu'on vient de jouer apparaît dans le bandeau sans rien ouvrir. Et les parties fraîches d'un profil qu'on ouvre sont de toute façon **injectées dans l'index** au passage.
- **Compos par map** — 🗺 quelles compositions gagnent, map par map, avec **deux échelles**.

  **Le problème de départ.** Les blobs d'historique viennent de `stored-matches`, qui ne renvoie **qu'un seul joueur par partie** : on y connaît l'agent d'un membre COSMO, jamais celui des neuf autres. Aucune compo n'en sort. Les compos viennent donc d'une **seconde source** : `/valorant/v4/match/{region}/{id}`, rejoué partie par partie, qui donne les 10 joueurs. Chaque partie fournit ainsi **deux compos réelles avec leur résultat** — la nôtre et celle d'en face.

  **Échelle « Observé »** — les deux camps de toutes les parties connues, adversaires compris, soit ~10× plus de données que le seul côté COSMO. **Ce n'est pas un winrate mondial** : il n'existe aucune API publique qui le fournisse, et l'écran le dit noir sur blanc plutôt que de laisser croire le contraire. C'est ce qu'on observe réellement, à notre niveau de jeu.

  **Échelle « COSMO »** — uniquement le camp où un membre jouait. Une partie n'y figure **que si on sait de quel côté on était** (croisement par `match_id` via l'index d'escouade) ; sinon elle est écartée, jamais devinée.

  Quatre classements par map : **par rôles** (*2 Duellistes · 1 Initiateur · 1 Contrôleur · 1 Sentinelle*), **trios**, **agents** et **duos d'agents**. Le tri se fait sur la **borne basse de l'intervalle de Wilson**, jamais sur le winrate brut — sinon un 3/3 à 100 % passerait devant un 42/60 à 70 %. Et chaque classement a un **minimum de parties** (8 pour les rôles, 6 pour un trio ou un duo, 10 pour un agent) : en dessous, aucun pourcentage n'est affiché, parce qu'il ne voudrait rien dire.

  Il n'y a **pas de classement « compo exacte à 5 »**, et c'est un choix mesuré : sur tout l'historique, **une seule** compo complète atteignait ne serait-ce que 4 parties, sur 13 maps. Un onglet qui reste vide n'est pas un onglet. Le **noyau à 3**, lui, se rejoue vraiment — 227 trios au-dessus du seuil sur 10 maps, certains à 20-27 parties : c'est le bon grain entre le duo et la compo entière.

  **Période** : 3 mois / 1 an / tout, par défaut **1 an**. Le stock remonte à 2023, mais les agents et les maps d'alors ne sont plus les mêmes — une compo gagnante d'il y a trois ans ne dit rien d'aujourd'hui. Un an garde l'essentiel du volume (588 parties sur 635) en coupant la queue périmée.

  Une compo n'est comptée que si les **5 agents** sont connus et la partie **terminée** — une compo tronquée fausserait les statistiques de composition. Les agents d'une compo sont **triés** : c'est un ensemble, pas un ordre, donc les mêmes 5 joueurs donnent toujours la même ligne. Les égalités ne comptent dans aucun winrate.

  > Source : `comps.json` (amorce versionnée, l'historique au moment du déploiement) fusionné avec le blob `cosmo-comps` que le cron entretient — même schéma que le roster. Le backfill quotidien est **borné en temps et en nombre**, et s'arrête net sur un 429 : rater quelques parties n'est pas grave, elles sont reprises le lendemain.
- **Roulette** — 🎲 pour lancer autre chose que de la ranked sans débattre dix minutes. Deux tirages : **Compo d'équipe** et **Un agent** (au hasard, filtrable par rôle).

  Les joueurs **ne sont pas tirés au sort** : le groupe est déjà formé, donc tu **coches qui est là** (la squad est cochée par défaut, les invités aussi). Ce qui est tiré, c'est la répartition des rôles puis l'agent de chacun.

  Trois façons de définir la compo : **Équilibrée** (un rôle différent par joueur), **Libre** (n'importe quel agent), et **Sur mesure** — tu dis combien de chaque rôle, par exemple *2 initiateurs + 1 contrôleur + 2 duellistes*. Les places non attribuées restent **libres**. Si tu demandes plus de rôles que de joueurs, le surplus est ignoré et c'est dit.

  **L'animation** : toutes les roues tournent en même temps, puis se verrouillent **une par une** avec un flash — on voit la compo se figer place par place, et il reste toujours quelque chose qui tourne jusqu'au dernier (~4 s, 4 roues encore en mouvement à 1,8 s). `prefers-reduced-motion` donne le résultat direct.

  Option **🆕 persos à tester** : privilégie, pour *chaque personne*, les agents qu'elle joue le moins d'après l'historique déjà chargé. Quand tout a déjà été joué, on garde les **moins** joués plutôt que de ne rien rendre. Deux joueurs n'ont jamais le même agent ; s'il n'y en a pas assez dans le rôle demandé, on autorise le doublon plutôt que de laisser quelqu'un sans agent. À compo identique, les rôles sont **redistribués** à chaque tirage : ce n'est pas toujours le même qui hérite du duelliste.
- **Tribunal COSMO (v2)** — la jauge *Unlucky or Bad*. L'ancienne version tranchait sur le **seul indice moyen** : « UNLUCKY » n'était qu'une note médiane, ce qui n'a rien à voir avec la chance. Le verdict croise maintenant **deux axes indépendants** : la **performance** (indice moyen pondéré par les rounds) et le **résultat** (RR net réel, à défaut le winrate). Bien jouer et perdre → **UNLUCKY**. Mal jouer et gagner → **PORTÉ**. L'aiguille, elle, continue d'indiquer la performance, et l'arc est étiqueté en conséquence (FAIBLE / CORRECT / ÉNORME) : **à aiguille identique le verdict peut différer**, et c'est précisément l'information. `BAD` est réservé à une perf réellement basse — au-dessus du seuil, perdre ne suffit pas à faire de toi le problème. Le détail rapporte ce qui justifie le verdict : indice, RR net, **régularité** (σ de l'indice) et nombre de **sessions parties en vrille**.
- **Leaderboard** — classement de la squad sur les N dernières classées, badges (Carry, Bourreau, Headhunter, Le plus konstant, Late night warrior…), comparateur 1v1, et **duos détectés** : les paires retrouvées dans la **même équipe** (croisement par `match_id`), avec le winrate du duo **et son écart face au winrate de chacun sans l'autre** — le chiffre intéressant. Un duo qui ne joue jamais séparément n'a pas de référence : l'écart affiche `—` plutôt qu'un nombre inventé.
- **Historique grandissant** — un cron **horaire** fait grossir l'historique stocké de chaque membre côté serveur, sans qu'il faille ouvrir un profil. Chaque passage est borné en temps et reprend où le précédent s'est arrêté (voir plus bas).
- **Comparaison 2 joueurs** — superpose la progression RR d'un second joueur sur le graphe.
- **Roster éditable depuis l'UI** — ⚙ Paramètres → *Modifier le roster* : ajoute/retire/édite les membres (stocké côté serveur dans un blob, protégé par `REFRESH_TOKEN`, `roster.json` reste la valeur de départ).
- **PWA & mobile** — installable sur mobile/desktop (manifest + icône + service worker qui cache le shell ; les données restent toujours fraîches). L'interface est pensée **mobile-first** : aucune page ne déborde horizontalement, les tableaux larges (scoreboard, stats par agent/map) **défilent dans leur propre conteneur** avec un dégradé qui signale qu'il reste du contenu, les cibles tactiles font **≥ 44 px** sur écran tactile (`@media(pointer:coarse)`), et les **encoches / barres système iOS** sont gérées via les `safe-area-inset`.

## 🗂️ Structure du projet

```
.
├── index.html                       # UI + styles (CSS inline dans le <head>)
├── app.js                           # logique front : fetch, calcul des stats, rendu
├── roster.json                      # amorce du roster (membres + région) ; le blob cosmo-roster prend la suite
├── comps.json                       # amorce des compos par map (versionnée ; le cron prend la suite)
├── netlify.toml                     # config de build / fonctions Netlify
├── package.json                     # deps (@netlify/blobs) + tests
├── test/                            # tests (node --test + jsdom)
└── netlify/
    └── functions/
        ├── valo.mjs                 # proxy serverless vers HenrikDev (cache la clé)
        ├── refresh-matches.mjs      # fonction PLANIFIÉE (cron horaire, avec relais)
        ├── refresh-now.mjs          # déclenchement manuel (protégé par REFRESH_TOKEN)
        ├── historique.mjs           # lecture de l'historique accumulé (blob)
        ├── comps.mjs                # lecture des compos par map (blob)
        ├── lib/refresh-core.mjs     # logique de fusion/refresh (testable, sans dépendance)
        ├── lib/comps-core.mjs       # projection d'une partie en compos + backfill (testable)
        └── lib/roster-source.mjs    # roster effectif côté serveur : blob d'abord, roster.json en repli
```

> **Roster = une seule source de vérité, des deux côtés.** L'ordre est le même
> pour le front et pour le serveur : le roster **stocké** (blob `cosmo-roster`,
> éditable depuis ⚙ Paramètres) d'abord, `roster.json` en repli. Le fichier
> versionné reste la valeur de départ et n'est jamais écrasé.
>
> Ça n'a pas toujours été le cas : le front lisait le blob pendant que le cron et
> `save-history` lisaient `roster.json` en dur. Un membre ajouté depuis
> l'interface n'était donc jamais rafraîchi, et l'ouverture de son profil
> recevait un `403 joueur hors roster`. Les deux moitiés passent désormais par
> `lib/roster-source.mjs`.

### Sources de données
- **Agents & rangs** : [valorant-api.com](https://valorant-api.com) (têtes d'agents, icônes de paliers, splash des maps) — chargé et mis en cache côté client.
- **Stats joueurs/matchs** : [HenrikDev API](https://docs.henrikdev.xyz/) via le proxy Netlify.
- **Historique accumulé** : endpoint `stored-matches` de HenrikDev, agrégé jour après jour dans **Netlify Blobs** (store `cosmo-history`).

## 🔄 Rafraîchissement automatique (toutes les 5 minutes)

`netlify/functions/refresh-matches.mjs` est une **fonction planifiée Netlify**
qui tourne **toutes les 5 minutes** (`watchRefresh` dans `lib/refresh-core.mjs`).

> **Pourquoi 5 minutes, et pourquoi pas avant.** Une mise à jour complète
> coûte 3 appels HenrikDev par joueur (~22 s et 21 appels pour le roster, sur
> une limite de 30 par minute). Une fois par heure et sous un budget de temps,
> chaque passage n'en servait que 2 ou 3 : il fallait **jusqu'à 3 h** pour que
> tout le roster soit à jour, et le récap Discord ou le rapport de session
> lisaient un historique en retard (seule l'ouverture d'un profil forçait la
> mise à jour d'un joueur).

Chaque passage :
1. **Détecte** qui vient de jouer : l'historique RR de chaque joueur, un petit
   appel. Une partie classée inconnue = il sort de partie (son RR est
   enregistré au passage).
2. Pour ceux-là seulement, récupère leurs **parties récentes** (`matches` v4, un
   appel) et les range directement dans l'historique, converties au format de
   `stored-matches` (`v4ToCompact`) : plus besoin d'attendre qu'HenrikDev les
   ait stockées. La note de performance suit.
3. Fait le **tour complet** d'un joueur, à tour de rôle (v4 + `stored-matches` +
   RR) : c'est ce qui rattrape les parties non classées et le deathmatch, que
   l'historique RR ne voit pas. Tout le roster y passe en ~35 minutes.

Coût : ~10 appels par passage au calme, 17 au pire si tout le monde sort de
partie en même temps, sous les 30 par minute, avec de la place pour le site.
Un budget de temps (18 s, une fonction planifiée est coupée à 30 s) borne
chaque passage ; le joueur du prochain tour complet est noté dans le blob
`cosmo-refresh`, avec le bilan du dernier passage.

**Vérifier que ça tourne** : `/.netlify/functions/refresh-now?key=REFRESH_TOKEN&state=1`
donne l'heure du dernier passage et ce qu'il a fait (qui sortait de partie,
parties ajoutées), sans lancer aucun appel.

Le **backfill des compos** reste **quotidien** : un seul passage, le premier de
04:00 UTC. C'est la partie coûteuse (jusqu'à 20 appels de plus, ~370 Ko
chacun) ; la surveillance lui laisse alors une partie de son budget.

Le **récap Discord** (`discord-recap.mjs`) passe tous les quarts d'heure : il
part entre 2 h et 2 h 15 après la dernière partie jouée ensemble.

**Bilan du jour.** Quand personne n'a joué ensemble, il n'y a pas de session de
squad, donc pas de récap. Le bilan du jour couvre alors toutes les parties
classées de tout le monde, sur une journée de 6 h à 6 h (heure de Paris : une
partie à 2 h du matin appartient à la soirée de la veille). Il part après 6 h,
une seule fois, et seulement si la journée contient des parties qui n'étaient
pas déjà dans un récap de squad posté. Aperçu :
`/.netlify/functions/discord-recap-preview?key=REFRESH_TOKEN&day=1` (dernière
journée terminée) ou `&day=2026-10-19`.

**RANK UP / RANK DOWN.** Quand un joueur finit la session (ou la journée) dans un
autre palier qu'au début, la carte devient un **GIF animé** : les stats restent
lisibles et immobiles, une bannière animée est ajoutée en haut. Montée : l'emblème
de l'ancien rang se charge, explose, et le nouveau surgit. Descente : il se fissure
et se brise, le nouveau tombe à sa place. À plusieurs, les joueurs passent l'un
après l'autre, puis tous ensemble. Un aller-retour dans la session n'est pas
annoncé, ni la remise à zéro d'un nouvel acte. Détection : `rankChange` dans
`lib/recap-core.mjs` ; animation : `lib/rank-fx.mjs` ; encodeur (palette par scène,
tramage fixe, zones modifiées seulement) : `lib/gif.mjs`. Si l'animation prend plus
de 21 s ou dépasse 9,5 Mo (Discord refuse au-delà de 10), l'image fixe part à sa
place. Aperçu d'une session passée :
`discord-recap-preview?key=REFRESH_TOKEN&session=s1798037564730` (`&gif=0` pour
l'image fixe).

**Récap de la semaine.** Le lundi matin (après 6 h), une grande image
(1200 px de large, ~4 500 de haut) pour la semaine du lundi 6 h au lundi
suivant 6 h : chiffres clés (parties, temps de jeu, RR de la squad, paliers
montés et descendus) ; montées et descentes de chacun avec les icônes de rang
(niveau du lundi → niveau de fin de semaine) ; une courbe de RR par joueur, en
marches, avec les paliers et des ▲ ▼ là où il a changé de rang ; stats ;
activité jour par jour ; trophées (MVP, plus grosse montée, semaine difficile,
meilleure partie, plus longue série, le plus actif, roi du headshot, meilleur
duo) ; maps. Le RR de la semaine est la différence de **niveau** (elo) : il
compte aussi le bonus de montée, la protection de rang et les pénalités sans
partie. Chaque joueur garde la couleur du Dashboard. Calcul :
`lib/weekly-core.mjs`, dessin : `lib/weekly-card.mjs`. Aperçu :
`discord-recap-preview?key=REFRESH_TOKEN&week=1` (dernière semaine terminée)
ou `&week=2026-10-26` (un lundi).

### Déclenchement manuel (sans attendre le cron)

- **Depuis le site (recommandé)** : ⚙ Paramètres → **« ⟳ Sauvegarder l'historique
  de la squad »**. Le navigateur appelle `save-history` **un joueur à la fois**,
  espacé (~1,8 s) avec retry sur 429, et affiche la progression. Comme chaque appel
  est une fonction Netlify courte, on évite à la fois la rafale (rate limit) et la
  limite de 10 s d'exécution → **tous** les membres sont bien enregistrés, quel que
  soit leur nombre. Aucun secret requis (endpoint restreint au roster).
- **En direct / script (curl)** : `netlify/functions/refresh-now.mjs` rejoue toute
  la boucle côté serveur, protégé par le secret `REFRESH_TOKEN` (variable d'env) :
  ```bash
  curl -X POST "https://cosmo-valo.netlify.app/.netlify/functions/refresh-now?key=LE_SECRET"
  ```
  ⚠️ Une seule fonction fait alors toute la boucle : sur beaucoup de membres, elle
  peut buter sur la limite de 10 s / le rate limit — préfère le bouton du site.

Le cron horaire **reprend au membre suivant** à chaque passage (cf. *Budget et
relais* ci-dessus) : si une exécution s'arrête à mi-roster, la suivante continue
exactement là où elle en était.

### Netlify Blobs
Le store clé-valeur **Netlify Blobs** est activé automatiquement sur un site
Netlify standard — aucune configuration supplémentaire n'est requise. (Vérifier
quand même, dans l'onglet *Blobs* du site, qu'il est bien disponible après le
premier déploiement.)

## 🚀 Déploiement (Netlify)

1. Crée un site Netlify connecté à ce repo (ou `netlify deploy`).
2. Récupère une clé API sur le [Discord HenrikDev](https://docs.henrikdev.xyz/authentication-and-authorization).
3. Dans **Site settings → Environment variables**, ajoute :

   | Variable        | Valeur                                   | Obligatoire ? |
   | --------------- | ---------------------------------------- | ------------- |
   | `HENRIK_KEY`    | ta clé API HenrikDev                     | oui           |
   | `REFRESH_TOKEN` | un secret au choix (pour le bouton ⟳)    | optionnel     |

   > Ces clés sont lues **uniquement** côté serveur (fonctions Netlify).
   > Elles n'apparaissent jamais dans le code envoyé au navigateur.

4. Déploie. C'est tout — pas d'étape de build, le site est statique.

> **Note CORS :** la fonction n'autorise que les origines listées dans `ALLOWED_PATTERNS`
> (`valo.mjs`). Si tu déploies sous un autre nom de domaine que `cosmo-valo.netlify.app`,
> adapte ces patterns.

## 💻 Développement local

Le plus simple, avec le [Netlify CLI](https://docs.netlify.com/cli/get-started/)
(pour que la fonction proxy tourne aussi) :

```bash
npm install -g netlify-cli
export HENRIK_KEY="ta_cle_henrikdev"
netlify dev
```

Le site sera dispo sur `http://localhost:8888`.

> Sans la fonction, un simple serveur statique (`python3 -m http.server`) affiche l'UI,
> mais les appels API échoueront tant que `/.netlify/functions/valo` n'est pas servi.

### Tests

```bash
npm install   # jsdom + @netlify/blobs
npm test      # node --test : fusion/dédoublonnage, profil, tribunal ranked-only, cron idempotent, sessions, duos
npm run check # node --check sur tous les fichiers .js / .mjs
```

## ⚙️ Personnalisation

- **La squad** : depuis ⚙ Paramètres → *Modifier le roster* (stocké côté serveur,
  protégé par `REFRESH_TOKEN`) — c'est ce roster-là que lisent le front, le cron et
  `save-history`. `roster.json` reste la valeur de départ, à éditer pour changer ce
  que voit une installation neuve : pseudo, tag, agent, `uuid` de l'agent, couleur,
  `mono` 2 lettres, `region` par défaut. Un membre peut avoir une image custom via
  `customImg` (cf. l'entrée *Son Goku*).
- **Région** : `region` dans `roster.json` (valeur par défaut), aussi changeable
  depuis ⚙ Paramètres sur l'accueil (`eu`, `na`, `ap`, `kr`, `latam`, `br`).
- **Fréquence du cron** : `export const config = { schedule }` dans `refresh-matches.mjs` (UTC, `0 * * * *` = chaque heure). Les budgets de temps et l'heure du backfill des compos sont les constantes en haut du même fichier.
- **Seuils de l'indice** : voir `perfScore()` et `tierOf()` dans `app.js`.
- **Sessions** : `SESSION_GAP_MIN` (coupure par défaut, aussi réglable depuis l'UI),
  `BASELINE_MIN` (parties nécessaires pour comparer) et les règles de diagnostic
  dans `analyzeSession()` / `sessionVerdict()`.

---

Projet perso, *vibe codé*. Vannes et seuils en exemples — à régler ensemble. 🎯
