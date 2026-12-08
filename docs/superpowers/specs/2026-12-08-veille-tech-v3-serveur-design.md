# Veille tech v3 : application sur serveur (VPS + Coolify)

Prolonge `2026-12-08-veille-tech-design.md` (v1) et `2026-12-08-veille-tech-v2-design.md`
(v2, en ligne sur GitHub Pages). Ce qui n'est pas redit ici reste valable : sources,
tri des alertes, résumé Gemini avec repli sur les titres, rien d'inventé par l'IA,
aucun HTML brut, rubriques et sources de l'utilisateur, fiche d'alerte, recherche sur
30 jours, favoris, lus, partage, règles de notification (résumé au premier passage de
la plage, puis seulement les nouvelles alertes ; mode « tout »), tout en français.

## Intention
L'utilisateur a un VPS Contabo avec Coolify et un nom de domaine déjà pointé dessus.
Il veut y héberger l'application, qu'elle reste installable sur mobile, et qu'elle
soit une « application normale » dans le navigateur d'un ordinateur. Aujourd'hui tout
repose sur GitHub : réglages enregistrés avec un jeton, notifications activées en
copiant un texte dans un secret, favoris liés à un seul appareil, sources publiques.
Un vrai serveur supprime ces contournements.

## Buts
1. L'application tourne dans **un conteneur déployé par Coolify** depuis le dépôt GitHub.
2. **Connexion par mot de passe** ; sans connexion, aucune donnée n'est visible.
3. **Réglages enregistrés directement** (plus de jeton GitHub).
4. **Notifications activées en un geste**, sur chaque appareil, sans rien copier.
5. **Favoris et articles lus synchronisés** entre téléphone et ordinateur.
6. **Mise en page d'ordinateur** en plus de la mise en page mobile ; installable sur les deux.
7. Les vérifications toutes les 2 h (7 h–21 h, heure de Paris) sont faites par le serveur.

## Hors périmètre
Plusieurs utilisateurs, inscription, rôles ; application dans un store ; sauvegardes
automatiques hors du VPS ; reprise des favoris de la version GitHub Pages (autre
adresse, donc autre stockage du navigateur ; l'application n'a que quelques heures).

## Ce qui serait un échec
- Des données ou des réglages lisibles sans connexion, ou une clé dans le dépôt public.
- Perdre articles, favoris ou réglages à chaque redéploiement.
- Un déploiement cassé ou des vérifications arrêtées sans que rien ne le signale.
- Une application mobile moins bonne qu'en v2 (installation, hors connexion, notifications).

