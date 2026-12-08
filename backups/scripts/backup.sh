#!/bin/bash
# =============================================================
# NDE — Automated Backup Script
# Backs up PostgreSQL DB + uploads volume to Google Drive
# Run via cron: 0 2 * * * /opt/nde-backups/scripts/backup.sh
# =============================================================
set -euo pipefail

ENV_FILE="/opt/nde-backups/.env"
if [ ! -f "$ENV_FILE" ]; then
  echo "ERROR: $ENV_FILE not found. Copy backups/.env.example to $ENV_FILE and fill in values."
  exit 1
fi
source "$ENV_FILE"

mkdir -p "$STAGING_DIR" "$(dirname "$LOG_FILE")"

TIMESTAMP=$(date +%Y%m%d_%H%M%S)
ERRORS=0

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" | tee -a "$LOG_FILE"; }
fail() { log "ERROR: $*"; ERRORS=$((ERRORS + 1)); }

log "========== NDE BACKUP STARTED =========="

log "Step 1/4: Dumping PostgreSQL database..."

DB_FILE="${STAGING_DIR}/db_${TIMESTAMP}.sql.gz"

if ! docker exec "$POSTGRES_CONTAINER" pg_dump -U "$DB_USER" "$DB_NAME" | gzip > "$DB_FILE"; then
  fail "pg_dump failed for container '$POSTGRES_CONTAINER'"
else
  DB_SIZE=$(du -sh "$DB_FILE" | cut -f1)
  log "  Database dump created: $DB_FILE ($DB_SIZE)"
fi

# Sanity check — empty dump means something went wrong
if [ ! -s "$DB_FILE" ]; then
  fail "DB dump file is empty — aborting"
  exit 1
fi

# -----------------------------------------------------------
# 2. Upload Database Backup to Google Drive
# -----------------------------------------------------------
log "Step 2/4: Uploading database backup to Google Drive..."

GDRIVE_DB_PATH="${RCLONE_REMOTE}:${GDRIVE_FOLDER}/db"

if ! rclone copy "$DB_FILE" "$GDRIVE_DB_PATH/" --log-level ERROR; then
  fail "rclone upload failed for DB backup"
else
  log "  DB backup uploaded to Google Drive: $GDRIVE_DB_PATH/"
fi

# Keep only the N most recent DB backups on Google Drive
log "  Pruning old DB backups (keeping last $DB_KEEP_DAILY)..."
rclone lsf "${GDRIVE_DB_PATH}/" --format "n" 2>/dev/null | sort | head -n "-${DB_KEEP_DAILY}" | while read -r old_file; do
  log "  Deleting old backup: $old_file"
  rclone deletefile "${GDRIVE_DB_PATH}/${old_file}"
done

# -----------------------------------------------------------
# 3. Uploads Volume Backup
# -----------------------------------------------------------
log "Step 3/4: Archiving uploads volume..."

UPLOADS_FILE="${STAGING_DIR}/uploads_${TIMESTAMP}.tar.gz"

if ! docker run --rm \
    -v "${UPLOADS_VOLUME}:/data:ro" \
    -v "${STAGING_DIR}:/backup" \
    alpine tar czf "/backup/uploads_${TIMESTAMP}.tar.gz" -C /data . 2>/dev/null; then
  fail "Uploads volume archive failed"
else
  UPLOADS_SIZE=$(du -sh "$UPLOADS_FILE" | cut -f1)
  log "  Uploads archive created: $UPLOADS_FILE ($UPLOADS_SIZE)"
fi

# -----------------------------------------------------------
# 4. Upload Uploads Backup to Google Drive
# -----------------------------------------------------------
log "Step 4/4: Uploading uploads backup to Google Drive..."

GDRIVE_UPLOADS_PATH="${RCLONE_REMOTE}:${GDRIVE_FOLDER}/uploads"

if ! rclone copy "$UPLOADS_FILE" "$GDRIVE_UPLOADS_PATH/" --log-level ERROR; then
  fail "rclone upload failed for uploads backup"
else
  log "  Uploads backup uploaded to Google Drive: $GDRIVE_UPLOADS_PATH/"
fi

# Keep only the N most recent uploads backups on Google Drive
log "  Pruning old uploads backups (keeping last $UPLOADS_KEEP)..."
rclone lsf "${GDRIVE_UPLOADS_PATH}/" --format "n" 2>/dev/null | sort | head -n "-${UPLOADS_KEEP}" | while read -r old_file; do
  log "  Deleting old backup: $old_file"
  rclone deletefile "${GDRIVE_UPLOADS_PATH}/${old_file}"
done

ls -t "${STAGING_DIR}/db_"*.sql.gz 2>/dev/null | tail -n +3 | xargs -r rm -f
ls -t "${STAGING_DIR}/uploads_"*.tar.gz 2>/dev/null | tail -n +3 | xargs -r rm -f

if [ "$ERRORS" -gt 0 ]; then
  log "========== BACKUP FINISHED WITH $ERRORS ERROR(S) =========="
  if [ -n "${ALERT_EMAIL:-}" ]; then
    echo "NDE backup failed with $ERRORS error(s). Check $LOG_FILE on VPS." | \
      mail -s "ALERT: NDE Backup Failed" "$ALERT_EMAIL"
  fi
  exit 1
else
  log "========== NDE BACKUP COMPLETED SUCCESSFULLY =========="
  log "Google Drive folder contents:"
  rclone size "${RCLONE_REMOTE}:${GDRIVE_FOLDER}/" 2>/dev/null | tee -a "$LOG_FILE" || true
fi
