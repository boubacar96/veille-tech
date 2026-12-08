from veille.collect import collect, parse_feed, parse_kev

RSS = b"""<rss version="2.0"><channel>
<item><title>&lt;img src=x&gt;Faille</title><link>https://ex.org/a</link>
<description>&lt;b&gt;texte&lt;/b&gt;</description><pubDate>Tue, 08 Dec 2026 05:00:00 GMT</pubDate></item>
<item><title>Piege</title><link>javascript:alert(1)</link></item></channel></rss>"""
SRC = {"name": "X", "url": "u", "category": "securite", "kind": "news"}


def test_parse_feed_strips_html_and_rejects_bad_links():
    [item] = parse_feed(RSS, SRC)
    assert (item.title, item.summary) == ("Faille", "texte")
    assert item.published.hour == 5


def test_collect_reports_failed_source():
    def fetch(url):
        if url == "ko":
            raise OSError()
        return RSS

    items, failed = collect([SRC, {**SRC, "name": "Y", "url": "ko"}], fetch)
    assert len(items) == 1 and failed == ["Y"]


def test_parse_kev():
    raw = b'{"vulnerabilities":[{"cveID":"CVE-2026-0001","vendorProject":"Microsoft","product":"Windows","dateAdded":"2026-12-08","shortDescription":"d"}]}'
    [item] = parse_kev(raw, {**SRC, "kind": "kev"})
    assert item.title == "CVE-2026-0001 — Microsoft Windows"
    assert item.link == "https://nvd.nist.gov/vuln/detail/CVE-2026-0001"


def test_clean_unescapes_once_and_keeps_comparisons():
    from veille.collect import clean
    assert clean("a &lt; b and c &gt; d") == "a < b and c > d"
    assert clean("&amp;lt;img&amp;gt;") == "&lt;img&gt;"
