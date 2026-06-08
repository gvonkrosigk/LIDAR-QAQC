from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Header, UploadFile, File, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from typing import Any, Dict, List, Optional, Tuple, cast
import base64
import hashlib
import hmac
import json
import os
import secrets
import shutil
import time
from uuid import uuid4
from pathlib import Path
import re
import xml.etree.ElementTree as ET
import numpy as np
import rasterio
from rasterio.crs import CRS
from rasterio.enums import Resampling
from rasterio.warp import transform
from rasterio.windows import Window
from sqlalchemy import select

from db import SessionLocal, UserModel, build_state_snapshot, init_db, replace_state, table_counts, engine as db_engine

BASE_DIR = os.path.dirname(__file__)


def parse_allowed_origins() -> Tuple[List[str], Optional[str]]:
    raw = os.environ.get('CORS_ORIGINS', '').strip()
    if raw:
        return [origin.strip() for origin in raw.split(',') if origin.strip()], None
    # Sensible local defaults; override in production with CORS_ORIGINS.
    # Allow any localhost / loopback port so common dev servers do not trip CORS.
    return [
        'null',
    ], r'^https?://(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$'

def resolve_storage_root() -> str:
    env_root = os.environ.get('LIDAR_STORAGE_DIR')
    candidates = [
        env_root,
        os.path.join(os.path.expanduser('~'), 'lidar-qaqc-storage'),
        os.path.join(BASE_DIR, '.storage'),
    ]
    last_exc: Optional[Exception] = None
    for root in candidates:
        if not root:
            continue
        try:
            upload_dir = os.path.join(root, 'uploads')
            os.makedirs(upload_dir, exist_ok=True)
            return root
        except Exception as exc:
            last_exc = exc
            continue
    raise RuntimeError(f'Could not initialize storage root: {last_exc}')


STORAGE_ROOT = resolve_storage_root()
UPLOAD_DIR = os.path.join(STORAGE_ROOT, 'uploads')
AUTH_SECRET = os.environ.get('AUTH_SECRET') or secrets.token_urlsafe(32)
AUTH_TOKEN_TTL_SECONDS = int(os.environ.get('AUTH_TOKEN_TTL_SECONDS', str(8 * 60 * 60)))
PASSWORD_PREFIX = 'pbkdf2_sha256$'


class StateSnapshotPayload(BaseModel):
    users: List[Dict[str, Any]] = Field(default_factory=list)
    teams: List[Dict[str, Any]] = Field(default_factory=list)
    projects: List[Dict[str, Any]] = Field(default_factory=list)
    surfaces: List[Dict[str, Any]] = Field(default_factory=list)
    cp_sets: List[Dict[str, Any]] = Field(default_factory=list)
    checkpoints: List[Dict[str, Any]] = Field(default_factory=list)
    qa_runs: List[Dict[str, Any]] = Field(default_factory=list)
    run_residuals: List[Dict[str, Any]] = Field(default_factory=list)
    reports: List[Dict[str, Any]] = Field(default_factory=list)
    audit_log: List[Dict[str, Any]] = Field(default_factory=list)


class LoginPayload(BaseModel):
    email: str
    password: str


class AuthenticatedUser(BaseModel):
    userId: str
    email: str
    full_name: str
    role: str
    permissions: Optional[List[str]] = None
    initials: str
    pls_number: Optional[str] = None
    loginAt: Optional[str] = None


class LoginResponse(BaseModel):
    token: str
    user: AuthenticatedUser


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode('ascii').rstrip('=')


def _b64url_decode(value: str) -> bytes:
    padding = '=' * (-len(value) % 4)
    return base64.urlsafe_b64decode(value + padding)


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    rounds = 260000
    digest = hashlib.pbkdf2_hmac('sha256', password.encode('utf-8'), salt.encode('ascii'), rounds)
    return f'{PASSWORD_PREFIX}{rounds}${salt}${digest.hex()}'


def verify_password(password: str, stored_password: str) -> bool:
    if not stored_password.startswith(PASSWORD_PREFIX):
        return hmac.compare_digest(password, stored_password)
    try:
        _, rounds_raw, salt, digest = stored_password.split('$', 3)
        calculated = hashlib.pbkdf2_hmac('sha256', password.encode('utf-8'), salt.encode('ascii'), int(rounds_raw))
        return hmac.compare_digest(calculated.hex(), digest)
    except Exception:
        return False


