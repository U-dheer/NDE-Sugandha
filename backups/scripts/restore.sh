#!/bin/bash
# =============================================================
# NDE — Restore Script
# Runs INSIDE the backup container
#
# Usage:
#   docker compose -f docker-compose.prod.yml run --rm backup /restore.sh
# =============================================================
set -euo pipefail

GDRIVE_FOLDER="${GDRIVE_FOLDER:-nde-backups}"
RCLONE_CONF="/root/.config/rclone/rclone.conf"

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*"; }

rclone_cmd() { rclone "$@" --config "$RCLONE_CONF"; }

echo ""
echo "  NDE — Restore Tool"
echo "  =================="
echo ""
echo "  Available DATABASE backups:"
rclone_cmd lsf "gdrive:${GDRIVE_FOLDER}/db/" --format "nt" 2>/dev/null | sort -r | head -20 | \
  awk '{printf "    %-45s  %s bytes\n", $2, $1}' || echo "    (none found)"

echo ""
echo "  Available UPLOADS backups:"
rclone_cmd lsf "gdrive:${GDRIVE_FOLDER}/uploads/" --format "nt" 2>/dev/null | sort -r | head -20 | \
  awk '{printf "    %-45s  %s bytes\n", $2, $1}' || echo "    (none found)"
echo ""

# -----------------------------------------------------------
# Pick latest or let user choose
# -----------------------------------------------------------
LATEST_DB=$(rclone_cmd lsf "gdrive:${GDRIVE_FOLDER}/db/" --format "n" 2>/dev/null | sort | tail -1)
LATEST_UPLOADS=$(rclone_cmd lsf "gdrive:${GDRIVE_FOLDER}/uploads/" --format "n" 2>/dev/null | sort | tail -1)

echo "  Latest DB backup:      $LATEST_DB"
echo "  Latest uploads backup: $LATEST_UPLOADS"
echo ""
echo "  What do you want to restore?"
echo "  1) Database only (latest: $LATEST_DB)"
echo "  2) Uploads only  (latest: $LATEST_UPLOADS)"
echo "  3) Both          (full restore)"
echo ""
read -rp "  Choice [1/2/3]: " CHOICE

case "$CHOICE" in
  1|3)
    echo ""
    read -rp "  Use latest DB backup? [Y/n]: " USE_LATEST
    if [[ "${USE_LATEST,,}" == "n" ]]; then
      read -rp "  Enter exact filename (e.g. db_20260601_020001.sql.gz): " DB_FILE
    else
      DB_FILE="$LATEST_DB"
    fi

    echo ""
    echo "  !! WARNING: This will DROP and RECREATE the database."
    echo "  !! All current data will be replaced with the backup."
    read -rp "  Type YES to confirm: " CONFIRM
    [[ "$CONFIRM" != "YES" ]] && { log "Cancelled."; exit 0; }

    log "Downloading $DB_FILE..."
    rclone_cmd copy "gdrive:${GDRIVE_FOLDER}/db/${DB_FILE}" /tmp/
    log "Download complete: $(du -sh /tmp/${DB_FILE} | cut -f1)"

    log "Restoring database..."
    psql -h "$PGHOST" -U "$PGUSER" -d postgres -c \
      "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='${PGDATABASE}' AND pid <> pg_backend_pid();" 2>/dev/null || true
    psql -h "$PGHOST" -U "$PGUSER" -d postgres -c "DROP DATABASE IF EXISTS ${PGDATABASE};"
    psql -h "$PGHOST" -U "$PGUSER" -d postgres -c "CREATE DATABASE ${PGDATABASE};"
    gunzip -c "/tmp/${DB_FILE}" | psql -h "$PGHOST" -U "$PGUSER" -d "$PGDATABASE"
    rm -f "/tmp/${DB_FILE}"

    log "Database restored from: $DB_FILE"

    log "Verifying restore..."
    psql -h "$PGHOST" -U "$PGUSER" -d "$PGDATABASE" -c \
      "SELECT (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM customers) AS customers, (SELECT COUNT(*) FROM products) AS products, (SELECT COUNT(*) FROM invoices) AS invoices;" 2>/dev/null || \
      log "  (verification skipped)"
    ;;
esac

case "$CHOICE" in
  2|3)
    echo ""
    read -rp "  Use latest uploads backup? [Y/n]: " USE_LATEST
    if [[ "${USE_LATEST,,}" == "n" ]]; then
      read -rp "  Enter exact filename (e.g. uploads_20260601_020001.tar.gz): " UPLOADS_FILE
    else
      UPLOADS_FILE="$LATEST_UPLOADS"
    fi

    echo ""
    echo "  !! WARNING: This will REPLACE all files in the uploads folder."
    read -rp "  Type YES to confirm: " CONFIRM
    [[ "$CONFIRM" != "YES" ]] && { log "Cancelled."; exit 0; }

    log "Downloading $UPLOADS_FILE..."
    rclone_cmd copy "gdrive:${GDRIVE_FOLDER}/uploads/${UPLOADS_FILE}" /tmp/
    log "Download complete: $(du -sh /tmp/${UPLOADS_FILE} | cut -f1)"

    log "Restoring uploads..."
    rm -rf /uploads/*
    tar xzf "/tmp/${UPLOADS_FILE}" -C /uploads --strip-components=1
    rm -f "/tmp/${UPLOADS_FILE}"

    log "Uploads restored from: $UPLOADS_FILE"
    ;;
esac

echo ""
log "Restore complete."
