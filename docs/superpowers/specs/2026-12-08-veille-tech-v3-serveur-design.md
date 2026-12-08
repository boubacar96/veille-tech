# Veille tech v3 : serveur sur VPS, application Expo (Android et site web)

Prolonge `2026-12-08-veille-tech-design.md` (v1) et `2026-12-08-veille-tech-v2-design.md`
(v2, en ligne sur GitHub Pages). Ce qui n'est pas redit ici reste valable : sources,
tri des alertes, résumé Gemini avec repli sur les titres, rien d'inventé par l'IA,
rubriques et sources de l'utilisateur, fiche d'alerte, recherche sur 30 jours, favoris,
lus, partage, règles de notification (résumé au premier passage de la plage, puis
seulement les nouvelles alertes ; mode « tout »), tout en français.

## Intention
L'utilisateur a un VPS Contabo avec Coolify et un nom de domaine déjà pointé dessus.
Il veut **une application mobile installable faite avec Expo** et **un site web
synchronisé avec elle**, plus modernes que la v2 qu'il trouve trop simple. Aujourd'hui
tout repose sur GitHub : réglages enregistrés avec un jeton, notifications activées en
copiant un texte dans un secret, favoris liés à un seul appareil, sources publiques.
Un serveur à lui supprime ces contournements et fait la synchronisation.

## Buts
1. **Un serveur dans un conteneur** déployé par Coolify depuis le dépôt GitHub : il
   vérifie les sources, garde les données, sert l'API et le site web.