BASE_PERMISSIONS = {'runs.view', 'projects.view', 'surfaces.view', 'checkpoints.view', 'reports.view'}
ROLE_PERMISSIONS: Dict[str, set[str]] = {
    'admin': {
        'users.manage',
        'projects.manage',
        'surfaces.manage',
        'runs.manage',
        'reports.sign',
        'audit.view.all',
        'teams.manage',
        'settings.manage',
    },
    'manager': {'projects.manage', 'surfaces.manage', 'runs.manage', 'reports.sign', 'audit.view.project'},
    'analyst': {'surfaces.manage', 'runs.create', 'runs.view', 'reports.generate'},
    'viewer': {'runs.view', 'reports.view'},
}


def effective_permissions(user: UserModel) -> List[str]:
    if isinstance(user.permissions, list):
        return sorted({str(permission) for permission in user.permissions})
    return sorted(BASE_PERMISSIONS | ROLE_PERMISSIONS.get(user.role, set()))


def user_can(user: UserModel, permission: str) -> bool:
    if user.role == 'admin':
        return True
    return permission in effective_permissions(user)


def issue_token(user: UserModel) -> str:
    now = int(time.time())
    payload = {
        'sub': user.id,
        'email': user.email,
        'role': user.role,
        'iat': now,
        'exp': now + AUTH_TOKEN_TTL_SECONDS,
    }
    payload_part = _b64url_encode(json.dumps(payload, separators=(',', ':')).encode('utf-8'))
    signature = hmac.new(AUTH_SECRET.encode('utf-8'), payload_part.encode('ascii'), hashlib.sha256).digest()
    return f'{payload_part}.{_b64url_encode(signature)}'


def decode_token(token: str) -> Dict[str, Any]:
    try:
        payload_part, signature_part = token.split('.', 1)
        expected = hmac.new(AUTH_SECRET.encode('utf-8'), payload_part.encode('ascii'), hashlib.sha256).digest()
        if not hmac.compare_digest(_b64url_decode(signature_part), expected):
            raise ValueError('bad signature')
        payload = json.loads(_b64url_decode(payload_part))
        if int(payload.get('exp') or 0) < int(time.time()):
            raise ValueError('expired')
        return payload
    except Exception:
        raise HTTPException(status_code=401, detail='Invalid or expired authentication token.')


def current_user(authorization: Optional[str] = Header(default=None)) -> UserModel:
    if not authorization:
        raise HTTPException(status_code=401, detail='Authentication required.')
    scheme, _, token = authorization.partition(' ')
    if scheme.lower() != 'bearer' or not token:
        raise HTTPException(status_code=401, detail='Bearer authentication required.')
    payload = decode_token(token)
    with SessionLocal() as session:
        user = session.get(UserModel, str(payload.get('sub') or ''))
        if user is None or user.is_active is False:
            raise HTTPException(status_code=401, detail='User account is inactive or no longer exists.')
        session.expunge(user)
        return user


def require_roles(*roles: str):
    def dependency(user: UserModel = Depends(current_user)) -> UserModel:
        if user.role == 'admin' or user.role in roles:
            return user
        raise HTTPException(status_code=403, detail='You do not have permission to perform this action.')

    return dependency


def require_permission(permission: str, *fallback_roles: str):
    def dependency(user: UserModel = Depends(current_user)) -> UserModel:
        if user_can(user, permission) or (fallback_roles and user.role in fallback_roles):
            return user
        raise HTTPException(status_code=403, detail='You do not have permission to perform this action.')

    return dependency


def require_any_permission(*permissions: str):
    def dependency(user: UserModel = Depends(current_user)) -> UserModel:
        if user.role == 'admin' or any(user_can(user, permission) for permission in permissions):
            return user
        raise HTTPException(status_code=403, detail='You do not have permission to perform this action.')

    return dependency


def auth_session_from_user(user: UserModel) -> AuthenticatedUser:
    return AuthenticatedUser(
        userId=user.id,
        email=user.email,
        full_name=user.full_name,
        role=user.role,
        permissions=effective_permissions(user),
        initials=user.initials,
        pls_number=user.pls_number,
        loginAt=time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
    )


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    yield


app = FastAPI(
    title='LiDAR QA/QC Raster Backend',
    description='Raster sampling service for LiDAR surface validation.',
    lifespan=lifespan,
)
ALLOWED_ORIGINS, ALLOWED_ORIGIN_REGEX = parse_allowed_origins()
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_origin_regex=ALLOWED_ORIGIN_REGEX,
    allow_credentials=True,
    allow_methods=['*'],
    allow_headers=['*'],
)

NUM_RE = re.compile(r'[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?')
CRS_NAME_RE = re.compile(
    r'^(?:PROJCRS|PROJCS|GEOGCRS|GEOGCS|VERTCRS|VERTCS|LOCAL_CS|ENGCRS|ENGINEERINGCRS|COMPD_CS|COMPOUNDCRS)\["([^"]+)"',
    re.IGNORECASE,
)


