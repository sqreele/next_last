#!/bin/sh

# Wait for PostgreSQL using pg_isready to avoid invalid startup packet logs
DB_HOST="${SQL_HOST:-db}"
DB_PORT="${SQL_PORT:-5432}"
DB_USER="${SQL_USER:-mylubd_user}"
DB_NAME="${SQL_DATABASE:-mylubd_db}"

until pg_isready -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" >/dev/null 2>&1; do
    echo "Waiting for postgres..."
    sleep 1
done

echo "PostgreSQL started"

# Align PostgreSQL sequences with MAX(id) so post_migrate create_permissions does not
# hit duplicate-key errors (common after DB restore or manual data changes).
echo "Syncing PostgreSQL sequences..."
SEQFIX=$(python manage.py sqlsequencereset auth admin contenttypes sessions myappLubd 2>/dev/null || true)
if [ -n "$SEQFIX" ]; then
    echo "$SEQFIX" | python manage.py dbshell >/dev/null 2>&1 || true
fi

# Create and set permissions for media and static directories
mkdir -p /app/media/maintenance_job_images
mkdir -p /app/media/maintenance_pm_images/$(date +%Y)/$(date +%m)
mkdir -p /app/media/profile_images
mkdir -p /app/static

# Set permissions
chown -R www-data:www-data /app/media
chown -R www-data:www-data /app/static
chmod -R 755 /app/media
chmod -R 755 /app/static

# Run migrations (use --fake-initial to align with existing DB schemas)
python manage.py migrate --no-input --fake-initial || exit 1

# Collect static files
python manage.py collectstatic --no-input

# Cron starts jobs with a minimal environment. Keep the values needed by Django
# in a root-only file, rather than embedding credentials in the world-readable
# /etc/cron.d definition. shlex.quote preserves values without logging them.
CRON_ENV_FILE=/run/staymaint-daily-summary.env
python - "$CRON_ENV_FILE" <<'PY'
import os
import shlex
import sys

names = (
    'DJANGO_SETTINGS_MODULE',
    'PYTHONPATH',
    'COMPANY_BILLING_ENABLED',
    'COMPANY_BILLING_GRACE_DAYS',
    'STRIPE_MODE',
    'STRIPE_SECRET_KEY',
    'STRIPE_WEBHOOK_SECRET',
    'BILLING_ISSUER_NAME',
    'BILLING_ISSUER_ADDRESS',
    'BILLING_ISSUER_TAX_ID',
    'BILLING_ISSUER_EMAIL',
    'TZ',
    'DJANGO_SECRET_KEY',
    'DEBUG',
    'SQL_ENGINE',
    'SQL_DATABASE',
    'SQL_USER',
    'SQL_PASSWORD',
    'SQL_HOST',
    'SQL_PORT',
    'EMAIL_HOST',
    'EMAIL_PORT',
    'EMAIL_USE_TLS',
    'EMAIL_USE_SSL',
    'EMAIL_HOST_USER',
    'EMAIL_HOST_PASSWORD',
    'DEFAULT_FROM_EMAIL',
    'SERVER_EMAIL',
    'EMAIL_REQUIRE_AUTH',
    'DAILY_SUMMARY_RECIPIENTS',
    'GMAIL_CLIENT_ID',
    'GMAIL_CLIENT_SECRET',
    'GMAIL_REFRESH_TOKEN',
    'FRONTEND_BASE_URL',
    'LINE_CHANNEL_ACCESS_TOKEN',
    'LINE_MESSAGING_TIMEOUT_SECONDS',
    'LINE_MONTHLY_MESSAGE_LIMIT',
    'DEMO_MODE',
    'SPACES_MEDIA_ENABLED',
    'SPACES_BUCKET_NAME',
    'SPACES_REGION',
    'SPACES_ENDPOINT_URL',
    'SPACES_ACCESS_KEY_ID',
    'SPACES_SECRET_ACCESS_KEY',
)

flags = os.O_WRONLY | os.O_CREAT | os.O_TRUNC
if hasattr(os, 'O_NOFOLLOW'):
    flags |= os.O_NOFOLLOW
fd = os.open(sys.argv[1], flags, 0o600)
os.fchown(fd, 0, 0)
os.fchmod(fd, 0o600)
with os.fdopen(fd, 'w', encoding='utf-8') as env_file:
    for name in names:
        value = os.environ.get(name, '')
        if name == 'LINE_MESSAGING_TIMEOUT_SECONDS' and not value:
            value = '3'
        if name == 'LINE_MONTHLY_MESSAGE_LIMIT' and not value:
            value = '300'
        env_file.write(f'export {name}={shlex.quote(value)}\n')
PY

case "$(printf '%s' "${DEMO_MODE:-false}" | tr '[:upper:]' '[:lower:]')" in
    1|true|yes|on)
        python manage.py seed_public_demo --reset
        {
            echo "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
            echo "CRON_TZ=Asia/Bangkok"
            # Keep a full 45-minute interval across hour boundaries:
            # 00:00, 00:45, 01:30, 02:15, 03:00, ...
            for reset_schedule in '0,45 0-23/3' '30 1-23/3' '15 2-23/3'; do
                echo "$reset_schedule * * * root . $CRON_ENV_FILE && cd /app && /usr/local/bin/python manage.py seed_public_demo --reset >> /var/log/cron.log 2>&1"
            done
        } > /etc/cron.d/demo_reset
        chmod 0644 /etc/cron.d/demo_reset
        ;;
    *)
        {
            echo "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
            echo "CRON_TZ=Asia/Bangkok"
            # One daily run handles today's and tomorrow's PM reminders.
            echo "0 9 * * * root . $CRON_ENV_FILE && cd /app && SCHEDULED_TASK_SOURCE=cron /usr/local/bin/python manage.py send_pm_line_reminders >> /var/log/cron.log 2>&1"
            # Schedule: run daily at 23:00 Asia/Bangkok (includes the /etc/cron.d user column)
            echo "0 23 * * * root . $CRON_ENV_FILE && cd /app && SCHEDULED_TASK_SOURCE=cron /usr/local/bin/python manage.py send_daily_summary >> /var/log/cron.log 2>&1"
        } > /etc/cron.d/daily_summary
        chmod 0644 /etc/cron.d/daily_summary
        ;;
esac

# Company reconciliation is separately opt-in. The default deployment never
# processes billing operations merely because code has been released.
if [ "${BILLING_RECONCILIATION_CRON_ENABLED:-false}" = "true" ]; then
    echo "*/5 * * * * root . $CRON_ENV_FILE && cd /app && /usr/local/bin/python manage.py reconcile_company_billing --apply >> /var/log/cron.log 2>&1" > /etc/cron.d/company_billing
    chmod 0644 /etc/cron.d/company_billing
fi

# Start cron service
service cron start

# Tail cron log in background for visibility
touch /var/log/cron.log
( tail -F /var/log/cron.log & )

# Start Gunicorn in the foreground as PID 1
exec gunicorn myLubd.wsgi:application --bind 0.0.0.0:8000 --workers 3
