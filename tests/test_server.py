from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient

from veille import server
from veille.db import Database
from veille.run import PassResult

PARIS = ZoneInfo("Europe/Paris")
W = {"X-Veille": "1"}


def make_config(tmp_path, **extra):
    web = tmp_path / "web"
    web.mkdir(exist_ok=True)
    (web / "index.html").write_text("<!doctype html><title>Veille</title>", encoding="utf-8")
    (web / "sw.js").write_text("self.addEventListener('push', () => {})", encoding="utf-8")
    (web / "icon.png").write_bytes(b"\x89PNG")
    values = dict(password="mot-de-passe", secret="cle-secrete", data_dir=tmp_path / "data", web_dir=web,
                  timezone="Europe/Paris", trusted_proxies=1, cookie_secure=True, port=8000)
    values.update(extra)
    return server.Config(**values)


class Clock:
    def __init__(self, moment):
        self.now = moment

    def __call__(self):
        return self.now


@pytest.fixture
def env(tmp_path):
    clock = Clock(datetime(2026, 12, 8, 10, tzinfo=timezone.utc))
    runs = []

    def fake_pass(db, now):
        runs.append(now)
        db.record_run(now, True, [], [], 0)
        return PassResult(ok=True)

    config = make_config(tmp_path)
    db = Database(tmp_path / "data" / "veille.db")
    app = server.create_app(config, db, start_scheduler=False, clock=clock, pass_runner=fake_pass)
    client = TestClient(app, base_url="https://testserver")
    return {"client": client, "db": db, "clock": clock, "runs": runs, "app": app, "config": config}


def login(client, kind="web", password="mot-de-passe"):
    return client.post("/api/login", json={"password": password, "client": kind}, headers=W)


def bearer(client):
    return {"Authorization": "Bearer " + login(client, "app").json()["token"]}


def test_refuses_start_without_password(monkeypatch):
    monkeypatch.delenv("APP_PASSWORD", raising=False)
    monkeypatch.setenv("SECRET_KEY", "x" * 32)
    with pytest.raises(server.ConfigError, match="APP_PASSWORD"):
        server.Config.from_env()
    monkeypatch.setenv("APP_PASSWORD", "abc")
    monkeypatch.setenv("SECRET_KEY", "")
    with pytest.raises(server.ConfigError, match="SECRET_KEY"):
        server.Config.from_env()
    monkeypatch.setenv("SECRET_KEY", "x" * 32)
    monkeypatch.setenv("COOKIE_SECURE", "0")
    monkeypatch.setenv("TRUSTED_PROXIES", "2")
    config = server.Config.from_env()
    assert config.cookie_secure is False and config.trusted_proxies == 2 and config.port == 8000


DATA_ROUTES = [("get", "/api/state"), ("get", "/api/digest/2026-12-08"), ("get", "/api/search?q=x"),
               ("get", "/api/settings"), ("put", "/api/settings"), ("get", "/api/marks"), ("post", "/api/marks"),
               ("post", "/api/devices"), ("delete", "/api/devices"), ("get", "/api/push-key"),
               ("post", "/api/run"), ("post", "/api/probe"), ("post", "/api/logout"), ("post", "/api/logout-all")]


def test_data_routes_need_session(env):
    client = env["client"]
    for method, path in DATA_ROUTES:
        response = client.request(method.upper(), path, headers={**W, "Authorization": "Bearer faux"}, json={})
        assert response.status_code == 401, path
        assert client.request(method.upper(), path, headers=W, json={}).status_code == 401, path


def test_login_cookie_and_token(env):
    client = env["client"]
    bad = login(client, password="non")
    assert bad.status_code == 401 and bad.json()["detail"] == "Mot de passe incorrect"
    web = login(client)
    assert web.status_code == 200 and "token" not in web.json()
    cookie = web.headers["set-cookie"]
    assert "veille_session=" in cookie and "HttpOnly" in cookie and "Secure" in cookie
    assert "samesite=lax" in cookie.lower() and "Path=/" in cookie
    assert client.get("/api/state").status_code == 200
    client.cookies.clear()
    headers = bearer(client)
    state = client.get("/api/state", headers=headers)
    assert state.status_code == 200
    body = state.json()
    assert set(body) >= {"days", "last_run", "server", "profile", "counts"}
    assert set(body["server"]) == {"persistent", "version"}


