# Security

## Supported Use

This application is intended for internal, authenticated use. Do not expose it publicly without an enterprise ingress, TLS, monitoring, and access controls.

## Secrets

Never commit real secrets. Keep local secrets in `.env`, which is ignored by Git.

Sensitive values include:

- `AUTH_SECRET`
- `POSTGRES_PASSWORD`
- `DATABASE_URL`
- `ADMIN_BOOTSTRAP_PASSWORD`
- `DEMO_USER_PASSWORD`

Use a secret manager in production.

## Authentication

The backend issues signed bearer tokens and enforces authentication on state, upload, and sampling endpoints. The first admin can be bootstrapped only when the database is empty.

After first login:

1. Remove `ADMIN_BOOTSTRAP_PASSWORD` from the runtime environment.
2. Rotate the first admin password if it was shared during setup.
3. Keep `SEED_DEMO_DATA=0` outside local demos.

## Reporting Issues

Report vulnerabilities privately to the repository maintainers. Include reproduction steps, affected endpoints, and any relevant logs without sharing credentials or uploaded customer data.
