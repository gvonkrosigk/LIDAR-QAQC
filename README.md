# LiDAR QA/QC

LiDAR QA/QC is an internal web application for registering LiDAR surfaces, importing checkpoints, sampling raster or point-surface elevations, and reviewing QA run results.

## Stack

- **Frontend:** Angular, served by Nginx in production
- **Backend:** Python FastAPI with Rasterio sampling
- **Database:** PostgreSQL through SQLAlchemy
- **Local orchestration:** Docker Compose

## Repository Layout

```text
backend.py              FastAPI API and sampling service
db.py                   SQLAlchemy models and database bootstrap
requirements.txt        Python dependencies
Dockerfile.backend      Backend container image
docker-compose.yml      Local full-stack runtime
scripts/                Utility scripts
frontend/               Angular application and Nginx config
.env.example            Configuration template
DEPLOYMENT.md           Deployment and operations notes
SECURITY.md             Security posture and reporting notes
```

## Quick Start

Create local configuration:

```bash
cp .env.example .env
```

Edit `.env` and set at minimum:

- `AUTH_SECRET`
- `POSTGRES_PASSWORD`
- `CORS_ORIGINS`
- `ADMIN_BOOTSTRAP_EMAIL`
- `ADMIN_BOOTSTRAP_PASSWORD`

Start the full stack:

```bash
./scripts/start-stack.sh
```

Services:

- Frontend: `http://localhost:8080`
- Backend: `http://localhost:8000`

The first-admin bootstrap runs only when the database is empty. Remove `ADMIN_BOOTSTRAP_PASSWORD` from `.env` after the first successful admin login.

## Local Development

Backend:

```bash
source .venv/bin/activate
python -m pip install -r requirements-dev.txt
python backend.py
```

Frontend:

```bash
cd frontend
npm install
npm start
```

The development frontend uses `http://127.0.0.1:8000/api`. The production frontend uses `/api`.

## Validation

Run these before sharing changes:

```bash
./scripts/test.sh
```

## Configuration

Do not commit real secrets. Use `.env.example` as the template and keep `.env` local.

Important variables:

- `AUTH_SECRET`: stable signing secret for login tokens
- `AUTH_TOKEN_TTL_SECONDS`: token lifetime, default 8 hours
- `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`: Compose PostgreSQL settings
- `CORS_ORIGINS`: allowed browser origins
- `ADMIN_BOOTSTRAP_EMAIL`, `ADMIN_BOOTSTRAP_PASSWORD`: first-admin setup for empty databases
- `LIDAR_STORAGE_DIR`: backend upload and SQLite fallback storage path

See [DEPLOYMENT.md](DEPLOYMENT.md) for production notes.

## Publishing To GitHub

Before publishing, review [REPOSITORY_CHECKLIST.md](REPOSITORY_CHECKLIST.md). The repo includes GitHub Actions CI, issue templates, and a pull request template.
