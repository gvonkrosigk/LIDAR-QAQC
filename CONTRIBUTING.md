# Contributing to LiDAR QA/QC

Thank you for your interest in contributing to the USGS LiDAR QA/QC project!

## Getting Started

### Prerequisites
- Python 3.13
- Node.js 22
- Docker and Docker Compose
- Git

### Local Setup

1. **Clone the repository**:
   ```bash
   git clone https://github.com/usgs/lidar-qaqc.git
   cd lidar-qaqc
   ```

2. **Initialize environment**:
   ```bash
   cp .env.example .env
   # Edit .env with valid placeholder values for local testing
   ```

3. **Install dependencies**:
   ```bash
   # Backend
   python -m venv .venv
   source .venv/bin/activate
   pip install -r requirements-dev.txt

   # Frontend
   cd frontend
   npm ci
   ```

4. **Start local stack**:
   ```bash
   cd ..
   ./scripts/start-stack.sh
   ```

5. **Access the application**:
   - Frontend: http://localhost:8080
   - Backend API: http://localhost:8000/api
   - Docs: http://localhost:8000/api/docs

## Development Workflow

### Before Making Changes

1. Create a feature branch:
   ```bash
   git checkout -b feature/your-feature-name
   ```

2. Keep your branch up to date:
   ```bash
   git pull origin main
   ```

### Making Changes

#### Backend Changes
- Modify `.py` files in the project root
- Update `requirements.txt` if adding dependencies
- Add tests in `/tests/`
- Run validation:
  ```bash
  source .venv/bin/activate
  ./scripts/test.sh
  ```

#### Frontend Changes
- Modify files in `/frontend/src/`
- Ensure TypeScript compiles:
  ```bash
  cd frontend
  npm run build
  ```

### Testing

Run the full test suite before submitting changes:

```bash
./scripts/test.sh
```

This runs:
- Python backend tests (`pytest`)
- Python compilation checks
- Docker Compose configuration validation
- Frontend Angular build

### Code Style

- **Python**: Follow PEP 8; use `ruff` or `black` for formatting
- **TypeScript/Angular**: Follow Angular style guide; ESLint via npm
- **Configuration**: YAML indentation = 2 spaces

### Documentation

Update documentation for:
- New environment variables → `.env.example` and `DEPLOYMENT.md`
- API changes → docstrings and `DEPLOYMENT.md`
- Security considerations → `.github/SECURITY.md`
- Deployment steps → `DEPLOYMENT.md`

## Submitting Changes

### Pull Request Process

1. **Create a descriptive PR title**:
   - Format: `[type]: description`
   - Types: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`
   - Example: `feat: add checkpoint batch import`

2. **Fill out the PR template**:
   - Describe what changes were made and why
   - Link related issues: `Fixes #123`
   - Check all validation boxes

3. **Ensure CI passes**:
   - All GitHub Actions workflows pass
   - No blocking issues from code review

4. **Request review**:
   - At least one maintainer approval required
   - Address feedback in subsequent commits

5. **Merge**:
   - Use "Squash and merge" for small changes
   - Use "Create a merge commit" for feature branches

## Reporting Issues

### Security Issues
- See `.github/SECURITY.md`
- Do NOT open public issues for security vulnerabilities

### Bug Reports
- Use the bug report template
- Include reproduction steps
- Provide environment details (OS, Docker version, etc.)

### Feature Requests
- Describe the use case
- Explain expected behavior
- Consider backward compatibility

## Code Review Guidelines

When reviewing PRs:
- Check for security issues
- Verify tests are adequate
- Ensure documentation is updated
- Look for code style consistency
- Confirm no secrets are committed

## License

By contributing, you agree that your contributions will be licensed under the CC0 1.0 Universal Public Domain Dedication (same as the project).

## Questions?

- Open an issue on GitHub
- Check DEPLOYMENT.md for operational questions
- See SECURITY.md for security-related questions

Thank you for contributing!
