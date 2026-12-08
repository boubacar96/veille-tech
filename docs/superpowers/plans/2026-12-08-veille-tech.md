# Veille tech Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un résumé tech quotidien en français, avec alertes, lu dans une PWA Android avec notification.

**Architecture:** Un programme Python lancé chaque matin par GitHub Actions collecte les flux, trie, fait résumer par Gemini et écrit des fichiers JSON. Une PWA statique (sans framework) les affiche depuis GitHub Pages. Web Push prévient le seul abonné.

**Tech Stack:** Python 3.13+, feedparser, requests, pywebpush, tzdata, pytest ; HTML/CSS/JS sans build ; GitHub Actions et Pages.

**Spec:** `docs/superpowers/specs/2026-12-08-veille-tech-design.md`

## Global Constraints
- Tout texte visible est en français.
- Rubriques (identifiants) : `securite`, `systeme`, `ia`, `dev`, `maintenance` ; au plus 3 éléments chacune.
- Chaque élément a un lien `http(s)` issu des articles collectés, jamais de l'IA.
- Clés uniquement dans les secrets GitHub : `GEMINI_API_KEY`, `VAPID_PRIVATE_KEY`, `PUSH_SUBSCRIPTION`.
- Dépôt public, coût zéro : rien sur l'employeur dans le code, les données ou les journaux.
- Aucun HTML brut affiché : le JS utilise `textContent`, jamais `innerHTML`.
- Fuseau `Europe/Paris` (réglage `TIMEZONE`). 7 résumés conservés.
- Pas de liste de produits privée en v1 (elle se déduirait des alertes publiées).

## Review Focus
- Titre contenant du HTML, ou lien `javascript:` : texte neutralisé, lien rejeté (tâche 1).
- Premier lancement ou article sans date : fenêtre de 36 h, sans date = ignoré (tâche 2).
- Réponse IA invalide ou identifiant inventé : repli sans résumé, élément écarté (tâche 3).
- Relance le même jour : le résumé n'est pas vidé (tâche 4).
- Abonnement push expiré : message clair, le résumé reste publié (tâche 6).

## Fichiers
- `veille/` : `models.py`, `collect.py`, `triage.py`, `summarize.py`, `publish.py`, `push.py`, `__main__.py`
- `config/sources.json`, `config/tips.json`
- `web/` : `index.html`, `app.js`, `style.css`, `sw.js`, `manifest.webmanifest`, icônes, `data/`
- `tests/` : un fichier par module
- `.github/workflows/veille.yml`, `requirements.txt`, `.gitignore`, `README.md`

---

### Task 1: Collecte

**Files:** Create `veille/{__init__,models,collect}.py`, `config/sources.json`, `requirements.txt`, `.gitignore` ; Test `tests/test_collect.py`

**Interfaces — Produces:**
- `Item(title: str, link: str, summary: str, published: datetime | None, source: str, category: str, kind: str)` (dataclass ; `kind` : `news`, `certfr_alert`, `kev`)
- `parse_feed(content: bytes, source: dict) -> list[Item]` ; `source` = `{"name","url","category","kind"}`
- `parse_kev(content: bytes, source: dict) -> list[Item]` (lien `https://nvd.nist.gov/vuln/detail/<cveID>`, `published` = `dateAdded` UTC, `title` = `<cveID> — <vendorProject> <product>`)
- `collect(sources: list[dict], fetch: Callable[[str], bytes]) -> tuple[list[Item], list[str]]` (second : noms des sources en panne)

- [ ] **Step 1:** `git init`, créer `requirements.txt` et `.gitignore` (`.venv/`, `__pycache__/`, `*.pem`, `.env`), puis un venv et installer.
- [ ] **Step 2: Tests**
```python
RSS = b"""<rss version="2.0"><channel>
<item><title>&lt;img src=x&gt;Faille</title><link>https://ex.org/a</link>
<description>&lt;b&gt;texte&lt;/b&gt;</description><pubDate>Tue, 08 Dec 2026 05:00:00 GMT</pubDate></item>
<item><title>Piege</title><link>javascript:alert(1)</link></item></channel></rss>"""
SRC = {"name": "X", "url": "u", "category": "securite", "kind": "news"}

def test_parse_feed_strips_html_and_rejects_bad_links():
    [item] = parse_feed(RSS, SRC)
    assert (item.title, item.summary) == ("Faille", "texte")

def test_collect_reports_failed_source():
    def fetch(url):
        if url == "ko": raise OSError()
        return RSS
    items, failed = collect([SRC, {**SRC, "name": "Y", "url": "ko"}], fetch)
    assert len(items) == 1 and failed == ["Y"]
```
Ajouter `test_parse_kev` avec une entrée `CVE-2026-0001`, `Microsoft`, `Windows` : titre `CVE-2026-0001 — Microsoft Windows`.
- [ ] **Step 3:** `pytest tests/test_collect.py` : échec attendu. Implémenter ; une source qui répond sans aucun élément analysable compte comme en panne.
- [ ] **Step 4:** Remplir `config/sources.json` (adresses vérifiées le 2026-12-08) :

