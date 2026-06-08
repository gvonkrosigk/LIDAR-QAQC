from __future__ import annotations

import os
import hashlib
import secrets
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Tuple, Type
from uuid import uuid4

from sqlalchemy import Boolean, Column, Float, JSON, String, Text, create_engine, delete, func, inspect, select, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, declarative_base, sessionmaker

BASE_DIR = Path(__file__).resolve().parent
PASSWORD_PREFIX = 'pbkdf2_sha256$'


def _resolve_local_db_path() -> Path:
    root = os.environ.get('LIDAR_STORAGE_DIR')
    if not root:
        root = str(BASE_DIR / '.storage')
    Path(root).mkdir(parents=True, exist_ok=True)
    return Path(root) / 'lidar-qaqc.db'


def _resolve_database_url() -> str:
    raw = os.environ.get('DATABASE_URL', '').strip()
    if not raw:
        return f"sqlite:///{_resolve_local_db_path()}"
    if raw.startswith('postgres://'):
        return 'postgresql+psycopg://' + raw[len('postgres://'):]
    if raw.startswith('postgresql://'):
        return 'postgresql+psycopg://' + raw[len('postgresql://'):]
    return raw


DATABASE_URL = _resolve_database_url()
ENGINE_KWARGS: Dict[str, Any] = {'pool_pre_ping': True}
if DATABASE_URL.startswith('sqlite'):
    ENGINE_KWARGS['connect_args'] = {'check_same_thread': False}

engine: Engine = create_engine(DATABASE_URL, future=True, **ENGINE_KWARGS)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False, future=True)
Base = declarative_base()


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _uid() -> str:
    return str(uuid4())


def _hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    rounds = 260000
    digest = hashlib.pbkdf2_hmac('sha256', password.encode('utf-8'), salt.encode('ascii'), rounds)
    return f'{PASSWORD_PREFIX}{rounds}${salt}${digest.hex()}'


class UserModel(Base):
    __tablename__ = 'users'

    id = Column(String, primary_key=True)
    email = Column(String, nullable=False, index=True)
    password = Column(String, nullable=False)
    full_name = Column(String, nullable=False)
    role = Column(String, nullable=False)
    permissions = Column(JSON)
    initials = Column(String, nullable=False)
    org_unit = Column(String)
    pls_number = Column(String)
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(Text, nullable=False)
    updated_at = Column(Text)


class TeamModel(Base):
    __tablename__ = 'teams'

    id = Column(String, primary_key=True)
    name = Column(String, nullable=False, index=True)
    description = Column(Text)
    created_by = Column(String)
    created_at = Column(Text, nullable=False)
    updated_at = Column(Text)


class ProjectModel(Base):
    __tablename__ = 'projects'

    id = Column(String, primary_key=True)
    name = Column(String, nullable=False, index=True)
    description = Column(Text)
    team_id = Column(String, index=True)
    created_by = Column(String)
    status = Column(String, nullable=False)
    crs_epsg = Column(String, nullable=False)
    crs_description = Column(Text)
    crs_unit = Column(String)
    crs_meters_per_unit = Column(Float)
    created_at = Column(Text, nullable=False)
    updated_at = Column(Text)


class SurfaceModel(Base):
    __tablename__ = 'surfaces'

    id = Column(String, primary_key=True)
    name = Column(String, nullable=False, index=True)
    project_id = Column(String, index=True)
    source_path = Column(Text, nullable=False)
    source_type = Column(String)
    format = Column(String)
    surface_parsed_rows = Column(JSON)
    surface_parsed_meta = Column(JSON)
    surface_parsed_format = Column(String)
    created_at = Column(Text, nullable=False)
    updated_at = Column(Text)


class CheckpointSetModel(Base):
    __tablename__ = 'cp_sets'

    id = Column(String, primary_key=True)
    name = Column(String, nullable=False, index=True)
    project_id = Column(String, index=True)
    point_count = Column(Float, nullable=False, default=0)
    has_vp_field = Column(Boolean, default=False)
    has_hp_field = Column(Boolean, default=False)
    source_name = Column(Text)
    created_by = Column(String)
    created_at = Column(Text, nullable=False)
    updated_at = Column(Text)


