# Repository Checklist

Use this checklist before publishing the project to GitHub.

## Before First Push

- [ ] Confirm `.env` is not committed.
- [ ] Confirm `frontend/node_modules/`, `.venv/`, `.storage/`, uploads, and build output are not committed.
- [ ] Replace placeholder values in `.env.example` only when the placeholder itself changes.
- [ ] Decide whether this repository is private or public.
- [ ] Add a `LICENSE` file if the repository will be public or shared outside the organization.
- [ ] Add repository owners/codeowners if required by the organization.

## Required Checks

```bash
source .venv/bin/activate
python -m pip install -r requirements-dev.txt
./scripts/test.sh
```

## First Deployment

- [ ] Set a stable `AUTH_SECRET`.
- [ ] Set a strong `POSTGRES_PASSWORD` or managed database connection.
- [ ] Set `CORS_ORIGINS` to the deployed frontend origin.
- [ ] Set `ADMIN_BOOTSTRAP_EMAIL` and `ADMIN_BOOTSTRAP_PASSWORD` for first boot only.
- [ ] Remove `ADMIN_BOOTSTRAP_PASSWORD` after the first successful admin login.

## GitHub Settings

- [ ] Enable branch protection for `main`.
- [ ] Require the `CI` workflow before merging.
- [ ] Restrict secret access to required environments.
- [ ] Enable Dependabot or organization-approved dependency scanning.
- [ ] Enable secret scanning if available.