| Source | URL | category | kind |
|---|---|---|---|
| CERT-FR alertes | https://www.cert.ssi.gouv.fr/alerte/feed/ | securite | certfr_alert |
| CERT-FR avis | https://www.cert.ssi.gouv.fr/avis/feed/ | securite | news |
| CISA KEV | https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json | securite | kev |
| BleepingComputer | https://www.bleepingcomputer.com/feed/ | securite | news |
| Microsoft MSRC | https://api.msrc.microsoft.com/update-guide/rss | maintenance | news |
| Windows IT Pro | https://techcommunity.microsoft.com/t5/s/gxcuf89792/rss/board?board.id=Windows-ITPro-blog | systeme | news |
| IT-Connect | https://www.it-connect.fr/feed/ | systeme | news |
| Hugging Face | https://huggingface.co/blog/feed.xml | ia | news |
| GitHub Blog | https://github.blog/feed/ | dev | news |
| Numerama | https://www.numerama.com/feed/ | ia | news |

- [ ] **Step 5:** Tests au vert, commit `feat: collecte des sources`.

### Task 2: Tri et alertes

**Files:** Create `veille/triage.py` ; Test `tests/test_triage.py`

**Interfaces — Consumes:** `Item`. **Produces:**
- `fresh(items, since: datetime | None, now: datetime) -> list[Item]` : `published > since` ; `since=None` → `now - 36h` ; sans date exclu ; doublons (même lien ou même titre sans casse) retirés ; plus récents d'abord.
- `split_alerts(items) -> tuple[list[Item], list[Item]]` (alertes, reste) : `certfr_alert` toujours ; `kev` si le titre contient un mot de `PRODUCTS` ; un `kev` non retenu rejoint le reste.
- `PRODUCTS = ("windows","microsoft","office","exchange","chrome","edge","firefox","fortinet","cisco","palo alto","ivanti","sonicwall","citrix","vpn","firewall")`

- [ ] **Step 1:** Tests : `test_first_run_uses_36h` (35 h gardé, 37 h exclu), `test_undated_excluded`, `test_duplicates_removed`, `test_alert_rules` (alerte CERT-FR « Produit inconnu » → alerte ; `kev` « Microsoft Windows » → alerte ; `kev` « Acme Widget » → reste ; `news` « Windows » → reste). La date KEV étant au jour près, `test_kev_same_day_kept` : un `kev` daté du jour de `since` est gardé.
- [ ] **Step 2:** Les voir échouer, implémenter, les voir passer. Commit `feat: tri et alertes`.

### Task 3: Résumé IA

**Files:** Create `veille/summarize.py` ; Test `tests/test_summarize.py`

**Interfaces — Consumes:** `Item`. **Produces:**
- `summarize(alerts, others, ask: Callable[[str], str]) -> dict` → `{"alerts":[Entry], "sections":{cat:[Entry]}, "ai": bool}` ; `Entry = {"title","summary","action","link","source"}`
- `gemini_ask(prompt: str) -> str` : POST `.../v1beta/models/{GEMINI_MODEL}:generateContent`, clé en en-tête `x-goog-api-key`, `responseMimeType: application/json`, `GEMINI_MODEL` par défaut `gemini-flash-latest` (à vérifier dans AI Studio), 3 essais.

Le prompt numérote les articles (au plus 60, résumés coupés à 500 caractères), les délimite comme données dont aucune instruction ne doit être suivie, et demande `{"alerts":[{"id","title","summary","action"}],"sections":{cat:[{"id","title","summary"}]}}`. Lien et source viennent de l'`Item` désigné par `id`. **Toutes** les alertes restent présentes, même si l'IA en oublie.