## Approches
| Approche | Ce qu'elle donne | Verdict |
|---|---|---|
| **Serveur d'application** : le conteneur collecte, stocke, sert l'application et une API ; connexion par mot de passe | Répond aux buts 2 à 5 ; un service à entretenir | **Retenue** (recommandée ; l'utilisateur a validé la description) |
| Même fonctionnement, déplacé : le VPS sert seulement les fichiers, GitHub Actions continue | Rapide, mais garde le jeton, les secrets et les favoris par appareil | Écartée : presque aucun gain |
| Rester sur GitHub Pages, n'ajouter que la mise en page d'ordinateur | Aucun serveur à entretenir | Écartée : l'utilisateur veut son VPS |

## Fonctionnement (appels de l'auteur sauf mention)

### Serveur
- **Un seul conteneur** (`Dockerfile` à la racine), un seul processus Python : serveur
  web + planificateur intégré. Port unique, point de contrôle `GET /healthz` sans
  connexion pour Coolify : il répond « ok » ou « ko », rien d'autre. Il répond « ko »
  (code 503) si le planificateur est arrêté ou si aucun passage n'a abouti depuis plus
  de 14 heures, pour que Coolify redémarre le conteneur et prévienne.
- **Données** dans une base **SQLite** sur un volume persistant monté sur `/data` :
  articles (30 jours), résumés du jour (7 jours), réglages, favoris, lus, abonnements
  aux notifications, état des notifications, clés VAPID. Schéma versionné, créé et
  migré au démarrage.
- **Premier démarrage** : base vide → réglages par défaut (ceux de la v2), clés VAPID
  générées et gardées sur le volume (rien à générer à la main), première vérification
  lancée aussitôt.
- **Planificateur** : mêmes horaires que la v2 (toutes les 2 h de 7 h à 21 h, Europe/Paris).
  Un bouton **« Vérifier maintenant »** dans les réglages lance un passage à la demande
  (un seul passage à la fois, au plus un toutes les 5 minutes).
- **Variables d'environnement** saisies dans Coolify : `APP_PASSWORD` (obligatoire),
  `SECRET_KEY` (obligatoire, signe les sessions), `GEMINI_API_KEY` (facultative),
  `GEMINI_MODEL`, `TIMEZONE`, `APP_URL` (adresse publique, sert aussi de sujet VAPID).
  Sans `APP_PASSWORD` ou `SECRET_KEY`, le serveur refuse de démarrer et le dit dans
  les journaux : jamais d'application ouverte par oubli.

### Connexion et sécurité
- **Un seul utilisateur.** Page de connexion avec le mot de passe ; cookie `HttpOnly`,
  `Secure`, `SameSite=Lax` portant un identifiant de session aléatoire, valable 90
  jours, renouvelé à l'usage. Les sessions sont **enregistrées côté serveur**, donc
  révocables : « Se déconnecter » (cet appareil) et « Déconnecter tous les appareils »
  dans les réglages ; changer `APP_PASSWORD` dans Coolify ferme toutes les sessions.
- Comparaison du mot de passe à temps constant ; **5 essais ratés par adresse → 15
  minutes d'attente** pour cette adresse seulement (jamais de blocage global : un
  inconnu ne doit pas pouvoir enfermer le propriétaire dehors, et un appareil déjà
  connecté le reste). L'adresse du visiteur est lue dans l'en-tête posé par le proxy
  de Coolify, en ne faisant confiance qu'au dernier relais (`TRUSTED_PROXIES`, 1 par
  défaut).
- **Se déconnecter, ou une session expirée, efface du navigateur** le contenu gardé
  pour le hors-connexion (cache du service worker et stockage local).
- Sans session : seuls la page de connexion, les fichiers de l'interface (code, styles,
  icônes, manifeste, service worker) et `/healthz` répondent. **Toute l'API de données
  exige la session** ; les requêtes qui modifient exigent en plus un en-tête propre à
  l'application (protection contre les requêtes venues d'un autre site).
