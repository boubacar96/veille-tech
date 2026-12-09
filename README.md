# Veille tech

Une veille informatique en français pour un support IT passionné de tech : une
application Android et un site web, synchronisés par ton propre serveur.

Toutes les 2 heures, de 7 h à 21 h (heure de Paris), le serveur lit 56 sources réparties
en 8 rubriques (sécurité, système, cloud et réseau, IA, développement, maintenance, mobile,
actu tech : CERT-FR, CISA, Microsoft, Zataz, LinuxFr, Korben, Next, The Hacker News…) et
celles que tu ajoutes, fait résumer l'essentiel par Gemini et
prévient ton téléphone quand une alerte de sécurité tombe.

- **Aujourd'hui** : les alertes d'abord (gravité, quoi faire, « Marquer traitée »), puis
  tes rubriques, le conseil du jour et les jours précédents.
- **Rechercher** : tous les articles des 30 derniers jours.
- **À lire** : les articles gardés, les mêmes sur le téléphone et sur le site.
- **Réglages** : prénom, rubriques, sources, notifications, « Vérifier maintenant ».

Le téléphone garde une copie des 7 derniers jours et fonctionne sans réseau ; ce que tu
gardes, lis ou traites hors connexion part au retour du réseau.

Ce dépôt est **public** : n'y mets jamais de mot de passe, de clé, l'adresse de ton
serveur ni rien sur ton entreprise. Tout cela se règle dans Coolify et dans Expo.

## 1. Le serveur dans Coolify

1. Dans Coolify : **+ New → Public Repository**, colle l'adresse de ce dépôt GitHub,
   branche `main`, **Build Pack : Dockerfile**.
2. **Domains** : ton domaine ou un sous-domaine (par exemple `veille.` suivi de ton
   domaine), en `https://`. Coolify obtient le certificat tout seul.
3. **Ports Exposes** : `8000`.
4. **Persistent Storage → + Add → Volume** : nom `veille-data`, chemin de destination
   `/data`. Choisis bien un *volume* et pas un dossier de l'hôte : sans lui, tout est
   perdu à chaque déploiement (le serveur le signale dans les Réglages).
5. **Environment Variables** :

   | Variable | Valeur |
   |---|---|
   | `APP_PASSWORD` | le mot de passe de l'application (long, à toi seul) |
   | `SECRET_KEY` | une clé aléatoire, voir la commande ci-dessous |
   | `GEMINI_API_KEY` | facultatif : clé de Google AI Studio (offre gratuite) |
   | `GEMINI_MODEL` | facultatif, par défaut `gemini-flash-latest` |
   | `TRUSTED_PROXIES` | `1` (le proxy de Coolify) |
   | `EXPO_ACCESS_TOKEN` | facultatif, seulement si tu actives la « sécurité renforcée des notifications » dans ton compte Expo |

   Pour `SECRET_KEY`, sur ton PC :

   ```powershell
   .venv\Scripts\python -c "import secrets; print(secrets.token_urlsafe(48))"
   ```

   Changer `APP_PASSWORD` déconnecte tous les appareils.
6. **Health Check** : laisse celui de Coolify **désactivé**. L'image a son propre
   contrôle (dans le `Dockerfile`), que Coolify utilise tout seul ; celui de Coolify
   demanderait `curl`, absent de l'image, et ferait échouer chaque déploiement. Le message
   « healthcheck needs curl or wget » du journal peut donc être ignoré. Le serveur répond
   « ko » si aucun passage n'a réussi depuis 14 heures, et Docker le signale alors.
7. **Notifications** de Coolify (e-mail, Discord, Telegram…) : active au moins les
   échecs de déploiement et de contrôle de santé.
8. **Deploy**. Les déploiements suivants se font tout seuls à chaque `push` sur `main`
   (« Auto Deploy », activé par défaut pour un dépôt public suivi par Coolify).

Ouvre ensuite ton adresse dans le navigateur : la page de connexion s'affiche, et le
premier résumé arrive une à deux minutes après le premier démarrage.

## 2. Firebase (pour les notifications Android)

Expo passe par Firebase pour réveiller le téléphone. Gratuit.

1. Sur la console Firebase : **Ajouter un projet** (Google Analytics inutile).
2. **Ajouter une application → Android**, nom de paquet `fr.veilletech.app` (ou celui
   que tu choisis dans `ANDROID_PACKAGE`, voir plus bas).
3. Télécharge `google-services.json`. **Ne le mets jamais dans le dépôt.**
4. **Paramètres du projet → Comptes de service → Générer une nouvelle clé privée** :
   un fichier JSON de compte de service. Lui non plus ne va jamais dans le dépôt.

## 3. L'application Android (APK)

Il faut un compte Expo gratuit (expo.dev) et Node.js sur le PC.

```powershell
npm install -g eas-cli
```

```powershell
cd app
```

```powershell
npm ci
```

```powershell
eas login
```

```powershell
eas init
```

