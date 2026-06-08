# LiDAR QA/QC Angular Frontend

This directory contains the new Angular TypeScript frontend for the LiDAR QA/QC application.

## What this frontend does

- Replaces the static JavaScript shell with an Angular SPA.
- Keeps the Python FastAPI backend as the raster/surface sampler.
- Preserves the browser local data model for projects, surfaces, checkpoint sets, runs, residuals, reports, and audit logs.
- Uses a production-friendly `/api` backend path by default, with a local override available in Settings.

## Local development

```bash
npm install
npm start
```

The default development backend URL is `http://127.0.0.1:8000/api`.

## Enterprise deployment

Build the SPA and serve it behind Nginx or another reverse proxy:

```bash
npm install
npm run build
```

`npm run build` creates a production Angular bundle. The provided `Dockerfile` uses the same production build and an Nginx config that proxies `/api/` to a backend service named `backend`.

## Runtime settings

- `lidar_backend_url` in `localStorage` overrides the backend URL at runtime.
- If unset, development uses `http://127.0.0.1:8000/api`.
- Production defaults to `/api` so a reverse proxy can keep the frontend and backend on the same origin.