2. **Une application Expo, un seul code** (choix de l'utilisateur) pour Android et pour
   le site web ; Android installable par un fichier APK.
3. **Synchronisation** : favoris, lus, alertes traitées et réglages sont les mêmes sur
   le téléphone et sur le site, parce qu'ils vivent sur le serveur.
4. **Connexion par mot de passe** ; sans connexion, aucune donnée n'est visible.
5. **Notifications activées en un geste** sur le téléphone (et sur le site, en option).
6. **Interface moderne** : thème sombre à cartes de la maquette validée en conversation,
   et une vraie mise en page d'ordinateur sur le site.
7. Les vérifications toutes les 2 h (7 h–21 h, heure de Paris) sont faites par le serveur.

## Hors périmètre
Plusieurs utilisateurs, inscription, rôles ; iOS ; publication sur le Play Store (possible
plus tard) ; sauvegardes automatiques hors du VPS ; reprise des favoris de la version
GitHub Pages ; site web utilisable hors connexion.

## Ce qui serait un échec
- Des données ou des réglages lisibles sans connexion, ou une clé dans le dépôt public.
- Perdre articles, favoris ou réglages à chaque redéploiement.
- Un geste fait sur le téléphone (garder, lu, traité) qui n'apparaît jamais sur le site.
- Un déploiement cassé ou des vérifications arrêtées sans que rien ne le signale.
- Une application qui demande de recompiler ou de modifier le code pour changer de serveur.

## Approches
| Sujet | Choix | Écartées |
|---|---|---|
| Où vivent les données | **Serveur d'application** sur le VPS, source unique de vérité | GitHub Pages + jeton (contournements actuels) |
| Application et site | **Un seul code Expo** (React Native + Expo Router, sortie Android et web). **Choisi par l'utilisateur.** | Expo + site Next.js séparé (deux interfaces à maintenir) |
| Application native ou PWA | **Expo**, demandé par l'utilisateur | PWA seule (v2) ; Flutter (second langage) |

## Fonctionnement (appels de l'auteur sauf mention)

### Organisation du dépôt
- `veille/` : le cœur Python existant (collecte, tri, résumé, notifications, réglages),
  réutilisé, plus un module serveur (API, planificateur, base).
- `app/` : le projet Expo en TypeScript (Expo Router), qui produit l'application Android
  et le site web.
- `Dockerfile` à la racine : construit le site web Expo, puis l'image Python qui sert
  l'API et ce site.
- L'ancienne interface `web/` et l'automatisation GitHub disparaissent une fois le VPS en
  service (voir plus bas).

### Serveur
- **Un seul processus Python** : API + fichiers du site + planificateur intégré. Port
  unique. `GET /healthz` sans connexion répond « ok » ou « ko », rien d'autre ; « ko »
  (code 503) si le planificateur est arrêté ou si aucun passage n'a abouti depuis plus
  de 14 heures, pour que Coolify redémarre le conteneur et prévienne.
- **Données** dans une base **SQLite** sur un volume persistant `/data` : articles (30
  jours), résumés du jour (7 jours), réglages, favoris, lus, alertes traitées, appareils
  abonnés aux notifications, état des notifications, sessions, clés VAPID. Schéma
  versionné, créé et migré au démarrage.
- **Premier démarrage** : base vide → réglages par défaut (ceux de la v2), clés VAPID
  générées et gardées sur le volume, première vérification lancée aussitôt.
- **Planificateur** : toutes les 2 h de 7 h à 21 h, Europe/Paris. **« Vérifier
  maintenant »** dans les réglages lance un passage (un seul à la fois, au plus un toutes
  les 5 minutes).
- **Variables d'environnement** (Coolify) : `APP_PASSWORD` et `SECRET_KEY` obligatoires
  (sans elles le serveur refuse de démarrer et le dit), `GEMINI_API_KEY`, `GEMINI_MODEL`,
  `TIMEZONE`, `APP_URL`, `TRUSTED_PROXIES` (1 par défaut), `EXPO_ACCESS_TOKEN`
  (facultative : seulement si la sécurité renforcée des notifications Expo est activée
  sur le compte ; le guide l'explique).

### Connexion et sécurité
- **Un seul utilisateur, un mot de passe.** Sessions enregistrées côté serveur,
  identifiant aléatoire, 90 jours, renouvelées à l'usage, révocables : « Se déconnecter »
  (cet appareil), « Déconnecter tous les appareils », et changer `APP_PASSWORD` ferme
  toutes les sessions.
- **Site web** : cookie `HttpOnly`, `Secure`, `SameSite=Lax` ; les requêtes qui modifient
  exigent en plus un en-tête propre à l'application.
- **Application Android** : jeton de session envoyé en en-tête `Authorization`, gardé
  dans le coffre sécurisé du téléphone (`expo-secure-store`), jamais affiché.
- **Adresse du serveur saisie à la première connexion** dans l'application Android
  (« Adresse de ton serveur » + mot de passe), puis gardée. Ni l'adresse ni rien de
  l'utilisateur n'est écrit dans le code ou dans l'APK : le même APK sert à n'importe
  quel serveur. Sur le site, l'adresse est celle du site lui-même. Adresse `https://`
  obligatoire.
- **Essais de mot de passe** : comparaison à temps constant ; 5 essais ratés par adresse
  → 15 minutes d'attente pour cette adresse seulement (jamais de blocage global) ;
  adresse lue dans l'en-tête du proxy de Coolify, en ne faisant confiance qu'au dernier
  relais.
- **Déconnexion ou session expirée** : l'application efface sa copie locale (articles,
  jeton) ; le site efface son stockage local. **La file des gestes non envoyés n'est
  jamais perdue en silence** : à l'expiration de la session, elle est gardée et envoyée
  après la reconnexion au même serveur ; à une déconnexion volontaire avec des gestes en
  attente, l'application prévient (« N gestes pas encore envoyés ») et propose d'attendre
  le réseau ou de se déconnecter quand même.
- Sans session, seuls la page de connexion, les fichiers du site et `/healthz` répondent.
- Site : politique de contenu stricte, pas d'affichage dans un cadre, polices servies par
  le site.
- **Affichage sûr** : texte des flux et de l'IA affiché comme texte (React l'échappe ;
  `dangerouslySetInnerHTML` et les vues web d'articles sont interdits) ; seuls les liens
  `http(s)` s'ouvrent, dans le navigateur du téléphone.

### API (forme laissée au constructeur)
Lecture : résumé d'un jour, liste des jours, recherche dans l'historique (faite par le
serveur), réglages, favoris, lus, alertes traitées, état du serveur (dernier passage,
sources en panne, volume persistant ou non). Écriture : réglages (validés par les règles
de `veille/settings.py`), garder / retirer, marquer lu, marquer une alerte traitée / non
traitée, enregistrer / retirer un appareil pour les notifications, lancer une
vérification, tester un flux, connexion / déconnexion.

**Tester un flux** : à l'ajout d'une source, le serveur essaie de la lire et répond
« flux valide », « ce n'est pas un flux RSS » ou « illisible pour l'instant : sera
vérifié au prochain passage ». **Toute adresse de source menant à une adresse privée,
locale ou interne est refusée** (après résolution du nom, à l'essai comme à chaque
passage, redirections comprises). La liste des sources est privée.

### Synchronisation
- **Clé d'un article** : son lien (déjà unique dans les données de la v2) ; favoris, lus,
  alertes traitées et ouverture depuis une notification s'appuient dessus.
- Le serveur est la seule référence. L'application et le site relisent à l'ouverture, au
  retour au premier plan et après une notification touchée.
- **Hors connexion (Android)** : l'application garde une copie locale des 7 derniers jours
  et des favoris, lisible sans réseau. Garder, marquer lu et marquer traité fonctionnent
  hors connexion : les gestes sont mis en file et envoyés au retour du réseau. Ces gestes
  sont sans conflit (le dernier gagne ; garder/retirer et traité/non traité portent la
  date du geste). Les réglages, eux, demandent le réseau.
- **Réglages modifiés à deux endroits** : un enregistrement fait depuis une version
  périmée est refusé ; l'application relit et dit que les changements sont à refaire.
- **Site web** : en ligne seulement (hors périmètre hors connexion) ; il le dit clairement
  quand le serveur est injoignable.

### Notifications
- **Android** : notifications Expo (`expo-notifications`). « Activer les notifications »
  demande l'autorisation et envoie au serveur le jeton de l'appareil ; le serveur passe
  par le service de notifications d'Expo. Toucher une notification ouvre l'écran concerné
  (l'alerte, ou Aujourd'hui).
- **Site** : notification du navigateur (Web Push, comme en v2), activable dans les
  réglages, facultative.
- Plusieurs appareils possibles ; chacun reçoit les messages. Un refus passager est
  réessayé. Pour Expo, un message accepté par le service d'Expo compte comme envoyé ;
  les accusés de réception sont relus au passage suivant et un appareil désinscrit
  (`DeviceNotRegistered`) est alors retiré. Un appareil web expiré (404/410) est retiré
  aussitôt.
- Une notification qui regroupe plusieurs alertes ouvre « Aujourd'hui » ; une seule
  alerte ouvre sa fiche.
- La décision reste celle de `veille/notify.py`. L'état « en attente » (et le résumé du
  jour) n'est vidé qu'après un envoi réussi à au moins un appareil, ou s'il n'y a aucun
  appareil.
