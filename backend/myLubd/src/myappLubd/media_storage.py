"""Serve private Spaces URLs while retaining a local copy for rollback and reports."""

from io import BytesIO
from pathlib import Path

from django.core.files.base import ContentFile
from django.core.files.storage import FileSystemStorage
from django.core.exceptions import SuspiciousFileOperation


class SpacesMediaStorage(FileSystemStorage):
    """Keep local reads fast and mirror new media to the private bucket.

    Existing objects must be synchronized before enabling this backend.
    A successful save always has both a local and a remote copy.
    """

    def __init__(self, *, spaces_options, **kwargs):
        from storages.backends.s3 import S3Storage

        super().__init__(**kwargs)
        self.remote = S3Storage(**spaces_options)

    def _save(self, name, content):
        saved_name = super()._save(name, content)
        try:
            with super()._open(saved_name, 'rb') as local_file:
                self.remote.save(saved_name, local_file)
        except Exception:
            super().delete(saved_name)
            raise
        return saved_name

    def _open(self, name, mode='rb'):
        try:
            return super()._open(name, mode)
        except FileNotFoundError:
            return self.remote.open(name, mode)

    def exists(self, name):
        return super().exists(name) or self.remote.exists(name)

    def size(self, name):
        try:
            return super().size(name)
        except FileNotFoundError:
            return self.remote.size(name)

    def delete(self, name):
        if name:
            self.remote.delete(name)
            super().delete(name)

    def url(self, name):
        return self.remote.url(name)


def read_image_for_report(field, jpeg_name=None):
    """Return a local path or a remote buffer for ReportLab and openpyxl."""
    if not field:
        return None
    candidates = [jpeg_name, field.name] if jpeg_name else [field.name]
    for name in dict.fromkeys(candidates):
        if not name or '%' in name:
            continue
        try:
            try:
                path = field.storage.path(name)
            except (NotImplementedError, SuspiciousFileOperation):
                path = None
            if path and Path(path).is_file():
                return path
            with field.storage.open(name, 'rb') as source:
                buffer = BytesIO(source.read())
            buffer.name = Path(name).name
            return buffer
        except (OSError, ValueError, SuspiciousFileOperation):
            continue
    return None


def save_jpeg_derivative(field, payload):
    """Store a generated JPEG through the same backend as its source image."""
    image_path = Path(field.name)
    name = str(image_path.parent / f'{image_path.stem}-preview.jpg')
    return field.storage.save(name, ContentFile(payload))