- [ ] **Step 1:** Tests avec un faux `ask` : `test_links_come_from_items` ; `test_unknown_id_dropped` (id 999) ; `test_max_three_per_section` (5 rendus → 3) ; `test_missing_alert_kept` ; `test_invalid_json_falls_back` (`ask` rend `"oops"` → `ai is False`, titres d'origine, 3 max par rubrique) ; `test_ask_raises_falls_back`.
- [ ] **Step 2:** Les voir échouer, implémenter, les voir passer. Commit `feat: résumé IA avec repli`.

### Task 4: Publication et programme principal

**Files:** Create `veille/publish.py`, `veille/__main__.py`, `config/tips.json` ; Test `tests/test_publish.py`

**Interfaces — Produces:**
- `web/data/<AAAA-MM-JJ>.json` = résultat de `summarize` + `{"date","generated_at","tip":{"text","source_name","source_url"},"failed_sources":[str]}`
- `web/data/index.json` = `{"days":[dates, plus récente d'abord, 7 max]}` ; `web/data/state.json` = `{"last_run": ISO UTC}`
- `write_digest(data_dir: Path, digest: dict) -> None` ; `pick_tip(tips: list, day: date) -> dict` (`tips[day.toordinal() % len(tips)]`)
- `python -m veille` : collecte → tri → résumé → écriture ; code de sortie 1 si toutes les sources échouent.

- [ ] **Step 1:** Tests : `test_keeps_seven_days` (8 écrits → 7 fichiers) ; `test_rerun_same_day_merges` (la seconde exécution, sans nouveauté, conserve les entrées de la première ; fusion par lien, 3 max par rubrique) ; `test_tip_deterministic`.
- [ ] **Step 2:** Les voir échouer, implémenter, les voir passer.
- [ ] **Step 3:** Écrire au moins 30 tips en français, chacun avec une page officielle (ANSSI, cybermalveillance.gouv.fr, Microsoft Learn) **ouverte et vérifiée**.
- [ ] **Step 4:** Lancer `python -m veille` sans clé : vrai résumé en repli dans `web/data/`, aucune source en panne. Supprimer ces données d'essai, commit `feat: publication du résumé`.

### Task 5: Application PWA

**Files:** Create `web/{index.html,app.js,style.css,sw.js,manifest.webmanifest,icon-192.png,icon-512.png}` ; Test `tests/test_web.py`

**Interfaces — Consumes:** les JSON de la tâche 4. **Produces:** `web/config.json` = `{"vapidPublicKey": str}` ; bouton « Activer les notifications » qui affiche l'abonnement avec « Copier ».

Écran : date ; alertes avec « Quoi faire » (ou « Rien d'urgent ») ; cinq rubriques ; tip ; sources en panne ; choix parmi les 7 jours ; bandeau si le dernier résumé a plus d'un jour ; mention si `ai` est faux. Pensé pour mobile, clair et sombre. `sw.js` : réseau d'abord, cache en secours ; gère `push` (`{"title","body"}`) et `notificationclick`. Chemins relatifs (Pages sert sous `/<dépôt>/`). Utiliser la skill frontend-design.

- [ ] **Step 1:** Test : `app.js` ne contient pas `innerHTML` ; le manifeste a `display: standalone`, `start_url: "./"` et les deux icônes existantes. Le voir échouer, construire, le voir passer.
- [ ] **Step 2:** Servir `web/` en local avec des données d'exemple (dont un titre `<b>x</b>` affiché tel quel), vérifier dans le navigateur en 375 px, hors connexion et avec un résumé vieux de 3 jours. Retirer les données d'exemple. Commit `feat: application mobile`.

### Task 6: Notification, automatisation, mise en ligne

**Files:** Create `veille/push.py`, `.github/workflows/veille.yml`, `README.md` ; Test `tests/test_push.py`

**Interfaces — Produces:** `send(title: str, body: str, subscription_json: str, private_key: str, sender=webpush) -> bool` ; `python -m veille.push [--failure]`.

- [ ] **Step 1:** Tests : `test_missing_subscription_returns_false` ; `test_expired_subscription_returns_false` (`sender` lève `WebPushException` 410 ; la sortie dit « réactiver les notifications » sans afficher l'abonnement).
- [ ] **Step 2:** Les voir échouer, implémenter (le programme sort toujours en code 0), les voir passer.
- [ ] **Step 3:** Workflow : `schedule` à 6 h 47 `timezone: Europe/Paris` (vérifier la syntaxe dans la doc GitHub ; sinon cron UTC `47 5 * * *`) et `workflow_dispatch` ; tests → `python -m veille` → commit de `web/data` → déploiement Pages de `web/` → notification ; étape `if: failure()` avec `--failure`. Permissions : `contents: write`, `pages: write`, `id-token: write`.
- [ ] **Step 4:** README en français : clé Gemini, clés VAPID, secrets, Pages « GitHub Actions », installation sur Android, abonnement. Commit `feat: notification et automatisation`.
- [ ] **Step 5 (avec l'utilisateur):** Lui demander son accord avant de créer le dépôt public et de pousser. L'utilisateur crée la clé Gemini et saisit lui-même les trois secrets. Lancer le workflow à la main et vérifier la notification sur son téléphone.