def test_oversized_body_refused(env):
    client = env["client"]
    big = b'{"password": "' + b"x" * (2 * 1024 * 1024) + b'"}'
    response = client.post("/api/login", content=big,
                           headers={**W, "Content-Type": "application/json"})
    assert response.status_code == 413 and response.json()["detail"] == "Requête trop volumineuse"

    def chunks():  # no Content-Length: the cap must hold while reading
        yield b'{"password": "'
        for _ in range(40):
            yield b"x" * 65536
        yield b'"}'
    streamed = client.post("/api/login", content=chunks(),
                           headers={**W, "Content-Type": "application/json"})
    assert streamed.status_code == 413


def test_login_rate_limited_per_address(env):
    client = env["client"]
    for _ in range(5):
        login(client, password="non", kind="app")
    blocked = login(client, kind="app")
    assert blocked.status_code == 429 and blocked.json()["detail"] == "Trop d'essais : réessaie dans 15 minutes"
    other = client.post("/api/login", json={"password": "mot-de-passe", "client": "app"},
                        headers={**W, "X-Forwarded-For": "5.5.5.5"})
    assert other.status_code == 200


def test_password_change_closes_sessions(env, tmp_path):
    headers = bearer(env["client"])
    changed = make_config(tmp_path, password="nouveau")
    app = server.create_app(changed, env["db"], start_scheduler=False, clock=env["clock"])
    assert TestClient(app, base_url="https://testserver").get("/api/state", headers=headers).status_code == 401


def test_cookie_write_needs_header(env):
    client = env["client"]
    login(client)
    assert client.post("/api/marks", json={"ops": []}).status_code == 403
    assert client.post("/api/marks", json={"ops": []}, headers=W).status_code == 200
    assert client.post("/api/login", json={"password": "mot-de-passe", "client": "web"}).status_code == 403
    client.cookies.clear()
    headers = bearer(client)  # the app's token is never sent by a browser on its own
    assert client.post("/api/marks", json={"ops": []}, headers=headers).status_code == 200


def test_settings_conflict_409_and_repair_422(env):
    client = env["client"]
    headers = {**bearer(client), **W}
    current = client.get("/api/settings", headers=headers).json()
    assert current["version"] == 0 and current["settings"]["profile"] == {"first_name": ""}
    settings = current["settings"]
    settings["profile"]["first_name"] = "Sam"
    saved = client.put("/api/settings", json={"settings": settings, "version": 0}, headers=headers)
    assert saved.status_code == 200 and saved.json()["version"] == 1
    stale = client.put("/api/settings", json={"settings": settings, "version": 0}, headers=headers)
    assert stale.status_code == 409
    settings["profile"]["first_name"] = "x" * 80
    broken = client.put("/api/settings", json={"settings": settings, "version": 1}, headers=headers)
    assert broken.status_code == 422 and broken.json()["warnings"]
    assert client.get("/api/state", headers=headers).json()["profile"] == {"first_name": "Sam"}


def test_marks_roundtrip_last_writer_wins(env):
    client = env["client"]
    headers = {**bearer(client), **W}
    entry = {"title": "Faille", "link": "https://ex.org/a", "category": "securite"}
    ops = [{"kind": "saved", "link": "https://ex.org/a", "on": True, "at": "2026-12-08T09:00:00+00:00",
            "entry": entry},
           {"kind": "treated", "link": "https://ex.org/b", "on": True, "at": "2026-12-08T09:00:00+00:00"},
           {"kind": "read", "link": "https://ex.org/c", "on": True, "at": "2026-12-08T09:00:00+00:00"},
           {"kind": "bizarre", "link": "https://ex.org/d", "on": True, "at": "2026-12-08T09:00:00+00:00"},
           {"kind": "read", "link": 5, "on": True, "at": "pas une date"}]
    state = client.post("/api/marks", json={"ops": ops}, headers=headers).json()
    assert state["saved"][0]["entry"] == entry
    assert state["treated"] == ["https://ex.org/b"] and state["read"] == ["https://ex.org/c"]
    older = [{"kind": "saved", "link": "https://ex.org/a", "on": False, "at": "2026-12-08T08:00:00+00:00"}]
    assert len(client.post("/api/marks", json={"ops": older}, headers=headers).json()["saved"]) == 1
    newer = [{"kind": "saved", "link": "https://ex.org/a", "on": False, "at": "2026-12-08T09:30:00+00:00"}]
    assert client.post("/api/marks", json={"ops": newer}, headers=headers).json()["saved"] == []
    future = [{"kind": "treated", "link": "https://ex.org/b", "on": False, "at": "2030-01-01T00:00:00+00:00"}]
    client.post("/api/marks", json={"ops": future}, headers=headers)  # a phone with a wrong clock
    again = [{"kind": "treated", "link": "https://ex.org/b", "on": True, "at": "2026-12-08T10:00:00+00:00"}]
    assert client.post("/api/marks", json={"ops": again}, headers=headers).json()["treated"] == ["https://ex.org/b"]


