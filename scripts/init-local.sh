#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
umask 077
set -C
if [ -e .env ]; then
  echo 'Keeping existing .env'
  exit 0
fi
db=$(openssl rand -hex 24)
jwt=$(openssl rand -hex 32)
demo=$(openssl rand -hex 12)
cat >.env <<EOF
POSTGRES_PASSWORD=$db
JWT_SECRET=$jwt
ENV=dev
AUTO_SEED=true
DEMO_PASSWORD=$demo
EOF
echo 'Created a local .env with random credentials. Keep this file private.'