class CheckpointRowModel(Base):
    __tablename__ = 'checkpoints'

    id = Column(String, primary_key=True)
    set_id = Column(String, index=True)
    created_at = Column(Text, nullable=False)
    updated_at = Column(Text)
    point = Column(String, nullable=False)
    point_raw = Column(String)
    northing = Column(Float, nullable=False)
    easting = Column(Float, nullable=False)
    elevation = Column(Float, nullable=False)
    code = Column(String)
    verticalPrecision = Column(Float)
    horizontalPrecision = Column(Float)
    attrs = Column(JSON)
    surfaceElev = Column(Float)
    samplingStatus = Column(String)


class RunModel(Base):
    __tablename__ = 'qa_runs'

    id = Column(String, primary_key=True)
    name = Column(String, nullable=False, index=True)
    project_id = Column(String, index=True)
    project_name = Column(String)
    surface_id = Column(String, index=True)
    surface_name = Column(String)
    checkpoint_set_id = Column(String, index=True)
    checkpoint_set_name = Column(String)
    crs = Column(String)
    interp_method = Column(String)
    nodata_handling = Column(String)
    status = Column(String, nullable=False)
    ql_tier = Column(String)
    bias_m = Column(Float)
    rmsez_m = Column(Float)
    rmsez_cm = Column(Float)
    stddev_m = Column(Float)
    p95lin_m = Column(Float)
    p95emp_m = Column(Float)
    outlier_count = Column(Float)
    warn_count = Column(Float)
    void_count = Column(Float)
    created_by = Column(String)
    created_at = Column(Text, nullable=False)
    completed_at = Column(Text)
    error_message = Column(Text)
    notes = Column(Text)
    sampling_mode = Column(String)


class ResidualRowModel(Base):
    __tablename__ = 'run_residuals'

    id = Column(String, primary_key=True)
    run_id = Column(String, index=True)
    created_at = Column(Text, nullable=False)
    updated_at = Column(Text)
    point = Column(String, nullable=False)
    point_raw = Column(String)
    northing = Column(Float, nullable=False)
    easting = Column(Float, nullable=False)
    z_checkpoint = Column(Float, nullable=False)
    surface_elev = Column(Float)
    residual_m = Column(Float)
    vertical_precision = Column(Float)
    code = Column(String)
    outlier_flag = Column(String)


class ReportRecordModel(Base):
    __tablename__ = 'reports'

    id = Column(String, primary_key=True)
    run_id = Column(String, index=True)
    report_type = Column(String)
    storage_path = Column(Text)
    generated_by = Column(String)
    signed_by = Column(String)
    signed_at = Column(Text)
    pls_number = Column(String)
    is_certified = Column(Boolean, default=False)
    created_at = Column(Text, nullable=False)
    updated_at = Column(Text)


class AuditEntryModel(Base):
    __tablename__ = 'audit_log'

    id = Column(String, primary_key=True)
    user_id = Column(String, index=True)
    user_email = Column(String, index=True)
    ip_address = Column(String)
    action = Column(String, nullable=False, index=True)
    resource_type = Column(String)
    resource_id = Column(String)
    payload = Column(JSON)
    success = Column(Boolean, default=True)
    project_id = Column(String, index=True)
    created_at = Column(Text, nullable=False)


TABLES: List[Tuple[str, Type[Any]]] = [
    ('users', UserModel),
    ('teams', TeamModel),
    ('projects', ProjectModel),
    ('surfaces', SurfaceModel),
    ('cp_sets', CheckpointSetModel),
    ('checkpoints', CheckpointRowModel),
    ('qa_runs', RunModel),
    ('run_residuals', ResidualRowModel),
    ('reports', ReportRecordModel),
    ('audit_log', AuditEntryModel),
]

PURGE_ORDER: List[Type[Any]] = [
    AuditEntryModel,
    ReportRecordModel,
    ResidualRowModel,
    RunModel,
    CheckpointRowModel,
    CheckpointSetModel,
    SurfaceModel,
    ProjectModel,
    TeamModel,
    UserModel,
]

INSERT_ORDER: List[Tuple[str, Type[Any]]] = TABLES


def init_db() -> None:
    Base.metadata.create_all(bind=engine)
    ensure_user_permissions_column()
    with SessionLocal() as session:
        if not is_state_empty(session):
            return
    if _should_bootstrap_admin():
        with SessionLocal() as session:
            create_bootstrap_admin(session)
        return
    if not _should_seed_demo_data():
        return
    with SessionLocal() as session:
        replace_state(session, build_demo_state_snapshot())


def _should_seed_demo_data() -> bool:
    raw = os.environ.get('SEED_DEMO_DATA', '').strip().lower()
    return raw in {'1', 'true', 'yes', 'on'}


