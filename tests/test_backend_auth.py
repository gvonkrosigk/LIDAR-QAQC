import os
import tempfile

TEST_STORAGE_DIR = tempfile.mkdtemp(prefix="lidar-qaqc-test-")
TEST_DB_PATH = os.path.join(TEST_STORAGE_DIR, "test.db")

os.environ["AUTH_SECRET"] = "test-auth-secret"
os.environ["AUTH_TOKEN_TTL_SECONDS"] = "3600"
os.environ["DATABASE_URL"] = f"sqlite:///{TEST_DB_PATH}"
os.environ["LIDAR_STORAGE_DIR"] = TEST_STORAGE_DIR
os.environ["ADMIN_BOOTSTRAP_EMAIL"] = "admin@example.gov"
os.environ["ADMIN_BOOTSTRAP_PASSWORD"] = "correct-horse-battery-staple"
os.environ["ADMIN_BOOTSTRAP_FULL_NAME"] = "Test Admin"
os.environ["SEED_DEMO_DATA"] = "0"

from fastapi.testclient import TestClient  # noqa: E402

import backend  # noqa: E402
from db import SessionLocal, UserModel, _hash_password  # noqa: E402


def _login(client: TestClient, email: str, password: str) -> str:
    response = client.post("/api/auth/login", json={"email": email, "password": password})
    assert response.status_code == 200, response.text
    token = response.json()["token"]
    assert token
    return token


def _auth_headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _ensure_viewer() -> None:
    with SessionLocal() as session:
        existing = session.query(UserModel).filter(UserModel.email == "viewer@example.gov").first()
        if existing:
            return
        session.add(UserModel(
            id="viewer-test-user",
            email="viewer@example.gov",
            password=_hash_password("viewer-password"),
            full_name="Test Viewer",
            role="viewer",
            initials="TV",
            org_unit=None,
            pls_number=None,
            is_active=True,
            created_at="2026-01-01T00:00:00+00:00",
            updated_at=None,
        ))
        session.commit()


def test_health_reports_database_status():
    with TestClient(backend.app) as client:
        response = client.get("/api/health")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["database"]["available"] is True


def test_state_requires_authentication():
    with TestClient(backend.app) as client:
        response = client.get("/api/state")

    assert response.status_code == 401


def test_bootstrap_admin_can_login_and_read_state():
    with TestClient(backend.app) as client:
        token = _login(client, "admin@example.gov", "correct-horse-battery-staple")
        response = client.get("/api/state", headers=_auth_headers(token))

    assert response.status_code == 200
    users = response.json()["users"]
    assert any(user["email"] == "admin@example.gov" and user["role"] == "admin" for user in users)


def test_viewer_cannot_replace_state():
    with TestClient(backend.app) as client:
        _ensure_viewer()
        token = _login(client, "viewer@example.gov", "viewer-password")
        response = client.put("/api/state", json={}, headers=_auth_headers(token))

    assert response.status_code == 403


def test_upload_requires_authentication():
    with TestClient(backend.app) as client:
        response = client.post(
            "/api/upload-surface",
            files={"file": ("surface.txt", b"1,2,3\n", "text/plain")},
        )

    assert response.status_code == 401


def test_sampling_requires_authentication():
    with TestClient(backend.app) as client:
        response = client.post(
            "/api/sample",
            json={
                "surface_path": "missing.tif",
                "source_type": "upload",
                "coords": [{"x": 1, "y": 2}],
            },
        )

    assert response.status_code == 401