`eas init` crée le projet sur ton compte et affiche son identifiant (`projectId`). Comme
la configuration (`app.config.ts`) ne contient rien de personnel, il te demande de
l'ajouter toi-même : réponds non, et range plutôt ces valeurs dans les variables d'EAS
(remplace les valeurs entre chevrons) :

```powershell
eas env:set --name EAS_PROJECT_ID --value <projectId> --environment preview --visibility plaintext
```

```powershell
eas env:set --name EXPO_OWNER --value <ton-compte-expo> --environment preview --visibility plaintext
```

Facultatif, pour un autre nom de paquet que `fr.veilletech.app` (le même que dans Firebase) :

```powershell
eas env:set --name ANDROID_PACKAGE --value <nom.de.paquet> --environment preview --visibility plaintext
```

Puis, sur expo.dev, dans ton projet :

- **Environment variables → Add variable** : nom `GOOGLE_SERVICES_JSON`, type
  **File**, environnement **preview**, visibilité **Secret**, et dépose
  `google-services.json`.
- **Credentials → Android → fr.veilletech.app → Service credentials → FCM V1 service
  account key → Add a service account key** : dépose le fichier du compte de service.
  (Même chose en ligne de commande : `eas credentials`, Android, Google Service Account,
  « Push Notifications (FCM V1) ».)

Les options de `eas` changent d'une version à l'autre : en cas de doute,
`eas env:set --help`.

Construction (dans les serveurs d'Expo, une dizaine de minutes) :

```powershell
eas build -p android --profile preview
```

À la fin, EAS donne un lien et un QR code vers le fichier `.apk`. Ouvre-le sur le
téléphone et autorise l'installation depuis cette source quand Android le demande.
Google durcit les règles d'installation hors Play Store : si Android refuse, consulte
la page « Install apps » d'Expo et l'aide Android du moment avant d'insister.

Si `eas build` ne trouve pas l'identifiant du projet, définis aussi les variables dans
la fenêtre PowerShell avant de relancer :

```powershell
$env:EAS_PROJECT_ID = "<projectId>"; $env:EXPO_OWNER = "<ton-compte-expo>"
```

## 4. Première connexion

- **Téléphone** : « Adresse de ton serveur » (ton domaine, `https://` est ajouté tout
  seul) et le mot de passe. Le même APK marche avec n'importe quel serveur.
- **Site** : ouvre ton adresse, entre le mot de passe.
- Puis **Réglages → Notifications → Activer sur cet appareil**, sur chaque appareil.

## 5. Mises à jour

- **Serveur et site** : un `push` sur `main` suffit, Coolify reconstruit.
- **Application Android** : relance `eas build -p android --profile preview` et
  installe le nouvel APK par-dessus l'ancien (les favoris sont sur le serveur, rien ne
  se perd).

## 6. Arrêter l'ancienne version (GitHub Pages)

Une fois le serveur vérifié (site ouvert, un passage réussi, une notification reçue) :

1. Sur GitHub, dans le dépôt : **Settings → Pages**, puis **Unpublish site**. Sans cela,
   l'ancien site et ses données restent en ligne.
2. **Settings → Secrets and variables → Actions** : supprime les secrets
   `GEMINI_API_KEY`, `VAPID_PRIVATE_KEY` et `PUSH_SUBSCRIPTION`, et la variable
   `VAPID_PUBLIC_KEY`. Ils ne servent plus : la clé Gemini vit maintenant dans Coolify.
3. Sur ton téléphone, désinstalle l'ancienne application web (raccourci de l'ancien site),
   qui ne recevra plus rien.

## En cas de souci

- **Page « Serveur injoignable »** : le conteneur est-il démarré dans Coolify ? Lis ses
  journaux (*Logs*).
- **Le conteneur refuse de démarrer** : le journal dit pourquoi (variable manquante,
  `/data` non accessible en écriture : il faut un volume, pas un dossier de l'hôte).
- **Avertissement « volume non persistant »** dans les Réglages : ajoute le volume
  `/data` (étape 1.4) puis redéploie.
- **Pas de notification sur le téléphone** : Réglages → Notifications → Activer sur cet
  appareil ; vérifie `google-services.json` et la clé FCM V1 dans Expo ; une
  notification refusée est réessayée au passage suivant.
- **Résumés en anglais ou bruts** : clé Gemini absente ou quota gratuit dépassé ; les
  titres d'origine sont affichés à la place.
- **Mot de passe oublié** : change `APP_PASSWORD` dans Coolify et redéploie.

## Développement local

```powershell
python -m venv .venv
```

```powershell
.venv\Scripts\pip install -r requirements-dev.txt
```

```powershell
.venv\Scripts\python -m pytest -q
```

```powershell
cd app; npm ci; npx jest; npx tsc --noEmit; npx expo export -p web
```

Le serveur local (configuration « veille-server » de `.claude/launch.json`) sert
`app/dist` sur le port 8000 avec le mot de passe de développement `essai-local`, les
données dans `.data-dev/`.