def normalize_unit_name(value: Optional[str]) -> Optional[str]:
    raw = re.sub(r'[^a-z0-9]+', '', str(value or '').strip().lower())
    if not raw:
        return None
    if raw in {'meter', 'meters', 'metre', 'metres', 'm'}:
        return 'metre'
    if raw in {'ussurveyfoot', 'ussurveyfeet', 'surveyfoot', 'surveyfeet', 'surveyft', 'usft', 'ftus'}:
        return 'us_survey_foot'
    if raw in {'foot', 'feet', 'internationalfoot', 'internationalfeet', 'internationalft', 'ft'}:
        return 'foot'
    return None


def unit_display_name(unit: Optional[str]) -> str:
    canonical = normalize_unit_name(unit)
    if canonical == 'us_survey_foot':
        return 'US survey foot'
    if canonical == 'foot':
        return 'international foot'
    return 'metre'


def meters_per_unit(unit: Optional[str]) -> float:
    canonical = normalize_unit_name(unit)
    if canonical == 'us_survey_foot':
        return 1200.0 / 3937.0
    if canonical == 'foot':
        return 0.3048
    return 1.0


def scale_factor(source_unit: Optional[str], target_unit: Optional[str] = 'metre') -> float:
    return meters_per_unit(source_unit) / meters_per_unit(target_unit)


def project_unit_info_from_epsg(epsg: Optional[int]) -> Optional[dict]:
    if epsg is None:
        return None
    try:
        code = int(epsg)
    except Exception:
        return None
    if code <= 0:
        return None
    try:
        crs = CRS.from_epsg(code)
        unit_name, meters_per = crs.linear_units_factor
        canonical = normalize_unit_name(unit_name) or 'metre'
        crs_name = None
        try:
            wkt = crs.to_wkt()
            match = CRS_NAME_RE.search(wkt or '')
            if match:
                crs_name = match.group(1)
        except Exception:
            crs_name = None
        if not crs_name:
            try:
                authority = crs.to_authority()
                if authority and len(authority) >= 2:
                    crs_name = f'EPSG:{authority[1]}'
            except Exception:
                crs_name = f'EPSG:{code}'
        if not crs_name:
            crs_name = f'EPSG:{code}'
        return {
            'epsg': code,
            'unit': canonical,
            'unit_name': unit_display_name(canonical),
            'meters_per_unit': float(meters_per),
            'name': crs_name,
            'description': crs_name,
            'source': 'backend',
        }
    except Exception:
        return None


def extract_surface_units_from_xml(text: str) -> dict:
    try:
        root = ET.fromstring(text)
    except Exception:
        return {}

    xy_unit: Optional[str] = None
    z_unit: Optional[str] = None

    for el in root.iter():
        tag = local_name(el.tag).lower()
        if tag not in {'units', 'metric', 'imperial'}:
            continue
        attrs = {local_name(k).lower(): (v or '').strip() for k, v in el.attrib.items()}
        if not xy_unit:
            for key in ('linearunit', 'widthunit', 'northunit', 'eastunit'):
                if attrs.get(key):
                    xy_unit = normalize_unit_name(attrs[key]) or xy_unit
        if not z_unit:
            for key in ('heightunit', 'elevationunit', 'verticalunit'):
                if attrs.get(key):
                    z_unit = normalize_unit_name(attrs[key]) or z_unit

    if not z_unit:
        z_unit = xy_unit

    return {
        'xy_unit': xy_unit,
        'z_unit': z_unit,
    }


def scale_points_to_meters(
    points: List[tuple[float, float, float]],
    xy_unit: Optional[str],
    z_unit: Optional[str] = None,
) -> List[tuple[float, float, float]]:
    x_factor = meters_per_unit(xy_unit)
    z_factor = meters_per_unit(z_unit or xy_unit)
    if x_factor == 1.0 and z_factor == 1.0:
        return points
    return [(x * x_factor, y * x_factor, z * z_factor) for x, y, z in points]


def scale_coords_to_meters(
    coords: List[Any],
    source_unit: Optional[str],
) -> List[Any]:
    factor = meters_per_unit(source_unit)
    if factor == 1.0:
        return coords
    return [SamplePoint(x=pt.x * factor, y=pt.y * factor) for pt in coords]


@app.get('/')
def service_root():
    return {
        'service': 'LiDAR QA/QC Raster Backend',
        'status': 'ok',
        'health': '/api/health',
        'supports_point_surfaces': True,
    }


class SamplePoint(BaseModel):
    x: float
    y: float

