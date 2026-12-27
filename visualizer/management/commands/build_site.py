"""Build a copy of the app that needs no server, for hosts such as GitHub Pages.

Everything but sharing already happens in the browser. This renders the page once,
puts shared code in the link, and moves the security headers into the pages.
"""

import base64
import hashlib
import shutil
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.template.loader import render_to_string

STATIC = settings.BASE_DIR / "static"
# Loaded some other way than by main.js importing them.
NOT_IMPORTED = {"js/theme.js", "js/main.js", "js/worker.js", "js/completer.js", "js/frame.js"}


def write_policy(directives):
    return "; ".join(f"{name} {' '.join(sources)}" for name, sources in directives.items())


def page_policy():
    """The page's usual policy, for a <meta> tag, with the frame instead of workers."""
    policy = {k: list(map(str, v)) for k, v in settings.SECURE_CSP.items()}
    del policy["frame-ancestors"]  # browsers ignore it outside a header
    policy["worker-src"] = ["'none'"]
    policy["frame-src"] = ["'self'"]
    return write_policy(policy)


def frame_policy(script):
    """The workers' usual policy, letting the frame's own script start a worker."""
    digest = base64.b64encode(hashlib.sha256(script.encode()).digest()).decode()
    if "'self'" not in settings.WORKER_CSP:
        raise CommandError("WORKER_CSP has changed. Update frame_policy to match.")
    return settings.WORKER_CSP.replace("'self'", f"'sha256-{digest}'") + "; worker-src blob:"


class Command(BaseCommand):
    help = "Builds a copy of the app that needs no server, for GitHub Pages."

    def add_arguments(self, parser):
        parser.add_argument("--output", type=Path, default=settings.BASE_DIR / "site")

    def handle(self, *, output, **options):
        if output.exists():
            if any(output.iterdir()) and not (output / "frame.html").exists():
                raise CommandError(f"{output} has other files in it. Choose an empty folder.")
            shutil.rmtree(output)

        files = {
            path.relative_to(STATIC).as_posix(): path.read_bytes()
            for path in sorted(STATIC.rglob("*"))
            if path.is_file() and "__pycache__" not in path.parts
        }
        # A new folder for every version, so a browser never mixes old files with new.
        version = hashlib.sha256(repr(sorted(files.items())).encode()).hexdigest()[:10]
        folder = f"static/{version}"
        for name, content in files.items():
            target = output / folder / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(content)

        script = files["js/frame.js"].decode().replace("\r\n", "\n")
        frame = render_to_string("frame.html", {"script": script, "policy": frame_policy(script)})

        page = render_to_string(
            "index.html",
            {
                "pyodide_url": settings.PYODIDE_URL,
                "site_policy": page_policy(),
                "modules": [n for n in files if n.endswith(".js") and n not in NOT_IMPORTED],
            },
        )
        # Relative, so that it works in any folder: name.github.io/codeviz/ included.
        page = page.replace(f'"{settings.STATIC_URL}', f'"{folder}/')

        (output / "index.html").write_text(page, encoding="utf-8", newline="\n")
        (output / "frame.html").write_text(frame, encoding="utf-8", newline="\n")
        self.stdout.write(f"Built {output} ({len(files) + 2} files)")
