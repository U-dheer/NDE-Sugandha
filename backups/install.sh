#!/bin/bash
# =============================================================
# NDE — Backup System Installer
# Run this ONCE on your VPS as root or with sudo
# Usage: bash install.sh
# =============================================================
set -euo pipefail

INSTALL_DIR="/opt/nde-backups"
SCRIPTS_DIR="${INSTALL_DIR}/scripts"

echo ""
echo "  NDE Backup System Installer"
echo "  ============================"
echo ""

if ! command -v rclone &>/dev/null; then
  echo "[1/5] Installing rclone..."
  curl -fsSL https://rclone.org/install.sh | bash
else
  echo "[1/5] rclone already installed: $(rclone version | head -1)"
fi

# -----------------------------------------------------------
# 2. Create directory structure
# -----------------------------------------------------------
echo "[2/5] Creating backup directories..."
mkdir -p "${INSTALL_DIR}/scripts"
mkdir -p "${INSTALL_DIR}/staging"
mkdir -p "${INSTALL_DIR}/logs"

# -----------------------------------------------------------
# 3. Copy scripts
# -----------------------------------------------------------
echo "[3/5] Installing backup scripts..."
REPO_DIR="$(cd "$(dirname "$0")" && pwd)"
cp "${REPO_DIR}/scripts/backup.sh"  "${SCRIPTS_DIR}/backup.sh"
cp "${REPO_DIR}/scripts/restore.sh" "${SCRIPTS_DIR}/restore.sh"
chmod +x "${SCRIPTS_DIR}/backup.sh"
chmod +x "${SCRIPTS_DIR}/restore.sh"

# -----------------------------------------------------------
# 4. Create .env from example if it doesn't exist
# -----------------------------------------------------------
if [ ! -f "${INSTALL_DIR}/.env" ]; then
  echo "[4/5] Creating .env config file..."
  cp "${REPO_DIR}/.env.example" "${INSTALL_DIR}/.env"
  echo ""
  echo "  !! IMPORTANT: Edit ${INSTALL_DIR}/.env with your real values before running backups."
  echo "     nano ${INSTALL_DIR}/.env"
  echo ""
else
  echo "[4/5] .env already exists, skipping."
fi

echo "[5/5] Setting up cron job (daily 2:00 AM)..."
CRON_JOB="0 2 * * * /bin/bash ${SCRIPTS_DIR}/backup.sh >> ${INSTALL_DIR}/logs/cron.log 2>&1"

if crontab -l 2>/dev/null | grep -qF "${SCRIPTS_DIR}/backup.sh"; then
  echo "  Cron job already exists, skipping."
else
  (crontab -l 2>/dev/null; echo "$CRON_JOB") | crontab -
  echo "  Cron job added: runs daily at 2:00 AM"
fi

# -----------------------------------------------------------
# Done
# -----------------------------------------------------------
echo ""
echo "  Installation complete!"
echo ""
echo "  Next steps:"
echo "  ─────────────────────────────────────────────────────────"
echo "  1. Configure Google Drive:"
echo "       rclone config"
echo "       → New remote → name: gdrive → type: drive"
echo "       → Follow OAuth prompts (needs a browser on your local PC)"
echo ""
echo "  2. Fill in your settings:"
echo "       nano ${INSTALL_DIR}/.env"
echo ""
echo "  3. Test the backup manually:"
echo "       bash ${SCRIPTS_DIR}/backup.sh"
echo ""
echo "  4. To restore anytime:"
echo "       bash ${SCRIPTS_DIR}/restore.sh"
echo "  ─────────────────────────────────────────────────────────"
