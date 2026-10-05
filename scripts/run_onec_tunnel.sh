#!/usr/bin/env bash
# Persistent SSH port-forward into the office LAN so the live API server can query 1C OData
# on demand (not just the periodic cron sync). Run as a systemd service (see
# onec-tunnel.service) — systemd restarts it if the SSH connection drops.
set -euo pipefail
cd "$(dirname "$0")/.."

SECRETS="server/secrets/glpi_office_vm.txt"
HOST=$(grep '^host:' "$SECRETS" | cut -d' ' -f2-)
PORT=$(grep '^port:' "$SECRETS" | cut -d' ' -f2-)
USER=$(grep '^user:' "$SECRETS" | cut -d' ' -f2-)
PASSWORD=$(grep '^password:' "$SECRETS" | cut -d' ' -f2-)

export SSHPASS="$PASSWORD"
exec sshpass -e ssh -N -L 8016:192.168.1.16:80 -p "$PORT" -o StrictHostKeyChecking=accept-new -o ServerAliveInterval=30 -o ServerAliveCountMax=3 "$USER@$HOST"