class SampleRequest(BaseModel):
    surface_path: str
    source_type: Optional[str] = 'upload'
    surface_format: Optional[str] = None
    interp_method: Optional[str] = 'bilinear'
    coords: List[SamplePoint]
    src_crs: Optional[str] = None
    project_epsg: Optional[int] = None
    nodata_handling: Optional[str] = 'exclude'


@app.get('/health')
@app.get('/api/health')
def health_check():
    database = {
        'available': True,
        'dialect': db_engine.url.get_backend_name(),
        'driver': db_engine.url.get_driver_name(),
    }
    try:
        with SessionLocal() as session:
            database['counts'] = table_counts(session)
    except Exception as exc:
        database['available'] = False
        database['error'] = str(exc)
    return {
        'status': 'ok',
        'backend': 'rasterio',
        'version': rasterio.__version__,
        'supports_point_surfaces': True,
        'point_surface_extensions': ['.xml', '.landxml', '.ttm'],
        'database': database,
    }


@app.post('/auth/login', response_model=LoginResponse)
@app.post('/api/auth/login', response_model=LoginResponse)
def login(payload: LoginPayload):
    email = payload.email.strip().lower()
    with SessionLocal() as session:
        user = session.scalars(select(UserModel).where(UserModel.email == email)).first()
        if user is None or not verify_password(payload.password, user.password):
            raise HTTPException(status_code=401, detail='Invalid email or password.')
        if user.is_active is False:
            raise HTTPException(status_code=403, detail='Account is deactivated. Contact admin.')
        if not user.password.startswith(PASSWORD_PREFIX):
            user.password = hash_password(payload.password)
            session.commit()
            session.refresh(user)
        return LoginResponse(token=issue_token(user), user=auth_session_from_user(user))


@app.get('/auth/me', response_model=AuthenticatedUser)
@app.get('/api/auth/me', response_model=AuthenticatedUser)
def auth_me(user: UserModel = Depends(current_user)):
    return auth_session_from_user(user)


@app.get('/state')
@app.get('/api/state')
def get_state(_: UserModel = Depends(current_user)):
    with SessionLocal() as session:
        return build_state_snapshot(session)


@app.put('/state')
@app.put('/api/state')
def put_state(payload: StateSnapshotPayload, _: UserModel = Depends(require_any_permission('users.manage', 'projects.manage', 'surfaces.manage', 'runs.manage', 'runs.create'))):
    snapshot = payload.model_dump()
    with SessionLocal() as session:
        return replace_state(session, snapshot)


@app.get('/crs-units')
@app.get('/api/crs-units')
def crs_units(epsg: int):
    info = project_unit_info_from_epsg(epsg)
    if info is None:
        raise HTTPException(status_code=400, detail=f'Unable to resolve units for EPSG:{epsg}')
    return info


@app.post('/upload-surface')
@app.post('/api/upload-surface')
def upload_surface(file: UploadFile = File(...), _: UserModel = Depends(require_any_permission('surfaces.manage'))):
    if not file.filename:
        raise HTTPException(status_code=400, detail='Upload must include a file.')
    original_name = os.path.basename(file.filename)
    ext = Path(original_name).suffix[:12]
    stored_name = f'{uuid4().hex}{ext}'
    out_path = os.path.join(UPLOAD_DIR, stored_name)
    try:
        with open(out_path, 'wb') as dst:
            shutil.copyfileobj(file.file, dst)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f'Could not save upload: {exc}')
    return {
        # Return stable storage token instead of an absolute server path.
        'surface_path': stored_name,
        'filename': original_name,
        'stored_name': stored_name,
    }


def safe_transform(
    coords_x: List[float],
    coords_y: List[float],
    src_crs: Optional[str],
    dst_crs: Optional[str],
) -> Tuple[List[float], List[float]]:
    if not src_crs or not dst_crs or src_crs == dst_crs:
        return coords_x, coords_y
    transformed = cast(
        Tuple[List[float], List[float]],
        transform(src_crs, dst_crs, coords_x, coords_y),
    )
    return transformed[0], transformed[1]

def resolve_upload_surface_path(surface_path: str) -> str:
    raw = (surface_path or '').strip()
    if not raw:
        return raw
    if os.path.exists(raw):
        return raw

    # Legacy browser records sometimes store only a filename for uploaded files.
    # Prefer resolving those against this backend's uploads directory.
    base = os.path.basename(raw)
    if base:
        upload_candidate = os.path.join(UPLOAD_DIR, base)
        if os.path.exists(upload_candidate):
            return upload_candidate

    # Allow relative paths rooted at backend.py location as a secondary fallback.
    if not os.path.isabs(raw):
        rel_candidate = os.path.join(BASE_DIR, raw)
        if os.path.exists(rel_candidate):
            return rel_candidate

    return raw

def local_name(tag: str) -> str:
    if not tag:
        return ''
    return tag.split('}', 1)[-1]

