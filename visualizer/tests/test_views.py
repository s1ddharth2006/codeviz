import json
import re

from django.conf import settings
from django.core.cache import cache
from django.test import Client, TestCase, override_settings

from visualizer.models import MAX_CODE, Snippet


def post(client, url, data, **extra):
    body = data if isinstance(data, (str, bytes)) else json.dumps(data)
    return client.post(url, body, content_type="application/json", **extra)


class PageTests(TestCase):
    def test_page_loads_with_its_security_policy(self):
        response = self.client.get("/")
        self.assertContains(response, "Code Visualiser")
        policy = response["Content-Security-Policy"]
        self.assertIn("frame-ancestors 'none'", policy)
        self.assertNotIn("unsafe", policy)

    @override_settings(WHITENOISE_USE_FINDERS=True, WHITENOISE_AUTOREFRESH=True)
    def test_the_workers_cannot_reach_this_site(self):
        for name in ("worker.js", "completer.js"):
            with self.subTest(name=name):
                policy = Client().get(f"/static/js/{name}")["Content-Security-Policy"]
                self.assertIn(f"connect-src {settings.PYODIDE_URL}", policy)
                self.assertNotIn("connect-src 'self'", policy)

    @override_settings(WHITENOISE_USE_FINDERS=True, WHITENOISE_AUTOREFRESH=True)
    def test_a_second_visit_keeps_the_workers_own_policy(self):
        url = "/static/js/worker.js"
        changed = Client().get(url)["Last-Modified"]
        again = Client().get(url, headers={"If-Modified-Since": changed})
        self.assertEqual(again.status_code, 304)
        self.assertNotIn("Content-Security-Policy", again)

    def test_every_outside_file_is_pinned_and_checked(self):
        page = self.client.get("/").content.decode()
        tags = [t for t in re.findall(r"<(?:script|link)[^>]*>", page) if "cdn.jsdelivr.net" in t]
        self.assertGreaterEqual(len(tags), 7)
        for tag in tags:
            self.assertRegex(tag, r"@\d+\.\d+\.\d+/")
            self.assertIn("integrity=", tag)


class SnippetTests(TestCase):
    def setUp(self):
        cache.clear()

    def test_save_and_open(self):
        saved = {"title": "Loop", "code": "for i in range(3):\n    print(i)\n", "expected": "0\n1\n2"}
        response = post(self.client, "/api/snippets/", saved)
        self.assertEqual(response.status_code, 201)
        opened = self.client.get(f"/api/snippets/{response.json()['id']}/").json()
        self.assertEqual({k: opened[k] for k in saved}, saved)

    def test_an_unknown_link(self):
        url = "/api/snippets/00000000-0000-4000-8000-000000000000/"
        self.assertEqual(self.client.get(url).status_code, 404)

    def test_bad_requests_are_refused(self):
        cases = [
            ("not json", 400),
            ([], 400),
            ({}, 400),
            ({"code": "   "}, 400),
            ({"code": 5}, 400),
            ({"code": "x" * (MAX_CODE + 1)}, 413),
            ({"code": "x", "title": "t" * 121}, 413),
            ({"code": "x" * 200_000}, 413),
        ]
        for data, status in cases:
            with self.subTest(data=str(data)[:30]):
                response = post(self.client, "/api/snippets/", data)
                self.assertEqual(response.status_code, status)
                self.assertTrue(response.json()["error"])
        self.assertEqual(Snippet.objects.count(), 0)

    def test_csrf_protection_is_on(self):
        strict = Client(enforce_csrf_checks=True)
        self.assertEqual(post(strict, "/api/snippets/", {"code": "x"}).status_code, 403)
        page = strict.get("/").content.decode()
        token = re.search(r'csrfmiddlewaretoken" value="([^"]+)', page)[1]
        response = post(strict, "/api/snippets/", {"code": "x"}, headers={"X-CSRFToken": token})
        self.assertEqual(response.status_code, 201)

    def test_too_many_saves(self):
        statuses = [post(self.client, "/api/snippets/", {"code": "x"}).status_code for _ in range(21)]
        self.assertEqual(statuses, [201] * 20 + [429])
