"""The v3 server: API, website files and the scheduler, in one process. python -m veille.server"""
import json
import logging
import os
import sys
import threading
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse, Response

from veille import auth
from veille.db import MARK_KINDS, Database, StaleSettings
from veille.deliver import check_receipts, notify_after_pass, vapid_keys
from veille.netguard import probe_feed
from veille.run import run_pass
from veille.search import search
from veille.settings import CATALOGUE, upgrade_catalogue, validate_settings

VERSION = "3.0.0"
SLOTS = range(7, 22, 2)  # 7 h 05, 9 h 05 … 21 h 05
MANUAL_GAP = timedelta(minutes=5)
HEADERS = {
    "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
                               "connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
}
NO_CACHE = {"index.html", "sw.js"}
MAX_BODY = 1024 * 1024  # the login route answers anyone: no body may fill the memory
TOO_BIG = "Requête trop volumineuse"
log = logging.getLogger("veille")


def _too_big(length: str | None) -> bool:
    try:
        return length is not None and int(length) > MAX_BODY
    except ValueError:
        return True


class ConfigError(Exception):
    pass


def _flag(value: str | None, default: bool) -> bool:
    if value is None or value.strip() == "":
        return default
    return value.strip().lower() not in ("0", "false", "non", "no", "off")


@dataclass
class Config:
    password: str
    secret: str
    data_dir: Path
    web_dir: Path
    timezone: str = "Europe/Paris"
    trusted_proxies: int = 1
    cookie_secure: bool = True
    port: int = 8000

    @classmethod
    def from_env(cls) -> "Config":
        env = os.environ
        for name in ("APP_PASSWORD", "SECRET_KEY"):
            if not env.get(name):
                raise ConfigError(f"La variable {name} est obligatoire : ajoute-la dans Coolify puis redémarre.")
        try:
            proxies, port = int(env.get("TRUSTED_PROXIES") or 1), int(env.get("PORT") or 8000)
        except ValueError:
            raise ConfigError("TRUSTED_PROXIES et PORT doivent être des nombres entiers.") from None
        tz = env.get("TIMEZONE") or "Europe/Paris"
        try:
            ZoneInfo(tz)
        except Exception:
            raise ConfigError(f"Fuseau horaire inconnu : {tz}") from None
        return cls(password=env["APP_PASSWORD"], secret=env["SECRET_KEY"],
                   data_dir=Path(env.get("DATA_DIR") or "/data"), web_dir=Path(env.get("WEB_DIR") or "/srv/web"),
                   timezone=tz, trusted_proxies=max(0, proxies),
                   cookie_secure=_flag(env.get("COOKIE_SECURE"), True), port=port)


def next_pass(now_local: datetime) -> datetime:
    """The first slot strictly after now, in the same time zone (summer time handled by zoneinfo)."""
    tz = now_local.tzinfo
    day = now_local.date()
    for _ in range(2):
        for hour in SLOTS:
            slot = datetime(day.year, day.month, day.day, hour, 5, tzinfo=tz)
            if slot > now_local:
                return slot
        day += timedelta(days=1)
    raise AssertionError("unreachable")


def volume_persistent(data_dir: Path, ismount=os.path.ismount) -> bool:
    """False when the data would vanish with the container: the guide explains the volume."""
    data_dir = Path(data_dir)
    data_dir.mkdir(parents=True, exist_ok=True)
    marker, base = data_dir / ".volume", data_dir / "veille.db"
    lost_marker = base.exists() and not marker.exists()
    marker.touch()
    persistent = not lost_marker and ismount(str(data_dir))
    if not persistent:
        log.warning("Le dossier %s n'est pas un volume persistant : les données seront perdues "
                    "au prochain déploiement.", data_dir)
    return persistent


def data_dir_writable(data_dir: Path) -> bool:
    try:
        Path(data_dir).mkdir(parents=True, exist_ok=True)
        probe = Path(data_dir) / ".ecriture"
        probe.write_text("ok", encoding="utf-8")
        probe.unlink()
        return True
    except OSError:
        return False


def startup_pass_due(db, now: datetime, tz: ZoneInfo) -> bool:
    last = db.last_run()
    if last is None:
        return True
    local = now.astimezone(tz)
    return now - datetime.fromisoformat(last["at"]) > timedelta(hours=2) and 7 <= local.hour < 22


