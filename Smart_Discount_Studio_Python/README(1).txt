SMART DISCOUNT STUDIO — PYTHON / FLASK PROJECT
================================================

This is the Python-based version of the uploaded project. The original storefront HTML is preserved in frontend/index.html. Flask serves it at / and provides the /api endpoints used by its JavaScript. Do NOT open the HTML by double-clicking it; run Flask first.

PROJECT FILES
- backend/app.py: Flask API and web server
- frontend/index.html: original supplied storefront
- database/schema.sql: SQLite table definitions
- database/smart_discount_studio.db: created automatically on first run
- requirements.txt: Python dependencies
- run_windows.bat: Windows setup and start script
- run_mac_linux.sh: macOS/Linux setup and start script

WINDOWS SETUP
1. Install Python 3 from https://www.python.org/downloads/ . During setup, tick "Add Python to PATH".
2. Extract this ZIP to a normal writable folder, e.g. C:\Users\YourName\Documents\Smart_Discount_Studio.
3. Double-click run_windows.bat. Or open PowerShell in this folder and run:
   py -m pip install -r requirements.txt
   py backend\app.py
4. Open http://127.0.0.1:5000/ in Chrome or Edge.
5. Test the backend at http://127.0.0.1:5000/api/health .

IF 'py' IS NOT RECOGNIZED
Install Python 3 and enable "Add Python to PATH". Close and reopen VS Code after installation. Check with: py --version

SAME WI-FI PHONE ACCESS
Run ipconfig on the computer, find IPv4 Address under Wi-Fi, allow Python through Windows Firewall on Private networks, then visit http://COMPUTER-IP:5000/ on the phone.

DATABASE
The app creates database/smart_discount_studio.db and the required tables on startup. Keep the database folder writable. Back up this file before deleting or replacing it. Set SDS_DB_PATH to use another database file.

DEMO ADMIN
Email: admin@smart.ai
Password: admin123
Change this password before exposing the app to other people. This is a demo credential.

FEATURES SUPPORTED BY THE PROVIDED SOURCE
- User registration and login with password hashing
- Bearer-token sessions (12-hour expiry)
- Admin-only user listing and coupon creation
- Coupon validation and redemption with usage limits
- Demo order creation and order tracking by order ID + phone
- SQLite persistence

IMPORTANT LIMITATIONS
- The original frontend is kept intact; its styles/scripts remain embedded in index.html and external CDN assets need internet access.
- Checkout is a DEMO. No real UPI/card payment is processed.
- Order tracking stores the status in this local database; it is not connected to a courier.
- The uploaded source has no real product inventory/payment gateway integration.
- Do not deploy this demo publicly without security review, HTTPS, secure admin credential setup, CSRF/rate limiting, backups, and production server configuration.


ADVANCED WORKSPACE — 20 ADDITIONAL MODULES
------------------------------------------
Open the site and sign in. Select “Advanced Workspace” at the lower-left corner.
The workspace provides 20 tools: Wishlist, Product Reviews, Support Tickets,
Announcements, Loyalty Rewards, Referral Program, Gift Cards, Product Bundles,
Price Alerts, Back-in-Stock Alerts, Customer Segments, Marketing Campaigns,
Shipping Zones, Tax Rules, Returns & Refunds, Invoices, Supplier Directory,
Stock Alerts, Activity Log, and Store Tasks.

Each module supports create, list, search, edit, delete, and JSON export. Records
are saved by Flask in SQLite and are scoped to the currently authenticated user.
The new API is under /api/studio/ and the frontend assets are served by Flask.
The tools are practical project/demo modules; they do not connect to real courier,
payment, email, tax authority, supplier, or marketing services.

TESTS
-----
From the project folder run: python -m unittest discover -s tests

SECURITY AND DEPLOYMENT
-----------------------
This remains an educational/local demo. Before public deployment use a production
WSGI server, HTTPS, CSRF protection for cookie-based flows, request rate limiting,
secret management, admin password rotation, database backups, input review, and
security testing. Do not use demo credentials in a public deployment.
