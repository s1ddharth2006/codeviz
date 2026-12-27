import uuid

from django.db import models

MAX_CODE = 20_000
MAX_EXPECTED = 5_000
MAX_TITLE = 120


class Snippet(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    title = models.CharField(max_length=MAX_TITLE, blank=True)
    code = models.TextField(max_length=MAX_CODE)
    expected = models.TextField(max_length=MAX_EXPECTED, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return self.title or str(self.id)
