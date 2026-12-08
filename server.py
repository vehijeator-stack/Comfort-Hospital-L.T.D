from __future__ import annotations

import json
import hmac
import os
import re
import secrets
import sqlite3
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from functools import wraps
from pathlib import Path

from flask import Flask, jsonify, request, send_file, session
import psycopg
from psycopg.rows import dict_row
from werkzeug.security import check_password_hash, generate_password_hash

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
LEGACY_DATA_FILE = DATA_DIR / "hospital_data.json"
RECORDS_FILE = DATA_DIR / "hospital_records.sqlite3"
USERS_FILE = DATA_DIR / "staff_accounts.sqlite3"
DATABASE_URL = os.environ.get("DATABASE_URL", "").strip()
USE_POSTGRES = DATABASE_URL.startswith(("postgres://", "postgresql://"))
STAFF_ROLES = {"admin", "dentist", "receptionist", "billing"}

app = Flask(__name__, static_folder=None)
environment = os.environ.get("APP_ENV", "development").strip().lower()
if environment not in {"development", "test", "production"}:
    raise RuntimeError("APP_ENV must be development, test, or production.")
secret_key = os.environ.get("SECRET_KEY")
cookie_secure = os.environ.get("COOKIE_SECURE", "").lower() in {"1", "true", "yes"}
if environment == "production":
    if not secret_key or len(secret_key) < 32:
        raise RuntimeError("Production requires a persistent SECRET_KEY of at least 32 characters.")
    if not cookie_secure:
        raise RuntimeError("Production requires COOKIE_SECURE=true and HTTPS.")
    if not USE_POSTGRES:
        raise RuntimeError("Production requires a PostgreSQL DATABASE_URL; SQLite is for local development only.")

app.secret_key = secret_key or secrets.token_hex(32)
app.config.update(
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=cookie_secure,
    MAX_CONTENT_LENGTH=1024 * 1024,
)


@app.before_request
def require_https_in_production():
    if environment == "production" and not request.is_secure:
        return jsonify({"error": "HTTPS is required."}), 400
    return None


