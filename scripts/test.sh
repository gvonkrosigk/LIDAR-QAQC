#!/usr/bin/env bash

set -euo pipefail

python_bin="${PYTHON:-python}"

"${python_bin}" -m pytest -q
"${python_bin}" -m py_compile backend.py db.py
docker compose config >/dev/null

(
  cd frontend
  npm run build
)
