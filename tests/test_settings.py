import copy
import json

from veille.settings import DEFAULTS, active_sources, load_settings


def write(tmp_path, data):
    path = tmp_path / "settings.json"
    path.write_text(data if isinstance(data, str) else json.dumps(data), encoding="utf-8")
    return path


def custom(**changes):
    return {**copy.deepcopy(DEFAULTS), **changes}


def test_missing_file_gives_defaults(tmp_path):
    settings, warnings = load_settings(tmp_path / "absent.json")
    assert settings == DEFAULTS
    assert [c["id"] for c in settings["categories"]] == ["securite", "systeme", "ia", "dev", "maintenance", "mobile"]
    assert len(settings["sources"]) == 12
    assert warnings == ["Réglages illisibles : valeurs par défaut utilisées."]


def test_repo_settings_file_is_valid_defaults():
    from pathlib import Path
    path = Path(__file__).resolve().parent.parent / "config" / "settings.json"
    assert load_settings(path) == (DEFAULTS, [])


def test_invalid_json_warns(tmp_path):
    for bad in ("{oops", "[]", '"x"'):
        settings, warnings = load_settings(write(tmp_path, bad))
        assert settings == DEFAULTS and warnings == ["Réglages illisibles : valeurs par défaut utilisées."]


def test_unknown_category_moved_to_first(tmp_path):
    data = custom(sources=[{"name": "Blog", "url": "https://b.example/feed", "category": "disparue", "kind": "news"}])
    settings, warnings = load_settings(write(tmp_path, data))
    assert settings["sources"][0]["category"] == "securite"
    assert any("Blog" in w for w in warnings)


def test_bad_url_dropped(tmp_path):
    data = custom(sources=[{"name": "Mal", "url": "file:///etc/passwd", "category": "ia"},
                           {"name": "Bon", "url": "https://ok.example/rss", "category": "ia", "kind": "weird"},
                           "pas un objet"])
    settings, warnings = load_settings(write(tmp_path, data))
    assert settings["sources"] == [{"name": "Bon", "url": "https://ok.example/rss", "category": "ia", "kind": "news"}]
    assert len(warnings) == 2


def test_bad_categories_dropped_and_defaults_if_none(tmp_path):
    data = custom(categories=[{"id": "Pas Valide", "name": "x"}, {"id": "ok", "name": "Ok", "emoji": "🧪"},
                              {"id": "ok", "name": "Doublon"}, {"id": "vide", "name": ""}])
    settings, warnings = load_settings(write(tmp_path, data))
    assert settings["categories"] == [{"id": "ok", "name": "Ok", "emoji": "🧪", "followed": True}]
    assert warnings
    settings, _ = load_settings(write(tmp_path, custom(categories=[{"id": "!!"}])))
    assert settings["categories"] == DEFAULTS["categories"]


def test_hours_out_of_range_reset(tmp_path):
    settings, warnings = load_settings(write(tmp_path, custom(notifications={"mode": "all", "start": 3, "end": 20})))
    assert settings["notifications"] == {"mode": "all", "start": 7, "end": 21}
    assert warnings
    settings, _ = load_settings(write(tmp_path, custom(notifications={"mode": "bizarre", "start": 9, "end": 19})))
    assert settings["notifications"] == {"mode": "alerts", "start": 9, "end": 19}
    settings, _ = load_settings(write(tmp_path, custom(notifications={"mode": "alerts", "start": 18, "end": 9})))
    assert settings["notifications"] == {"mode": "alerts", "start": 7, "end": 21}
    settings, _ = load_settings(write(tmp_path, custom(notifications={"start": True, "end": "21"})))
    assert settings["notifications"] == {"mode": "alerts", "start": 7, "end": 21}


def test_unfollowed_category_skipped_but_alerts_kept():
    settings = copy.deepcopy(DEFAULTS)
    for category in settings["categories"]:
        category["followed"] = category["id"] == "ia"
    kept = active_sources(settings)
    assert {s["name"] for s in kept} == {"CERT-FR alertes", "CISA KEV", "Hugging Face", "Numerama"}


def test_url_scheme_case_matches_the_app(tmp_path):
    data = custom(sources=[{"name": "Maj", "url": "HTTPS://ok.example/rss", "category": "ia"}])
    settings, warnings = load_settings(write(tmp_path, data))
    assert [s["name"] for s in settings["sources"]] == ["Maj"] and warnings == []


def test_wrong_types_never_crash(tmp_path):
    data = custom(sources=[{"name": "Liste", "url": "https://a.example/rss", "category": []},
                           {"name": "Objet", "url": "https://b.example/rss", "category": {"x": 1}, "kind": []}])
    settings, warnings = load_settings(write(tmp_path, data))
    assert [s["category"] for s in settings["sources"]] == ["securite", "securite"]
    assert len(warnings) == 2


def test_profile_first_name_validated():
    from veille.settings import validate_settings
    settings, warnings = validate_settings(custom(profile={"first_name": "  Awa  "}))
    assert settings["profile"] == {"first_name": "Awa"} and warnings == []
    settings, warnings = validate_settings(custom(profile={"first_name": "x" * 41}))
    assert settings["profile"] == {"first_name": ""} and warnings
    settings, warnings = validate_settings(custom(profile="oops"))
    assert settings["profile"] == {"first_name": ""}
    assert validate_settings({"categories": []})[0]["categories"] == DEFAULTS["categories"]
