from django.conf import settings


def add_static_headers(headers, path, url):
    """Give the two Python workers their own, stricter security policy.

    A worker takes its policy from its own response, not from the page.
    """
    if url.endswith(("js/worker.js", "js/completer.js")):
        headers["Content-Security-Policy"] = settings.WORKER_CSP
