# Clinic database files

The Flask server creates its SQLite databases in this folder:

- `hospital_records.sqlite3` — patient, appointment, billing, and inventory records
- `staff_accounts.sqlite3` — staff accounts and password hashes
- `hospital_data.json` — legacy sample data imported once when the records database is first initialized

Back up the SQLite files to preserve local records. These sample databases are for local development only and must not be used for real patient information.
