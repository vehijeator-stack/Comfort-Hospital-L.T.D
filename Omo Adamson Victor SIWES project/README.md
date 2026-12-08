# Comfort Clinic Hospital Management

A local hospital-management starter app built with **Python (Flask), HTML, CSS, and JavaScript**.

## Run on Windows

1. Open this folder in VS Code, or open PowerShell in this folder.
2. Install the Python packages:

   ```powershell
   python -m pip install -r requirements.txt
   ```

3. Set your own initial administrator login, then start the server:

   ```powershell
   $env:CLINIC_ADMIN_EMAIL = "your-admin-email"
   $env:CLINIC_ADMIN_PASSWORD = "use-a-unique-password-of-at-least-12-characters"
   python server.py
   ```

4. Visit <http://127.0.0.1:5000/> and sign in with the email and password you set.

The administrator account is created or updated when the server starts. The password is stored as a hash in the selected database. Keep credentials private and do not use real patient information with this development starter.

## Hosting and production readiness

This project is **not ready for real patient or clinic data**. The production settings below add deployment safeguards, but do not make the application compliant with healthcare privacy laws or a substitute for a security assessment.

To connect a PostgreSQL-backed deployment, configure these values in the hosting provider's secret/environment settings, not in source files:

- `APP_ENV=production`
- `SECRET_KEY` — a persistent, randomly generated secret with at least 32 characters; keep the same value across restarts and all app workers
- `COOKIE_SECURE=true`
- `DATABASE_URL` — the provider's PostgreSQL connection URL. The app requires encrypted database connections and will not fall back to local SQLite in production.
- `CLINIC_ADMIN_EMAIL` and `CLINIC_ADMIN_PASSWORD` — unique administrator credentials; use a strong password of at least 12 characters

The host must terminate HTTPS and expose the request to Flask as secure (`request.is_secure` must be true). Production startup fails if PostgreSQL or the persistent secret/cookie settings are missing, and HTTP requests are rejected. The app creates its current empty schema in PostgreSQL at startup. It does **not** copy the local SQLite databases or import `hospital_data.json` into PostgreSQL. Existing patient and staff data remain local; no records are migrated by this configuration.

Before any real-data deployment, this application still needs an appropriate hosted database, tested backups/recovery, a durable independently protected audit trail, stronger authentication and account protections (such as MFA, rate limiting, and session revocation), operational monitoring and incident procedures, and an independent security/privacy/compliance review for the clinic's jurisdiction. The roles below are only a starting technical boundary and need to be reviewed against actual job duties. SQLite files on a local or ephemeral host are not a suitable multi-instance hosted data strategy. Never upload the existing `data/*.sqlite3` files or real records as part of a demo deployment.

## Source files

- `server.py` — Flask app, API routes, and account handling
- `index.html` — dashboard markup
- `styles.css` — black-and-green theme and responsive layout
- `app.js` — browser interactions and dashboard data
- `requirements.txt` — Python package requirements

For local development, clinic records and staff accounts are stored in separate SQLite files in `data/`; existing records in `data/hospital_data.json` may be imported on first local initialization. When `DATABASE_URL` is set, both record and staff tables use the same PostgreSQL database and the legacy JSON is deliberately not imported. Back up the `data` folder for local development; a manual local copy is not a tested production backup/recovery plan. The web interface uses local illustrations and system fonts, with no external image or font requests.

The app uses standard forms and saved records; it does not include AI-powered features. It remains a local development project, not a production-ready system.

## Access roles and audit trail

New staff requests are pending until an administrator assigns one of these roles:

- **Dentist / clinician:** patient clinical records and appointments
- **Receptionist:** limited patient demographics and appointments; clinical condition and doctor fields are not returned by the patient API
- **Billing staff:** billing records and patient names needed for billing
- **Administrator:** all current app areas, staff approval, deletion, and audit-log access

Role checks are enforced by the API, not only by hidden interface controls. State-changing API calls also require a session CSRF token. API requests are recorded in the `audit_events` table without storing request bodies; administrators can retrieve recent events from `/api/audit`. The audit table is stored in the selected database and is not tamper-proof or a sufficient production audit system by itself.

The existing staff database is migrated on startup: previous non-admin accounts are assigned the restricted receptionist role. Administrators should review each account and assign the correct role before use. Back up the database before upgrading.
