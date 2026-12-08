from datetime import datetime

from veille.notify import decide

PREFS = {"mode": "alerts", "start": 7, "end": 21}
ALL = {**PREFS, "mode": "all"}
EMPTY = {"summary_date": None, "pending_alerts": [], "pending_items": 0}


def at(hour, minute=0, day=8):
    return datetime(2026, 12, day, hour, minute)


def alert(title):
    return {"title": title, "link": "https://ex.org/" + title}


def test_first_pass_sends_summary():
    message, state = decide({}, at(7, 4), PREFS, [alert("A"), alert("B")], 9)
    assert message == {"title": "2 alertes à traiter", "body": "A, et 1 autre"}
    assert decide(EMPTY, at(7), PREFS, [], 4)[0]["body"] == "Ton résumé du jour est prêt."
    assert state == {"summary_date": "2026-12-08", "pending_alerts": [], "pending_items": 0}
    message, _ = decide(EMPTY, at(7), PREFS, [], 4)
    assert message["title"] == "Rien d'urgent ce matin"
    assert decide(EMPTY, at(7), PREFS, [alert("A")], 1)[0]["title"] == "1 alerte à traiter"


def test_later_pass_alert_only():
    sent = {"summary_date": "2026-12-08", "pending_alerts": [], "pending_items": 0}
    message, state = decide(sent, at(11, 2), PREFS, [alert("Faille Exchange"), alert("B")], 5)
    assert message == {"title": "2 nouvelles alertes", "body": "Faille Exchange, et 1 autre"}
    assert state == sent
    assert decide(sent, at(13), PREFS, [alert("X")], 1)[0]["title"] == "1 nouvelle alerte"


def test_later_pass_nothing_in_alerts_mode():
    sent = {"summary_date": "2026-12-08", "pending_alerts": [], "pending_items": 0}
    message, state = decide(sent, at(11), PREFS, [], 6)
    assert message is None
    assert state["pending_items"] == 6 and state["summary_date"] == "2026-12-08"


def test_all_mode_groups_articles():
    sent = {"summary_date": "2026-12-08", "pending_alerts": [], "pending_items": 2}
    message, state = decide(sent, at(15), ALL, [], 4)
    assert message == {"title": "6 nouveaux articles", "body": "Ouvre l'application pour les lire."}
    assert state["pending_items"] == 0
    assert decide(sent, at(15), ALL, [], 0)[0]["title"] == "2 nouveaux articles"
    assert decide({**sent, "pending_items": 0}, at(15), ALL, [], 1)[0]["title"] == "1 nouvel article"
    assert decide({**sent, "pending_items": 0}, at(15), ALL, [], 0)[0] is None
    assert decide(sent, at(15), ALL, [alert("A")], 3)[0]["title"] == "1 nouvelle alerte"


def test_outside_window_keeps_pending():
    sent = {"summary_date": "2026-12-08", "pending_alerts": [], "pending_items": 0}
    message, state = decide(sent, at(22, 10), PREFS, [alert("Tardive")], 3)  # the 21 h pass ran late
    assert message is None and state["pending_alerts"] == [alert("Tardive")]
    message, state = decide(state, at(7, 3, day=9), PREFS, [alert("Matin")], 2)
    assert message["title"] == "2 alertes à traiter"
    assert state == {"summary_date": "2026-12-09", "pending_alerts": [], "pending_items": 0}


def test_custom_window_delays_summary_and_alerts():
    prefs = {"mode": "alerts", "start": 9, "end": 17}
    message, state = decide(EMPTY, at(7), prefs, [alert("A")], 1)
    assert message is None and state["summary_date"] is None
    message, state = decide(state, at(9, 1), prefs, [], 0)
    assert message["title"] == "1 alerte à traiter"
    message, state = decide(state, at(17, 30), prefs, [alert("B")], 1)  # 17 h pass, slightly late: still in
    assert message["title"] == "1 nouvelle alerte"
    message, state = decide(state, at(19), prefs, [alert("C")], 1)
    assert message is None and state["pending_alerts"] == [alert("C")]


def test_same_alert_not_counted_twice_and_bad_state_tolerated():
    _, state = decide({"pending_alerts": "oops", "pending_items": "x"}, at(23), PREFS, [alert("A"), alert("A")], 1)
    assert state == {"summary_date": None, "pending_alerts": [alert("A")], "pending_items": 1}


def test_summary_names_the_alert_found_outside_the_window():
    sent = {"summary_date": "2026-12-08", "pending_alerts": [], "pending_items": 0}
    _, state = decide(sent, at(22, 10), PREFS, [alert("Faille Exchange")], 1)
    message, _ = decide(state, at(7, 5, day=9), PREFS, [], 0)
    assert message == {"title": "1 alerte à traiter", "body": "Faille Exchange", "link": "https://ex.org/Faille Exchange"}
    _, state = decide(sent, at(22, 10), PREFS, [alert("A"), alert("B"), alert("C")], 1)
    assert decide(state, at(7, 5, day=9), PREFS, [], 0)[0]["body"] == "A, et 2 autres"
    assert decide(sent, at(11), PREFS, [alert("A"), alert("B")], 0)[0]["body"] == "A, et 1 autre"


def test_single_alert_message_has_link():
    sent = {"summary_date": "2026-12-08", "pending_alerts": [], "pending_items": 0}
    message, _ = decide(sent, at(11), PREFS, [alert("A")], 1)
    assert message == {"title": "1 nouvelle alerte", "body": "A", "link": "https://ex.org/A"}
    assert "link" not in decide(sent, at(11), PREFS, [alert("A"), alert("B")], 2)[0]
    assert "link" not in decide(EMPTY, at(7), PREFS, [], 2)[0]
    assert decide(EMPTY, at(7), PREFS, [alert("A")], 1)[0]["link"] == "https://ex.org/A"


def test_pending_strings_still_read():
    v2 = {"summary_date": "2026-12-08", "pending_alerts": ["Ancienne", 3, {"title": 5}], "pending_items": 0}
    message, state = decide(v2, at(22), PREFS, [alert("Neuve")], 1)
    assert state["pending_alerts"] == [{"title": "Ancienne", "link": ""}, alert("Neuve")]
    message, _ = decide(v2, at(11), PREFS, [], 0)
    assert message == {"title": "1 nouvelle alerte", "body": "Ancienne"}