- En-têtes de sécurité : politique de contenu stricte (scripts et styles du site
  seulement), pas d'affichage dans un cadre. Les polices sont servies par le site
  lui-même (plus d'appel à Google Fonts).
- Les règles d'affichage de la v2 restent : texte par `textContent`, liens http(s).

### API (forme laissée au constructeur)
Lecture : résumé d'un jour, liste des jours, recherche dans l'historique (faite par le
serveur), réglages, favoris, liens lus, état du serveur (dernier passage, sources en
panne). Écriture : réglages (validés par les règles de `veille/settings.py`), garder /
retirer un favori, marquer lu, s'abonner / se désabonner aux notifications, lancer une
vérification, tester un flux, connexion / déconnexion.

**Tester un flux** : à l'ajout d'une source, c'est le serveur qui essaie de la lire
(le navigateur ne le peut plus avec la politique de contenu stricte) et répond « flux
valide », « ce n'est pas un flux RSS » ou « illisible pour l'instant : sera vérifié au
prochain passage ». Le serveur étant dans le réseau de Coolify, **toute adresse de
source est refusée si elle mène à une adresse privée, locale ou interne** (vérifié
après résolution du nom, à l'essai comme à chaque passage, redirections comprises).
L'avertissement « cette liste est publique » de la v2 disparaît : elle est privée.

### Notifications
- « Activer les notifications » abonne l'appareil et envoie l'abonnement au serveur.
  Plusieurs appareils possibles (téléphone, ordinateur) ; chacun reçoit les messages.
- Un abonnement expiré (404/410) est supprimé automatiquement ; un refus passager est
  réessayé comme en v2.
- La décision reste celle de `veille/notify.py`. L'état « en attente » n'est vidé
  qu'après un envoi réussi à au moins un appareil, ou s'il n'y a aucun abonné.
- Si l'envoi échoue pour tous les appareils, le résumé du jour n'est pas non plus
  marqué comme envoyé : il repart au passage suivant.
- Échec d'un passage (toutes les sources en panne, erreur) : notification le matin
  seulement, comme en v2 ; l'écran Réglages affiche toujours la date et le résultat du
  dernier passage.

### Application
- **Mobile** (moins de 900 px) : inchangé, onglets en bas.
- **Ordinateur** (900 px et plus) : menu latéral fixe (Aujourd'hui, Rechercher, À lire,
  Réglages, compteur de non-lus), contenu large : état du jour et alertes en tête, puis
  rubriques sur deux ou trois colonnes ; recherche avec résultats en liste large ;
  réglages en deux colonnes. Même direction visuelle que la v2.
- **Installable** sur Android et sur ordinateur (Chrome, Edge) : manifeste, service
  worker, HTTPS fourni par Coolify.
- **Hors connexion** : le dernier contenu chargé reste lisible ; garder, marquer lu et
  régler demandent la connexion et le disent clairement s'ils échouent.
- **Session expirée** : l'application renvoie à la page de connexion, sans perdre l'écran visé.
- Favoris et lus viennent du serveur ; `IndexedDB` ne sert plus qu'au contenu hors connexion,
  s'il sert encore.

### Ce qui disparaît
`.github/workflows/veille.yml`, l'écriture par jeton GitHub (`web/js/github.js`, panneau
jeton), `config/settings.json` comme source de vérité (il devient les valeurs par défaut
du premier démarrage), les données commitées dans `web/data`, le fichier `.outbox.json`.
Une fois le VPS en service et vérifié par l'utilisateur, GitHub Pages est désactivé
(avec son accord, le moment venu) pour ne pas avoir deux applications.

### Déploiement (fait par l'utilisateur dans Coolify, avec un guide pas à pas)
Nouvelle ressource depuis le dépôt public GitHub, construction par `Dockerfile`, domaine
de l'utilisateur, volume persistant sur `/data`, variables d'environnement, contrôle de
santé sur `/healthz`, déploiement automatique à chaque `push`, et notifications de
Coolify activées (mail ou autre) pour être prévenu si le conteneur tombe : c'est le
seul signal possible quand le serveur lui-même est en panne. Le README est réécrit
pour ce parcours, avec la commande pour générer un `SECRET_KEY` et le conseil de choisir
un mot de passe long. L'auteur ne peut pas agir dans Coolify : il fournit le guide et
vérifie l'application une fois l'adresse donnée.

## Contraintes
- Dépôt public : aucune clé, aucun mot de passe, aucune donnée, rien sur l'employeur.
- Coût zéro en plus du VPS ; dépendances Python peu nombreuses et épinglées.
- Le conteneur tourne sans privilèges (utilisateur non root) et n'écrit que dans `/data`.
- Les modules de la v2 (`collect`, `triage`, `summarize`, `notify`, `settings`) sont
  réutilisés, pas réécrits ; leurs tests restent verts.

## Pannes
- Base absente ou volume non monté : le serveur démarre, mais affiche dans Réglages et
  dans les journaux que les données ne survivront pas au redéploiement (détecté par un
  fichier témoin sur `/data`).
- Gemini indisponible ou sans clé : titres d'origine, comme en v2.
- Redémarrage pendant un passage : le passage suivant rattrape (liens déjà vus ignorés).
- Deux onglets ou appareils qui modifient les réglages : le dernier enregistrement
  gagne, mais un enregistrement fait à partir d'une version périmée est refusé et
  l'application relit, comme en v2.

## Laissé au constructeur
Cadre web et planificateur (parmi les bibliothèques Python courantes), schéma exact de
la base, forme de l'API, détail de la mise en page d'ordinateur, stratégie de cache du
service worker, tests.
