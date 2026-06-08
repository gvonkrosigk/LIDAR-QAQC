# Deployment

This app is designed to deploy as two containers plus PostgreSQL:

- Angular/Nginx frontend
- FastAPI backend
- PostgreSQL database
- Persistent storage mounted at the backend `LIDAR_STORAGE_DIR`

## Configuration

Start from the template:

```bash
cp .env.example .env
```

Production deployments must provide environment-specific values for:

- `AUTH_SECRET`
- `POSTGRES_PASSWORD` or a managed database connection string
- `CORS_ORIGINS`
- `LIDAR_STORAGE_DIR`
- `ADMIN_BOOTSTRAP_EMAIL` and `ADMIN_BOOTSTRAP_PASSWORD` for the first boot only

Do not commit `.env`.

`scripts/start-stack.sh` fails early if `.env` is missing or still contains placeholder values from `.env.example`.

## First Admin Bootstrap

For a fresh database, set:

```text
ADMIN_BOOTSTRAP_EMAIL=admin@example.gov
ADMIN_BOOTSTRAP_PASSWORD=<strong one-time password>
```

The bootstrap runs only while the database is empty. After the first successful admin login, remove the bootstrap password from the runtime environment.

## Local Compose Deployment

```bash
./scripts/start-stack.sh
```

Stop:

```bash
docker compose down
```

Remove local persisted volumes:

```bash
docker compose down -v
```

## Release Checks

Run the repo test script before publishing or deploying:

```bash
source .venv/bin/activate
python -m pip install -r requirements-dev.txt
./scripts/test.sh
```

## Production Shape

Use managed equivalents where possible:

- Managed PostgreSQL instead of an in-container database
- Durable file/object storage for uploaded LiDAR surfaces
- Secret manager for `AUTH_SECRET`, database credentials, and bootstrap password
- Centralized logs and health checks
- HTTPS at the public ingress

The frontend expects API traffic at `/api` in production. If the frontend and backend are deployed separately, configure the reverse proxy to forward `/api` to the backend.

The bundled frontend Nginx config includes:

- `/api` proxying to the backend service
- larger request bodies for LiDAR surface uploads
- longer proxy timeouts for sampling operations
- basic browser security headers
- immutable caching for built static assets

## Persistence

Persist these paths/services:

- PostgreSQL data
- Backend upload storage at `LIDAR_STORAGE_DIR`

Back up both together so database surface records and uploaded files remain consistent.

In Docker Compose, backend upload storage is a named volume mounted at `LIDAR_STORAGE_DIR`, which defaults to `/data`.

## Health Checks

Backend:

```text
GET /api/health
```

Frontend:

```text
GET /
```

Docker Compose health checks cover PostgreSQL, backend `/api/health`, and the frontend root page.

## Container Notes

The backend container runs as a non-root `app` user and owns `/app` plus the upload storage path. If you change `LIDAR_STORAGE_DIR`, make sure the runtime user can write to that mount.

The backend base image is pinned by digest. When scanners report base-image findings, rebuild with the current digest and check whether the findings have fixed versions before switching image families. Alpine currently requires a large native GDAL/Rasterio build toolchain, so the Debian slim Python image is the preferred runtime base for this application.

## Migration Import

Import a previous browser backup or raw state snapshot:

```bash
python scripts/import-state.py backup.json
```

The importer accepts either a legacy browser backup with a top-level `tables` object or a raw `/api/state` snapshot.
