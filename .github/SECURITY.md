# Security Policy

## Reporting Security Vulnerabilities

**Do not open a public issue for security vulnerabilities.** Instead, please report them privately to the repository maintainers.

### Reporting Process

1. **Email the maintainers** with:
   - Vulnerability title and description
   - Affected versions or components
   - Steps to reproduce (if applicable)
   - Potential impact and severity

2. **Include**:
   - Your contact information
   - Whether you're willing to be acknowledged in the fix

3. **Do NOT include**:
   - Real credentials, tokens, or passwords
   - Customer or user data
   - Production database backups

### Response Timeline

- **Initial acknowledgment**: Within 48 hours
- **Investigation**: Within 1 week
- **Fix and disclosure**: Within 2 weeks (or timeline you agree upon)

## Security Best Practices

### For Users

1. **Authentication**:
   - Change the initial admin password immediately after first login
   - Use strong passwords (16+ characters recommended)
   - Never share credentials

2. **Deployment**:
   - Use TLS/HTTPS in production
   - Set strong `AUTH_SECRET` (64+ random hex characters)
   - Rotate secrets regularly
   - Keep secrets out of source control (use `.env` + `.gitignore`)

3. **Database**:
   - Use strong `POSTGRES_PASSWORD`
   - Keep PostgreSQL updated
   - Restrict network access to database

4. **Secrets Management**:
   - Use a secret manager (HashiCorp Vault, Azure Key Vault, etc.)
   - Rotate credentials periodically
   - Audit access logs

### For Developers

1. **Code**:
   - Never commit secrets, keys, or credentials
   - Use parameterized queries (SQLAlchemy does this by default)
   - Validate all user input
   - Keep dependencies updated

2. **Testing**:
   - Use placeholder secrets in test files
   - Run `./scripts/test.sh` before pushing changes
   - Test authentication and authorization flows

3. **Dependencies**:
   - Monitor for security advisories
   - Update regularly via Dependabot or similar tools
   - Review dependency changes in pull requests

## Known Limitations

This application is designed for **internal, authenticated use only**. Do not:

- Expose it publicly without enterprise ingress controls
- Run without TLS in production
- Use default credentials in any environment
- Deploy without monitoring and logging

## Supported Versions

| Version | Status | Security Updates |
|---------|--------|------------------|
| 1.x     | Active | Yes              |

## Dependencies

### Backend
- Python 3.13
- FastAPI (latest)
- SQLAlchemy (latest)
- Rasterio (latest)

### Frontend
- Angular 18+
- Node.js 22+

All dependencies are scanned for vulnerabilities via GitHub Dependabot and npm audit.

## PII and Sensitive Data

This application may process:
- User email addresses
- LiDAR survey data (potentially sensitive)
- Checkpoint data with coordinates

**Data Handling**:
- Encrypt at rest when stored on disk
- Encrypt in transit (TLS)
- Limit database access to authenticated users
- Do not log credentials or auth tokens
- Implement access controls per user role

