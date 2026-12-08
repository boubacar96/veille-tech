# Veille tech

Chaque matin vers 7 h (heure de Paris), ce programme lit des sources fiables (CERT-FR,
CISA, Microsoft, BleepingComputer, IT-Connect, GitHub, Hugging Face, Numerama), fait
résumer l'essentiel en français par Gemini et publie le résultat dans une application
Android installable. Une notification te prévient quand le résumé est prêt.

Ce dépôt est **public** : n'y mets jamais d'information sur ton entreprise ni de clé.

## Mise en route (une seule fois)

### 1. Clé Gemini
1. Va sur Google AI Studio et crée une clé d'API (offre gratuite).
2. Dans le dépôt GitHub : **Settings → Secrets and variables → Actions → New repository secret**,
   nom `GEMINI_API_KEY`.
3. Facultatif : une variable `GEMINI_MODEL` pour changer de modèle (par défaut `gemini-flash-latest`).

### 2. Clés de notification
Sur ton PC, dans ce dossier :

```
.venv\Scripts\python -m veille.keys
```

- La clé privée va dans le **secret** `VAPID_PRIVATE_KEY`.
- La clé publique va dans une **variable** (onglet *Variables*) `VAPID_PUBLIC_KEY`.

### 3. Publication
**Settings → Pages → Source : GitHub Actions.** Puis **Actions → Veille du jour → Run workflow**.
L'adresse de l'application s'affiche à la fin de l'exécution.

### 4. Sur ton Android
1. Ouvre l'adresse dans Chrome, menu **⋮ → Ajouter à l'écran d'accueil**.
2. Ouvre l'application, touche **Activer les notifications**, puis **Copier**.
3. Colle le texte dans le secret `PUSH_SUBSCRIPTION`.
4. Relance le workflow : la notification doit arriver.

Si tu réinstalles l'application ou changes de téléphone, refais l'étape 4.

## Personnaliser
- Sources : `config/sources.json` (`category` : securite, systeme, ia, dev, maintenance ;
  `kind` : news, certfr_alert, kev).
- Conseils du jour : `config/tips.json`, chacun avec sa source.
- Produits qui déclenchent une alerte : `PRODUCTS` dans `veille/triage.py`.
- Heure : `cron` dans `.github/workflows/veille.yml`.

## En cas de souci
- **Pas de résumé** : l'application affiche un avertissement ; regarde l'onglet **Actions**.
- **« Abonnement expiré »** dans les journaux : refais l'étape 4.
- **Titres en anglais non résumés** : Gemini était indisponible ou la clé manque.
- GitHub peut retarder l'exécution planifiée de quelques dizaines de minutes.

## Développement
```
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt
.venv\Scripts\python -m pytest
.venv\Scripts\python -m veille
```
