"""Smart Discount Studio backend.
Run with: python -m pip install flask && python app.py
The HTML frontend is served from this same origin so its /api requests reach SQLite.
"""
from __future__ import annotations

import os
import json
import re
import secrets
import sqlite3
from datetime import datetime, timedelta, timezone
from functools import wraps
from pathlib import Path

from flask import Flask, jsonify, request, send_file, g
from werkzeug.security import check_password_hash, generate_password_hash

BASE_DIR = Path(__file__).resolve().parent
PROJECT_DIR = BASE_DIR.parent
FRONTEND_DIR = PROJECT_DIR / "frontend"
DB_DIR = PROJECT_DIR / "database"
DB_DIR.mkdir(parents=True, exist_ok=True)
DB_PATH = Path(os.environ.get("SDS_DB_PATH", str(DB_DIR / "smart_discount_studio.db")))
DB_PATH.parent.mkdir(parents=True, exist_ok=True)
app = Flask(__name__)
app.config["JSON_SORT_KEYS"] = False
app.config["MAX_CONTENT_LENGTH"] = 2 * 1024 * 1024


# The frontend is served by this Flask app from the same origin; CORS is not required.


def db_conn():
    if "db" not in g:
        conn = sqlite3.connect(DB_PATH, timeout=15)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        g.db = conn
    return g.db


@app.teardown_appcontext
def close_db(_error=None):
    conn = g.pop("db", None)
    if conn is not None:
        conn.close()


def init_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.executescript("""
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
        phone TEXT NOT NULL DEFAULT '',
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'USER' CHECK(role IN ('ADMIN','USER')),
        created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS coupons (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE COLLATE NOCASE,
        type TEXT NOT NULL CHECK(type IN ('PERCENT','FLAT')),
        value REAL NOT NULL CHECK(value > 0),
        min_order REAL NOT NULL DEFAULT 0 CHECK(min_order >= 0),
        max_uses INTEGER NOT NULL DEFAULT 0 CHECK(max_uses >= 0),
        current_uses INTEGER NOT NULL DEFAULT 0,
        active INTEGER NOT NULL DEFAULT 1,
        expiry TEXT,
        created_by INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id TEXT NOT NULL UNIQUE,
        customer_name TEXT NOT NULL,
        phone TEXT NOT NULL,
        email TEXT NOT NULL DEFAULT '',
        delivery_address TEXT NOT NULL,
        payment_method TEXT NOT NULL,
        total REAL NOT NULL CHECK(total >= 0),
        items_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'Order Confirmed',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    );
    """)
    admin = conn.execute("SELECT id FROM users WHERE email = ?", ("admin@smart.ai",)).fetchone()
    if not admin:
        conn.execute(
            "INSERT INTO users(username,email,phone,password_hash,role,created_at) VALUES(?,?,?,?,?,?)",
            ("Admin", "admin@smart.ai", "", generate_password_hash("admin123"), "ADMIN", datetime.now(timezone.utc).isoformat()),
        )
        admin_id = conn.execute("SELECT id FROM users WHERE email=?", ("admin@smart.ai",)).fetchone()[0]
    else:
        admin_id = admin[0]
    starter = [
        ("SAVE10", "PERCENT", 10, 5000),
        ("FLASHSALE", "PERCENT", 15, 10000),
        ("NEXUS500", "FLAT", 500, 3000),
    ]
    now = datetime.now(timezone.utc).isoformat()
    for code, typ, value, minimum in starter:
        conn.execute(
            "INSERT OR IGNORE INTO coupons(code,type,value,min_order,max_uses,current_uses,active,created_by,created_at) VALUES(?,?,?,?,0,0,1,?,?)",
            (code, typ, value, minimum, admin_id, now),
        )
    conn.commit()
    conn.close()


def public_coupon(row):
    return {
        "id": row["id"], "code": row["code"], "type": row["type"],
        "value": row["value"], "min_order": row["min_order"],
        "max_uses": row["max_uses"], "current_uses": row["current_uses"],
        "active": bool(row["active"]), "expiry": row["expiry"],
    }


def get_current_user():
    auth = request.headers.get("Authorization", "")
    token = auth[7:].strip() if auth.lower().startswith("bearer ") else ""
    if not token:
        return None
    conn = db_conn()
    row = conn.execute(
        "SELECT u.*, s.token, s.expires_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=?",
        (token,),
    ).fetchone()
    if not row:
        return None
    try:
        if datetime.fromisoformat(row["expires_at"]) <= datetime.now(timezone.utc):
            conn.execute("DELETE FROM sessions WHERE token=?", (token,))
            conn.commit()
            return None
    except ValueError:
        return None
    return row


