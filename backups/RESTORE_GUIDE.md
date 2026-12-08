# NDE — Disaster Recovery Guide

Step-by-step guide for restoring Niolla Distributed Engine from Google Drive backups.

---

## Scenario 1: Database corrupted / data accidentally deleted

**Time to recover: ~10–20 minutes**

### Step 1 — SSH into your VPS
```bash
ssh root@your-vps-ip
```

### Step 2 — Run the restore script

**Docker Compose (recommended):**

```bash
docker compose -f docker-compose.prod.yml run --rm backup /restore.sh
```

**Standalone VPS install:**

```bash
bash /opt/nde-backups/scripts/restore.sh
```

The script will list available backups, ask what to restore, and require typing `YES` before overwriting data.

### Step 3 — Verify the app

Open `https://nde.niolla.tech` and confirm login, customers, products, and recent invoices look correct.

---

## Scenario 2: VPS completely dead

1. Spin up a new VPS (Ubuntu 22.04, 2 CPU / 4 GB RAM minimum).
2. Install Docker and Docker Compose.
3. Clone the NDE repo and restore `.env.production` from your password manager.
4. Start the stack: `docker compose -f docker-compose.prod.yml up -d`
5. Run restore: `docker compose -f docker-compose.prod.yml run --rm backup /restore.sh`
6. Point DNS for `nde.niolla.tech` to the new server IP.

---

## Manual backup (anytime)

```bash
docker exec <nde-backup-container> /backup.sh
```

---

## Check backup status

```bash
tail -50 /var/log/backup.log
rclone ls gdrive:nde-backups/
```

---

## Backup schedule (default)

| What | When | Kept for |
|------|------|----------|
| Database | Daily 2:00 AM | 14 days |
| Uploads (cheque images, etc.) | Daily 2:00 AM | 7 days |

Configure `BACKUP_SCHEDULE` and `GDRIVE_TOKEN` in `.env.production` for the Docker backup service.

---

## Production setup checklist

1. Add `GDRIVE_TOKEN` to `.env.production` (rclone OAuth token JSON for Google Drive).
2. Redeploy with `docker compose -f docker-compose.prod.yml up -d --build`.
3. Confirm the `backup` container is running: `docker compose -f docker-compose.prod.yml ps`.
4. Trigger a test backup: `docker exec $(docker compose -f docker-compose.prod.yml ps -q backup) /backup.sh`.
5. Verify files appear under `gdrive:nde-backups/` on Google Drive.