@app.after_request
def prevent_api_caching(response):
    if request.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
        if request.path != "/api/health":
            with connect_records() as connection:
                connection.execute(
                    """
                    INSERT INTO audit_events (actor_id, action, resource, response_status, created_at)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (
                        session.get("user_id"),
                        request.method,
                        request.path,
                        response.status_code,
                        datetime.now(UTC).isoformat(timespec="seconds"),
                    ),
                )
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    if environment == "production":
        response.headers["Strict-Transport-Security"] = "max-age=31536000"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; base-uri 'self'; object-src 'none'; "
            "frame-ancestors 'none'; form-action 'self'; script-src 'self'; "
            "style-src 'self' 'unsafe-inline'; font-src 'self'; "
            "img-src 'self' data:; connect-src 'self'"
        )
    return response


class DatabaseCursor:
    def __init__(self, cursor, lastrowid=None):
        self._cursor = cursor
        self.lastrowid = lastrowid

    def __getattr__(self, name):
        return getattr(self._cursor, name)


class DatabaseConnection:
    def __init__(self, connection, postgres=False):
        self._connection = connection
        self._postgres = postgres
        self._closed = False

    def execute(self, query, parameters=()):
        if not self._postgres:
            return self._connection.execute(query, parameters)

        statement = query.replace("INTEGER PRIMARY KEY AUTOINCREMENT", "BIGSERIAL PRIMARY KEY")
        statement = statement.replace(" UNIQUE COLLATE NOCASE", " UNIQUE")
        statement = statement.replace("?", "%s")
        insert = re.match(r"\s*INSERT\s+INTO\s+([a-zA-Z_][a-zA-Z0-9_]*)", statement, re.IGNORECASE)
        returns_id = bool(insert and insert.group(1).lower() != "schema_meta")
        if returns_id and not re.search(r"\bRETURNING\b", statement, re.IGNORECASE):
            statement = statement.rstrip().rstrip(";") + " RETURNING id"

        cursor = self._connection.execute(statement, parameters)
        lastrowid = None
        if returns_id:
            row = cursor.fetchone()
            lastrowid = row["id"] if row else None
        return DatabaseCursor(cursor, lastrowid)

    def __enter__(self):
        return self

    def __exit__(self, exception_type, exception, traceback):
        try:
            if exception_type is None:
                self._connection.commit()
            else:
                self._connection.rollback()
        finally:
            self.close()
        return False

    def close(self):
        if not self._closed:
            self._connection.close()
            self._closed = True


def connect_database(sqlite_path: Path) -> DatabaseConnection:
    if USE_POSTGRES:
        connection = psycopg.connect(
            DATABASE_URL,
            sslmode="require",
            connect_timeout=10,
            row_factory=dict_row,
        )
        return DatabaseConnection(connection, postgres=True)
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(sqlite_path, timeout=30)
    connection.row_factory = sqlite3.Row
    return DatabaseConnection(connection)


def connect_users() -> DatabaseConnection:
    return connect_database(USERS_FILE)


@contextmanager
def users_connection():
    connection = connect_users()
    try:
        with connection:
            yield connection
    finally:
        connection.close()


def initialize_users() -> None:
    with users_connection() as connection:
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS staff_accounts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                full_name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE COLLATE NOCASE,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL CHECK (role IN ('admin', 'dentist', 'receptionist', 'billing')),
                status TEXT NOT NULL CHECK (status IN ('pending', 'active')),
                created_at TEXT NOT NULL
            )
            """
        )
        if USE_POSTGRES:
            legacy_role = connection.execute(
                "SELECT 1 FROM staff_accounts WHERE role = 'staff' LIMIT 1"
            ).fetchone()
            if legacy_role:
                raise RuntimeError(
                    "PostgreSQL contains legacy 'staff' accounts. Review and migrate staff roles before startup."
                )
        else:
            schema = connection.execute(
                "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'staff_accounts'"
            ).fetchone()["sql"]
        if not USE_POSTGRES and "'dentist'" not in schema:
            connection.execute("ALTER TABLE staff_accounts RENAME TO staff_accounts_legacy")
            connection.execute(
                """
                CREATE TABLE staff_accounts (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    full_name TEXT NOT NULL,
                    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
                    password_hash TEXT NOT NULL,
                    role TEXT NOT NULL CHECK (role IN ('admin', 'dentist', 'receptionist', 'billing')),
                    status TEXT NOT NULL CHECK (status IN ('pending', 'active')),
                    created_at TEXT NOT NULL
                )
                """
            )
            connection.execute(
                """
                INSERT INTO staff_accounts
                    (id, full_name, email, password_hash, role, status, created_at)
                SELECT id, full_name, email, password_hash,
                    CASE WHEN role = 'admin' THEN 'admin' ELSE 'receptionist' END,
                    status, created_at
                FROM staff_accounts_legacy
                """
            )
            connection.execute("DROP TABLE staff_accounts_legacy")
        admin_email = os.environ.get("CLINIC_ADMIN_EMAIL", "").strip().lower()
        admin_password = os.environ.get("CLINIC_ADMIN_PASSWORD", "")
        if bool(admin_email) != bool(admin_password):
            raise RuntimeError("Set both CLINIC_ADMIN_EMAIL and CLINIC_ADMIN_PASSWORD.")
        if admin_password and len(admin_password) < 12:
            raise RuntimeError("CLINIC_ADMIN_PASSWORD must be at least 12 characters.")
        if admin_email and admin_password:
            connection.execute(
                """
                INSERT INTO staff_accounts
                    (full_name, email, password_hash, role, status, created_at)
                VALUES (?, ?, ?, 'admin', 'active', ?)
                ON CONFLICT(email) DO UPDATE SET
                    full_name = excluded.full_name,
                    password_hash = excluded.password_hash,
                    role = 'admin',
                    status = 'active'
                """,
                (
                    "Clinic Administrator",
                    admin_email,
                    generate_password_hash(admin_password),
                    datetime.now(UTC).isoformat(timespec="seconds"),
                ),
            )


initialize_users()


def get_current_user() -> sqlite3.Row | dict | None:
    user_id = session.get("user_id")
    if not user_id:
        return None
    with users_connection() as connection:
        return connection.execute(
            "SELECT id, full_name, email, role, status FROM staff_accounts WHERE id = ? AND status = 'active'",
            (user_id,),
        ).fetchone()