def ensure_user_permissions_column() -> None:
    columns = {column['name'] for column in inspect(engine).get_columns('users')}
    if 'permissions' in columns:
        return
    with engine.begin() as connection:
        connection.execute(text('ALTER TABLE users ADD COLUMN permissions JSON'))


def _should_bootstrap_admin() -> bool:
    return bool(os.environ.get('ADMIN_BOOTSTRAP_EMAIL', '').strip() or os.environ.get('ADMIN_BOOTSTRAP_PASSWORD', '').strip())


def _initials_from_name(name: str) -> str:
    parts = [part for part in name.replace('-', ' ').split() if part]
    initials = ''.join(part[0].upper() for part in parts[:2])
    return initials or 'AD'


def create_bootstrap_admin(session: Session) -> UserModel:
    email = os.environ.get('ADMIN_BOOTSTRAP_EMAIL', '').strip().lower()
    password = os.environ.get('ADMIN_BOOTSTRAP_PASSWORD', '').strip()
    full_name = os.environ.get('ADMIN_BOOTSTRAP_FULL_NAME', '').strip() or 'System Administrator'
    if not email or not password:
        raise RuntimeError('Set both ADMIN_BOOTSTRAP_EMAIL and ADMIN_BOOTSTRAP_PASSWORD to bootstrap the first admin.')
    admin = UserModel(
        id=_uid(),
        email=email,
        password=_hash_password(password),
        full_name=full_name,
        role='admin',
        permissions=None,
        initials=_initials_from_name(full_name),
        org_unit=os.environ.get('ADMIN_BOOTSTRAP_ORG_UNIT', '').strip() or None,
        pls_number=os.environ.get('ADMIN_BOOTSTRAP_PLS_NUMBER', '').strip() or None,
        is_active=True,
        created_at=_now(),
        updated_at=None,
    )
    session.add(admin)
    session.commit()
    return admin


def _demo_user_password_hash() -> str:
    raw = os.environ.get('DEMO_USER_PASSWORD', '').strip()
    if not raw:
        raise RuntimeError('SEED_DEMO_DATA requires DEMO_USER_PASSWORD to be set explicitly.')
    return _hash_password(raw)


def session_scope() -> Session:
    return SessionLocal()


def serialize_row(row: Base) -> Dict[str, Any]:
    return {column.name: getattr(row, column.name) for column in row.__table__.columns}


def build_state_snapshot(session: Session) -> Dict[str, List[Dict[str, Any]]]:
    snapshot: Dict[str, List[Dict[str, Any]]] = {}
    for key, model in TABLES:
        rows = session.scalars(select(model).order_by(model.created_at)).all()
        snapshot[key] = [serialize_row(row) for row in rows]
    return snapshot


