import time

from django.conf import settings
from django.core.cache import cache


def over_limit(request, name):
    """Count this request and say whether the visitor has made too many.

    Uses fixed windows. REMOTE_ADDR is the proxy's address behind some hosts;
    if so, configure the server to pass on the real one.
    """
    address = request.META.get("REMOTE_ADDR", "unknown")
    exceeded = False
    for allowed, seconds in settings.RATE_LIMITS[name]:
        window = int(time.time() // seconds)
        key = f"limit:{name}:{seconds}:{window}:{address}"
        cache.add(key, 0, timeout=seconds)
        try:
            count = cache.incr(key)
        except ValueError:  # the entry expired between the two calls
            count = 1
        exceeded = exceeded or count > allowed
    return exceeded
