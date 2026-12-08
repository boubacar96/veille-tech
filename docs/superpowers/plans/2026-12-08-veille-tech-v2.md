# Veille tech v2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Faire de la v1 une application complète : rubriques et sources gérées depuis le téléphone, passages toutes les 2 h, favoris, lus, recherche 30 jours, partage, fiche d'alerte.

**Architecture:** Le programme Python lit `config/settings.json` (rubriques, sources, notifications) au lieu de `config/sources.json`. Il tourne toutes les 2 h, ajoute ses nouveautés au résumé du jour, archive tous les articles 30 jours et décide de la notification avec un état persistant. La PWA devient multi-écran en modules ES : favoris et lus dans IndexedDB, réglages partagés écrits dans le dépôt via l'API GitHub avec un jeton à portée fine.

**Tech Stack:** Python (existant) ; JS modules ES sans build, tests de logique avec `node --test` (Node 22) ; GitHub Contents API.

**Spec:** `docs/superpowers/specs/2026-12-08-veille-tech-v2-design.md` (prolonge `2026-12-08-veille-tech-design.md`)

## Global Constraints
- Tout texte visible en français. Aucun `innerHTML`/`insertAdjacentHTML` dans `web/`.
- Aucun lien, rubrique, gravité ou CVE inventé par l'IA : liens des flux, rubriques de la liste de l'utilisateur, gravité par règle, CVE extraits du texte source.
- Les alertes CERT-FR (`certfr_alert`) et CISA (`kev`) passent toujours, même si leur rubrique n'est pas suivie.
- Rubriques par défaut : `securite` Sécurité 🔐, `systeme` Système 🖥️, `ia` IA 🤖, `dev` Développement 💻, `maintenance` Maintenance 🔧, `mobile` Mobile 📱.
- Notifications : mode `alerts` (défaut) ou `all` ; plage `start`..`end` en heures entières dans 7..21, défaut 7..21.
- Au plus 3 éléments par rubrique **par passage** ; résumés gardés 7 jours, archives 30 jours.
- Le jeton GitHub reste dans le `localStorage` du téléphone, n'est envoyé qu'à `https://api.github.com`, n'est jamais affiché.
- `config/settings.json` est public : l'écran Sources le rappelle.

## Review Focus
- `settings.json` modifié à la main ou par l'app et devenu invalide : le programme tourne avec les réglages par défaut et le signale (tâche 1).
- Rubrique supprimée alors que des sources ou d'anciens articles y pointent : sources renvoyées, anciens articles affichés sous « Autres » (tâches 1, 5).
- Passage retardé par GitHub (ex. 21 h → 22 h 10) : notification gardée pour le lendemain matin, pas perdue ni envoyée en pleine nuit (tâche 3).
- Deux enregistrements de réglages concurrents (app + modification sur GitHub) : refus 409, l'app relit et le dit (tâche 6).
- Article favori disparu de l'historique après 30 jours : reste dans « À lire » (tâche 5).

## Fichiers
- Python : `veille/settings.py` (nouveau), `veille/notify.py` (nouveau), modifs `collect.py`, `summarize.py`, `publish.py`, `__main__.py`, `push.py`
- Config : `config/settings.json` remplace `config/sources.json`
- Web : `web/index.html`, `web/style.css`, `web/sw.js`, `web/js/{logic,store,github,ui,today,search,saved,settings,main}.js` ; `web/app.js` supprimé
- Tests : `tests/test_settings.py`, `tests/test_notify.py`, ajouts aux tests existants, `tests/js/*.test.mjs`

---

### Task 1: Réglages partagés

**Files:** Create `veille/settings.py`, `config/settings.json`, `tests/test_settings.py` ; delete `config/sources.json`