def test_devices_and_push_key(env):
    client = env["client"]
    headers = {**bearer(client), **W}
    assert client.post("/api/devices", json={"kind": "expo", "token": "ExponentPushToken[a]"},
                       headers=headers).status_code == 200
    assert client.post("/api/devices", json={"kind": "fax", "token": "x"}, headers=headers).status_code == 422
    assert env["db"].devices() == [{"kind": "expo", "token": "ExponentPushToken[a]"}]
    assert client.request("DELETE", "/api/devices", json={"token": "ExponentPushToken[a]"},
                          headers=headers).status_code == 200
    assert env["db"].devices() == []
    assert len(client.get("/api/push-key", headers=headers).json()["key"]) == 87


def test_run_rate_limited(env):
    client = env["client"]
    headers = {**bearer(client), **W}
    assert client.post("/api/run", headers=headers).status_code == 202
    env["app"].state.scheduler.join_manual()
    assert len(env["runs"]) == 1
    assert client.post("/api/run", headers=headers).status_code == 429
    env["clock"].now += timedelta(minutes=6)
    with env["app"].state.scheduler.lock:  # a scheduled pass is running
        assert client.post("/api/run", headers=headers).status_code == 429
    assert client.post("/api/run", headers=headers).status_code == 202


def test_digest_search_and_probe(env, monkeypatch):
    client = env["client"]
    headers = {**bearer(client), **W}
    assert client.get("/api/digest/2026-12-07", headers=headers).status_code == 404
    env["db"].merge_digest("2026-12-08", {"alerts": [], "sections": {}, "date": "2026-12-08"})
    assert client.get("/api/digest/2026-12-08", headers=headers).json()["date"] == "2026-12-08"
    assert client.get("/api/search?q=faille", headers=headers).json() == {"total": 0, "entries": []}
    monkeypatch.setattr(server, "probe_feed", lambda url: "blocked")
    assert client.post("/api/probe", json={"url": "http://10.0.0.1/rss"}, headers=headers).json() == {
        "result": "blocked"}


def test_healthz_states(env):
    client, app, clock = env["client"], env["app"], env["clock"]
    scheduler = app.state.scheduler
    scheduler.alive = lambda: True
    assert client.get("/healthz").text == "ok"  # just started, no pass yet
    clock.now += timedelta(minutes=31)
    response = client.get("/healthz")
    assert response.status_code == 503 and response.text == "ko"
    env["db"].record_run(clock.now, True, [], [], 0)
    assert client.get("/healthz").status_code == 200
    clock.now += timedelta(hours=14, minutes=1)
    assert client.get("/healthz").status_code == 503
    env["db"].record_run(clock.now, True, [], [], 0)
    scheduler.alive = lambda: False
    assert client.get("/healthz").status_code == 503


def test_spa_fallback_and_headers(env):
    client = env["client"]
    page = client.get("/aujourdhui/quelque-chose")
    assert page.status_code == 200 and "<title>Veille</title>" in page.text
    assert page.headers["cache-control"] == "no-cache"
    assert "frame-ancestors 'none'" in page.headers["content-security-policy"]
    assert page.headers["x-content-type-options"] == "nosniff"
    assert page.headers["referrer-policy"] == "no-referrer"
    assert client.get("/sw.js").headers["cache-control"] == "no-cache"
    assert client.get("/icon.png").content == b"\x89PNG"
    assert client.get("/../data/veille.db").status_code in (200, 404)
    assert b"SQLite" not in client.get("/..%2Fdata%2Fveille.db").content
    assert client.get("/api/inconnu").status_code == 401  # no route list for strangers
    assert "content-security-policy" in client.get("/api/inconnu").headers
    assert client.get("/api/inconnu", headers=bearer(client)).status_code == 404


