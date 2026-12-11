PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE, phone TEXT NOT NULL DEFAULT '', password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'USER' CHECK(role IN ('ADMIN','USER')), created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS coupons (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE COLLATE NOCASE, type TEXT NOT NULL CHECK(type IN ('PERCENT','FLAT')), value REAL NOT NULL CHECK(value > 0), min_order REAL NOT NULL DEFAULT 0 CHECK(min_order >= 0), max_uses INTEGER NOT NULL DEFAULT 0 CHECK(max_uses >= 0), current_uses INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, expiry TEXT, created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY AUTOINCREMENT, order_id TEXT NOT NULL UNIQUE, customer_name TEXT NOT NULL, phone TEXT NOT NULL, email TEXT NOT NULL DEFAULT '', delivery_address TEXT NOT NULL, payment_method TEXT NOT NULL, total REAL NOT NULL CHECK(total >= 0), items_json TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Order Confirmed', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);

-- Advanced workspace records are scoped to the authenticated user.
CREATE TABLE IF NOT EXISTS studio_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    feature TEXT NOT NULL,
    title TEXT NOT NULL,
    payload TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_studio_records_owner ON studio_records(user_id, feature, updated_at);
