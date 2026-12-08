import json
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"


def test_no_raw_html_in_app():
    scripts = list(WEB.rglob("*.js"))
    assert len(scripts) >= 8
    for script in scripts:
        js = script.read_text(encoding="utf-8")
        for banned in ("innerHTML", "insertAdjacentHTML", "outerHTML", "document.write", "eval("):
            assert banned not in js, f"{banned} dans {script.name}"


def test_shell_is_cached_for_offline_use():
    html = (WEB / "index.html").read_text(encoding="utf-8")
    assert '<script type="module" src="js/main.js">' in html and not (WEB / "app.js").exists()
    worker = (WEB / "sw.js").read_text(encoding="utf-8")
    for script in (WEB / "js").glob("*.js"):
        assert f'"js/{script.name}"' in worker, f"{script.name} absent du cache hors connexion"


def test_token_only_goes_to_github():
    for script in (WEB / "js").glob("*.js"):
        js = script.read_text(encoding="utf-8")
        if "Authorization" in js:
            assert script.name == "github.js"


def test_manifest_installable():
    manifest = json.loads((WEB / "manifest.webmanifest").read_text(encoding="utf-8"))
    assert manifest["display"] == "standalone" and manifest["start_url"] == "./"
    sizes = {icon["sizes"] for icon in manifest["icons"]}
    assert {"192x192", "512x512"} <= sizes
    for icon in manifest["icons"]:
        assert (WEB / icon["src"]).exists()


def test_each_notification_rings_and_opens_fresh_data():
    worker = (WEB / "sw.js").read_text(encoding="utf-8")
    assert "renotify: true" in worker  # same tag without it: silent replacement on Android
    assert ".navigate(" in worker  # an app left open since the morning is reloaded on tap


def test_notification_is_sent_even_if_the_deploy_fails():
    workflow = (WEB.parent / ".github" / "workflows" / "veille.yml").read_text(encoding="utf-8")
    notify = workflow[workflow.index("- name: Notifier"):workflow.index("- name: Prévenir")]
    assert "if: ${{ !cancelled() && steps.history.outcome == 'success' }}" in notify
    assert "- id: history" in workflow


def test_workflow_is_valid_yaml():
    import yaml
    workflow = yaml.safe_load((WEB.parent / ".github" / "workflows" / "veille.yml").read_text(encoding="utf-8"))
    steps = workflow["jobs"]["veille"]["steps"]
    assert all(isinstance(step, dict) for step in steps)
    assert "workflow_dispatch" in workflow[True]  # YAML reads the key `on` as true
