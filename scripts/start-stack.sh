#!/usr/bin/env bash

set -euo pipefail

if [[ ! -f .env ]]; then
  echo "Missing .env. Copy .env.example to .env and set deployment-specific values first." >&2
  exit 1
fi

if grep -Eq 'replace-with-|your-lidar-qaqc\.example' .env; then
  echo ".env still contains placeholder values. Replace them before starting the stack." >&2
  exit 1
fi

if docker compose version >/dev/null 2>&1; then
  compose_cmd=(docker compose)
elif command -v docker-compose >/dev/null 2>&1; then
  compose_cmd=(docker-compose)
else
  echo "Docker Compose is required but was not found." >&2
  exit 1
fi

exec "${compose_cmd[@]}" up --build --remove-orphans "$@"
