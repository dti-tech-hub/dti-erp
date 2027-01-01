# DTI ERP — Project & Payment Workspace

A complete, self-contained ERP web app for **DTI Technologies Pvt. Ltd.** to store project details — project name, client/contact name, full payment, paid amount and an auto-calculated balance amount — behind a secure login.

Built with zero npm dependencies: a small Node.js HTTP server, SQLite (`node:sqlite`) for storage and a vanilla ES-module frontend with self-hosted fonts.

## Quick start

Requirements: **Node.js 22.5 or newer** (uses the built-in `node:sqlite` module).

```powershell
node server.js
```

or

```powershell
npm start
```

Then open **http://localhost:3000** in your browser.

### Sign in

| Field | Value |
| --- | --- |
| Login ID (Email / Login ID) | `dtitechnologiespvtltd` |
| Password | `DTI_tech@123` |

The login ID is a literal username, not an email address. The password is stored as a salted `scrypt` hash — never in plain text.

## What's included

- **Secure login** — scrypt-hashed password, HttpOnly session cookie (`dti_session`), 12-hour sessions (30 days with "Keep me signed in"), login rate limiting (15 failed attempts per 15 minutes per IP) and same-origin protection on mutations.
- **Overview dashboard** — greeting, portfolio stats (total projects, total contract value, total collected, outstanding balance), recent projects, payment collection donut, top pending payments.
- **Project ledger** — search by project name, client name or project code; filter by payment status (All, Payment due, Unpaid, Partial, Paid); sort; paginate (8 per page); edit and delete.
- **Add / Edit dialogs** — validated form with a **live balance preview** (`Full Payment − Paid`) that updates as you type.
- **Balance amount** — always calculated automatically, never entered by hand:
  - `Balance = Full Payment − Paid`
  - Status is derived: **Paid** (balance 0), **Partial** (some paid, balance remaining), **Unpaid** (nothing paid yet).
- **Responsive design** — desktop sidebar, mobile drawer navigation, card layout for the ledger on small screens, keyboard-friendly dialogs and toasts.
- **Sample data** — on first run, 5 sample projects are seeded so you can explore the app immediately. They are marked with a small "Sample" tag and can be edited or deleted; they are not re-created once deleted.

## Project structure

```
erp system/
├── server.js              # Node HTTP server, REST API, SQLite storage, auth
├── package.json
├── data/
│   └── erp.db             # SQLite database (created on first run)
└── public/
    ├── index.html         # Login + workspace shell
    ├── assets/            # Favicon + self-hosted fonts
    ├── css/               # base.css, login.css, app.css, ledger.css
    └── js/
        ├── main.js        # Boot, session check, login form
        ├── app.js         # Workspace controller, routing, shell events
        ├── render.js      # View templates (overview + ledger)
        ├── modals.js      # Add/Edit project + delete confirmation dialogs
        ├── toast.js       # Toast notifications
        ├── api.js         # fetch wrapper
        ├── icons.js       # Inline SVG icons
        └── utils.js       # INR formatting, parsing, validation, summaries
```

## API reference

All endpoints except `POST /api/auth/login` and `POST /api/auth/logout` require a valid session cookie. Amounts are sent and returned as integer **paise** (₹1 = 100 paise).

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/api/auth/login` | Body `{ loginId, password, remember }` → `{ user }` + session cookie |
| `POST` | `/api/auth/logout` | Clears session → `{ success: true }` |
| `GET` | `/api/auth/me` | Current user or `401` |
| `GET` | `/api/projects` | `{ projects: [...] }` newest first |
| `POST` | `/api/projects` | Body `{ projectName, name, fullPaymentPaise, paidPaise }` → `201 { project }` |
| `PUT` | `/api/projects/:id` | Same body → `{ project }` |
| `DELETE` | `/api/projects/:id` | → `{ success: true, id }` |

A project is returned as:

```json
{
  "id": 1,
  "projectName": "Website Redesign & Development",
  "name": "Aarav Mehta",
  "fullPaymentPaise": 45000000,
  "paidPaise": 30000000,
  "balancePaise": 15000000,
  "status": "partial",
  "isSample": true,
  "createdAt": "2026-01-01T00:00:00.000Z",
  "updatedAt": "2026-01-01T00:00:00.000Z"
}
```

Validation rules: project name and name are required (1–80 characters); full payment must be greater than 0; paid must be 0 or more and cannot exceed the full payment. Invalid requests return `422` with `{ error, fields }`.

## Configuration

Environment variables (all optional):

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `HOST` | `127.0.0.1` | Interface to bind (set `0.0.0.0` to allow LAN access) |
| `DATA_DIR` | `./data` | Directory for the database |
| `DB_PATH` | `./data/erp.db` | Explicit path to the SQLite file |
| `SEED_DEMO` | `true` | Set to `false` to skip seeding the 5 sample projects on a fresh database |
| `ERP_ADMIN_ID` | `dtitechnologiespvtltd` | Admin login ID created on first run |
| `ERP_ADMIN_PASSWORD` | `DTI_tech@123` | Admin password created on first run |
| `COOKIE_SECURE` | `false` | Set to `true` when serving over HTTPS |

Example (PowerShell):

```powershell
$env:PORT=8080; node server.js
```

> Note: the admin account and sample projects are created only when the database is first initialised. Changing `ERP_ADMIN_ID` / `ERP_ADMIN_PASSWORD` later does not modify an existing database — delete `data/erp.db` (or point `DB_PATH` at a new file) to start fresh.

## Backup & reset

- **Backup:** stop the server and copy `data/erp.db` (and any `erp.db-wal` / `erp.db-shm` files if present).
- **Reset everything:** stop the server and delete the `data/` folder. The next start recreates the database, admin account and sample projects.