**Produces:**
- `DEFAULTS: dict` = `{"version": 1, "categories": [...6 rubriques, "followed": True], "sources": [...10 sources v1 + Frandroid (https://www.frandroid.com/feed) et 9to5Google (https://9to5google.com/feed/) en mobile], "notifications": {"mode": "alerts", "start": 7, "end": 21}}`
- `load_settings(path: Path) -> tuple[dict, list[str]]` : réglages valides + avertissements en français.
- `active_sources(settings) -> list[dict]` : sources des rubriques suivies, plus toutes les `certfr_alert`/`kev`.

Règles : fichier absent ou JSON invalide → `DEFAULTS` + avertissement « Réglages illisibles : valeurs par défaut utilisées. » ; rubrique `id` `^[a-z0-9-]{1,30}$`, `name` 1–40 caractères, `emoji` ≤ 8 caractères, ids uniques, au plus 30 ; aucune rubrique valide → rubriques par défaut ; source : `url` `http(s)://`, `name` 1–60, `kind` ∈ {news, certfr_alert, kev} (défaut news), au plus 100 ; rubrique inconnue → première rubrique + avertissement ; notifications hors bornes → défaut.

- [ ] **Step 1:** Tests : `test_missing_file_gives_defaults`, `test_invalid_json_warns`, `test_unknown_category_moved_to_first`, `test_bad_url_dropped`, `test_hours_out_of_range_reset` (start 3 → 7), `test_unfollowed_category_skipped_but_alerts_kept`. Les voir échouer.
- [ ] **Step 2:** Implémenter, écrire `config/settings.json` = `DEFAULTS`, supprimer `sources.json`, tests au vert, commit `feat: réglages partagés`.

### Task 2: Rubriques dynamiques et fiche d'alerte

**Files:** Modify `veille/summarize.py`, `tests/test_summarize.py`

