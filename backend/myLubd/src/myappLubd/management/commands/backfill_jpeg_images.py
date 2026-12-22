from django.core.management.base import BaseCommand
from myappLubd.models import JobImage, PreventiveMaintenance
from PIL import Image
from io import BytesIO
from myappLubd.media_storage import save_jpeg_derivative


class Command(BaseCommand):
    help = "Backfill JPEG versions for JobImage and PreventiveMaintenance images to ensure PDF compatibility"

    def add_arguments(self, parser):
        parser.add_argument('--limit', type=int, default=5000, help='Maximum number of records to process for each model')
        parser.add_argument('--dry-run', action='store_true', help='Run without writing files or database changes')

    def handle(self, *args, **options):
        limit = options['limit']
        dry_run = options['dry_run']

        self.stdout.write(self.style.NOTICE(f"Starting backfill (limit={limit}, dry_run={dry_run})"))

        jobimage_updated = self._backfill_job_images(limit=limit, dry_run=dry_run)
        pm_updated = self._backfill_pm_images(limit=limit, dry_run=dry_run)

        self.stdout.write(self.style.SUCCESS(
            f"Backfill complete: JobImage updated={jobimage_updated}, PreventiveMaintenance updated={pm_updated}"
        ))

    def _save_jpeg(self, pil_image: Image.Image, field, quality: int = 85):
        out = BytesIO()
        # Convert to RGB if needed
        if pil_image.mode in ('RGBA', 'LA'):
            background = Image.new('RGB', pil_image.size, (255, 255, 255))
            background.paste(pil_image, mask=pil_image.getchannel('A'))
            pil_image = background
        elif pil_image.mode != 'RGB':
            pil_image = pil_image.convert('RGB')
        pil_image.save(out, 'JPEG', quality=quality, optimize=True)
        out.seek(0)
        return save_jpeg_derivative(field, out.getvalue())

    def _backfill_job_images(self, limit: int, dry_run: bool) -> int:
        qs = JobImage.objects.all().order_by('-uploaded_at')
        updated = 0
        for ji in qs.iterator(chunk_size=2000):
            if updated >= limit:
                break
            try:
                if not ji.image:
                    continue
                # If jpeg_path already present and file exists, skip
                if ji.jpeg_path and '%' not in ji.jpeg_path and ji.image.storage.exists(ji.jpeg_path):
                    continue
                with ji.image.storage.open(ji.image.name, 'rb') as source:
                    with Image.open(source) as img:
                        if not dry_run:
                            ji.jpeg_path = self._save_jpeg(img, ji.image)
                            ji.save(update_fields=['jpeg_path'])
                updated += 1
                if updated % 100 == 0:
                    self.stdout.write(self.style.NOTICE(f"JobImage processed: {updated}"))
            except Exception as e:
                self.stderr.write(self.style.WARNING(f"JobImage {ji.id}: {e}"))
        return updated

    def _backfill_pm_images(self, limit: int, dry_run: bool) -> int:
        qs = PreventiveMaintenance.objects.all().order_by('-updated_at')
        updated = 0
        for pm in qs.iterator(chunk_size=2000):
            if updated >= limit:
                break
            try:
                changed = False
                for field_name in ('before_image', 'after_image'):
                    field = getattr(pm, field_name)
                    jpeg_field = f'{field_name}_jpeg_path'
                    if not field or getattr(pm, jpeg_field):
                        continue
                    with field.storage.open(field.name, 'rb') as source:
                        with Image.open(source) as img:
                            if not dry_run:
                                setattr(pm, jpeg_field, self._save_jpeg(img, field))
                                changed = True
                if changed and not dry_run:
                    pm.save(update_fields=['before_image_jpeg_path', 'after_image_jpeg_path', 'updated_at'])
                    updated += 1
                    if updated % 100 == 0:
                        self.stdout.write(self.style.NOTICE(f"PreventiveMaintenance processed: {updated}"))
            except Exception as e:
                self.stderr.write(self.style.WARNING(f"PM {getattr(pm, 'pm_id', pm.id)}: {e}"))
        return updated