- Échec d'un passage : notification le matin seulement, comme en v2 ; les réglages
  affichent toujours la date et le résultat du dernier passage.

### Interface
- **Direction visuelle** : celle de la maquette mobile validée en conversation — thème
  sombre à cartes (le thème clair suit le réglage de l'appareil), carte d'alerte orange
  en tête avec « Quoi faire » visible, trois chiffres d'état (non lus, sources actives,
  dernière vérification), rubriques en pastilles à faire défiler pour filtrer, articles
  en cartes avec Garder et Partager, barre de navigation flottante (Aujourd'hui,
  Rechercher, À lire, Réglages), fiche d'alerte en plein écran.
- **Mise en page d'ordinateur** (site, 900 px et plus) : menu latéral fixe, alertes en
  tête, rubriques sur deux ou trois colonnes, réglages sur deux colonnes.
- **Nouveau** (proposé par l'auteur, **à confirmer par l'utilisateur**) : « **Marquer traitée** »
  sur une alerte, distinct de « lu », synchronisé ; une alerte traitée passe en bas, en
  plus discret. **Prénom** facultatif dans les réglages pour le « Bonjour » de l'accueil
  (enregistré sur le serveur, jamais dans le code).
- **Partage** : feuille de partage du téléphone (titre + lien) ; sur le site, partage du
  navigateur ou copie du lien.