def default_pass(tz: ZoneInfo):
    def run(db, now):
        result = run_pass(db, now, tz=tz)
        settings, _ = validate_settings(db.get_settings()[0])
        notify_after_pass(db, result, now.astimezone(tz), settings["notifications"])
        check_receipts(db)
        return result
    return run


class Scheduler:
    """Runs passes at the slots; one pass at a time, scheduled or asked for."""

    def __init__(self, db, tz, clock, pass_runner):
        self.db, self.tz, self.clock, self.pass_runner = db, tz, clock, pass_runner
        self.lock = threading.Lock()
        self.started = clock()
        self.last_manual: datetime | None = None
        self._thread: threading.Thread | None = None
        self._manual: threading.Thread | None = None
        self._stop = threading.Event()

    def alive(self) -> bool:
        return self._thread is not None and self._thread.is_alive()

    def _one_pass(self) -> None:
        try:
            self.pass_runner(self.db, self.clock())
        except Exception:
            log.exception("Passage interrompu par une erreur")

    def run_locked(self) -> None:
        with self.lock:
            self._one_pass()

    def _loop(self) -> None:
        if startup_pass_due(self.db, self.clock(), self.tz):
            self.run_locked()
        while not self._stop.is_set():
            wait = (next_pass(self.clock().astimezone(self.tz)) - self.clock()).total_seconds()
            if self._stop.wait(max(1.0, wait)):
                return
            self.run_locked()

    def start(self) -> None:
        self._thread = threading.Thread(target=self._loop, name="planificateur", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()

    def manual(self) -> bool:
        """Start a pass now unless one is running or the last asked one is under 5 minutes old."""
        now = self.clock()
        if self.last_manual and now - self.last_manual < MANUAL_GAP:
            return False
        if not self.lock.acquire(blocking=False):
            return False
        self.last_manual = now

        def work():
            try:
                self._one_pass()
            finally:
                self.lock.release()

        self._manual = threading.Thread(target=work, name="passage-demande", daemon=True)
        self._manual.start()
        return True

    def join_manual(self) -> None:
        if self._manual:
            self._manual.join()


def _error(status: int, detail: str, **extra) -> JSONResponse:
    return JSONResponse({"detail": detail, **extra}, status_code=status)


def _parse_at(value, now: datetime) -> datetime | None:
    if not isinstance(value, str):
        return None
    try:
        at = datetime.fromisoformat(value)
    except ValueError:
        return None
    if at.tzinfo is None:
        at = at.replace(tzinfo=timezone.utc)
    return min(at.astimezone(timezone.utc), now)  # a phone with a clock in the future cannot lock a mark


def upgrade_settings(db: Database) -> None:
    """New default sources reach a server started before them, once; the owner's choices stay."""
    done = db.get_state("catalogue", 1)
    if done >= CATALOGUE:
        return
    settings, version = db.get_settings()
    if version > 0:  # saved settings: add what is new to them
        upgraded, changed = upgrade_catalogue(settings, done)
        if changed:
            try:
                db.save_settings(upgraded, version)
            except StaleSettings:
                return  # changed at the same moment: tried again at the next start
    db.set_state("catalogue", CATALOGUE)


def create_app(config: Config, db: Database | None = None, *, start_scheduler: bool = True,
               clock=lambda: datetime.now(timezone.utc), pass_runner=None) -> FastAPI:
    tz = ZoneInfo(config.timezone)
    persistent = volume_persistent(config.data_dir) if db is None else True
    db = db or Database(Path(config.data_dir) / "veille.db")
    vapid_keys(db)  # created on the first start, kept on the volume
    upgrade_settings(db)
    scheduler = Scheduler(db, tz, clock, pass_runner or default_pass(tz))
    limiter = auth.LoginLimiter(clock=clock)
    expected = auth.fingerprint(config.password, config.secret)
    web_dir = Path(config.web_dir).resolve()

    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    app.state.scheduler, app.state.db = scheduler, db

    @app.middleware("http")
    async def guard(request: Request, call_next):
        path = request.url.path
        request.state.session = None
        if path.startswith("/api/"):
            token, by_cookie = None, False
            header = request.headers.get("authorization", "")
            if header.lower().startswith("bearer "):
                token = header[7:].strip()
            elif request.cookies.get(auth.COOKIE):
                token, by_cookie = request.cookies[auth.COOKIE], True
            if _too_big(request.headers.get("content-length")):
                response = _error(413, TOO_BIG)
            elif request.method not in ("GET", "HEAD") and (by_cookie or not token) \
                    and request.headers.get("x-veille") != "1":
                response = _error(403, "Requête refusée")
            elif path == "/api/login":
                response = await call_next(request)
            else:
                session = db.session(token, clock()) if token else None
                if session and session["fingerprint"] != expected:  # the password changed since
                    db.delete_session(token)
                    session = None
                if not session:
                    response = _error(401, "Session expirée : reconnecte-toi")
                    if by_cookie:
                        response.delete_cookie(auth.COOKIE, path="/")
                else:
                    request.state.session, request.state.token = session, token
                    response = await call_next(request)
                    now = clock()
                    if path not in ("/api/logout", "/api/logout-all") and auth.needs_renewal(session["expires"], now):
                        until = now + timedelta(days=auth.SESSION_DAYS)
                        db.touch_session(token, until)
                        if by_cookie:
                            _set_cookie(response, token)
        else:
            response = await call_next(request)
        for name, value in HEADERS.items():
            response.headers[name] = value
        return response

    def _set_cookie(response: Response, token: str) -> None:
        response.set_cookie(auth.COOKIE, token, max_age=auth.SESSION_DAYS * 86400, httponly=True,
                            secure=config.cookie_secure, samesite="lax", path="/")

    async def _json(request: Request) -> dict:
        raw = bytearray()
        async for chunk in request.stream():  # a body sent without Content-Length is capped while reading
            raw += chunk
            if len(raw) > MAX_BODY:
                raise HTTPException(413, TOO_BIG)
        try:
            body = json.loads(raw)
            # JSON may carry lone surrogates ("\udc90") that SQLite cannot store: refuse the whole body
            json.dumps(body, ensure_ascii=False).encode("utf-8")
        except Exception:
            return {}
        return body if isinstance(body, dict) else {}

    @app.post("/api/login")
    async def login(request: Request):
        ip = auth.client_ip(request.client.host if request.client else "", request.headers.get("x-forwarded-for"),
                            config.trusted_proxies)
        if not limiter.allowed(ip):
            return _error(429, "Trop d'essais : réessaie dans 15 minutes")
        body = await _json(request)
        password, client = body.get("password"), body.get("client")
        if client not in ("web", "app"):
            return _error(422, "Client inconnu")
        if not isinstance(password, str) or not auth.check_password(password, config.password):
            limiter.failed(ip)
            return _error(401, "Mot de passe incorrect")
        limiter.succeeded(ip)
        token = db.create_session(client, expected, clock())
        if client == "app":
            return {"token": token}
        response = JSONResponse({"ok": True})
        _set_cookie(response, token)
        return response

    @app.post("/api/logout")
    async def logout(request: Request):
        db.delete_session(request.state.token)
        response = JSONResponse({"ok": True})
        response.delete_cookie(auth.COOKIE, path="/")
        return response

    @app.post("/api/logout-all")
    async def logout_all():
        db.delete_all_sessions()
        response = JSONResponse({"ok": True})
        response.delete_cookie(auth.COOKIE, path="/")
        return response

    @app.get("/api/state")
    async def state():
        settings, _ = validate_settings(db.get_settings()[0])
        return {"days": db.days(), "last_run": db.last_run(),
                "server": {"persistent": persistent, "version": VERSION},
                "profile": settings["profile"],
                "counts": {"saved": len(db.marks("saved")), "treated": len(db.marks("treated"))}}

    @app.get("/api/digest/{day}")
    async def digest(day: str):
        found = db.digest(day)
        return found if found is not None else _error(404, "Aucun résumé pour ce jour")

    @app.get("/api/search")
    async def find(q: str = "", category: str = ""):
        return search(db, q[:200], category[:40])

    @app.get("/api/settings")
    async def get_settings():
        settings, version = db.get_settings()
        return {"settings": validate_settings(settings)[0], "version": version}

    @app.put("/api/settings")
    async def put_settings(request: Request):
        body = await _json(request)
        version = body.get("version")
        if type(version) is not int:
            return _error(422, "Version manquante", warnings=["Version des réglages manquante."])
        cleaned, warnings = validate_settings(body.get("settings"))
        if warnings:
            return _error(422, "Réglages invalides", warnings=warnings)
        try:
            new_version = db.save_settings(cleaned, version)
        except StaleSettings:
            return _error(409, "Réglages modifiés ailleurs : recharge puis refais tes changements")
        return {"settings": cleaned, "version": new_version}

    def marks_state() -> dict:
        return {"saved": db.marks("saved"),
                "read": [m["link"] for m in db.marks("read")],
                "treated": [m["link"] for m in db.marks("treated")]}

    @app.get("/api/marks")
    async def get_marks():
        return marks_state()

    @app.post("/api/marks")
    async def post_marks(request: Request):
        ops = (await _json(request)).get("ops")
        now = clock()
        for op in ops if isinstance(ops, list) else []:
            if not isinstance(op, dict):
                continue  # one bad gesture never blocks the others in the phone's queue
            kind, link, on = op.get("kind"), op.get("link"), op.get("on")
            at = _parse_at(op.get("at"), now)
            if kind not in MARK_KINDS or not isinstance(link, str) or not link.startswith(("http://", "https://")) \
                    or len(link) > 2000 or type(on) is not bool or at is None:
                continue
            entry = op.get("entry") if isinstance(op.get("entry"), dict) else None
            db.set_mark(kind, link, on, at, entry)
        return marks_state()

    @app.post("/api/devices")
    async def add_device(request: Request):
        body = await _json(request)
        kind, token = body.get("kind"), body.get("token")
        if kind not in ("expo", "web") or not isinstance(token, str) or not 0 < len(token) <= 4096:
            return _error(422, "Appareil invalide")
        db.add_device(kind, token)
        return {"ok": True}

    @app.delete("/api/devices")
    async def remove_device(request: Request):
        token = (await _json(request)).get("token")
        if isinstance(token, str):
            db.remove_device(token)
        return {"ok": True}

    @app.get("/api/push-key")
    async def push_key():
        return {"key": vapid_keys(db)[1]}

    @app.post("/api/run")
    async def run_now():
        if not scheduler.manual():
            return _error(429, "Une vérification est déjà en cours ou vient d'être faite : réessaie dans 5 minutes")
        return JSONResponse({"ok": True}, status_code=202)

    @app.post("/api/probe")
    async def probe(request: Request):
        url = (await _json(request)).get("url")
        if not isinstance(url, str) or len(url) > 2000:
            return _error(422, "Adresse invalide")
        return {"result": await _in_thread(probe_feed, url)}

    @app.get("/healthz")
    async def healthz():
        now, last = clock(), db.last_success()
        ok = scheduler.alive()
        if ok and last is not None:
            ok = now - last <= timedelta(hours=14)
        elif ok:
            ok = now - scheduler.started <= timedelta(minutes=30)
        return PlainTextResponse("ok" if ok else "ko", status_code=200 if ok else 503)

    @app.api_route("/api/{rest:path}", methods=["GET", "POST", "PUT", "DELETE", "PATCH"])
    async def unknown_api(rest: str):
        return _error(404, "Route inconnue")

    @app.get("/{rest:path}")
    async def site(rest: str):
        target = (web_dir / rest).resolve() if rest else web_dir / "index.html"
        if not target.is_relative_to(web_dir) or not target.is_file():
            target = web_dir / "index.html"
        if not target.is_file():
            return PlainTextResponse("Site absent : l'export web n'a pas été copié.", status_code=404)
        headers = {"Cache-Control": "no-cache"} if target.name in NO_CACHE else {}
        return FileResponse(target, headers=headers)

    if start_scheduler:
        scheduler.start()
    return app


async def _in_thread(func, *args):
    import anyio
    return await anyio.to_thread.run_sync(func, *args)


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    sys.stdout.reconfigure(encoding="utf-8")
    try:
        config = Config.from_env()
    except ConfigError as error:
        print(f"Démarrage impossible : {error}", file=sys.stderr)
        return 1
    if not data_dir_writable(config.data_dir):
        print(f"Démarrage impossible : le dossier {config.data_dir} n'est pas accessible en écriture. "
              "Dans Coolify, monte un volume (pas un dossier de l'hôte) sur /data.", file=sys.stderr)
        return 1
    import uvicorn
    uvicorn.run(create_app(config), host="0.0.0.0", port=config.port, proxy_headers=False,
                server_header=False, log_level="info")
    return 0


if __name__ == "__main__":
    sys.exit(main())