def parse_numbers(text: str) -> List[float]:
    if not text:
        return []
    vals: List[float] = []
    for token in NUM_RE.findall(text):
        try:
            vals.append(float(token))
        except Exception:
            continue
    return vals

def orient_surface_triple(vals: List[float], coord_order: str) -> Optional[tuple[float, float, float]]:
    if len(vals) < 3:
        return None
    coords = vals[-3:] if len(vals) > 3 else vals[:3]
    if coord_order == 'easting_northing':
        e, n, z = coords[0], coords[1], coords[2]
    else:
        n, e, z = coords[0], coords[1], coords[2]
    return (e, n, z)

def parse_xml_point_tags_loose(text: str, coord_order: str = 'northing_easting') -> List[tuple[float, float, float]]:
    points: List[tuple[float, float, float]] = []

    # Tolerant fallback for near-XML files where non-point text contains
    # unescaped comparison operators (e.g., "X < 0"), which breaks strict parsing.
    point_tags = re.findall(r'<\s*(?:Point|point)\b([^>]*)/?>', text)
    for raw_attrs in point_tags:
        attrs: dict[str, str] = {}
        for key, val in re.findall(r'([A-Za-z_][\w\-\.:]*)\s*=\s*"([^"]*)"', raw_attrs):
            attrs[key.lower()] = val
        for key, val in re.findall(r"([A-Za-z_][\w\-\.:]*)\s*=\s*'([^']*)'", raw_attrs):
            attrs[key.lower()] = val

        def pick(keys: List[str]) -> Optional[float]:
            for key in keys:
                if key not in attrs:
                    continue
                vals = parse_numbers(attrs[key])
                if vals:
                    return vals[0]
            return None

        e = pick(['easting', 'east', 'e', 'x', 'longitude', 'lon', 'long'])
        n = pick(['northing', 'north', 'n', 'y', 'latitude', 'lat'])
        z = pick(['elevation', 'elev', 'z', 'height', 'alt', 'altitude', 'ht'])
        if e is None or n is None or z is None:
            continue
        points.append((e, n, z))

    return points

def parse_point_surface_xml(text: str, coord_order: str = 'northing_easting') -> List[tuple[float, float, float]]:
    try:
        root = ET.fromstring(text)
    except ET.ParseError as exc:
        loose_points = parse_xml_point_tags_loose(text, coord_order=coord_order)
        if loose_points:
            return loose_points
        raise ValueError(f'XML parse error: {exc}')

    points: List[tuple[float, float, float]] = []

    def pick_scalar(keys: List[str], attrs: dict, child_vals: dict) -> Optional[float]:
        for key in keys:
            if key in attrs:
                vals = parse_numbers(str(attrs[key]))
                if vals:
                    return vals[0]
        for key in keys:
            if key in child_vals:
                vals = parse_numbers(str(child_vals[key]))
                if vals:
                    return vals[0]
        return None

    for el in root.iter():
        tag = local_name(el.tag).lower()
        attrs = {local_name(k).lower(): v for k, v in el.attrib.items()}
        child_vals = {}
        for child in list(el):
            ctag = local_name(child.tag).lower()
            ctext = (child.text or '').strip()
            if ctext and ctag not in child_vals:
                child_vals[ctag] = ctext

        n = pick_scalar(['northing', 'north', 'n', 'y', 'latitude', 'lat'], attrs, child_vals)
        e = pick_scalar(['easting', 'east', 'e', 'x', 'longitude', 'lon', 'long'], attrs, child_vals)
        z = pick_scalar(['elevation', 'elev', 'z', 'height', 'alt', 'altitude', 'ht'], attrs, child_vals)

        if n is None or e is None or z is None:
            if tag in {'cgpoint', 'point', 'vertex', 'coordinate', 'coord', 'p'}:
                vals = parse_numbers((el.text or '').strip())
                if len(vals) >= 3:
                    ordered = orient_surface_triple(vals, coord_order)
                    if ordered is not None:
                        e, n, z = ordered

        if n is None or e is None or z is None:
            continue
        points.append((e, n, z))

    if not points:
        raise ValueError('No N/E/Z points were parsed from XML surface.')
    return points

def parse_point_surface_ttm(text: str, coord_order: str = 'northing_easting') -> List[tuple[float, float, float]]:
    points: List[tuple[float, float, float]] = []
    for raw in text.replace('\r\n', '\n').replace('\r', '\n').split('\n'):
        line = raw.strip()
        if not line or line.startswith(('#', '//', ';', '!')):
            continue
        vals = parse_numbers(line)
        if len(vals) < 3:
            continue
        # If an ID precedes coordinates, prefer the last 3 numeric values.
        if len(vals) > 3:
            vals = vals[-3:]
        ordered = orient_surface_triple(vals, coord_order)
        if ordered is None:
            continue
        e, n, z = ordered
        points.append((e, n, z))
    if not points:
        raise ValueError('No coordinate triples were parsed from TTM surface.')
    return points