- Accessibilité : tailles de texte du système respectées, boutons d'au moins 44 points,
  libellés pour les lecteurs d'écran.

### Installation et mises à jour de l'application Android
- **Configuration publique** : `app.config.ts` lit dans les variables d'EAS le
  propriétaire Expo et l'identifiant du projet ; rien de propre à l'utilisateur n'est
  commité. Nom de paquet Android neutre (`fr.veilletech.app`), modifiable par variable.
  `google-services.json` est déposé comme fichier secret d'EAS, jamais commité.
- L'APK est fabriqué par **EAS Build** (service de construction d'Expo) avec un compte
  Expo **créé par l'utilisateur** ; le guide donne les commandes. Installation directe
  sur le téléphone, sans Play Store.
- Les notifications Android d'Expo demandent un projet Firebase (gratuit) relié au
  compte Expo : étape du guide, faite par l'utilisateur. Aucun fichier de clé Firebase
  n'est commité.
- Les règles de Google sur l'installation d'applications hors Play Store se durcissent :
  à vérifier au moment de construire, et le guide dit quoi faire.
- Mises à jour : nouvel APK, ou mise à jour à distance d'Expo si elle reste gratuite pour
  cet usage (au constructeur de vérifier).

### Ce qui disparaît
L'interface `web/`, `.github/workflows/veille.yml`, l'écriture par jeton GitHub,
`config/settings.json` comme source de vérité (il devient les valeurs par défaut du
premier démarrage), les données commitées dans `web/data`, `.outbox.json`. GitHub Pages
est désactivé, avec l'accord de l'utilisateur, une fois le VPS vérifié.

### Déploiement (fait par l'utilisateur dans Coolify, avec un guide pas à pas)
Nouvelle ressource depuis le dépôt public, construction par `Dockerfile`, domaine,
volume persistant `/data`, variables d'environnement, contrôle de santé `/healthz`,
déploiement automatique à chaque `push`, notifications de Coolify activées. Le README
est réécrit pour ce parcours (serveur, puis APK, puis Firebase). L'auteur ne peut pas
agir dans Coolify, dans le compte Expo ni dans Firebase : il fournit le guide et vérifie
le site une fois l'adresse donnée.

## Contraintes
- Dépôt public : aucune clé, aucun mot de passe, aucune adresse de serveur, aucune
  donnée, rien sur l'employeur.
- Coût zéro en plus du VPS (offres gratuites d'Expo et de Firebase) ; dépendances
  épinglées.
- Conteneur sans privilèges (non root), n'écrit que dans `/data`.
- Les modules Python de la v2 sont réutilisés, pas réécrits ; leurs tests restent verts.
- Tout le texte visible en français.

## Pannes
- Volume non monté : le serveur démarre, mais dit (réglages, journaux) que les données ne
  survivront pas au redéploiement (fichier témoin sur `/data`).
- Gemini indisponible ou sans clé : titres d'origine, comme en v2.
- Redémarrage pendant un passage : le passage suivant rattrape.
- Serveur injoignable : l'application montre sa copie locale avec « Hors connexion,
  dernière mise à jour à … » ; le site affiche un message clair.

## Laissé au constructeur
Service worker écrit à la main pour Web Push sur le site ; souplesse de la politique de
contenu pour les styles injectés par react-native-web ; export statique servi par Python
avec renvoi vers l'application pour les chemins inconnus.

Cadre web Python et planificateur, schéma de la base, forme de l'API, bibliothèques Expo
(stockage local, navigation, état), stratégie de cache, détail de la mise en page
d'ordinateur, tests (pytest pour le serveur, Jest pour la logique de l'application).