def login_required(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        if get_current_user() is None:
            return jsonify({"error": "Sign in is required."}), 401
        return view(*args, **kwargs)

    return wrapped


def roles_required(*allowed_roles):
    def decorate(view):
        @wraps(view)
        def wrapped(*args, **kwargs):
            user = get_current_user()
            if user is None:
                return jsonify({"error": "Sign in is required."}), 401
            if user["role"] not in allowed_roles:
                return jsonify({"error": "Your account does not have permission for this action."}), 403
            return view(*args, **kwargs)

        return wrapped

    return decorate


def admin_required(view):
    return roles_required("admin")(view)


def csrf_protect():
    if not request.path.startswith("/api/") or request.method in {"GET", "HEAD", "OPTIONS"}:
        return None
    expected = session.get("csrf_token")
    supplied = request.headers.get("X-CSRF-Token", "")
    if not expected or not supplied or not hmac.compare_digest(expected, supplied):
        return jsonify({"error": "The request could not be verified. Reload the page and try again."}), 403
    return None


@app.before_request
def enforce_csrf():
    return csrf_protect()


def today_iso() -> str:
    return datetime.now(UTC).date().isoformat()


def future_iso(days: int) -> str:
    return (datetime.now(UTC) + timedelta(days=days)).date().isoformat()


def default_state() -> dict:
    return {
        "patients": [
            {"id": 1, "name": "Ava Brooks", "age": 32, "department": "Cardiology", "doctor": "Dr. Patel", "condition": "Hypertension follow-up", "status": "Admitted"},
            {"id": 2, "name": "Lucas Grant", "age": 48, "department": "Neurology", "doctor": "Dr. Reynolds", "condition": "Migraine management", "status": "Outpatient"},
            {"id": 3, "name": "Mei Chen", "age": 19, "department": "Pediatrics", "doctor": "Dr. Lewis", "condition": "Asthma monitoring", "status": "Critical"},
            {"id": 4, "name": "Daniel Scott", "age": 56, "department": "Orthopedics", "doctor": "Dr. Singh", "condition": "Post-op rehab", "status": "Recovered"},
        ],
        "appointments": [
            {"id": 1, "patient": "Ava Brooks", "date": today_iso(), "time": "09:30", "doctor": "Dr. Patel", "department": "Cardiology", "status": "Confirmed"},
            {"id": 2, "patient": "Lucas Grant", "date": today_iso(), "time": "11:00", "doctor": "Dr. Reynolds", "department": "Neurology", "status": "Pending"},
            {"id": 3, "patient": "Mei Chen", "date": future_iso(1), "time": "14:15", "doctor": "Dr. Lewis", "department": "Pediatrics", "status": "Follow-up"},
            {"id": 4, "patient": "Daniel Scott", "date": today_iso(), "time": "16:45", "doctor": "Dr. Singh", "department": "Orthopedics", "status": "Completed"},
        ],
        "billing": [
            {"id": 1, "patient": "Ava Brooks", "service": "Cardiology consult", "amount": 540, "dueDate": today_iso(), "status": "Paid"},
            {"id": 2, "patient": "Lucas Grant", "service": "Neurology MRI", "amount": 1280, "dueDate": future_iso(1), "status": "Pending"},
            {"id": 3, "patient": "Mei Chen", "service": "Pediatric asthma review", "amount": 320, "dueDate": today_iso(), "status": "Overdue"},
        ],
        "inventory": [
            {"id": 1, "name": "Ibuprofen 200mg", "category": "Pharmacy", "quantity": 210, "unitCost": 0.7, "reorderLevel": 60},
            {"id": 2, "name": "Blood glucose strips", "category": "Laboratory", "quantity": 38, "unitCost": 3.4, "reorderLevel": 40},
            {"id": 3, "name": "Surgical gloves", "category": "Surgical", "quantity": 120, "unitCost": 1.1, "reorderLevel": 80},
            {"id": 4, "name": "IV fluids", "category": "General", "quantity": 54, "unitCost": 4.2, "reorderLevel": 25},
        ],
    }


def connect_records() -> DatabaseConnection:
    return connect_database(RECORDS_FILE)


def initialize_records() -> None:
    connection = connect_records()
    try:
        with connection:
            connection.execute(
                "CREATE TABLE IF NOT EXISTS schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)"
            )
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS audit_events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    actor_id INTEGER,
                    action TEXT NOT NULL,
                    resource TEXT NOT NULL,
                    response_status INTEGER NOT NULL,
                    created_at TEXT NOT NULL
                )
                """
            )
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS patients (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    age INTEGER NOT NULL,
                    department TEXT NOT NULL,
                    doctor TEXT NOT NULL,
                    condition TEXT NOT NULL,
                    status TEXT NOT NULL
                )
                """
            )
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS appointments (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    patient TEXT NOT NULL,
                    date TEXT NOT NULL,
                    time TEXT NOT NULL,
                    doctor TEXT NOT NULL,
                    department TEXT NOT NULL,
                    status TEXT NOT NULL
                )
                """
            )
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS billing (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    patient TEXT NOT NULL,
                    service TEXT NOT NULL,
                    amount REAL NOT NULL,
                    due_date TEXT NOT NULL,
                    status TEXT NOT NULL
                )
                """
            )
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS inventory (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    category TEXT NOT NULL,
                    quantity INTEGER NOT NULL,
                    unit_cost REAL NOT NULL,
                    reorder_level INTEGER NOT NULL
                )
                """
            )

            migrated = connection.execute(
                "SELECT 1 FROM schema_meta WHERE key = 'legacy_json_migrated'"
            ).fetchone()
            if migrated:
                return
            if USE_POSTGRES:
                connection.execute(
                    "INSERT INTO schema_meta (key, value) VALUES ('legacy_json_migrated', '1')"
                )
                return

            if LEGACY_DATA_FILE.exists():
                try:
                    with LEGACY_DATA_FILE.open("r", encoding="utf-8") as file:
                        data = json.load(file)
                except (json.JSONDecodeError, OSError) as error:
                    raise RuntimeError(
                        f"Could not read existing clinic data in {LEGACY_DATA_FILE}."
                    ) from error
                required_keys = {"patients", "appointments", "billing", "inventory"}
                if not isinstance(data, dict) or not required_keys.issubset(data):
                    raise RuntimeError(
                        f"Existing clinic data in {LEGACY_DATA_FILE} is incomplete."
                    )
            else:
                data = default_state()

            for row in data["patients"]:
                connection.execute(
                    """
                    INSERT INTO patients (id, name, age, department, doctor, condition, status)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        row["id"], row["name"], row["age"], row["department"],
                        row["doctor"], row["condition"], row["status"],
                    ),
                )
            for row in data["appointments"]:
                connection.execute(
                    """
                    INSERT INTO appointments (id, patient, date, time, doctor, department, status)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        row["id"], row["patient"], row["date"], row["time"],
                        row["doctor"], row["department"], row["status"],
                    ),
                )
            for row in data["billing"]:
                connection.execute(
                    """
                    INSERT INTO billing (id, patient, service, amount, due_date, status)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    (
                        row["id"], row["patient"], row["service"], row["amount"],
                        row["dueDate"], row["status"],
                    ),
                )
            for row in data["inventory"]:
                connection.execute(
                    """
                    INSERT INTO inventory
                        (id, name, category, quantity, unit_cost, reorder_level)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    (
                        row["id"], row["name"], row["category"], row["quantity"],
                        row["unitCost"], row["reorderLevel"],
                    ),
                )
            connection.execute(
                "INSERT INTO schema_meta (key, value) VALUES ('legacy_json_migrated', '1')"
            )
    finally:
        connection.close()


initialize_records()


def record_dict(row: sqlite3.Row, collection: str) -> dict:
    record = dict(row)
    if collection == "billing":
        record["dueDate"] = record.pop("due_date")
    elif collection == "inventory":
        record["unitCost"] = record.pop("unit_cost")
        record["reorderLevel"] = record.pop("reorder_level")
    return record


@app.route("/")
def index_page():
    return send_file(BASE_DIR / "index.html")


@app.route("/styles.css")
def styles_file():
    return send_file(BASE_DIR / "styles.css", mimetype="text/css")


@app.route("/app.js")
def script_file():
    return send_file(BASE_DIR / "app.js", mimetype="text/javascript")


@app.route("/assets/<path:filename>")
def asset_file(filename: str):
    asset_root = (BASE_DIR / "assets").resolve()
    asset_path = (asset_root / filename).resolve()
    if asset_root not in asset_path.parents:
        return jsonify({"error": "Invalid asset path."}), 400
    return send_file(asset_path)


@app.route("/api/health")
def health_check():
    return jsonify({"status": "ok", "service": "Comfort Clinic Hospital Management"})


@app.route("/api/auth/session")
def auth_session():
    csrf_token = session.setdefault("csrf_token", secrets.token_urlsafe(32))
    user = get_current_user()
    if user is None:
        return jsonify({"authenticated": False, "csrfToken": csrf_token})
    return jsonify({
        "authenticated": True,
        "csrfToken": csrf_token,
        "user": {
            "id": user["id"],
            "fullName": user["full_name"],
            "email": user["email"],
            "role": user["role"],
        },
    })


@app.route("/api/auth/register", methods=["POST"])
def register_staff():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "A JSON registration form is required."}), 400

    full_name = payload.get("fullName")
    email = payload.get("email")
    password = payload.get("password")
    if not isinstance(full_name, str) or not isinstance(email, str) or not isinstance(password, str):
        return jsonify({"error": "Name, email, and password must be text."}), 400
    full_name = full_name.strip()
    email = email.strip().lower()
    if not full_name or len(full_name) > 120:
        return jsonify({"error": "Enter a name no longer than 120 characters."}), 400
    if len(email) > 254 or "@" not in email:
        return jsonify({"error": "Enter a valid email address."}), 400
    if len(password) < 12:
        return jsonify({"error": "Choose a password with at least 12 characters."}), 400

    try:
        with users_connection() as connection:
            admin = connection.execute(
                "SELECT 1 FROM staff_accounts WHERE role = 'admin' AND status = 'active' LIMIT 1"
            ).fetchone()
            if admin is None:
                return jsonify({"error": "Staff registration is unavailable until the administrator account is configured."}), 503
            connection.execute(
                """
                INSERT INTO staff_accounts
                    (full_name, email, password_hash, role, status, created_at)
                VALUES (?, ?, ?, 'receptionist', 'pending', ?)
                """,
                (
                    full_name,
                    email,
                    generate_password_hash(password),
                    datetime.now(UTC).isoformat(timespec="seconds"),
                ),
            )
    except (sqlite3.IntegrityError, psycopg.IntegrityError):
        return jsonify({"error": "An account with that email already exists."}), 409

    return jsonify({"status": "pending", "message": "Your request was sent for administrator approval."}), 202


@app.route("/api/auth/login", methods=["POST"])
def login():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "A JSON sign-in form is required."}), 400
    email = payload.get("email")
    password = payload.get("password")
    if not isinstance(email, str) or not isinstance(password, str):
        return jsonify({"error": "Enter an email address and password."}), 400
    email = email.strip().lower()

    with users_connection() as connection:
        user = connection.execute(
            "SELECT * FROM staff_accounts WHERE email = ? AND status = 'active'",
            (email,),
        ).fetchone()
    if user is None or not check_password_hash(user["password_hash"], password):
        return jsonify({"error": "Email or password is incorrect, or the account is awaiting approval."}), 401

    session.clear()
    session["user_id"] = user["id"]
    session["csrf_token"] = secrets.token_urlsafe(32)
    return jsonify({
        "csrfToken": session["csrf_token"],
        "user": {
            "id": user["id"],
            "fullName": user["full_name"],
            "email": user["email"],
            "role": user["role"],
        },
    })


@app.route("/api/auth/logout", methods=["POST"])
def logout():
    session.clear()
    session["csrf_token"] = secrets.token_urlsafe(32)
    return jsonify({"loggedOut": True, "csrfToken": session["csrf_token"]})


@app.route("/api/staff/requests")
@admin_required
def staff_requests():
    with users_connection() as connection:
        rows = connection.execute(
            """
            SELECT id, full_name, email, created_at
            FROM staff_accounts
            WHERE status = 'pending' AND role != 'admin'
            ORDER BY created_at
            """
        ).fetchall()
    return jsonify([
        {
            "id": row["id"],
            "fullName": row["full_name"],
            "email": row["email"],
            "createdAt": row["created_at"],
        }
        for row in rows
    ])


@app.route("/api/staff/requests/<int:user_id>/approve", methods=["POST"])
@admin_required
def approve_staff_request(user_id: int):
    payload = request.get_json(silent=True)
    role = payload.get("role") if isinstance(payload, dict) else None
    if role not in STAFF_ROLES - {"admin"}:
        return jsonify({"error": "Select a valid staff role."}), 400
    with users_connection() as connection:
        cursor = connection.execute(
            """
            UPDATE staff_accounts SET status = 'active', role = ?
            WHERE id = ? AND status = 'pending' AND role != 'admin'
            """,
            (role, user_id),
        )
    if cursor.rowcount == 0:
        return jsonify({"error": "Pending staff request not found."}), 404
    return jsonify({"approved": True, "id": user_id})


@app.route("/api/staff/requests/<int:user_id>", methods=["DELETE"])
@admin_required
def reject_staff_request(user_id: int):
    with users_connection() as connection:
        cursor = connection.execute(
            "DELETE FROM staff_accounts WHERE id = ? AND status = 'pending' AND role != 'admin'",
            (user_id,),
        )
    if cursor.rowcount == 0:
        return jsonify({"error": "Pending staff request not found."}), 404
    return jsonify({"rejected": True, "id": user_id})


@app.route("/api/dashboard")
@login_required
def dashboard():
    role = get_current_user()["role"]
    with connect_records() as connection:
        metrics = {}
        if role in {"admin", "dentist", "receptionist"}:
            metrics["patients"] = connection.execute("SELECT COUNT(*) FROM patients").fetchone()[0]
            metrics["todayAppointments"] = connection.execute(
                "SELECT COUNT(*) FROM appointments WHERE date = ?", (today_iso(),)
            ).fetchone()[0]
        if role in {"admin", "billing"}:
            metrics["openInvoices"] = connection.execute(
                "SELECT COUNT(*) FROM billing WHERE status != 'Paid'"
            ).fetchone()[0]
        if role == "admin":
            metrics["lowStockItems"] = connection.execute(
                "SELECT COUNT(*) FROM inventory WHERE quantity <= reorder_level"
            ).fetchone()[0]
    return jsonify({
        "metrics": metrics,
    })


@app.route("/api/audit")
@admin_required
def audit_events():
    try:
        limit = min(max(int(request.args.get("limit", 100)), 1), 500)
    except ValueError:
        return jsonify({"error": "Audit limit must be a number between 1 and 500."}), 400
    with connect_records() as connection:
        rows = connection.execute(
            """
            SELECT actor_id, action, resource, response_status, created_at
            FROM audit_events
            ORDER BY id DESC
            LIMIT ?
            """,
            (limit,),
        ).fetchall()
    return jsonify([dict(row) for row in rows])


@app.route("/api/patients", methods=["GET", "POST"])
@login_required
def patients():
    user = get_current_user()
    if request.method == "GET":
        with connect_records() as connection:
            rows = connection.execute("SELECT * FROM patients ORDER BY id DESC").fetchall()
        if user["role"] == "dentist" or user["role"] == "admin":
            return jsonify([record_dict(row, "patients") for row in rows])
        if user["role"] == "receptionist":
            return jsonify([
                {key: row[key] for key in ("id", "name", "age", "department", "status")}
                for row in rows
            ])
        if user["role"] == "billing":
            return jsonify([{"id": row["id"], "name": row["name"]} for row in rows])
        return jsonify({"error": "Your account does not have permission for this action."}), 403

    if user["role"] not in {"admin", "dentist", "receptionist"}:
        return jsonify({"error": "Your account does not have permission for this action."}), 403

    payload = request.get_json(silent=True) or {}
    if not isinstance(payload, dict):
        return jsonify({"error": "A JSON patient form is required."}), 400
    name = (payload.get("name") or "").strip()
    if not name:
        return jsonify({"error": "Patient name is required."}), 400

    values = (
        name,
        int(payload.get("age", 0)),
        payload.get("department", "General Dentistry"),
        "" if user["role"] == "receptionist" else (payload.get("doctor") or "").strip(),
        "" if user["role"] == "receptionist" else (payload.get("condition") or "").strip(),
        "Outpatient" if user["role"] == "receptionist" else payload.get("status", "Outpatient"),
    )
    with connect_records() as connection:
        cursor = connection.execute(
            """
            INSERT INTO patients (name, age, department, doctor, condition, status)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            values,
        )
        row = connection.execute(
            "SELECT * FROM patients WHERE id = ?", (cursor.lastrowid,)
        ).fetchone()
    return jsonify(record_dict(row, "patients")), 201


