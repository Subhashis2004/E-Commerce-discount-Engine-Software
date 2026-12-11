"""Advanced Smart Discount Studio workspace APIs.

The extension keeps the original Flask application and SQLite database. Every
record is scoped to the signed-in account. The feature catalog is intentionally
allow-listed so arbitrary table names can never reach SQL statements.
"""
from __future__ import annotations
import json
import re
import sqlite3
from datetime import datetime, timezone
from flask import jsonify, request, g

FEATURES = {
    "wishlist": "Wishlist", "reviews": "Product Reviews",
    "support": "Support Tickets", "announcements": "Announcements",
    "loyalty": "Loyalty Rewards", "referrals": "Referral Program",
    "giftcards": "Gift Cards", "bundles": "Product Bundles",
    "pricealerts": "Price Alerts", "restock": "Back-in-Stock Alerts",
    "segments": "Customer Segments", "campaigns": "Marketing Campaigns",
    "shipping": "Shipping Zones", "taxrules": "Tax Rules",
    "returns": "Returns & Refunds", "invoices": "Invoices",
    "suppliers": "Supplier Directory", "stockalerts": "Stock Alerts",
    "activity": "Activity Log", "tasks": "Store Tasks",
}


def install_advanced_api(app, db_conn, login_required):
    """Register the advanced feature endpoints on the original Flask app."""
    with app.app_context():
        conn = db_conn()
        conn.execute("""CREATE TABLE IF NOT EXISTS studio_records (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            feature TEXT NOT NULL,
            title TEXT NOT NULL,
            payload TEXT NOT NULL DEFAULT '{}',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )""")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_studio_records_owner ON studio_records(user_id, feature, updated_at)")
        conn.commit()

    def clean_text(value, limit=180):
        value = re.sub(r"\s+", " ", str(value or "")).strip()
        return value[:limit]

    def feature_name(value):
        return value if value in FEATURES else None

    def read_payload():
        data = request.get_json(silent=True) or {}
        if not isinstance(data, dict):
            return None
        # Limit nested data and payload size to keep the local demo predictable.
        encoded = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
        if len(encoded) > 12000:
            return None
        return data

    @app.get("/api/studio/features")
    @login_required
    def studio_features():
        return jsonify(features=[{"id": key, "name": value} for key, value in FEATURES.items()])

    @app.get("/api/studio/summary")
    @login_required
    def studio_summary():
        uid = int(g.current_user["id"])
        rows = db_conn().execute(
            "SELECT feature, COUNT(*) AS total, MAX(updated_at) AS latest FROM studio_records WHERE user_id=? GROUP BY feature",
            (uid,),
        ).fetchall()
        totals = {key: 0 for key in FEATURES}
        latest = {}
        for row in rows:
            totals[row["feature"]] = row["total"]
            latest[row["feature"]] = row["latest"]
        return jsonify(total=sum(totals.values()), totals=totals, latest=latest)

    @app.get("/api/studio/<feature>")
    @login_required
    def studio_list(feature):
        if not feature_name(feature):
            return jsonify(error="Unknown studio feature."), 404
        uid = int(g.current_user["id"])
        query = clean_text(request.args.get("q", ""), 100)
        rows = db_conn().execute(
            "SELECT id, feature, title, payload, created_at, updated_at FROM studio_records WHERE user_id=? AND feature=? AND title LIKE ? ORDER BY updated_at DESC LIMIT 200",
            (uid, feature, f"%{query}%"),
        ).fetchall()
        records = []
        for row in rows:
            try:
                payload = json.loads(row["payload"])
            except (TypeError, ValueError):
                payload = {}
            records.append({"id": row["id"], "feature": row["feature"], "title": row["title"],
                            "data": payload, "created_at": row["created_at"], "updated_at": row["updated_at"]})
        return jsonify(records=records, count=len(records), feature=FEATURES[feature])

    @app.post("/api/studio/<feature>")
    @login_required
    def studio_create(feature):
        if not feature_name(feature):
            return jsonify(error="Unknown studio feature."), 404
        data = read_payload()
        if data is None:
            return jsonify(error="Send a valid JSON object smaller than 12 KB."), 400
        title = clean_text(data.get("title"), 180)
        if not title:
            return jsonify(error="A title is required."), 400
        payload = {k: v for k, v in data.items() if k != "title" and isinstance(k, str) and len(k) <= 64}
        now = datetime.now(timezone.utc).isoformat()
        cur = db_conn().execute(
            "INSERT INTO studio_records(user_id,feature,title,payload,created_at,updated_at) VALUES(?,?,?,?,?,?)",
            (int(g.current_user["id"]), feature, title, json.dumps(payload, ensure_ascii=False), now, now),
        )
        db_conn().commit()
        return jsonify(message=f"{FEATURES[feature]} record created.", id=cur.lastrowid), 201

    @app.put("/api/studio/<feature>/<int:record_id>")
    @login_required
    def studio_update(feature, record_id):
        if not feature_name(feature):
            return jsonify(error="Unknown studio feature."), 404
        data = read_payload()
        if data is None:
            return jsonify(error="Send a valid JSON object smaller than 12 KB."), 400
        title = clean_text(data.get("title"), 180)
        if not title:
            return jsonify(error="A title is required."), 400
        payload = {k: v for k, v in data.items() if k != "title" and isinstance(k, str) and len(k) <= 64}
        now = datetime.now(timezone.utc).isoformat()
        cur = db_conn().execute(
            "UPDATE studio_records SET title=?, payload=?, updated_at=? WHERE id=? AND user_id=? AND feature=?",
            (title, json.dumps(payload, ensure_ascii=False), now, record_id, int(g.current_user["id"]), feature),
        )
        db_conn().commit()
        if not cur.rowcount:
            return jsonify(error="Record not found."), 404
        return jsonify(message="Record updated.", id=record_id)

    @app.delete("/api/studio/<feature>/<int:record_id>")
    @login_required
    def studio_delete(feature, record_id):
        if not feature_name(feature):
            return jsonify(error="Unknown studio feature."), 404
        cur = db_conn().execute(
            "DELETE FROM studio_records WHERE id=? AND user_id=? AND feature=?",
            (record_id, int(g.current_user["id"]), feature),
        )
        db_conn().commit()
        if not cur.rowcount:
            return jsonify(error="Record not found."), 404
        return jsonify(message="Record deleted.")

    @app.get("/api/studio/export/<feature>")
    @login_required
    def studio_export(feature):
        if not feature_name(feature):
            return jsonify(error="Unknown studio feature."), 404
        uid = int(g.current_user["id"])
        rows = db_conn().execute(
            "SELECT title,payload,created_at,updated_at FROM studio_records WHERE user_id=? AND feature=? ORDER BY id",
            (uid, feature),
        ).fetchall()
        output = [{"title": r["title"], "data": json.loads(r["payload"]),
                   "created_at": r["created_at"], "updated_at": r["updated_at"]} for r in rows]
        return jsonify(feature=feature, records=output, exported_at=datetime.now(timezone.utc).isoformat())


    @app.get("/api/studio/insights")
    @login_required
    def studio_insights():
        """Return a compact, owner-scoped summary suitable for dashboard cards."""
        uid = int(g.current_user["id"])
        rows = db_conn().execute(
            "SELECT feature, COUNT(*) AS total, MAX(updated_at) AS latest FROM studio_records WHERE user_id=? GROUP BY feature",
            (uid,),
        ).fetchall()
        totals = {key: 0 for key in FEATURES}
        latest = {}
        for row in rows:
            totals[row["feature"]] = int(row["total"])
            latest[row["feature"]] = row["latest"]
        ranked = sorted(totals.items(), key=lambda item: item[1], reverse=True)
        return jsonify(total=sum(totals.values()), active_modules=sum(1 for value in totals.values() if value),
                       most_used=[{"feature": key, "count": value} for key, value in ranked[:5]], latest=latest)

    @app.post("/api/studio/bulk/<feature>")
    @login_required
    def studio_bulk_create(feature):
        """Import up to 50 records in one transaction; each record is validated."""
        if not feature_name(feature):
            return jsonify(error="Unknown studio feature."), 404
        data = request.get_json(silent=True) or {}
        records = data.get("records") if isinstance(data, dict) else None
        if not isinstance(records, list) or not records or len(records) > 50:
            return jsonify(error="Provide between 1 and 50 records."), 400
        cleaned = []
        for index, item in enumerate(records):
            if not isinstance(item, dict):
                return jsonify(error=f"Record {index + 1} must be an object."), 400
            title = clean_text(item.get("title"), 180)
            if not title:
                return jsonify(error=f"Record {index + 1} needs a title."), 400
            payload = {key: value for key, value in item.items() if key != "title" and isinstance(key, str) and len(key) <= 64}
            if len(json.dumps(payload, ensure_ascii=False)) > 12000:
                return jsonify(error=f"Record {index + 1} is too large."), 400
            cleaned.append((title, payload))
        now = datetime.now(timezone.utc).isoformat()
        conn = db_conn()
        try:
            conn.executemany(
                "INSERT INTO studio_records(user_id,feature,title,payload,created_at,updated_at) VALUES(?,?,?,?,?,?)",
                [(int(g.current_user["id"]), feature, title, json.dumps(payload, ensure_ascii=False), now, now)
                 for title, payload in cleaned],
            )
            conn.commit()
        except sqlite3.Error:
            conn.rollback()
            app.logger.exception("Bulk workspace import failed")
            return jsonify(error="The records could not be imported."), 500
        return jsonify(message=f"Imported {len(cleaned)} records.", created=len(cleaned)), 201

    app.logger.info("Advanced Studio API registered with %d feature modules", len(FEATURES))
