#!/usr/bin/env bash

# Scripts Manager production deployment helper
set -euo pipefail

echo "=========================================="
echo "  Scripts Manager Deployment Script"
echo "=========================================="
echo ""

if [ "${EUID}" -ne 0 ]; then
  echo "Error: Please run this script as root or with sudo." >&2
  exit 1
fi

# Install Docker if missing
if ! command -v docker >/dev/null 2>&1; then
  echo "Installing Docker..."
  curl -fsSL https://get.docker.com | sh
  systemctl enable docker
  systemctl start docker
  echo "Docker installed."
else
  echo "Docker is already installed."
fi

# Detect modern `docker compose` plugin or fallback to `docker-compose`
if docker compose version >/dev/null 2>&1; then
  COMPOSE_CMD=(docker compose)
elif command -v docker-compose >/dev/null 2>&1; then
  COMPOSE_CMD=(docker-compose)
else
  echo "Installing Docker Compose plugin..."
  if command -v apt-get >/dev/null 2>&1; then
    apt-get update && apt-get install -y docker-compose-plugin
    COMPOSE_CMD=(docker compose)
  else
    curl -fsSL "https://github.com/docker/compose/releases/latest/download/docker-compose-$(uname -s)-$(uname -m)" \
      -o /usr/local/bin/docker-compose
    chmod +x /usr/local/bin/docker-compose
    COMPOSE_CMD=(docker-compose)
  fi
fi

PROJECT_DIR="/opt/scripts-manager"
echo "Using project directory: ${PROJECT_DIR}"
mkdir -p "${PROJECT_DIR}"
cd "${PROJECT_DIR}"

if [ ! -d ".git" ]; then
  read -r -p "Git repository URL: " GIT_REPO
  if [ -z "${GIT_REPO}" ]; then
    echo "Error: Git repository URL cannot be empty." >&2
    exit 1
  fi
  git clone "${GIT_REPO}" .
else
  echo "Repository already exists, syncing latest origin/main..."
  git fetch origin main
  git reset --hard origin/main
fi

is_weak_password() {
  local lower
  lower="$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]')"
  case "${lower}" in
    ""|admin|admin123|password|123456|12345678|your-password-here)
      return 0
      ;;
    *)
      return 1
      ;;
  esac
}

if [ ! -f ".env" ]; then
  echo ""
  echo "Creating .env configuration..."

  APP_URL=""
  while true; do
    read -r -p "Application URL (e.g. https://scripts.example.com): " APP_URL
    if [[ "${APP_URL}" =~ ^https?://[^[:space:]]+$ ]]; then
      break
    fi
    echo "Please enter a valid http:// or https:// URL."
  done

  ADMIN_PASSWORD=""
  ADMIN_PASSWORD_CONFIRM=""
  while true; do
    read -r -s -p "Admin password (min 8 characters, input hidden): " ADMIN_PASSWORD
    echo ""
    if [ "${#ADMIN_PASSWORD}" -lt 8 ]; then
      echo "Password must be at least 8 characters long."
      continue
    fi
    if is_weak_password "${ADMIN_PASSWORD}"; then
      echo "Password is too weak. Please choose a stronger password."
      continue
    fi
    read -r -s -p "Confirm admin password: " ADMIN_PASSWORD_CONFIRM
    echo ""
    if [ "${ADMIN_PASSWORD}" != "${ADMIN_PASSWORD_CONFIRM}" ]; then
      echo "Passwords do not match. Please try again."
      continue
    fi
    break
  done
  unset ADMIN_PASSWORD_CONFIRM

  JWT_SECRET="$(openssl rand -hex 32)"

  ADMIN_PASSWORD_HASH=""
  if command -v node >/dev/null 2>&1 && [ -f "scripts/hash-password.mjs" ]; then
    echo "Hashing admin password with Node scrypt..."
    ADMIN_PASSWORD_HASH="$(printf '%s\n' "${ADMIN_PASSWORD}" | node scripts/hash-password.mjs --raw)"
  elif [ -f "scripts/hash-password.mjs" ]; then
    echo "Hashing admin password using node:22-alpine container..."
    ADMIN_PASSWORD_HASH="$(printf '%s\n' "${ADMIN_PASSWORD}" | docker run --rm -i -v "${PROJECT_DIR}/scripts/hash-password.mjs:/hash-password.mjs:ro" node:22-alpine node /hash-password.mjs --raw)"
  fi

  umask 077
  if [ -n "${ADMIN_PASSWORD_HASH}" ]; then
    cat > .env <<EOF
# Application URL (used for signed script & download links)
APP_URL=${APP_URL}

# Scrypt password hash (single-quoted so Docker Compose does not expand '$')
ADMIN_PASSWORD_HASH='${ADMIN_PASSWORD_HASH}'

# High-entropy JWT secret (auto-generated)
JWT_SECRET=${JWT_SECRET}

# Set to true when running behind Nginx/Caddy that sets X-Real-IP / X-Forwarded-For
TRUST_PROXY=true

# Upload size limit in bytes (default: 50 MB)
MAX_UPLOAD_SIZE_BYTES=52428800

# Default signed URL lifetime in seconds (default: 3600 = 1 hour)
SIGNED_URL_TTL_SECONDS=3600

# Keep false in production so script/file execution requires signed links
ALLOW_PUBLIC_SCRIPT_ACCESS=false
EOF
  else
    # Fallback: write securely with mode 600 without echoing password
    {
      printf '# Application URL (used for signed script & download links)\n'
      printf 'APP_URL=%s\n\n' "${APP_URL}"
      printf '# Admin password (consider replacing with ADMIN_PASSWORD_HASH via npm run hash-password)\n'
      printf "ADMIN_PASSWORD='%s'\n\n" "${ADMIN_PASSWORD//\'/\'\\\'\'}"
      printf '# High-entropy JWT secret (auto-generated)\n'
      printf 'JWT_SECRET=%s\n\n' "${JWT_SECRET}"
      printf 'TRUST_PROXY=true\n'
      printf 'MAX_UPLOAD_SIZE_BYTES=52428800\n'
      printf 'SIGNED_URL_TTL_SECONDS=3600\n'
      printf 'ALLOW_PUBLIC_SCRIPT_ACCESS=false\n'
    } > .env
  fi

  unset ADMIN_PASSWORD
  unset ADMIN_PASSWORD_HASH
  chmod 600 .env
  echo ".env created with mode 600."
else
  chmod 600 .env
  echo ".env already exists, preserving existing configuration (permissions set to 600)."
fi

# Prepare persistent data & uploads directories for UID/GID 1001 (nextjs:nodejs)
mkdir -p data uploads
chmod 700 data uploads
chown -R 1001:1001 data uploads

echo ""
echo "Building container image..."
"${COMPOSE_CMD[@]}" build

echo ""
echo "Starting container..."
"${COMPOSE_CMD[@]}" up -d --remove-orphans

echo ""
echo "Pruning dangling Docker images..."
docker image prune -f || true

echo ""
echo "=========================================="
echo "  Deployment Complete!"
echo "=========================================="
echo ""
echo "Service listens on 127.0.0.1:3000 (configure Nginx/Caddy with TLS in front of it)."
echo "Useful commands:"
echo "  Logs:    ${COMPOSE_CMD[*]} logs -f"
echo "  Restart: ${COMPOSE_CMD[*]} restart"
echo "  Stop:    ${COMPOSE_CMD[*]} down"
echo ""
