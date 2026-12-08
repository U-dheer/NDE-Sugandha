#!/bin/sh
set -e

# -----------------------------------------------------------
# Write rclone config from environment variables
# -----------------------------------------------------------
mkdir -p /root/.config/rclone
cat > /root/.config/rclone/rclone.conf << EOF
[gdrive]
type = drive
token = ${GDRIVE_TOKEN}
EOF

# -----------------------------------------------------------
# Write the backup script with env vars baked in
# (crond in alpine does not pass container env vars)
# -----------------------------------------------------------
cat > /backup.sh << EOF
#!/bin/sh
export PGHOST="${PGHOST}"
export PGPORT="${PGPORT:-5432}"
export PGDATABASE="${PGDATABASE}"
export PGUSER="${PGUSER}"
export PGPASSWORD="${PGPASSWORD}"
GDRIVE_FOLDER="${GDRIVE_FOLDER:-nde-backups}"
DB_KEEP="${DB_KEEP:-14}"
UPLOADS_KEEP="${UPLOADS_KEEP:-7}"
LOG="/var/log/backup.log"
TIMESTAMP=\$(date +%Y%m%d_%H%M%S)

log() { echo "[\$(date '+%Y-%m-%d %H:%M:%S')] \$*" | tee -a "\$LOG"; }

log "=== NDE backup started ==="

DB_FILE="/tmp/db_\${TIMESTAMP}.sql.gz"
if pg_dump | gzip > "\$DB_FILE" 2>>"\$LOG" && [ -s "\$DB_FILE" ]; then
  SIZE=\$(du -sh "\$DB_FILE" | cut -f1)
  rclone copy "\$DB_FILE" "gdrive:\${GDRIVE_FOLDER}/db/" --config /root/.config/rclone/rclone.conf 2>>"\$LOG"
  log "DB backup uploaded: \$SIZE"
  COUNT=\$(rclone lsf "gdrive:\${GDRIVE_FOLDER}/db/" --config /root/.config/rclone/rclone.conf --format "n" 2>/dev/null | wc -l)
  if [ "\$COUNT" -gt "\$DB_KEEP" ]; then
    DELETE=\$((COUNT - DB_KEEP))
    rclone lsf "gdrive:\${GDRIVE_FOLDER}/db/" --config /root/.config/rclone/rclone.conf --format "n" 2>/dev/null | sort | head -n "\$DELETE" | while read -r f; do
      rclone deletefile "gdrive:\${GDRIVE_FOLDER}/db/\$f" --config /root/.config/rclone/rclone.conf 2>>"\$LOG"
      log "Pruned old DB backup: \$f"
    done
  fi
else
  log "ERROR: DB backup failed"
fi
rm -f "\$DB_FILE"

# --- Uploads backup ---
UPLOADS_FILE="/tmp/uploads_\${TIMESTAMP}.tar.gz"
if tar czf "\$UPLOADS_FILE" /uploads 2>/dev/null && [ -s "\$UPLOADS_FILE" ]; then
  SIZE=\$(du -sh "\$UPLOADS_FILE" | cut -f1)
  rclone copy "\$UPLOADS_FILE" "gdrive:\${GDRIVE_FOLDER}/uploads/" --config /root/.config/rclone/rclone.conf 2>>"\$LOG"
  log "Uploads backup uploaded: \$SIZE"
  COUNT=\$(rclone lsf "gdrive:\${GDRIVE_FOLDER}/uploads/" --config /root/.config/rclone/rclone.conf --format "n" 2>/dev/null | wc -l)
  if [ "\$COUNT" -gt "\$UPLOADS_KEEP" ]; then
    DELETE=\$((COUNT - UPLOADS_KEEP))
    rclone lsf "gdrive:\${GDRIVE_FOLDER}/uploads/" --config /root/.config/rclone/rclone.conf --format "n" 2>/dev/null | sort | head -n "\$DELETE" | while read -r f; do
      rclone deletefile "gdrive:\${GDRIVE_FOLDER}/uploads/\$f" --config /root/.config/rclone/rclone.conf 2>>"\$LOG"
      log "Pruned old uploads backup: \$f"
    done
  fi
else
  log "ERROR: Uploads backup failed"
fi
rm -f "\$UPLOADS_FILE"

log "=== NDE backup complete ==="
EOF

chmod +x /backup.sh

SCHED_MIN=$(echo "${BACKUP_SCHEDULE:-0 2 * * *}"  | awk '{print $1}')
SCHED_HOUR=$(echo "${BACKUP_SCHEDULE:-0 2 * * *}" | awk '{print $2}')

echo "[backup] NDE backup container ready."
echo "[backup] Daily backup scheduled at $(printf '%02d:%02d' "$SCHED_HOUR" "$SCHED_MIN")"
echo "[backup] Run manual backup: docker exec <container-name> /backup.sh"

while true; do
    NOW_HOUR=$(date +%-H)
    NOW_MIN=$(date +%-M)
    if [ "$NOW_HOUR" = "$SCHED_HOUR" ] && [ "$NOW_MIN" = "$SCHED_MIN" ]; then
        /backup.sh
        sleep 61
    fi
    sleep 50
done