def build_demo_state_snapshot() -> Dict[str, List[Dict[str, Any]]]:
    stamp = _now()
    demo_password = _demo_user_password_hash()
    admin_id = _uid()
    manager_id = _uid()
    analyst_id = _uid()
    viewer_id = _uid()
    team_a_id = _uid()
    team_b_id = _uid()
    project_1_id = _uid()
    project_2_id = _uid()
    project_3_id = _uid()

    return {
        'users': [
            {
                'id': admin_id,
                'email': 'admin@agency.gov',
                'password': demo_password,
                'full_name': 'Alex Torres',
                'role': 'admin',
                'permissions': None,
                'initials': 'AT',
                'org_unit': 'Geospatial Division',
                'pls_number': 'TX-12345',
                'is_active': True,
                'created_at': stamp,
                'updated_at': None,
            },
            {
                'id': manager_id,
                'email': 'manager@agency.gov',
                'password': demo_password,
                'full_name': 'Sam Nakamura',
                'role': 'manager',
                'permissions': None,
                'initials': 'SN',
                'org_unit': 'Survey Group A',
                'pls_number': 'TX-67890',
                'is_active': True,
                'created_at': stamp,
                'updated_at': None,
            },
            {
                'id': analyst_id,
                'email': 'analyst@agency.gov',
                'password': demo_password,
                'full_name': 'Jordan Fitzgerald',
                'role': 'analyst',
                'permissions': None,
                'initials': 'JF',
                'org_unit': 'Survey Group B',
                'pls_number': None,
                'is_active': True,
                'created_at': stamp,
                'updated_at': None,
            },
            {
                'id': viewer_id,
                'email': 'viewer@agency.gov',
                'password': demo_password,
                'full_name': 'Riley Okonkwo',
                'role': 'viewer',
                'permissions': None,
                'initials': 'RO',
                'org_unit': 'Aviation Survey',
                'pls_number': None,
                'is_active': True,
                'created_at': stamp,
                'updated_at': None,
            },
        ],
        'teams': [
            {
                'id': team_a_id,
                'name': 'Survey Group A',
                'description': 'Primary highway corridor surveys',
                'created_by': admin_id,
                'created_at': stamp,
                'updated_at': None,
            },
            {
                'id': team_b_id,
                'name': 'Survey Group B',
                'description': 'Urban parks and floodplain projects',
                'created_by': admin_id,
                'created_at': stamp,
                'updated_at': None,
            },
        ],
        'projects': [
            {
                'id': project_1_id,
                'name': 'TXDOT-2024-Hwy290',
                'description': 'Highway 290 corridor lidar acquisition',
                'team_id': team_a_id,
                'created_by': manager_id,
                'status': 'active',
                'crs_epsg': '26914',
                'crs_description': 'NAD83 / UTM Zone 14N',
                'crs_unit': 'metre',
                'crs_meters_per_unit': 1.0,
                'created_at': stamp,
                'updated_at': None,
            },
            {
                'id': project_2_id,
                'name': 'Austin-Parks-2024',
                'description': 'City of Austin parks and trails DEM',
                'team_id': team_b_id,
                'created_by': analyst_id,
                'status': 'active',
                'crs_epsg': '26914',
                'crs_description': 'NAD83 / UTM Zone 14N',
                'crs_unit': 'metre',
                'crs_meters_per_unit': 1.0,
                'created_at': stamp,
                'updated_at': None,
            },
            {
                'id': project_3_id,
                'name': 'CAMPO-Region-2023',
                'description': 'Regional floodplain mapping archive',
                'team_id': team_a_id,
                'created_by': manager_id,
                'status': 'archived',
                'crs_epsg': '26914',
                'crs_description': 'NAD83 / UTM Zone 14N',
                'crs_unit': 'metre',
                'crs_meters_per_unit': 1.0,
                'created_at': stamp,
                'updated_at': None,
            },
        ],
        'surfaces': [],
        'cp_sets': [],
        'checkpoints': [],
        'qa_runs': [],
        'run_residuals': [],
        'reports': [],
        'audit_log': [
            {
                'id': _uid(),
                'user_id': manager_id,
                'user_email': 'manager@agency.gov',
                'ip_address': '10.0.0.12',
                'action': 'project.create',
                'resource_type': 'project',
                'resource_id': project_1_id,
                'payload': {'name': 'TXDOT-2024-Hwy290'},
                'success': True,
                'project_id': project_1_id,
                'created_at': stamp,
            },
            {
                'id': _uid(),
                'user_id': analyst_id,
                'user_email': 'analyst@agency.gov',
                'ip_address': '10.0.0.44',
                'action': 'project.create',
                'resource_type': 'project',
                'resource_id': project_2_id,
                'payload': {'name': 'Austin-Parks-2024'},
                'success': True,
                'project_id': project_2_id,
                'created_at': stamp,
            },
            {
                'id': _uid(),
                'user_id': admin_id,
                'user_email': 'admin@agency.gov',
                'ip_address': '10.0.0.5',
                'action': 'user.created',
                'resource_type': 'user',
                'resource_id': analyst_id,
                'payload': {'email': 'analyst@agency.gov', 'role': 'analyst'},
                'success': True,
                'project_id': None,
                'created_at': stamp,
            },
        ],
    }


def is_state_empty(session: Session) -> bool:
    return all(session.scalar(select(func.count()).select_from(model)) == 0 for _, model in TABLES)


def replace_state(session: Session, snapshot: Dict[str, List[Dict[str, Any]]]) -> Dict[str, List[Dict[str, Any]]]:
    with session.begin():
        for model in PURGE_ORDER:
            session.execute(delete(model))

        for key, model in INSERT_ORDER:
            rows = snapshot.get(key) or []
            for row in rows:
                payload = {column.name: row.get(column.name) for column in model.__table__.columns}
                session.add(model(**payload))

    return build_state_snapshot(session)


def table_counts(session: Session) -> Dict[str, int]:
    return {key: int(session.scalar(select(func.count()).select_from(model)) or 0) for key, model in TABLES}
