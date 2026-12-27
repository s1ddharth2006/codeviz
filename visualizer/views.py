import json

from django.conf import settings
from django.core.exceptions import RequestDataTooBig
from django.http import JsonResponse
from django.shortcuts import get_object_or_404, render
from django.views.decorators.http import require_POST, require_safe

from .limits import over_limit
from .models import MAX_CODE, MAX_EXPECTED, MAX_TITLE, Snippet


class BadRequest(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def error(message, status):
    return JsonResponse({"error": message}, status=status)


def read_fields(request, limits, required=()):
    """Read string fields from a JSON body, checking type and length."""
    try:
        data = json.loads(request.body)
    except RequestDataTooBig:
        raise BadRequest("That's too large to send.", 413)
    except (ValueError, RecursionError):
        raise BadRequest("The request wasn't valid JSON.")
    if not isinstance(data, dict):
        raise BadRequest("The request should be a JSON object.")

    fields = {}
    for name, longest in limits.items():
        value = data.get(name, "")
        if not isinstance(value, str):
            raise BadRequest(f"“{name}” should be text.")
        if len(value) > longest:
            raise BadRequest(f"“{name}” is longer than {longest:,} characters.", 413)
        if name in required and not value.strip():
            raise BadRequest(f"“{name}” is empty.")
        # PostgreSQL can't store NUL characters.
        fields[name] = value.replace("\x00", "")
    return fields


@require_safe
def index(request):
    return render(request, "index.html", {"pyodide_url": settings.PYODIDE_URL})


@require_POST
def create_snippet(request):
    if over_limit(request, "snippet"):
        return error("You've saved a lot of snippets. Wait a minute and try again.", 429)
    try:
        fields = read_fields(
            request,
            {"title": MAX_TITLE, "code": MAX_CODE, "expected": MAX_EXPECTED},
            required=("code",),
        )
    except BadRequest as exc:
        return error(str(exc), exc.status)
    snippet = Snippet.objects.create(**fields)
    return JsonResponse({"id": str(snippet.id)}, status=201)


@require_safe
def get_snippet(request, snippet_id):
    snippet = get_object_or_404(Snippet, pk=snippet_id)
    return JsonResponse(
        {
            "id": str(snippet.id),
            "title": snippet.title,
            "code": snippet.code,
            "expected": snippet.expected,
            "created_at": snippet.created_at.isoformat(),
        }
    )