@app.route("/api/patients/<int:patient_id>", methods=["DELETE"])
@admin_required
def delete_patient(patient_id: int):
    with connect_records() as connection:
        cursor = connection.execute("DELETE FROM patients WHERE id = ?", (patient_id,))
    if cursor.rowcount == 0:
        return jsonify({"error": "Patient not found."}), 404
    return jsonify({"deleted": True, "id": patient_id})


@app.route("/api/appointments", methods=["GET", "POST"])
@roles_required("admin", "dentist", "receptionist")
def appointments():
    if request.method == "GET":
        with connect_records() as connection:
            rows = connection.execute("SELECT * FROM appointments ORDER BY id DESC").fetchall()
        return jsonify([record_dict(row, "appointments") for row in rows])

    payload = request.get_json(silent=True) or {}
    values = (
        (payload.get("patient") or "").strip(),
        payload.get("date") or today_iso(),
        payload.get("time") or "09:00",
        (payload.get("doctor") or "").strip(),
        payload.get("department") or "General Medicine",
        payload.get("status") or "Pending",
    )
    with connect_records() as connection:
        cursor = connection.execute(
            """
            INSERT INTO appointments (patient, date, time, doctor, department, status)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            values,
        )
        row = connection.execute(
            "SELECT * FROM appointments WHERE id = ?", (cursor.lastrowid,)
        ).fetchone()
    return jsonify(record_dict(row, "appointments")), 201


@app.route("/api/appointments/<int:appointment_id>", methods=["DELETE"])
@admin_required
def delete_appointment(appointment_id: int):
    with connect_records() as connection:
        cursor = connection.execute("DELETE FROM appointments WHERE id = ?", (appointment_id,))
    if cursor.rowcount == 0:
        return jsonify({"error": "Appointment not found."}), 404
    return jsonify({"deleted": True, "id": appointment_id})


@app.route("/api/billing", methods=["GET", "POST"])
@roles_required("admin", "billing")
def billing():
    if request.method == "GET":
        with connect_records() as connection:
            rows = connection.execute("SELECT * FROM billing ORDER BY id DESC").fetchall()
        return jsonify([record_dict(row, "billing") for row in rows])

    payload = request.get_json(silent=True) or {}
    values = (
        (payload.get("patient") or "").strip(),
        (payload.get("service") or "").strip(),
        float(payload.get("amount", 0) or 0),
        payload.get("dueDate") or today_iso(),
        payload.get("status") or "Pending",
    )
    with connect_records() as connection:
        cursor = connection.execute(
            """
            INSERT INTO billing (patient, service, amount, due_date, status)
            VALUES (?, ?, ?, ?, ?)
            """,
            values,
        )
        row = connection.execute(
            "SELECT * FROM billing WHERE id = ?", (cursor.lastrowid,)
        ).fetchone()
    return jsonify(record_dict(row, "billing")), 201


@app.route("/api/billing/<int:billing_id>", methods=["DELETE"])
@admin_required
def delete_billing(billing_id: int):
    with connect_records() as connection:
        cursor = connection.execute("DELETE FROM billing WHERE id = ?", (billing_id,))
    if cursor.rowcount == 0:
        return jsonify({"error": "Invoice not found."}), 404
    return jsonify({"deleted": True, "id": billing_id})


@app.route("/api/inventory", methods=["GET", "POST"])
@admin_required
def inventory():
    if request.method == "GET":
        with connect_records() as connection:
            rows = connection.execute("SELECT * FROM inventory ORDER BY id DESC").fetchall()
        return jsonify([record_dict(row, "inventory") for row in rows])

    payload = request.get_json(silent=True) or {}
    values = (
        (payload.get("name") or "").strip(),
        payload.get("category") or "General",
        int(payload.get("quantity", 0) or 0),
        float(payload.get("unitCost", 0) or 0),
        int(payload.get("reorderLevel", 0) or 0),
    )
    if not values[0]:
        return jsonify({"error": "Inventory item name is required."}), 400
    with connect_records() as connection:
        cursor = connection.execute(
            """
            INSERT INTO inventory (name, category, quantity, unit_cost, reorder_level)
            VALUES (?, ?, ?, ?, ?)
            """,
            values,
        )
        row = connection.execute(
            "SELECT * FROM inventory WHERE id = ?", (cursor.lastrowid,)
        ).fetchone()
    return jsonify(record_dict(row, "inventory")), 201


@app.route("/api/inventory/<int:item_id>", methods=["DELETE"])
@admin_required
def delete_inventory_item(item_id: int):
    with connect_records() as connection:
        cursor = connection.execute("DELETE FROM inventory WHERE id = ?", (item_id,))
    if cursor.rowcount == 0:
        return jsonify({"error": "Inventory item not found."}), 404
    return jsonify({"deleted": True, "id": item_id})


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=os.environ.get("FLASK_DEBUG") == "1")