def sample_point_surface(points: List[tuple[float, float, float]], coords: List[SamplePoint]) -> List[dict]:
    xs = [p[0] for p in points]
    ys = [p[1] for p in points]
    zs = [p[2] for p in points]
    min_x, max_x = min(xs), max(xs)
    min_y, max_y = min(ys), max(ys)
    margin = 5.0

    samples = []
    for pt in coords:
        x, y = pt.x, pt.y
        if x < (min_x - margin) or x > (max_x + margin) or y < (min_y - margin) or y > (max_y + margin):
            samples.append({'surfaceElev': None, 'status': 'void'})
            continue
        best_idx = -1
        best_d2 = float('inf')
        for i, (px, py, _pz) in enumerate(points):
            dx = px - x
            dy = py - y
            d2 = dx * dx + dy * dy
            if d2 < best_d2:
                best_d2 = d2
                best_idx = i
        elev = zs[best_idx] if best_idx >= 0 else None
        samples.append({'surfaceElev': elev, 'status': 'ok' if elev is not None else 'void'})
    return samples

def sampled_count(samples: List[dict]) -> int:
    return sum(1 for sample in samples if sample.get('surfaceElev') is not None)

def bounds_from_xy(xs: List[float], ys: List[float]) -> Optional[dict]:
    if not xs or not ys:
        return None
    return {
        'min_x': float(min(xs)),
        'max_x': float(max(xs)),
        'min_y': float(min(ys)),
        'max_y': float(max(ys)),
        'count': len(xs),
    }

def surface_bounds_from_points(points: List[tuple[float, float, float]]) -> Optional[dict]:
    if not points:
        return None
    xs = [p[0] for p in points]
    ys = [p[1] for p in points]
    zs = [p[2] for p in points]
    return {
        'min_x': float(min(xs)),
        'max_x': float(max(xs)),
        'min_y': float(min(ys)),
        'max_y': float(max(ys)),
        'min_z': float(min(zs)),
        'max_z': float(max(zs)),
        'count': len(points),
    }

def sample_value(dataset, x: float, y: float, method: str = 'bilinear') -> Optional[float]:
    if dataset.count < 1:
        return None

    method_key = (method or 'bilinear').strip().lower()
    resampling = {
        'nearest': Resampling.nearest,
        'bilinear': Resampling.bilinear,
        'bicubic': Resampling.cubic,
    }.get(method_key, Resampling.bilinear)

    # Use a tiny window around the point so bilinear/cubic resampling can
    # interpolate from surrounding pixels while still working for nearest.
    kernel_size = 1 if resampling == Resampling.nearest else 2 if resampling == Resampling.bilinear else 4
    half = kernel_size / 2.0
    col_f, row_f = (~dataset.transform) * (x, y)
    window = cast(Any, Window)(col_f - half, row_f - half, kernel_size, kernel_size)

    try:
        data = dataset.read(
            1,
            window=window,
            out_shape=(1, 1),
            resampling=resampling,
            boundless=True,
            masked=True,
            fill_value=np.nan,
        )
    except Exception:
        return None

    value = data[0, 0]
    if np.ma.is_masked(value):
        return None
    try:
        numeric = float(value)
    except Exception:
        return None
    if not np.isfinite(numeric):
        return None
    if dataset.nodata is not None and np.isclose(numeric, float(dataset.nodata)):
        return None
    return numeric