**Consumes:** `settings["categories"]`. **Produces:**
- `summarize(alerts, others, ask, categories: list[dict]) -> dict` : `sections` a une clé par rubrique **suivie** (dans l'ordre) ; une entrée d'alerte a en plus `severity` (`"Exploitée activement"` si `kev`, `"Alerte CERT-FR"` si `certfr_alert`), `cves` (liste unique, regex `CVE-\d{4}-\d{4,}` sur titre + résumé source, max 10) et `products` (≤ 5 chaînes IA de ≤ 60 caractères, passées par `_safe`).
- Le prompt liste les rubriques `id (nom)` ; l'IA choisit une rubrique de la liste ; id inconnu ignoré. Repli : rubrique de la source si suivie, sinon l'élément est ignoré.

- [ ] **Step 1:** Adapter les tests existants à la nouvelle signature, ajouter `test_unknown_category_ignored`, `test_alert_sheet_fields` (kev → « Exploitée activement », CVE extraits du texte source même si l'IA en invente, produits filtrés par `_safe`), `test_fallback_uses_source_category`. Les voir échouer.
- [ ] **Step 2:** Implémenter, tests au vert, commit `feat: rubriques dynamiques et fiche d'alerte`.

### Task 3: Décision de notification

**Files:** Create `veille/notify.py`, `tests/test_notify.py`

**Produces:** `decide(state: dict, now_local: datetime, prefs: dict, new_alerts: list[dict], new_items: int) -> tuple[dict | None, dict]` → (message `{"title","body"}` ou `None`, nouvel état). État : `{"summary_date": "AAAA-MM-JJ" | None, "pending_alerts": [titres], "pending_items": int}`.

Règles : ajouter les nouveautés au cumul ; hors plage (`not start <= heure <= end`) → `None` ; si `summary_date != aujourd'hui` → résumé (« N alertes à traiter » / « Rien d'urgent ce matin », corps « Ton résumé du jour est prêt. ») ; sinon alertes en attente → « N nouvelle(s) alerte(s) », corps = 1er titre ; sinon mode `all` et articles en attente → « N nouveaux articles » ; tout message envoyé remet le cumul à zéro.

- [ ] **Step 1:** Tests : `test_first_pass_sends_summary`, `test_later_pass_alert_only`, `test_later_pass_nothing_in_alerts_mode`, `test_all_mode_groups_articles`, `test_outside_window_keeps_pending` (alerte à 22 h 10 → `None`, puis à 7 h → résumé qui compte l'alerte en attente). Les voir échouer.
- [ ] **Step 2:** Implémenter, tests au vert, commit `feat: décision de notification`.

### Task 4: Passages, archives, programme principal

**Files:** Modify `veille/publish.py`, `veille/__main__.py`, `veille/push.py`, `tests/test_publish.py`, `tests/test_push.py`

**Produces:**
- `write_digest` : fusion sans plafond (chaque passage est déjà plafonné) ; `ai` = ancien **et** nouveau.
- `write_archive(data_dir, day: str, items: list[Item]) -> None` : `data/archive/<jour>.json` = `[{"title","link","source","category","summary"(300),"published","alert": bool}]` fusionné par lien ; 30 jours gardés ; `index.json` = `{"days": [7], "archive": [30]}`.
- `__main__` : `load_settings` → `active_sources` → … → `summarize(..., categories)` ; écrit `web/data/settings.json` (copie publique lue par l'app), ajoute les avertissements de réglages au résumé sous la clé `warnings` (affichés par l'app comme les sources en panne) ; appelle `decide` avec l'état `state["notify"]` et écrit le message éventuel dans `.outbox.json` à la racine (hors de `web/`, donc jamais publié ; ignoré par git).
- `python -m veille.push` envoie `.outbox.json` s'il existe ; `--failure` inchangé.

- [ ] **Step 1:** Tests : `test_archive_keeps_thirty_days`, `test_archive_merges_by_link`, `test_rerun_ai_flag_is_and`, `test_merge_not_capped`, `test_push_sends_outbox` / `test_push_no_outbox_sends_nothing`. Adapter `test_rerun_same_day_merges`. Les voir échouer.
- [ ] **Step 2:** Implémenter, tests au vert.
- [ ] **Step 3:** Lancer `python -m veille` deux fois : 12 sources sur 12 répondent, une archive, un résumé fusionné, une décision dans `.outbox.json` au premier passage seulement (si dans la plage). Nettoyer, commit `feat: passages toutes les 2 h et archives`.

### Task 5: Application multi-écran (lecture)

**Files:** Create `web/js/{logic,store,ui,today,search,saved,main}.js`, `tests/js/logic.test.mjs` ; Modify `web/index.html`, `web/style.css`, `web/sw.js`, `tests/test_web.py` ; delete `web/app.js`

**Produces (`logic.js`, pur, testé avec Node) :** `normalize(s)` (minuscules sans accents) ; `matches(entry, query, category)` ; `unreadCount(digests, readLinks: Set)` ; `categoryLabel(categories, id)` → `"🔐 Sécurité"` ou `"Autres"` ; `isSafeUrl(url)`.
**`store.js` :** IndexedDB `veille`, magasins `read` (clé lien) et `saved` (clé lien, copie complète de l'entrée + date d'ajout) ; `markRead(links)`, `readSet()`, `save(entry)`, `unsave(link)`, `savedList()`.

Écrans (barre d'onglets en bas) : **Aujourd'hui** (v1 + compteur « N nouveaux » + « Tout marquer lu », point sur les non-lus, fiche d'alerte dépliable : gravité, CVE vers NVD, produits, quoi faire, avis d'origine ; boutons Garder / Partager par article) ; **Rechercher** (champ + filtre rubrique, sur les archives chargées à la demande, résultats datés) ; **À lire** (favoris, du plus récent au plus ancien, retirer). Partage : `navigator.share({title, url})`, sinon copie du lien et « Lien copié ». Garder la direction visuelle v1.

- [ ] **Step 1:** `tests/js/logic.test.mjs` : accents (`matches({title:"Mise à jour Sécurité"}, "securite")`), filtre rubrique, `unreadCount`, `categoryLabel` inconnu → « Autres », `isSafeUrl("javascript:x") === false`. `node --test tests/js` échoue.
- [ ] **Step 2:** Implémenter, `node --test tests/js` et `pytest` au vert (`test_web.py` scanne tout `web/`).
- [ ] **Step 3:** Données d'exemple ; vérifier à 375 px : onglets, fiche d'alerte, favori qui survit au rechargement, recherche « securite », lu après ouverture, hors connexion. Nettoyer, commit `feat: application multi-écran`.

### Task 6: Écran Réglages et écriture GitHub

**Files:** Create `web/js/github.js`, `web/js/settings.js`, `tests/js/github.test.mjs`, `tests/js/settings.test.mjs`

**Produces :**
- `github.js` : `repoFromLocation(loc)` (`<owner>.github.io/<repo>/` → `{owner, repo}`, sinon `null`) ; `loadSettings(fetch, repo, token) -> {settings, sha}` (GET `/repos/{o}/{r}/contents/config/settings.json`, contenu base64 UTF-8) ; `saveSettings(fetch, repo, token, settings, sha) -> {sha}` (PUT, message `config: réglages depuis l'application`) ; erreurs typées `TokenError` (401/403/404), `ConflictError` (409/422).
- `logic.js` (ajouts) : `addCategory(s, name, emoji)` (id = slug du nom, suffixe `-2` si pris) ; `removeCategory(s, id, moveTo)` (sources renvoyées, refuse la dernière) ; `moveCategory(s, id, delta)` ; `addSource(s, name, url, category)` (refuse url non http(s) ou en double) ; `removeSource(s, url)`.

Écran : jeton (champ mot de passe, « Enregistrer le jeton », « Oublier le jeton », lien vers la création d'un jeton à portée fine, contenu en écriture sur ce dépôt) ; Rubriques (suivie oui/non, renommer, emoji, monter/descendre, supprimer avec choix de destination, ajouter) ; Sources (liste par rubrique, marquée « en panne » si dans `failed_sources` du dernier résumé, ajouter avec essai de lecture : succès → « Flux valide », échec réseau/CORS → « sera vérifié au prochain passage », supprimer, rappel que la liste est publique) ; Notifications (mode, début/fin 7–21, activation et abonnement push de la v1). « Enregistrer » envoie tout, puis « Enregistré : pris en compte au prochain passage (toutes les 2 h) ». Sans jeton : lecture de `data/settings.json`, contrôles désactivés, message expliquant quoi faire. Conflit : relire et « Les réglages ont changé ailleurs : vérifie et enregistre à nouveau. »

- [ ] **Step 1:** Tests Node avec faux `fetch` : `repoFromLocation`, aller-retour base64 avec accents et emoji, PUT avec `sha` et en-tête `Authorization: Bearer`, 409 → `ConflictError`, 401 → `TokenError` ; logique : slug en double, suppression qui renvoie les sources, dernière rubrique refusée, source en double refusée. Les voir échouer.
- [ ] **Step 2:** Implémenter, tests au vert.
- [ ] **Step 3:** Vérifier l'écran à 375 px (sans jeton : lecture seule ; ajout/suppression locaux). Commit `feat: écran réglages`.

### Task 7: Automatisation et documentation

**Files:** Modify `.github/workflows/veille.yml`, `README.md`, `.gitignore`

- [ ] **Step 1:** Workflow : `cron: "0 7-21/2 * * *"` en `Europe/Paris` ; ordre : installer → `python -m veille` → commit/push de `web/data` (rebase) → Pages → `python -m veille.push`. Échec : notification seulement si l'heure locale est avant 10 h ou si le lancement est manuel (`github.event_name == 'workflow_dispatch'`), pour ne pas répéter l'échec toute la journée. `.gitignore` : `.outbox.json`.
- [ ] **Step 2:** README : création du jeton à portée fine (dépôt unique, Contents lecture et écriture, expiration 1 an), écrans, réglages, quotas. Commit `feat: passages toutes les 2 h`.
- [ ] **Step 3:** `pytest` et `node --test tests/js` au vert.
