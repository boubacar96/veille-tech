# Veille tech

Une application Android de veille informatique, pour un support IT passionné de tech.

Toutes les 2 heures, de 7 h à 21 h (heure de Paris), un programme lit tes sources
(CERT-FR, CISA, Microsoft, BleepingComputer, IT-Connect, GitHub, Hugging Face, Numerama,
Frandroid, 9to5Google et celles que tu ajoutes), fait résumer l'essentiel en français par
Gemini et met l'application à jour.

- **Aujourd'hui** : les alertes d'abord, avec leur fiche (gravité, failles, produits
  touchés, quoi faire), puis tes rubriques et le conseil du jour.
- **Rechercher** : tous les articles des 30 derniers jours, par mot-clé et par rubrique.
- **À lire** : les articles que tu as gardés. Ils restent sur ton téléphone.
- **Réglages** : tes rubriques, tes sources RSS, tes notifications.

Tu reçois le résumé à la première vérification de la journée, puis une notification
seulement quand une nouvelle alerte tombe.

Ce dépôt est **public** : n'y mets jamais d'information sur ton entreprise ni de clé.
La liste de tes sources (`config/settings.json`) est publique elle aussi.

## Mise en route (une seule fois)

### 1. Clé Gemini
1. Va sur Google AI Studio et crée une clé d'API (offre gratuite).
2. Dans le dépôt GitHub : **Settings → Secrets and variables → Actions → New repository secret**,
   nom `GEMINI_API_KEY`.
3. Facultatif : une variable `GEMINI_MODEL` pour changer de modèle (par défaut `gemini-flash-latest`).

Le programme interroge Gemini au plus 8 fois par jour, et pas du tout quand il n'y a rien
de neuf. Si le quota gratuit est dépassé, les titres d'origine s'affichent à la place.

### 2. Clés de notification
Sur ton PC, dans ce dossier :

```
.venv\Scripts\python -m veille.keys
```

- La clé privée va dans le **secret** `VAPID_PRIVATE_KEY`.
- La clé publique va dans une **variable** (onglet *Variables*) `VAPID_PUBLIC_KEY`.

### 3. Publication
**Settings → Pages → Source : GitHub Actions.** Puis **Actions → Veille tech → Run workflow**.
L'adresse de l'application s'affiche à la fin de l'exécution.

### 4. Sur ton Android
1. Ouvre l'adresse dans Chrome, menu **⋮ → Ajouter à l'écran d'accueil**.
2. Ouvre l'application, onglet **Réglages**, touche **Activer les notifications**, puis **Copier**.
3. Colle le texte dans le secret `PUSH_SUBSCRIPTION`.
4. Relance le workflow : la notification doit arriver.

Si tu réinstalles l'application ou changes de téléphone, refais l'étape 4.

### 5. Jeton pour modifier les réglages depuis le téléphone
L'application enregistre tes rubriques et tes sources dans `config/settings.json`. Pour
cela elle a besoin d'un jeton GitHub **limité à ce seul dépôt**.

1. Sur GitHub : **Settings (ton compte) → Developer settings → Personal access tokens →
   Fine-grained tokens → Generate new token**.
2. **Repository access** : *Only select repositories*, puis ce dépôt uniquement.
3. **Permissions → Repository permissions → Contents : Read and write.** Rien d'autre.
4. **Expiration** : 1 an au plus. Note la date : il faudra en créer un nouveau.
5. Copie le jeton, ouvre l'application, onglet **Réglages**, colle-le dans **Jeton GitHub**
   et touche **Enregistrer le jeton**.

Le jeton reste sur ton téléphone et n'est envoyé qu'à GitHub. Il ne donne accès qu'aux
fichiers de ce dépôt. Si tu perds ton téléphone, supprime le jeton sur GitHub.
À savoir : il est rangé avec les données du site `ton-nom.github.io`. Si tu publies
d'autres sites sous ce même nom, ne lui donne pas accès à d'autres dépôts.

Sans jeton, l'application fonctionne normalement ; seuls les réglages sont en lecture seule.

## Réglages
- **Rubriques** : ajoute, renomme, ordonne, supprime. Une rubrique non suivie n'est plus
  collectée. Les alertes CERT-FR et CISA arrivent toujours.
- **Sources** : colle l'adresse d'un flux RSS. Si l'application ne peut pas le lire
  elle-même, il est vérifié au passage suivant ; une source en panne est signalée.
- **Notifications** : « Alertes seulement » ou « Tout », et la plage horaire (entre 7 h et 21 h).
  Une alerte trouvée hors plage est annoncée à la vérification suivante dans la plage.

Un changement est pris en compte à la vérification suivante, donc en 2 heures au plus.
Tu peux aussi modifier `config/settings.json` directement sur GitHub : un fichier invalide
est remplacé par les réglages par défaut, et l'application te le dit.

D'autres réglages se font dans le code :
- Conseils du jour : `config/tips.json`, chacun avec sa source.
- Produits qui déclenchent une alerte : `PRODUCTS` dans `veille/triage.py`.
- Heures de passage : `cron` dans `.github/workflows/veille.yml`.

## En cas de souci
- **Pas de résumé** : l'application affiche un avertissement ; regarde l'onglet **Actions**.
  Un échec t'est notifié le matin, pas à chaque passage.
- **« Abonnement expiré »** dans les journaux : refais l'étape 4.
- **« GitHub refuse le jeton »** : il a expiré ou n'a pas le droit *Contents* ; refais l'étape 5.
- **« Les réglages ont changé ailleurs »** : le fichier a été modifié sur GitHub entre-temps.
  Tes modifications n'ont pas été enregistrées ; l'application a relu la version à jour : refais-les.
- **Titres en anglais non résumés** : Gemini était indisponible ou la clé manque.
- GitHub peut retarder une exécution planifiée de quelques dizaines de minutes.
- Favoris et articles lus sont liés à ce téléphone : ils ne suivent pas sur un autre appareil.

## Développement
```
python -m venv .venv
.venv\Scripts\pip install -r requirements-dev.txt
.venv\Scripts\python -m pytest
node --test "tests/js/*.test.mjs"
.venv\Scripts\python -m veille
```