def sample_from_point_surface_file(
    source_path: str,
    coords: List[SamplePoint],
    format_hint: Optional[str] = None,
    project_epsg: Optional[int] = None,
) -> Optional[Tuple[List[dict], Optional[dict], dict]]:
    ext = Path(source_path).suffix.lower()
    hint = str(format_hint or '').strip().lower()
    hint_xml = ('xml' in hint) or ('landxml' in hint)
    hint_ttm = 'ttm' in hint
    should_try_text = ext in {'.xml', '.landxml', '.ttm'} or hint_xml or hint_ttm
    if not should_try_text:
        return None
    try:
        with open(source_path, 'r', encoding='utf-8', errors='ignore') as f:
            text = f.read()
    except Exception as exc:
        raise ValueError(f'Could not read surface file: {exc}')

    project_info = project_unit_info_from_epsg(project_epsg)
    project_unit = project_info['unit'] if project_info else None
    coords_m = scale_coords_to_meters(coords, project_unit)
    query_bounds = bounds_from_xy([pt.x for pt in coords_m], [pt.y for pt in coords_m])
    unit_note_parts: List[str] = []
    if project_unit and project_unit != 'metre':
        unit_note_parts.append(f'project coordinates: {unit_display_name(project_unit)} -> metre')

    try_xml = ext in {'.xml', '.landxml'} or hint_xml
    try_ttm = ext == '.ttm' or hint_ttm
    if ext not in {'.xml', '.landxml', '.ttm'} and hint_xml and not hint_ttm:
        try_ttm = False
    if ext not in {'.xml', '.landxml', '.ttm'} and hint_ttm and not hint_xml:
        try_xml = False

    xml_error: Optional[Exception] = None
    if try_xml:
        try:
            surface_units = extract_surface_units_from_xml(text)
            surface_xy_unit = surface_units.get('xy_unit') or project_unit
            surface_z_unit = surface_units.get('z_unit') or surface_xy_unit
            points_ne = parse_point_surface_xml(text, coord_order='northing_easting')
            points_ne_m = scale_points_to_meters(points_ne, surface_xy_unit, surface_z_unit)
            samples_ne = sample_point_surface(points_ne_m, coords_m)
            bounds_ne = surface_bounds_from_points(points_ne_m)
            points_en = parse_point_surface_xml(text, coord_order='easting_northing')
            points_en_m = scale_points_to_meters(points_en, surface_xy_unit, surface_z_unit)
            samples_en = sample_point_surface(points_en_m, coords_m)
            bounds_en = surface_bounds_from_points(points_en_m)
            if sampled_count(samples_en) > sampled_count(samples_ne):
                if surface_xy_unit and surface_xy_unit != 'metre':
                    unit_note_parts.append(f'surface coordinates: {unit_display_name(surface_xy_unit)} -> metre')
                return samples_en, bounds_en, {
                    'unit_note': '; '.join(unit_note_parts) if unit_note_parts else None,
                    'project_unit': project_unit,
                    'surface_xy_unit': surface_xy_unit,
                    'surface_z_unit': surface_z_unit,
                    'query_bounds': query_bounds,
                }
            if surface_xy_unit and surface_xy_unit != 'metre':
                unit_note_parts.append(f'surface coordinates: {unit_display_name(surface_xy_unit)} -> metre')
            return samples_ne, bounds_ne, {
                'unit_note': '; '.join(unit_note_parts) if unit_note_parts else None,
                'project_unit': project_unit,
                'surface_xy_unit': surface_xy_unit,
                'surface_z_unit': surface_z_unit,
                'query_bounds': query_bounds,
            }
        except Exception as exc:
            xml_error = exc
            if not try_ttm:
                raise ValueError(str(exc))

    if try_ttm:
        try:
            surface_xy_unit = project_unit
            surface_z_unit = project_unit
            points_ne = parse_point_surface_ttm(text, coord_order='northing_easting')
            points_ne_m = scale_points_to_meters(points_ne, surface_xy_unit, surface_z_unit)
            samples_ne = sample_point_surface(points_ne_m, coords_m)
            bounds_ne = surface_bounds_from_points(points_ne_m)
            points_en = parse_point_surface_ttm(text, coord_order='easting_northing')
            if points_en:
                points_en_m = scale_points_to_meters(points_en, surface_xy_unit, surface_z_unit)
                samples_en = sample_point_surface(points_en_m, coords_m)
                bounds_en = surface_bounds_from_points(points_en_m)
                if sampled_count(samples_en) > sampled_count(samples_ne):
                    if surface_xy_unit and surface_xy_unit != 'metre':
                        unit_note_parts.append(f'surface coordinates: {unit_display_name(surface_xy_unit)} -> metre')
                    return samples_en, bounds_en, {
                        'unit_note': '; '.join(unit_note_parts) if unit_note_parts else None,
                        'project_unit': project_unit,
                        'surface_xy_unit': surface_xy_unit,
                        'surface_z_unit': surface_z_unit,
                        'query_bounds': query_bounds,
                    }
            if surface_xy_unit and surface_xy_unit != 'metre':
                unit_note_parts.append(f'surface coordinates: {unit_display_name(surface_xy_unit)} -> metre')
            return samples_ne, bounds_ne, {
                'unit_note': '; '.join(unit_note_parts) if unit_note_parts else None,
                'project_unit': project_unit,
                'surface_xy_unit': surface_xy_unit,
                'surface_z_unit': surface_z_unit,
                'query_bounds': query_bounds,
            }
        except Exception as exc:
            if xml_error is not None:
                raise ValueError(f'XML parse failed ({xml_error}); TTM parse failed ({exc})')
            raise ValueError(str(exc))

    if xml_error is not None:
        raise ValueError(str(xml_error))
    return None

