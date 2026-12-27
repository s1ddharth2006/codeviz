import os
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured
from django.utils.csp import CSP
from dotenv import load_dotenv

from visualizer.headers import add_static_headers

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

# Off unless asked for, so a forgotten variable can't expose debug pages.
DEBUG = os.environ.get("DJANGO_DEBUG") == "1"

SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY", "")
if not SECRET_KEY:
    if not DEBUG:
        raise ImproperlyConfigured(
            "Set DJANGO_SECRET_KEY, or DJANGO_DEBUG=1 for local work. See .env.example."
        )
    SECRET_KEY = "local-development-only"

ALLOWED_HOSTS = [h for h in os.environ.get("DJANGO_ALLOWED_HOSTS", "").split(",") if h]
CSRF_TRUSTED_ORIGINS = [f"https://{h}" for h in ALLOWED_HOSTS]

INSTALLED_APPS = [
    # Lets WhiteNoise serve static files in development too, so the worker's
    # security header is the same in both places.
    "whitenoise.runserver_nostatic",
    "django.contrib.staticfiles",
    "visualizer",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    # WhiteNoise answers for static files before the page's security policy is
    # added. After it, a "304 Not Modified" for worker.js would carry the page's
    # policy, and the browser would put that in place of the worker's own.
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.middleware.csp.ContentSecurityPolicyMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [BASE_DIR / "templates"],
        "OPTIONS": {"context_processors": ["django.template.context_processors.request"]},
    }
]

DATABASES = {
    "default": {"ENGINE": "django.db.backends.sqlite3", "NAME": BASE_DIR / "db.sqlite3"}
}
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# Rate limits live in the cache. With several server processes, point this at a
# shared cache (Redis, Memcached or the database) or each process counts alone.
CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}

USE_TZ = True
TIME_ZONE = "UTC"
LANGUAGE_CODE = "en-gb"

STATIC_URL = "/static/"
STATICFILES_DIRS = [BASE_DIR / "static"]
STATIC_ROOT = BASE_DIR / "staticfiles"
WHITENOISE_ADD_HEADERS_FUNCTION = add_static_headers

# Largest request body we accept, in bytes.
DATA_UPLOAD_MAX_MEMORY_SIZE = 100_000

# --- Content security policy -------------------------------------------------
# Only the exact pinned packages may load, not all of jsDelivr.
CDN = "https://cdn.jsdelivr.net"
PYODIDE_URL = f"{CDN}/pyodide/v314.0.8/full/"
CODEMIRROR_URL = f"{CDN}/npm/codemirror@5.65.21/"
GSAP_URL = f"{CDN}/npm/gsap@3.15.1/"
FONT_URLS = [
    f"{CDN}/npm/@fontsource-variable/urbanist@6.0.1/",
    f"{CDN}/npm/@fontsource-variable/jetbrains-mono@6.0.0/",
]

SECURE_CSP = {
    "default-src": [CSP.SELF],
    "script-src": [CSP.SELF, CODEMIRROR_URL, GSAP_URL],
    "style-src": [CSP.SELF, CODEMIRROR_URL, *FONT_URLS],
    "font-src": FONT_URLS,
    "img-src": [CSP.SELF, "data:"],
    "connect-src": [CSP.SELF],
    "worker-src": [CSP.SELF],
    "object-src": [CSP.NONE],
    "base-uri": [CSP.NONE],
    "form-action": [CSP.SELF],
    "frame-ancestors": [CSP.NONE],
}

# The worker runs whatever Python it is given, including code from a shared link.
# This policy lets it reach Pyodide's own files and nothing else, so that code
# can't call our API or send data anywhere.
WORKER_CSP = "; ".join(
    [
        "default-src 'none'",
        f"script-src 'self' {PYODIDE_URL} 'wasm-unsafe-eval'",
        f"connect-src {PYODIDE_URL}",
    ]
)

if not DEBUG:
    SECURE_SSL_REDIRECT = os.environ.get("DJANGO_SSL_REDIRECT", "1") == "1"
    # Only safe behind a proxy that always sets this header itself, as most hosts do.
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    SECURE_HSTS_SECONDS = 60 * 60 * 24 * 30
    CSRF_COOKIE_SECURE = True

# --- App limits ----------------------------------------------------------------
RATE_LIMITS = {
    # name: [(requests, seconds), ...] for each visitor address
    "snippet": [(20, 60)],
}
