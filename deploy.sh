#!/usr/bin/env bash
# Rebuild the SPORT-AVTO frontend and publish it to the nginx docroot.
set -euo pipefail
cd "$(dirname "$0")"

npm run build
rsync -a --delete dist/ /var/www/sport-avto35/dist/
systemctl reload nginx
echo "Deployed to /var/www/sport-avto35/dist and reloaded nginx."
