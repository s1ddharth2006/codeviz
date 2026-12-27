from django.urls import path

from . import views

urlpatterns = [
    path("", views.index, name="index"),
    path("api/snippets/", views.create_snippet, name="snippet-create"),
    path("api/snippets/<uuid:snippet_id>/", views.get_snippet, name="snippet-detail"),
]