def test_logout_all(env):
    client = env["client"]
    first, second = bearer(client), bearer(client)
    assert client.post("/api/logout", headers={**first, **W}).status_code == 200
    assert client.get("/api/state", headers=first).status_code == 401
    assert client.get("/api/state", headers=second).status_code == 200
    third = bearer(client)
    assert client.post("/api/logout-all", headers={**third, **W}).status_code == 200
    assert client.get("/api/state", headers=second).status_code == 401
    assert client.get("/api/state", headers=third).status_code == 401


def test_next_pass_slots():
    def at(*parts):
        return datetime(*parts, tzinfo=PARIS)

    assert server.next_pass(at(2026, 12, 8, 6, 59)) == at(2026, 12, 8, 7, 5)
    assert server.next_pass(at(2026, 12, 8, 7, 5)) == at(2026, 12, 8, 9, 5)
    assert server.next_pass(at(2026, 12, 8, 10, 0)) == at(2026, 12, 8, 11, 5)
    assert server.next_pass(at(2026, 12, 8, 21, 6)) == at(2026, 12, 9, 7, 5)
    spring = server.next_pass(at(2026, 3, 28, 22, 0))  # clocks go forward that night
    assert spring == at(2026, 3, 29, 7, 5) and spring.utcoffset() == timedelta(hours=2)
    autumn = server.next_pass(at(2026, 10, 24, 22, 0))
    assert autumn == at(2026, 10, 25, 7, 5) and autumn.utcoffset() == timedelta(hours=1)


def test_volume_marker(tmp_path):
    data = tmp_path / "data"
    assert server.volume_persistent(data, ismount=lambda p: True) is True
    assert (data / ".volume").exists()
    (data / "veille.db").write_bytes(b"")
    assert server.volume_persistent(data, ismount=lambda p: True) is True
    (data / ".volume").unlink()
    assert server.volume_persistent(data, ismount=lambda p: True) is False
    fresh = tmp_path / "ailleurs"
    assert server.volume_persistent(fresh, ismount=lambda p: False) is False


def test_startup_pass_when_due(tmp_path):
    clock = Clock(datetime(2026, 12, 8, 10, tzinfo=timezone.utc))
    db = Database(tmp_path / "veille.db")
    assert server.startup_pass_due(db, clock(), ZoneInfo("Europe/Paris")) is True
    db.record_run(clock() - timedelta(hours=1), True, [], [], 0)
    assert server.startup_pass_due(db, clock(), ZoneInfo("Europe/Paris")) is False
    late = datetime(2026, 12, 8, 22, 30, tzinfo=timezone.utc)  # 23 h 30 in Paris
    assert server.startup_pass_due(db, late, ZoneInfo("Europe/Paris")) is False


def test_broken_unicode_is_refused_not_crashing(env):
    client = env["client"]
    headers = {**bearer(client), **W, "Content-Type": "application/json"}
    current = client.get("/api/settings", headers=headers).json()
    body = '{"settings": {"profile": {"first_name": "\\udc90"}}, "version": %d}' % current["version"]
    assert client.put("/api/settings", content=body, headers=headers).status_code == 422
    ops = '{"ops": [{"kind": "read", "link": "https://ex.org/\\udc90", "on": true, "at": "2026-12-08T09:00:00+00:00"}]}'
    response = client.post("/api/marks", content=ops, headers=headers)
    assert response.status_code == 200 and response.json()["read"] == []


def test_data_dir_writable(tmp_path):
    assert server.data_dir_writable(tmp_path / "data") is True
    blocker = tmp_path / "fichier"
    blocker.write_text("x", encoding="utf-8")
    assert server.data_dir_writable(blocker / "data") is False  # a file where the folder should be


def test_new_catalogue_added_to_a_running_server(tmp_path):
    from test_settings import first_catalogue
    db = Database(tmp_path / "data" / "veille.db")
    db.save_settings(first_catalogue(), 0)
    server.create_app(make_config(tmp_path), db, start_scheduler=False)
    settings, version = db.get_settings()
    assert version == 2 and db.get_state("catalogue") == 2
    assert any(s["url"] == "https://www.zataz.com/feed/" for s in settings["sources"])
    server.create_app(make_config(tmp_path), db, start_scheduler=False)  # restart: nothing more
    assert db.get_settings()[1] == 2


def test_fresh_server_marks_catalogue_without_saving(tmp_path):
    db = Database(tmp_path / "data" / "veille.db")
    server.create_app(make_config(tmp_path), db, start_scheduler=False)
    assert db.get_settings()[1] == 0 and db.get_state("catalogue") == 2