def login_required(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        user = get_current_user()
        if not user:
            return jsonify(error="Please sign in again to continue."), 401
        g.current_user = user
        return fn(*args, **kwargs)
    return wrapper


def admin_required(fn):
    @wraps(fn)
    @login_required
    def wrapper(*args, **kwargs):
        if g.current_user["role"] != "ADMIN":
            return jsonify(error="Only administrators can manage coupon campaigns."), 403
        return fn(*args, **kwargs)
    return wrapper


@app.get("/feature-workflows.js")
def feature_workflows_js():
    return send_file(FRONTEND_DIR / "feature-workflows.js", mimetype="application/javascript")


@app.get("/advanced-studio.js")
def advanced_studio_js():
    return send_file(FRONTEND_DIR / "advanced-studio.js", mimetype="application/javascript")


@app.get("/advanced-studio.css")
def advanced_studio_css():
    return send_file(FRONTEND_DIR / "advanced-studio.css", mimetype="text/css")


@app.get("/")
def home():
    return send_file(FRONTEND_DIR / "index.html")


@app.get("/api/health")
def health():
    return jsonify(status="ok", database="sqlite", service="Smart Discount Studio")


@app.post("/api/register")
def register():
    data = request.get_json(silent=True) or {}
    username = str(data.get("username", "")).strip()
    email = str(data.get("email", "")).strip().lower()
    phone = str(data.get("phone", "")).strip()
    password = str(data.get("password", ""))
    if len(username) < 2 or len(username) > 80:
        return jsonify(error="Please enter a name between 2 and 80 characters."), 400
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
        return jsonify(error="Enter a valid email address."), 400
    if email == "admin@smart.ai":
        return jsonify(error="That email is reserved for the administrator."), 409
    if len(password) < 8:
        return jsonify(error="Password must contain at least 8 characters."), 400
    if len(phone) > 30:
        return jsonify(error="Phone number is too long."), 400
    try:
        db_conn().execute(
            "INSERT INTO users(username,email,phone,password_hash,role,created_at) VALUES(?,?,?,?, 'USER', ?)",
            (username, email, phone, generate_password_hash(password), datetime.now(timezone.utc).isoformat()),
        )
        db_conn().commit()
    except sqlite3.IntegrityError:
        return jsonify(error="An account with this email already exists. Please sign in."), 409
    return jsonify(message="Account created. You can now sign in."), 201


@app.post("/api/login")
def login():
    data = request.get_json(silent=True) or {}
    identifier = str(data.get("username", "")).strip()
    password = str(data.get("password", ""))
    if not identifier or not password:
        return jsonify(error="Enter your username/email and password."), 400
    user = db_conn().execute(
        "SELECT * FROM users WHERE email = ? COLLATE NOCASE OR username = ? COLLATE NOCASE LIMIT 1",
        (identifier, identifier),
    ).fetchone()
    if not user or not check_password_hash(user["password_hash"], password):
        return jsonify(error="Incorrect username/email or password."), 401
    token = secrets.token_urlsafe(36)
    expiry = (datetime.now(timezone.utc) + timedelta(hours=12)).isoformat()
    db_conn().execute("INSERT INTO sessions(token,user_id,expires_at) VALUES(?,?,?)", (token, user["id"], expiry))
    db_conn().commit()
    return jsonify(token=token, user={"id": user["id"], "username": user["username"], "email": user["email"], "phone": user["phone"], "role": user["role"]})


@app.post("/api/logout")
@login_required
def logout():
    token = request.headers.get("Authorization", "")[7:].strip()
    db_conn().execute("DELETE FROM sessions WHERE token=?", (token,))
    db_conn().commit()
    return jsonify(message="Signed out.")


@app.get("/api/users")
@admin_required
def list_users():
    rows = db_conn().execute("SELECT id,username,email,phone,role,created_at FROM users ORDER BY id ASC").fetchall()
    return jsonify(users=[dict(row) for row in rows])


@app.get("/api/coupons")
@login_required
def list_coupons():
    rows = db_conn().execute("SELECT * FROM coupons ORDER BY created_at DESC, id DESC").fetchall()
    return jsonify(coupons=[public_coupon(row) for row in rows])


@app.post("/api/coupons")
@admin_required
def create_coupon():
    data = request.get_json(silent=True) or {}
    code = str(data.get("code", "")).strip().upper()
    typ = str(data.get("type", "")).strip().upper()
    try:
        value = float(data.get("value"))
        minimum = float(data.get("min_order", 0))
        max_uses = int(data.get("max_uses", 0))
    except (TypeError, ValueError):
        return jsonify(error="Discount, minimum order and maximum uses must be valid numbers."), 400
    if not re.fullmatch(r"[A-Z0-9_-]{3,30}", code):
        return jsonify(error="Coupon code must be 3–30 letters, numbers, hyphens or underscores."), 400
    if typ not in ("PERCENT", "FLAT"):
        return jsonify(error="Coupon type must be PERCENT or FLAT."), 400
    if value <= 0 or (typ == "PERCENT" and value > 90) or minimum < 0 or max_uses < 0:
        return jsonify(error="Invalid discount value, minimum order or usage limit."), 400
    try:
        cur = db_conn().execute(
            "INSERT INTO coupons(code,type,value,min_order,max_uses,current_uses,active,created_by,created_at) VALUES(?,?,?,?,?,0,1,?,?)",
            (code, typ, value, minimum, max_uses, g.current_user["id"], datetime.now(timezone.utc).isoformat()),
        )
        db_conn().commit()
    except sqlite3.IntegrityError:
        return jsonify(error="That coupon code already exists. Choose a unique code."), 409
    row = db_conn().execute("SELECT * FROM coupons WHERE id=?", (cur.lastrowid,)).fetchone()
    return jsonify(message="Coupon saved.", coupon=public_coupon(row)), 201


@app.post("/api/coupons/redeem")
@login_required
def redeem_coupon():
    """Atomically record one use after the demo checkout confirmation step."""
    data = request.get_json(silent=True) or {}
    code = str(data.get("code", "")).strip().upper()
    try:
        subtotal = float(data.get("subtotal", 0))
    except (TypeError, ValueError):
        return jsonify(error="Order subtotal is invalid."), 400
    if subtotal < 0:
        return jsonify(error="Order subtotal cannot be negative."), 400
    conn = db_conn()
    try:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute("SELECT * FROM coupons WHERE code=? COLLATE NOCASE", (code,)).fetchone()
        if not row or not row["active"]:
            conn.rollback()
            return jsonify(error="Coupon code is invalid or inactive."), 404
        if row["max_uses"] and row["current_uses"] >= row["max_uses"]:
            conn.rollback()
            return jsonify(error="This coupon has reached its usage limit."), 409
        if subtotal < row["min_order"]:
            conn.rollback()
            return jsonify(error=f"This coupon requires a minimum order of ₹{row['min_order']:,.2f}."), 400
        if row["expiry"]:
            try:
                exp = datetime.fromisoformat(row["expiry"])
                if exp.tzinfo is None:
                    exp = exp.replace(tzinfo=timezone.utc)
                if exp <= datetime.now(timezone.utc):
                    conn.rollback()
                    return jsonify(error="This coupon has expired."), 410
            except ValueError:
                conn.rollback()
                return jsonify(error="Coupon expiry configuration is invalid."), 500
        conn.execute("UPDATE coupons SET current_uses=current_uses+1 WHERE id=?", (row["id"],))
        conn.commit()
        updated = conn.execute("SELECT * FROM coupons WHERE id=?", (row["id"],)).fetchone()
        return jsonify(message="Coupon redemption recorded.", coupon=public_coupon(updated))
    except sqlite3.Error:
        conn.rollback()
        return jsonify(error="Could not record coupon redemption. Please retry."), 500


@app.post("/api/coupons/validate")
@login_required
def validate_coupon():
    data = request.get_json(silent=True) or {}
    code = str(data.get("code", "")).strip().upper()
    try:
        subtotal = float(data.get("subtotal", 0))
    except (TypeError, ValueError):
        return jsonify(error="Order subtotal is invalid."), 400
    if subtotal < 0:
        return jsonify(error="Order subtotal cannot be negative."), 400
    row = db_conn().execute("SELECT * FROM coupons WHERE code=? COLLATE NOCASE", (code,)).fetchone()
    if not row or not row["active"]:
        return jsonify(error="Coupon code is invalid or inactive."), 404
    if row["max_uses"] and row["current_uses"] >= row["max_uses"]:
        return jsonify(error="This coupon has reached its usage limit."), 409
    if subtotal < row["min_order"]:
        return jsonify(error=f"This coupon requires a minimum order of ₹{row['min_order']:,.2f}."), 400
    if row["expiry"]:
        try:
            exp = datetime.fromisoformat(row["expiry"])
            if exp.tzinfo is None:
                exp = exp.replace(tzinfo=timezone.utc)
            if exp <= datetime.now(timezone.utc):
                return jsonify(error="This coupon has expired."), 410
        except ValueError:
            return jsonify(error="Coupon expiry configuration is invalid."), 500
    return jsonify(coupon=public_coupon(row))


@app.post("/api/orders")
def create_order():
    """Store a demo order so its status can be checked later by order ID and phone."""
    data = request.get_json(silent=True) or {}
    order_id = str(data.get("order_id", "")).strip()
    name = str(data.get("customer_name", "")).strip()
    phone = str(data.get("phone", "")).strip()
    email = str(data.get("email", "")).strip()
    address = str(data.get("delivery_address", "")).strip()
    payment = str(data.get("payment_method", "")).strip().upper()
    items = data.get("items", [])
    try:
        total = float(data.get("total", -1))
    except (TypeError, ValueError):
        return jsonify(error="Order total is invalid."), 400
    if not re.fullmatch(r"ORD-[0-9]{4,20}", order_id):
        return jsonify(error="Order ID is invalid."), 400
    if not name or not phone or not address or payment not in ("UPI", "CARD", "CASH", "SPLIT"):
        return jsonify(error="Required order details are missing."), 400
    if not isinstance(items, list) or not items or len(items) > 100:
        return jsonify(error="Order items are missing or invalid."), 400
    if total < 0 or total > 100000000:
        return jsonify(error="Order total is outside the allowed range."), 400
    clean_items = []
    for item in items:
        if not isinstance(item, dict):
            return jsonify(error="An order item is invalid."), 400
        try:
            qty = int(item.get("qty", 1))
            price = float(item.get("price", 0))
        except (TypeError, ValueError):
            return jsonify(error="An order item has invalid quantity or price."), 400
        product_name = str(item.get("name", "")).strip()[:160]
        if not product_name or qty < 1 or qty > 1000 or price < 0:
            return jsonify(error="An order item has invalid details."), 400
        clean_items.append({"name": product_name, "qty": qty, "price": price})
    now = datetime.now(timezone.utc).isoformat()
    conn = db_conn()
    try:
        # Keep the write atomic and return a useful message if SQLite rejects it.
        conn.execute(
            "INSERT INTO orders(order_id,customer_name,phone,email,delivery_address,payment_method,total,items_json,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
            (order_id, name, phone, email, address, payment, total, json.dumps(clean_items, ensure_ascii=False), "Order Confirmed", now, now),
        )
        conn.commit()
    except sqlite3.IntegrityError as exc:
        conn.rollback()
        existing = conn.execute("SELECT 1 FROM orders WHERE order_id=?", (order_id,)).fetchone()
        if existing:
            return jsonify(error="This order ID already exists. Please place the order again to generate a new ID."), 409
        app.logger.warning("Order rejected by database constraints: %s", exc)
        return jsonify(error="The order details were rejected by the database. Please check the checkout details and try again."), 400
    except sqlite3.Error:
        conn.rollback()
        app.logger.exception("Could not save order to SQLite database")
        return jsonify(error="The order could not be saved to the tracking database. Check that the backend folder is writable, then try again."), 500
    return jsonify(message="Order saved for tracking.", order_id=order_id, status="Order Confirmed"), 201


@app.get("/api/orders/track")
def track_order():
    order_id = str(request.args.get("order_id", "")).strip()
    phone = re.sub(r"\D", "", str(request.args.get("phone", "")))
    if not order_id or len(phone) < 10:
        return jsonify(error="Enter your order ID and the phone number used at checkout."), 400
    row = db_conn().execute("SELECT * FROM orders WHERE order_id=?", (order_id,)).fetchone()
    if not row or re.sub(r"\D", "", row["phone"]) != phone:
        return jsonify(error="No order matched those details. Check the order ID and phone number."), 404
    try:
        items = json.loads(row["items_json"])
    except (ValueError, TypeError):
        items = []
    return jsonify(order={
        "order_id": row["order_id"], "customer_name": row["customer_name"],
        "delivery_address": row["delivery_address"], "total": row["total"],
        "payment_method": row["payment_method"], "status": row["status"],
        "created_at": row["created_at"], "updated_at": row["updated_at"], "items": items
    })


# Advanced workspace modules (20 additional database-backed tools).
try:
    from .advanced_api import install_advanced_api
except ImportError:
    from advanced_api import install_advanced_api
install_advanced_api(app, db_conn, login_required)


if __name__ == "__main__":
    init_db()
    port = int(os.environ.get("PORT", "5000"))

    # If trusted/local TLS files are present, serve HTTPS. Otherwise use HTTP.
    cert_file = BASE_DIR / "server.crt"
    key_file = BASE_DIR / "server.key"
    ssl_context = (str(cert_file), str(key_file)) if cert_file.is_file() and key_file.is_file() else None
    scheme = "https" if ssl_context else "http"

    print(f"Smart Discount Studio: {scheme}://127.0.0.1:{port}")
    print("For another device on the same Wi-Fi, use this computer's LAN IPv4 address.")
    print(f"Database: {DB_PATH}")
    print("Example: " + scheme + "://192.168.1.10:" + str(port))
    print("Demo administrator: admin@smart.ai / admin123")
    print("Change the demo administrator password before using this beyond local testing.")
    app.run(host="0.0.0.0", port=port, debug=False, ssl_context=ssl_context)
