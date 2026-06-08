name: GitHub Repository Setup Guide

## Quick Start for GitHub

### 1. Create Repository on GitHub
- Go to https://github.com/new
- Repository name: `lidar-qaqc`
- Description: "USGS LiDAR QA/QC System — Quality assurance and quality control for 3DEP vertical accuracy"
- Choose **Public** (as per CC0 license)
- Initialize with no README (we have one)

### 2. Push to GitHub
```bash
cd /Users/gvonkrosigk/Downloads/lidar-qaqc

# Add origin
git remote add origin https://github.com/<YOUR-GITHUB-ORG>/lidar-qaqc.git

# Set default branch
git branch -M main

# Add all files (excluding .gitignore)
git add .

# Create initial commit
git commit -m "Initial commit: USGS LiDAR QA/QC full-stack application

- Angular frontend with user authentication and project management
- FastAPI backend with PostgreSQL database
- Docker Compose orchestration for local development
- CI/CD pipeline with automated testing
- CC0 public domain license"

# Push
git push -u origin main
```

### 3. GitHub Settings to Configure

#### Branch Protection
1. Go to Settings → Branches
2. Add rule for `main`:
   - Require pull request reviews before merging (1 approver)
   - Require status checks to pass (enable CI workflow)
   - Require branches to be up to date before merging
   - Restrict who can push to matching branches

#### Security & Analysis
1. Settings → Security & Analysis
   - Enable Dependabot version updates
   - Enable Dependabot security updates
   - Enable secret scanning

#### Actions
1. Settings → Actions → General
   - Allow actions: Select "All actions and reusable workflows"

### 4. Configure Actions Secrets (if deploying to Azure)
Only add these if you plan to deploy to Azure:

1. Settings → Secrets and variables → Actions
   - `AZURE_SUBSCRIPTION_ID`
   - `AZURE_CREDENTIALS` (from `az ad sp create-for-rbac`)
   - `AZURE_CLIENT_ID`
   - `AZURE_CLIENT_SECRET`
   - `AZURE_TENANT_ID`

Do NOT commit these to the repository.

### 5. First Deployment Test
```bash
# Run local tests to verify CI will pass
source .venv/bin/activate
pip install -r requirements-dev.txt
./scripts/test.sh
```

### 6. Update Repository Metadata
Add topics to your GitHub repository (Settings → About):
- `lidar`
- `qaqc` or `qa-qc`
- `usgs`
- `3dep`
- `angular`
- `fastapi`
- `docker`

## Deployment to Production

### Prerequisites
- Docker/Docker Compose
- PostgreSQL 16 or managed database
- TLS certificate for HTTPS
- Valid AUTH_SECRET

### Steps
1. Update `.env.example` for your production environment
2. Set environment-specific values in GitHub Secrets or CI/CD platform
3. Configure ingress (nginx reverse proxy or cloud load balancer)
4. Set CORS_ORIGINS to your production domain
5. Use a secret manager for AUTH_SECRET and POSTGRES_PASSWORD
6. Run tests via CI before each deployment

### Monitoring
- Monitor backend health: GET `/api/health`
- Check logs: `docker compose logs backend`
- Database: Ensure PostgreSQL is backed up regularly

## Support

For issues or questions:
1. Check DEPLOYMENT.md for detailed deployment notes
2. See SECURITY.md for security guidelines
3. Report vulnerabilities privately to maintainers

