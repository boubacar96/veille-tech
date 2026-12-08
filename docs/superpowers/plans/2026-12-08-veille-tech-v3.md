# Veille tech v3 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remplacer GitHub Pages par un serveur sur le VPS (Coolify) et l'interface `web/` par une application Expo unique (Android + site web), synchronisées par le serveur.

**Architecture:** Un conteneur Python (FastAPI + planificateur en fil d'exécution + SQLite sur `/data`) réutilise le cœur v2 (`collect`, `triage`, `summarize`, `notify`, `settings`), expose une API authentifiée et sert l'export web d'Expo. Le projet Expo `app/` (TypeScript, Expo Router) produit l'APK Android (EAS Build) et le site ; une couche de synchronisation garde une copie locale et une file de gestes.

**Tech Stack:** Python 3.13 (image Docker), FastAPI, uvicorn, sqlite3 (bibliothèque standard), pywebpush, requests ; Expo SDK courant (`create-expo-app@latest`), Expo Router, TypeScript, AsyncStorage, expo-secure-store, expo-notifications, Jest (`jest-expo`).

**Spec:** `docs/superpowers/specs/2026-12-08-veille-tech-v3-serveur-design.md`

## Global Constraints
- Dépôt public : aucune clé, aucun mot de passe, aucune adresse de serveur, aucun identifiant Expo/Firebase, rien sur l'employeur, dans le code ou l'historique.
- Tout texte visible en français.
- Texte des flux et de l'IA affiché comme texte : `dangerouslySetInnerHTML`, `WebView` et `innerHTML` interdits ; seuls les liens `http(s)` s'ouvrent.
- Toute route de données exige une session ; sans session répondent seulement `/api/login`, `/healthz` et les fichiers du site.
- Requêtes qui modifient avec cookie : en-tête `X-Veille: 1` obligatoire.
- Variables obligatoires `APP_PASSWORD`, `SECRET_KEY` : sans elles le serveur refuse de démarrer.
- Le conteneur tourne en utilisateur non root et n'écrit que dans `/data`.
- Passages : 7 h 05, 9 h 05 … 21 h 05, `TIMEZONE` (défaut Europe/Paris) ; « Vérifier maintenant » au plus une fois toutes les 5 minutes, jamais deux passages à la fois.
- Garder 7 jours de résumés, 30 jours d'archives, 10 jours de liens vus.
- Les tests v2 des modules réutilisés restent verts ; dépendances épinglées.

## Review Focus
- Adresse de serveur mal saisie (sans `https://`, avec `/` final, `http://`, faute de frappe) : normalisée, `http://` refusé hors `localhost`, message clair, rien d'enregistré (tâche 7).
- Session expirée avec des gestes en file : la file survit et part après reconnexion au même serveur ; vers un autre serveur elle est abandonnée avec un avertissement (tâche 7).
- Source dont l'adresse ou une redirection mène à une adresse privée (127.0.0.1, 10.x, 169.254.x, ::1, nom qui résout en interne) : refusée à l'essai et à chaque passage (tâche 2).
- Favori gardé hors connexion sur le téléphone puis retiré sur le site avant la reconnexion : le geste le plus récent gagne, des deux côtés (tâches 1, 7).
- Envoi de notification refusé par tous les appareils : rien n'est vidé, le message repart au passage suivant (tâche 3).

## Fichiers
- Python : `veille/db.py`, `veille/netguard.py`, `veille/search.py`, `veille/run.py`, `veille/deliver.py`, `veille/auth.py`, `veille/server.py` (nouveaux) ; modifiés `veille/settings.py`, `veille/notify.py`, `veille/collect.py`, `veille/push.py` ; supprimés `veille/__main__.py` (remplacé par `python -m veille.server`), `veille/publish.py`.
- Tests Python : `tests/test_db.py`, `test_netguard.py`, `test_run.py`, `test_deliver.py`, `test_auth.py`, `test_server.py` ; `test_publish.py`, `test_web.py` supprimés avec leur code.
- App : `app/` (projet Expo) ; logique pure dans `app/src/lib/`, tests dans `app/src/lib/__tests__/`.
- Déploiement : `Dockerfile`, `.dockerignore`, `app/app.config.ts`, `app/eas.json`, `app/public/sw.js`, `README.md`.
- Supprimés à la fin : `web/`, `.github/workflows/veille.yml`, `tests/js/`, `.claude/launch.json` (remplacé).

---

### Task 1: Base de données

**Files:** Create `veille/db.py`, `tests/test_db.py` ; Modify `veille/settings.py`, `tests/test_settings.py`

**Produces:**
- `veille/settings.py` : `validate_settings(raw: dict) -> tuple[dict, list[str]]` (le corps actuel de `load_settings` après lecture du fichier ; `load_settings` l'appelle) ; nouvelle clé `profile: {"first_name": str}` (≤ 40 caractères, défaut `""`) dans `DEFAULTS` et la validation.
- `class Database(path: Path)` (une connexion par appel, `check_same_thread=False`, verrou interne, `PRAGMA journal_mode=WAL`), schéma versionné par `PRAGMA user_version`, migrations au démarrage. Méthodes :
  - réglages : `get_settings() -> tuple[dict, int]` (réglages, version ; base vide → `DEFAULTS`, version 0) ; `save_settings(settings: dict, expected_version: int) -> int` lève `StaleSettings` si la version a changé.
  - passages : `seen_links() -> set[str]`, `mark_seen(links, at: datetime)` (purge > 10 jours) ; `record_run(at, ok: bool, failed: list[str], warnings: list[str], new_count: int)` ; `last_run() -> dict | None` (`{"at","ok","failed","warnings","new_count"}`) ; `last_success() -> datetime | None`.
  - résumés : `merge_digest(day: str, digest: dict)` (mêmes règles que `publish.write_digest` v2 : fusion par lien sans plafond, `ai` = ancien ET nouveau, rubriques disparues gardées) ; `digest(day) -> dict | None` ; `days() -> list[str]` (7 plus récents, purge au-delà).
  - archives : `add_archive(day, items: list[Item])` (format v2 : title, link, source, category, summary 300, published, alert ; fusion par lien ; purge > 30 jours) ; `archive_entries() -> list[dict]` (avec `day`).
  - gestes : `set_mark(kind: Literal["saved","read","treated"], link: str, on: bool, at: datetime, entry: dict | None = None) -> bool` — **le dernier geste gagne** : ignoré (retourne False) si un geste plus récent existe pour (kind, link) ; `entry` (copie complète) gardé pour `saved` ; `marks(kind) -> list[dict]` (seulement `on`, avec `at` et `entry`) ; purge des `read` > 60 jours.
  - appareils : `add_device(kind: Literal["expo","web"], token: str)` (idempotent), `remove_device(token)`, `devices() -> list[dict]` ; reçus Expo : `add_receipts(ids: list[str], token_by_id: dict)`, `pending_receipts() -> dict[str, str]`, `clear_receipts(ids)`.
  - état clé/valeur : `get_state(key, default=None)`, `set_state(key, value)` (JSON) — sert à `notify`, aux clés VAPID.
  - sessions : `create_session(kind: Literal["web","app"], fingerprint: str) -> str` (jeton `secrets.token_urlsafe(32)`, stocké haché SHA-256) ; `session(token) -> dict | None` (`{"id","kind","fingerprint","expires"}`, expirée → None) ; `touch_session(token, until)` ; `delete_session(token)` ; `delete_all_sessions()`.

- [ ] **Step 1:** Tests : `test_empty_db_gives_defaults`, `test_settings_version_conflict` (sauver v0 → 1, resauver avec 0 → `StaleSettings`), `test_digest_merge_same_rules_as_v2` (reprendre les cas de `tests/test_publish.py` : fusion non plafonnée, `ai` en ET, rubrique supprimée gardée, 7 jours), `test_archive_thirty_days_and_merge`, `test_mark_last_writer_wins` (garder à t2, retirer à t1 < t2 → toujours gardé ; retirer à t3 → retiré), `test_saved_entry_survives_archive_purge`, `test_seen_purged_after_ten_days`, `test_session_token_stored_hashed` (le jeton en clair n'apparaît pas dans le fichier SQLite), `test_session_expiry`, `test_migrations_idempotent` (ouvrir deux fois), `test_profile_first_name_validated` (dans `test_settings.py` : 41 caractères → défaut + avertissement). Les voir échouer.
- [ ] **Step 2:** Implémenter. `pytest -q` au vert (les tests v2 restent verts). Commit `feat: base de données du serveur`.

### Task 2: Passage côté serveur et garde réseau

**Files:** Create `veille/netguard.py`, `veille/run.py`, `veille/search.py`, `tests/test_netguard.py`, `tests/test_run.py` ; Modify `veille/collect.py`

**Consumes:** `Database` (tâche 1), `collect`, `fresh`, `split_alerts`, `summarize`, `pick_tip` (déplacé de `publish.py` dans `run.py`).
**Produces:**
- `netguard.check_host(host: str, resolve=socket.getaddrinfo) -> None` lève `BlockedAddress` si une adresse résolue est privée, de bouclage, lien-local, réservée, multicast ou non spécifiée (`ipaddress`) ; `safe_fetch(url: str, get=requests.get, resolve=...) -> bytes` : `http(s)` seulement, redirections suivies à la main (5 au plus, chacune vérifiée), `timeout=30`, 5 Mo au plus. `collect.fetch_url` devient `safe_fetch`.
- `netguard.probe_feed(url) -> Literal["valid","not-a-feed","unreachable","blocked"]` (flux valide si `parse_feed` ou `parse_kev` donne au moins un élément).
- `run.run_pass(db: Database, now: datetime, *, fetch=safe_fetch, ask=gemini_ask, tz: ZoneInfo) -> PassResult` (`dataclass`: `ok: bool`, `new_items: int`, `alerts: list[dict]`, `shown: int`, `failed: list[str]`) : logique du `__main__` v2 sur la base (réglages depuis `db`, avertissements de réglages inclus, aucun appel IA sans nouveauté, `record_run` toujours appelé, `ok=False` si toutes les sources actives sont en panne). **Ne décide pas** des notifications (tâche 3).
- `search.normalize(text)`, `search.matches(entry, query, category)` (portage exact de `web/js/logic.js`), `search.search(db, query, category, limit=60) -> dict` (`{"total","entries"}`, plus récents d'abord).

- [ ] **Step 1:** Tests : `test_blocks_private_and_loopback` (`127.0.0.1`, `10.0.0.5`, `169.254.169.254`, `::1`, `192.168.1.1`, `fd00::1` ; résolveur factice), `test_blocks_redirect_to_internal` (faux `get` : 302 vers `http://127.0.0.1/` → `BlockedAddress`), `test_rejects_non_http_and_oversize`, `test_probe_feed_states`, `test_run_pass_writes_digest_archive_and_seen` (sources factices, IA factice), `test_run_pass_all_sources_down_records_failure`, `test_run_pass_nothing_new_no_ai_call`, `test_search_accents_and_category`. Les voir échouer.
- [ ] **Step 2:** Implémenter ; `pytest -q` au vert. Commit `feat: passage côté serveur et garde réseau`.

### Task 3: Notifications sur plusieurs appareils

**Files:** Create `veille/deliver.py`, `tests/test_deliver.py` ; Modify `veille/notify.py`, `tests/test_notify.py`, `veille/push.py`, `tests/test_push.py`

**Consumes:** `PassResult` (tâche 2), `Database` appareils/reçus/état.
**Produces:**
- `notify.decide` : `pending_alerts` devient une liste de `{"title","link"}` (les anciennes chaînes restent lues) ; le message gagne `"link"` quand une seule alerte est annoncée (sinon absent). Mêmes titres et corps qu'en v2.
- `deliver.EXPO_SEND = "https://exp.host/--/api/v2/push/send"`, `EXPO_RECEIPTS = "https://exp.host/--/api/v2/push/getReceipts"`.
- `deliver.send_all(db, message: dict, *, web_send=push.send, post=requests.post) -> bool` : envoie à tous les appareils ; Expo par lots de 100 (`{"to","title","body","data":{"link"},"sound":"default","priority":"high"}`, en-tête `Authorization: Bearer $EXPO_ACCESS_TOKEN` si défini) ; ticket `ok` = réussite (id mis en reçus en attente), ticket `DeviceNotRegistered` → appareil retiré ; web 404/410 → appareil retiré. Retourne True si au moins un appareil a accepté, ou s'il n'y a aucun appareil.
- `deliver.check_receipts(db, post=requests.post) -> None` : relit les reçus en attente, retire les appareils `DeviceNotRegistered`.
- `deliver.notify_after_pass(db, result: PassResult, now_local, prefs) -> None` : `decide` avec l'état `db.get_state("notify")` ; **l'état n'est enregistré que si aucun message ou si `send_all` retourne True** ; échec de passage (`ok=False`) → message d'échec seulement avant 10 h et au plus une fois par jour (`db` état `failure_notified`).
- `push.send(title, body, subscription_json, private_key, sender=webpush, wait=time.sleep, data: dict | None = None) -> bool | Literal["gone"]` : « gone » pour 404/410 ; `main`, `read_outbox`, `OUTBOX` supprimés.
- Clés VAPID générées au premier besoin par `deliver.vapid_keys(db) -> tuple[str, str]` (réutilise `veille.keys.generate`, gardées dans l'état).

- [ ] **Step 1:** Tests : `test_single_alert_message_has_link`, `test_pending_strings_still_read` (état v2), `test_send_all_expo_and_web_payloads`, `test_device_not_registered_removed` (ticket et reçu), `test_web_gone_removed`, `test_all_refused_keeps_pending` (tous les envois échouent → état inchangé, prochain passage renvoie), `test_no_devices_counts_as_sent`, `test_failure_notified_once_before_ten`, `test_expo_token_header_optional`. Adapter `test_push.py` (retirer outbox). Les voir échouer.
- [ ] **Step 2:** Implémenter ; `pytest -q` au vert. Commit `feat: notifications sur plusieurs appareils`.

### Task 4: Connexion et sessions

**Files:** Create `veille/auth.py`, `tests/test_auth.py`

**Produces:**
- `fingerprint(password: str, secret: str) -> str` (HMAC-SHA256) : une session dont l'empreinte ne correspond plus au mot de passe courant est refusée (changer `APP_PASSWORD` déconnecte tout).
- `check_password(given: str, expected: str) -> bool` (`hmac.compare_digest`).
- `class LoginLimiter(max_failures=5, window=timedelta(minutes=15), clock=...)` : `allowed(ip) -> bool`, `failed(ip)`, `succeeded(ip)` — par adresse seulement.
- `client_ip(peer: str, forwarded_for: str | None, trusted_proxies: int) -> str` : la n-ième adresse en partant de la droite de `X-Forwarded-For` (n = `trusted_proxies`), sinon `peer`.
- `SESSION_DAYS = 90`, `COOKIE = "veille_session"` ; renouvellement si moins de 80 jours restants.

- [ ] **Step 1:** Tests : `test_password_change_invalidates`, `test_limiter_per_ip` (5 échecs bloquent cette adresse 15 min, pas une autre ; succès remet à zéro), `test_client_ip_trusts_only_last_hop` (`"1.1.1.1, 2.2.2.2"` avec 1 → `2.2.2.2` ; 0 → pair ; en-tête absent → pair). Les voir échouer.
- [ ] **Step 2:** Implémenter ; tests au vert. Commit `feat: connexion et sessions`.

### Task 5: Serveur web et API

**Files:** Create `veille/server.py`, `tests/test_server.py` ; Modify `requirements.txt` (`fastapi`, `uvicorn` épinglés à la version installée), `requirements-dev.txt` (`httpx`) ; Delete `veille/__main__.py`, `veille/publish.py`, `tests/test_publish.py`

**Consumes:** tâches 1–4.
**Produces:** `create_app(config: Config, db: Database | None = None, *, start_scheduler=True) -> FastAPI`, `Config.from_env() -> Config` (lève `ConfigError` en français si `APP_PASSWORD` ou `SECRET_KEY` manque) ; `main()` lancé par `python -m veille.server` (uvicorn, port `PORT` défaut 8000, `proxy_headers` désactivé : l'adresse vient de `client_ip`).

Routes (JSON, préfixe `/api`, toutes authentifiées sauf mention) :
| Route | Rôle |
|---|---|
| `POST /api/login` (libre) `{password, client:"web"\|"app"}` | web → cookie `HttpOnly; Secure (si COOKIE_SECURE, défaut vrai); SameSite=Lax; Path=/` ; app → `{"token"}` ; 401 « Mot de passe incorrect », 429 « Trop d'essais : réessaie dans 15 minutes » |
| `POST /api/logout`, `POST /api/logout-all` | |
| `GET /api/state` | `{"days","last_run","server":{"persistent":bool,"version"},"profile","counts"}` |
| `GET /api/digest/{day}` | 404 si inconnu |
| `GET /api/search?q=&category=` | `search.search` |
| `GET /api/settings` → `{settings, version}` ; `PUT /api/settings {settings, version}` | 409 `StaleSettings` ; 422 `{"warnings"}` si `validate_settings` répare quoi que ce soit |
| `GET /api/marks` → `{"saved":[…],"read":[liens],"treated":[liens]}` ; `POST /api/marks {ops:[{kind,link,on,at,entry?}]}` | applique chaque geste (`set_mark`), répond l'état complet |
| `POST /api/devices {kind, token}`, `DELETE /api/devices {token}` ; `GET /api/push-key` → clé VAPID publique | |
| `POST /api/run` | 202 lancé ; 429 si < 5 min ou passage en cours |
| `POST /api/probe {url}` | `probe_feed` |
| `GET /healthz` (libre) | `ok` 200 / `ko` 503 (planificateur arrêté, ou dernier succès > 14 h alors qu'il en existe un, ou aucun succès 30 min après le démarrage) |

- Authentification : cookie (web) ou `Authorization: Bearer` (app) ; méthode non GET avec cookie sans `X-Veille: 1` → 403.
- En-têtes sur toutes les réponses : `Content-Security-Policy: default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`.
- Fichiers du site : `WEB_DIR` (défaut `/srv/web`) ; chemin inconnu hors `/api` → `index.html` ; `Cache-Control: no-cache` sur `index.html` et `sw.js`.
- Planificateur : `next_pass(now_local) -> datetime` (prochain 7 h 05 … 21 h 05) ; fil d'exécution qui dort jusque-là, lance `run_pass` puis `notify_after_pass` puis `check_receipts` ; au démarrage, passage immédiat si base vide ou dernier passage > 2 h et heure locale entre 7 h et 22 h ; un `threading.Lock` empêche deux passages.
- Volume : `DATA_DIR` (défaut `/data`) ; fichier témoin `.volume` absent au démarrage alors que la base existe → `persistent: false` ; absence de base et de témoin → on crée les deux, `persistent` vrai seulement si `DATA_DIR` est un point de montage (`os.path.ismount`) ; journal d'avertissement sinon.

- [ ] **Step 1:** Tests avec `TestClient` et base temporaire, planificateur coupé : `test_refuses_start_without_password`, `test_data_routes_need_session` (chaque route de données → 401), `test_login_cookie_and_token`, `test_cookie_write_needs_header`, `test_settings_conflict_409_and_repair_422`, `test_marks_roundtrip_last_writer_wins`, `test_run_rate_limited`, `test_healthz_states`, `test_spa_fallback_and_headers`, `test_logout_all`, `test_next_pass_slots` (6 h 59 → 7 h 05 ; 21 h 06 → lendemain 7 h 05 ; heure d'été/hiver). Les voir échouer.
- [ ] **Step 2:** Implémenter ; supprimer `__main__.py`, `publish.py`, `test_publish.py` ; `pytest -q` au vert.
- [ ] **Step 3:** Lancer localement `APP_PASSWORD=… SECRET_KEY=… DATA_DIR=<scratch> WEB_DIR=<dossier vide> COOKIE_SECURE=0 python -m veille.server` : `/healthz`, connexion par `curl`, `POST /api/run`, puis `GET /api/state` montre un passage réussi. Commit `feat: serveur web et API`.

### Task 6: Projet Expo et logique partagée

**Files:** Create `app/` via `npx create-expo-app@latest app` (modèle par défaut, TypeScript, Expo Router) ; `app/src/lib/{logic,settings,sync,api,server}.ts` et leurs tests `app/src/lib/__tests__/*.test.ts`

**Produces (pur, sans React, testé par Jest) :**
- `logic.ts` : portage de `web/js/logic.js` (`normalize`, `digestEntries`, `unreadCount`, `categoryLabel`, `groupSections`, `isSafeUrl`, `olderUnreadAlerts`) avec ses tests ; plus `sortAlerts(alerts, treated: Set<string>)` (traitées en bas, ordre stable).
- `settings.ts` : portage de `addCategory`, `updateCategory`, `removeCategory`, `moveCategory`, `addSource`, `removeSource`, `setNotifications` et de leurs tests ; plus `setFirstName(s, name)` (≤ 40).
- `server.ts` : `normalizeServerUrl(input: string): string` (ajoute `https://` s'il manque, retire `/` final et chemin, refuse `http://` sauf `localhost`/`127.0.0.1`, lève `Error` au message français).
- `sync.ts` : `type Op = {kind:"saved"|"read"|"treated"; link: string; on: boolean; at: string; entry?: Entry}` ; `applyOps(marks: Marks, ops: Op[]): Marks` (le plus récent gagne par (kind, link)) ; `mergeServer(server: Marks, pending: Op[]): Marks` (les gestes en file s'appliquent par-dessus l'état serveur) ; `class Queue` (persistée via un `Storage` injecté) : `push(op)`, `flush(send: (ops) => Promise<Marks>)` (envoie tout ou rien ; garde la file si échec réseau ; vide si succès), `owner` = adresse du serveur, `adopt(server)` (même serveur → garde ; autre → vide et renvoie le nombre de gestes perdus).
- `api.ts` : `class Api(base: string, auth: {kind:"cookie"} | {kind:"token", token: string}, fetch = globalThis.fetch)` avec une méthode par route de la tâche 5 ; ajoute `X-Veille: 1` sur les écritures ; lève `SessionExpired` (401), `Stale` (409), `Invalid(warnings)` (422), `Offline` (échec réseau), `TooMany` (429).

- [ ] **Step 1:** Créer le projet (`npx create-expo-app@latest app`), retirer les écrans d'exemple, ajouter `npx expo install expo-secure-store expo-notifications expo-device expo-constants @react-native-async-storage/async-storage` et `jest-expo` ; `app.json` remplacé par `app.config.ts` (tâche 9 le complète). Vérifier `npx expo export -p web` et `npx expo export -p android` sans erreur.
- [ ] **Step 2:** Tests Jest : portages de `tests/js/*.test.mjs`, `test normalizeServerUrl` (cas de la Review Focus), `test applyOps last writer wins`, `test mergeServer keeps pending`, `test queue survives failed flush`, `test queue adopt other server drops`, `test api adds header and maps errors`, `test sortAlerts treated last`. `npx jest` échoue.
- [ ] **Step 3:** Implémenter ; `npx jest` au vert ; `npx tsc --noEmit` sans erreur. Commit `feat: projet Expo et logique partagée`.

### Task 7: Connexion, synchronisation et copie locale dans l'application

**Files:** Create `app/src/state/{session,store}.tsx`, `app/src/storage.ts` (`Storage` sur AsyncStorage ; `tokenStore` : SecureStore en natif, aucun sur le web), `app/app/login.tsx`, `app/app/_layout.tsx`

**Consumes:** `api.ts`, `sync.ts`, `server.ts` (tâche 6).
**Produces:** `SessionProvider` (`serverUrl`, `api`, `login(url, password)`, `logout({force})`, état `signedIn | signedOut | expired`) et `StoreProvider` (`days`, `digests`, `marks`, `settings`, `state`, `offline: boolean`, `lastSync: Date`, `refresh()`, `mark(op)`).
- Web : `serverUrl = window.location.origin`, champ adresse masqué ; natif : champ « Adresse de ton serveur » (prérempli avec la dernière adresse).
- Copie locale (natif) : derniers `state`, 7 résumés, `marks` ; affichée immédiatement au démarrage, puis `refresh()`. Hors connexion → bandeau « Hors connexion, dernière mise à jour à HH h MM ».
- `refresh()` à l'ouverture, au retour au premier plan (`AppState`) si > 5 min, après une notification touchée ; `flush` de la file avant chaque relecture.
- 401 → état `expired`, retour à la connexion en gardant l'écran visé et **la file** ; reconnexion au même serveur → `flush`. Déconnexion volontaire avec file non vide → dialogue « N gestes pas encore envoyés » (« Attendre » / « Se déconnecter quand même ») ; déconnexion → copie locale et jeton effacés.

- [ ] **Step 1:** Tests Jest des parties pures ajoutées (s'il y en a) ; les parties React sont vérifiées à l'étape 3.
- [ ] **Step 2:** Implémenter.
- [ ] **Step 3:** Vérifier sur le web contre le serveur local (export web servi par `veille.server` avec `WEB_DIR=app/dist`) : connexion, mauvais mot de passe, déconnexion, session supprimée côté serveur → retour à la connexion. Commit `feat: connexion et synchronisation`.

### Task 8: Écrans

**Files:** Create `app/src/theme.ts`, `app/src/components/*`, `app/app/(tabs)/{index,search,saved,settings}.tsx`, `app/app/alert.tsx`, `app/public/sw.js`, `app/src/notifications.ts`

**Consumes:** `StoreProvider`, `SessionProvider`, `logic.ts`, `settings.ts`.
Direction visuelle : maquette mobile validée (thème sombre à cartes, clair si l'appareil est en clair ; orange `#F2A24A` pour les alertes, vert `#6FD0B0` pour le calme ; texte d'au moins 13 px, cibles tactiles ≥ 44 px, `accessibilityLabel` sur les boutons-icônes).
- **Aujourd'hui** : « Bonjour {prénom} » (ou « Bonjour » sans prénom), date ; carte d'alerte orange (gravité, titre, « Quoi faire », « Voir la fiche », « Marquer traitée ») avec pagination si plusieurs ; trois chiffres (non lus, sources actives `n / total`, heure du dernier passage, en rouge si échec) ; pastilles de rubriques (« Tout » + rubriques suivies, filtre) ; cartes d'articles (point non lu, source, Garder, Partager) ; « Tout marquer lu » ; conseil du jour ; jours précédents (sélecteur) ; bandeau des alertes non lues des jours précédents ; sources en panne et avertissements.
- **Fiche d'alerte** (`/alert?link=`) plein écran : gravité, titre, source et heure, résumé, « Quoi faire » (encadré vert), produits en pastilles, CVE vers NVD, « Lire l'avis d'origine », Garder, Partager, « Marquer comme traitée » / « Marquer comme non traitée ».
- **Rechercher** : champ + pastilles de rubrique, recherche serveur (300 ms après la frappe), résultats datés ; hors connexion → « La recherche demande une connexion ».
- **À lire** : favoris, du plus récent au plus ancien, Retirer, Partager.
- **Réglages** : prénom ; rubriques (suivie, nom, emoji, monter/descendre, supprimer avec destination, ajouter) ; sources par rubrique (en panne marquée, ajouter avec `POST /api/probe` : « Flux valide », « Ce n'est pas un flux RSS » (refus), « Illisible pour l'instant : sera vérifié au prochain passage », « Adresse interne refusée » (refus), supprimer) ; notifications (mode, plage 7–21 h, activer sur cet appareil) ; « Vérifier maintenant » ; dernier passage ; « Se déconnecter », « Déconnecter tous les appareils » ; avertissement si `server.persistent` est faux ; barre « Enregistrer » (409 → relire + « Les réglages ont changé ailleurs : tes modifications n'ont pas été enregistrées. Refais-les, puis enregistre. » ; 422 → avertissements affichés).
- **Navigation** : barre flottante (Aujourd'hui, Rechercher, À lire, Réglages, compteur de non-lus) ; **≥ 900 px** (`useWindowDimensions`) : menu latéral fixe, alertes en tête, rubriques en 2 colonnes (≥ 900) ou 3 (≥ 1280), réglages sur 2 colonnes.
- **Partage** : `Share.share({title, message: url})` en natif ; web : `navigator.share` sinon copie du lien + « Lien copié ».
- **Notifications** (`notifications.ts`) : natif → `expo-notifications` (permission, canal Android « Alertes » importance haute, `getExpoPushTokenAsync({projectId})`, `POST /api/devices`) ; toucher → `/alert?link=` si `data.link`, sinon Aujourd'hui, puis `refresh()` ; web → `public/sw.js` (événements `push` et `notificationclick`, aucune mise en cache) + abonnement avec `GET /api/push-key`.
- Liens ouverts par `Linking.openURL` après `isSafeUrl`.

- [ ] **Step 1:** Implémenter les écrans.
- [ ] **Step 2:** Vérifier dans le navigateur contre le serveur local, à 375 px puis 1280 px : chaque écran, fiche d'alerte, traitée qui passe en bas, favori ajouté puis visible dans À lire, recherche « securite », ajout de source `http://127.0.0.1/feed` refusé, conflit de réglages (modification parallèle via `curl`), contenu malveillant (titre `<img src=x onerror=alert(1)>` et lien `javascript:` injectés dans la base) affiché comme texte et lien inactif. `npx tsc --noEmit`, `npx jest`, `npx expo export -p android` sans erreur. Commit `feat: écrans de l'application`.

### Task 9: Conteneur, construction Android et guide

**Files:** Create `Dockerfile`, `.dockerignore`, `app/eas.json` ; Modify `app/app.config.ts`, `README.md`, `.gitignore`, `.claude/launch.json` ; Delete `web/`, `.github/workflows/veille.yml`, `tests/js/`, `tests/test_web.py` (`veille/keys.py` reste : il sert aux clés VAPID)

- `Dockerfile` multi-étapes : `node:22-slim` → `npm ci` puis `npx expo export -p web` dans `app/` ; `python:3.13-slim` → `pip install -r requirements.txt`, copie de `veille/`, `config/` et de `app/dist` vers `/srv/web`, utilisateur `veille` non root, `VOLUME /data`, `EXPOSE 8000`, `HEALTHCHECK` sur `/healthz`, `CMD ["python","-m","veille.server"]`.
- `app.config.ts` : nom « Veille tech », slug `veille-tech`, schéma `veilletech`, `android.package` = `process.env.ANDROID_PACKAGE ?? "fr.veilletech.app"`, `owner` et `extra.eas.projectId` lus dans `EXPO_OWNER`/`EAS_PROJECT_ID` (absents → omis), `android.googleServicesFile = process.env.GOOGLE_SERVICES_JSON` (fichier secret EAS), `web.output = "single"`, icônes reprises de `web/icon-*.png`.
- `eas.json` : profil `preview` → `android.buildType = "apk"`.
- `.gitignore` : `app/node_modules/`, `app/dist/`, `google-services.json`, `.env*`.
- README réécrit : présentation ; **1. Serveur dans Coolify** (ressource depuis le dépôt, Dockerfile, domaine, volume `/data`, variables `APP_PASSWORD`, `SECRET_KEY` avec `python -c "import secrets; print(secrets.token_urlsafe(48))"`, `GEMINI_API_KEY`, `TRUSTED_PROXIES`, contrôle de santé, notifications de Coolify, déploiement automatique) ; **2. Firebase** (projet, application Android avec le nom de paquet, téléchargement de `google-services.json`, dépôt comme fichier secret EAS, clé de compte de service FCM v1 dans les identifiants EAS) ; **3. APK** (`npm i -g eas-cli`, `eas login`, `eas init`, variables, `eas build -p android --profile preview`, installation du fichier, règles Google à vérifier) ; **4. Première connexion** ; **5. Mises à jour** ; **En cas de souci** ; **Développement local**.
- `.claude/launch.json` : configuration « veille-server » (`.venv/Scripts/python.exe -m veille.server`, port 8000, variables de dev).

- [ ] **Step 1:** Écrire les fichiers ; `docker build -t veille-tech .` réussit ; `docker run` avec un volume et les variables : `/healthz` répond, le site s'affiche, connexion et passage fonctionnent ; l'utilisateur du conteneur n'est pas root (`docker exec … id`).
- [ ] **Step 2:** Supprimer l'ancien code ; `pytest -q`, `npx jest`, `npx tsc --noEmit` au vert ; `git grep` sans adresse de serveur, identifiant Expo ni e-mail. Commit `feat: conteneur, construction Android et guide`.