@app.post('/sample')
@app.post('/api/sample')
def sample_surface(request: SampleRequest, _: UserModel = Depends(require_any_permission('runs.create', 'runs.manage'))):
    if not request.coords:
        raise HTTPException(status_code=400, detail='No coordinate points provided.')
    allowed_interp = {'nearest', 'bilinear', 'bicubic'}
    if (request.interp_method or 'bilinear') not in allowed_interp:
        raise HTTPException(status_code=400, detail=f'Unsupported interpolation method: {request.interp_method}')
    allowed_nodata = {'exclude', 'fail', 'warn'}
    if (request.nodata_handling or 'exclude') not in allowed_nodata:
        raise HTTPException(status_code=400, detail=f'Unsupported nodata handling mode: {request.nodata_handling}')

    source_path = request.surface_path
    if request.source_type == 'upload':
        source_path = resolve_upload_surface_path(source_path)
        if not os.path.exists(source_path):
            raise HTTPException(status_code=400, detail='Uploaded surface file not found on server.')

    if request.source_type in ('s3', 'gcs') and not source_path.startswith(('s3://', 'gs://')):
        raise HTTPException(status_code=400, detail='Surface path appears malformed for cloud storage.')

    # XML/LandXML/TTM point surfaces are sampled directly without rasterio.
    try:
        direct_result = sample_from_point_surface_file(source_path, request.coords, request.surface_format, request.project_epsg)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if direct_result is not None:
        direct_samples, surface_bounds, unit_info = direct_result
        void_count = sum(1 for sample in direct_samples if sample.get('surfaceElev') is None)
        if request.nodata_handling == 'fail' and void_count > 0:
            raise HTTPException(
                status_code=400,
                detail=f'No-data handling set to fail: {void_count} checkpoint(s) returned VOID.',
            )
        return {
            'surface_path': source_path,
            'method': request.interp_method,
            'count': len(direct_samples),
            'void_count': void_count,
            'samples': direct_samples,
            'backend': 'point-surface',
            'surface_bounds': surface_bounds,
            'query_bounds': unit_info.get('query_bounds') or bounds_from_xy([pt.x for pt in request.coords], [pt.y for pt in request.coords]),
            'unit_note': unit_info.get('unit_note'),
            'project_unit': unit_info.get('project_unit'),
            'surface_xy_unit': unit_info.get('surface_xy_unit'),
            'surface_z_unit': unit_info.get('surface_z_unit'),
        }

    try:
        with rasterio.Env():
            with rasterio.open(source_path) as dataset:
                dest_crs = dataset.crs.to_string() if dataset.crs else None
                xs = [pt.x for pt in request.coords]
                ys = [pt.y for pt in request.coords]
                if request.src_crs and dest_crs:
                    xs, ys = safe_transform(xs, ys, request.src_crs, dest_crs)
                query_bounds = bounds_from_xy(xs, ys)
                surface_bounds = {
                    'min_x': float(min(dataset.bounds.left, dataset.bounds.right)),
                    'max_x': float(max(dataset.bounds.left, dataset.bounds.right)),
                    'min_y': float(min(dataset.bounds.bottom, dataset.bounds.top)),
                    'max_y': float(max(dataset.bounds.bottom, dataset.bounds.top)),
                    'count': None,
                }

                samples = []
                for x, y in zip(xs, ys):
                    elev = sample_value(dataset, x, y, request.interp_method or 'bilinear')
                    samples.append({
                        'surfaceElev': elev,
                        'status': 'void' if elev is None else 'ok',
                    })
    except rasterio.errors.RasterioError as exc: # type: ignore
        raise HTTPException(status_code=500, detail=f'Rasterio error: {exc}')
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f'Unable to sample surface: {exc}')

    void_count = sum(1 for sample in samples if sample.get('surfaceElev') is None)
    if request.nodata_handling == 'fail' and void_count > 0:
        raise HTTPException(
            status_code=400,
            detail=f'No-data handling set to fail: {void_count} checkpoint(s) returned VOID.',
        )

    response = {
        'surface_path': source_path,
        'method': request.interp_method,
        'count': len(samples),
        'void_count': void_count,
        'samples': samples,
        'surface_bounds': surface_bounds,
        'query_bounds': query_bounds,
    }
    if request.nodata_handling == 'warn' and void_count > 0:
        response['warning'] = f'{void_count} checkpoint(s) returned VOID.'
    return response


if __name__ == '__main__':
    import uvicorn

    host = os.environ.get('HOST', '127.0.0.1')
    port = int(os.environ.get('PORT', '8000'))
    uvicorn.run(app, host=host, port=port)
