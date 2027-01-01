'use strict';

/**
 * DTI ERP - zero-dependency Node.js server.
 * Storage: SQLite (node:sqlite), Auth: scrypt + HttpOnly session cookies.
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');
const DB_PATH = process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : path.join(DATA_DIR, 'erp.db');

const ADMIN_LOGIN_ID = process.env.ERP_ADMIN_ID || 'dtitechnologiespvtltd';
const ADMIN_PASSWORD = process.env.ERP_ADMIN_PASSWORD || 'DTI_tech@123';
const ADMIN_NAME = 'DTI Admin';

const SESSION_COOKIE = 'dti_session';
const SESSION_TTL_SHORT = 12 * 60 * 60 * 1000; // 12 hours
const SESSION_TTL_LONG = 30 * 24 * 60 * 60 * 1000; // 30 days
const MAX_AMOUNT_PAISE = 9_999_999_999_999; // ₹99,99,99,99,999.99
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 15;

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

/* ------------------------------------------------------------------ */
/* Schema + seed                                                       */
/* ------------------------------------------------------------------ */

db.exec(`
  CREATE TABLE IF NOT EXISTS app_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    login_id TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'Administrator',
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_name TEXT NOT NULL,
    client_name TEXT NOT NULL,
    full_payment INTEGER NOT NULL CHECK (full_payment > 0),
    paid INTEGER NOT NULL DEFAULT 0 CHECK (paid >= 0 AND paid <= full_payment),
    is_sample INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_projects_created ON projects(created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at);
`);

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

function verifyPassword(password, stored) {
  try {
    const [scheme, salt, hashHex] = String(stored).split('$');
    if (scheme !== 'scrypt' || !salt || !hashHex) return false;
    const expected = Buffer.from(hashHex, 'hex');
    const actual = crypto.scryptSync(password, salt, expected.length);
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

const DEMO_PROJECTS = [
  ['Website Redesign & Development', 'Aarav Mehta', 45000000, 30000000, 12],
  ['Mobile App - iOS & Android', 'Priya Sharma', 87500000, 87500000, 9],
  ['Cloud Migration & DevOps', 'Rohan Verma', 62000000, 15000000, 6],
  ['ERP Module Customisation', 'Ananya Iyer', 24000000, 0, 3],
  ['Brand Identity & UI Kit', 'Karan Malhotra', 18000000, 18000000, 1],
];

function seedDemoProjects() {
  const now = Date.now();
  const insert = db.prepare(`
    INSERT INTO projects (project_name, client_name, full_payment, paid, is_sample, created_at, updated_at)
    VALUES (?, ?, ?, ?, 1, ?, ?)
  `);
  for (const [projectName, clientName, full, paid, daysAgo] of DEMO_PROJECTS) {
    const stamp = new Date(now - daysAgo * 24 * 60 * 60 * 1000).toISOString();
    insert.run(projectName, clientName, full, paid, stamp, stamp);
  }
}

function initDatabase() {
  const userCount = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
  if (userCount === 0) {
    db.prepare(`
      INSERT INTO users (login_id, display_name, role, password_hash, created_at)
      VALUES (?, ?, 'Administrator', ?, ?)
    `).run(ADMIN_LOGIN_ID, ADMIN_NAME, hashPassword(ADMIN_PASSWORD), new Date().toISOString());
  }

  const seeded = db.prepare("SELECT value FROM app_meta WHERE key = 'demo_seeded'").get();
  if (!seeded) {
    const projectCount = db.prepare('SELECT COUNT(*) AS count FROM projects').get().count;
    if (projectCount === 0 && process.env.SEED_DEMO !== 'false') {
      seedDemoProjects();
    }
    db.prepare("INSERT INTO app_meta (key, value) VALUES ('demo_seeded', '1')").run();
  }
}

initDatabase();

/* ------------------------------------------------------------------ */
/* Prepared statements                                                 */
/* ------------------------------------------------------------------ */

const stmt = {
  findUserByLogin: db.prepare('SELECT * FROM users WHERE login_id = ? COLLATE NOCASE'),
  insertSession: db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'),
  deleteSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
  deleteExpiredSessions: db.prepare('DELETE FROM sessions WHERE expires_at <= ?'),
  findSession: db.prepare(`
    SELECT s.token_hash, s.expires_at, u.id, u.login_id, u.display_name, u.role
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ?
  `),
  listProjects: db.prepare('SELECT * FROM projects ORDER BY created_at DESC, id DESC'),
  getProject: db.prepare('SELECT * FROM projects WHERE id = ?'),
  insertProject: db.prepare(`
    INSERT INTO projects (project_name, client_name, full_payment, paid, is_sample, created_at, updated_at)
    VALUES (?, ?, ?, ?, 0, ?, ?)
  `),
  updateProject: db.prepare(`
    UPDATE projects SET project_name = ?, client_name = ?, full_payment = ?, paid = ?, updated_at = ?
    WHERE id = ?
  `),
  deleteProject: db.prepare('DELETE FROM projects WHERE id = ?'),
};

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function toProject(row) {
  const balancePaise = row.full_payment - row.paid;
  const status = balancePaise === 0 ? 'paid' : row.paid === 0 ? 'unpaid' : 'partial';
  return {
    id: row.id,
    projectName: row.project_name,
    name: row.client_name,
    fullPaymentPaise: row.full_payment,
    paidPaise: row.paid,
    balancePaise,
    status,
    isSample: Boolean(row.is_sample),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toUser(row) {
  return {
    id: row.id,
    loginId: row.login_id,
    displayName: row.display_name,
    role: row.role,
  };
}

function validateProject(body) {
  const errors = {};
  const projectName = typeof body.projectName === 'string'
    ? body.projectName.trim().replace(/\s+/g, ' ')
    : '';
  const name = typeof body.name === 'string'
    ? body.name.trim().replace(/\s+/g, ' ')
    : '';
  const fullPaymentPaise = body.fullPaymentPaise;
  const paidPaise = body.paidPaise === undefined ? 0 : body.paidPaise;

  if (!projectName) {
    errors.projectName = 'Project name is required.';
  } else if (projectName.length > 80) {
    errors.projectName = 'Project name must be 80 characters or fewer.';
  }

  if (!name) {
    errors.name = 'Name is required.';
  } else if (name.length > 80) {
    errors.name = 'Name must be 80 characters or fewer.';
  }

  if (!Number.isSafeInteger(fullPaymentPaise) || fullPaymentPaise <= 0) {
    errors.fullPaymentPaise = 'Enter a full payment amount greater than 0.';
  } else if (fullPaymentPaise > MAX_AMOUNT_PAISE) {
    errors.fullPaymentPaise = 'Full payment amount is too large.';
  }

  if (!Number.isSafeInteger(paidPaise) || paidPaise < 0) {
    errors.paidPaise = 'Enter a valid paid amount (0 or more).';
  } else if (Number.isSafeInteger(fullPaymentPaise) && fullPaymentPaise > 0 && paidPaise > fullPaymentPaise) {
    errors.paidPaise = 'Paid amount cannot exceed the full payment.';
  }

  return {
    errors,
    data: { projectName, name, fullPaymentPaise, paidPaise },
  };
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function sendError(res, status, message, extra = {}) {
  sendJson(res, status, { error: message, ...extra });
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let done = false;
    const fail = (status, message) => {
      if (done) return;
      done = true;
      reject(Object.assign(new Error(message), { status }));
    };

    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 100 * 1024) {
        fail(413, 'Request body is too large.');
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      if (!chunks.length) return resolve({});
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return reject(Object.assign(new Error('Invalid request body.'), { status: 400 }));
        }
        resolve(parsed);
      } catch {
        reject(Object.assign(new Error('Invalid JSON body.'), { status: 400 }));
      }
    });
    req.on('error', () => fail(400, 'Could not read request body.'));
  });
}

function parseCookies(req) {
  const header = req.headers.cookie;
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    const raw = part.slice(index + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(raw);
    } catch {
      out[key] = raw;
    }
  }
  return out;
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function buildSessionCookie(token, maxAgeSeconds) {
  let cookie = `${SESSION_COOKIE}=${token}; HttpOnly; Path=/; SameSite=Lax`;
  if (maxAgeSeconds) cookie += `; Max-Age=${maxAgeSeconds}`;
  if (process.env.COOKIE_SECURE === 'true') cookie += '; Secure';
  return cookie;
}

function getAuth(req) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (!token) return null;
  const tokenHash = hashToken(token);
  const row = stmt.findSession.get(tokenHash);
  if (!row) return null;
  if (row.expires_at <= Date.now()) {
    stmt.deleteSession.run(tokenHash);
    return null;
  }
  return { userRow: row, user: toUser(row), tokenHash };
}

function clientIp(req) {
  return req.socket.remoteAddress || 'unknown';
}

function isSameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

function parseId(raw) {
  if (!/^\d+$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/* ------------------------------------------------------------------ */
/* Login rate limiting                                                 */
/* ------------------------------------------------------------------ */

const loginAttempts = new Map();

function getAttempt(ip) {
  const current = loginAttempts.get(ip);
  if (!current || current.resetAt <= Date.now()) {
    const fresh = { count: 0, resetAt: Date.now() + LOGIN_WINDOW_MS };
    loginAttempts.set(ip, fresh);
    return fresh;
  }
  return current;
}

function recordFailure(ip) {
  const attempt = getAttempt(ip);
  attempt.count += 1;
  if (loginAttempts.size > 5000) loginAttempts.clear();
}

// A throwaway hash keeps timing consistent when a login ID does not exist.
const DUMMY_HASH = hashPassword(crypto.randomBytes(18).toString('hex'));

/* ------------------------------------------------------------------ */
/* API handlers                                                        */
/* ------------------------------------------------------------------ */

async function handleLogin(req, res) {
  const ip = clientIp(req);
  const attempt = getAttempt(ip);
  if (attempt.count >= LOGIN_MAX_FAILURES) {
    const minutes = Math.max(1, Math.ceil((attempt.resetAt - Date.now()) / 60000));
    return sendError(res, 429, `Too many sign-in attempts. Please try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`);
  }

  const body = await readJson(req);
  const loginId = typeof body.loginId === 'string' ? body.loginId.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const remember = body.remember === true;

  if (!loginId || !password) {
    return sendError(res, 400, 'Please enter your login ID and password.');
  }
  if (loginId.length > 120 || password.length > 200) {
    recordFailure(ip);
    return sendError(res, 401, 'Invalid login ID or password. Please try again.');
  }

  const userRow = stmt.findUserByLogin.get(loginId);
  const valid = verifyPassword(password, userRow ? userRow.password_hash : DUMMY_HASH);
  if (!userRow || !valid) {
    recordFailure(ip);
    return sendError(res, 401, 'Invalid login ID or password. Please try again.');
  }

  loginAttempts.delete(ip);
  stmt.deleteExpiredSessions.run(Date.now());

  const token = crypto.randomBytes(32).toString('hex');
  const ttl = remember ? SESSION_TTL_LONG : SESSION_TTL_SHORT;
  stmt.insertSession.run(hashToken(token), userRow.id, Date.now() + ttl, Date.now());
  res.setHeader('Set-Cookie', buildSessionCookie(token, remember ? Math.floor(ttl / 1000) : 0));

  return sendJson(res, 200, { user: toUser(userRow) });
}

async function handleLogout(req, res) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (token) stmt.deleteSession.run(hashToken(token));
  res.setHeader('Set-Cookie', buildSessionCookie('', 0));
  return sendJson(res, 200, { success: true });
}

async function handleCreateProject(req, res, auth) {
  const body = await readJson(req);
  const { errors, data } = validateProject(body);
  if (Object.keys(errors).length) {
    return sendError(res, 422, 'Please fix the highlighted fields.', { fields: errors });
  }

  const now = new Date().toISOString();
  const result = stmt.insertProject.run(
    data.projectName,
    data.name,
    data.fullPaymentPaise,
    data.paidPaise,
    now,
    now
  );
  const row = stmt.getProject.get(Number(result.lastInsertRowid));
  return sendJson(res, 201, { project: toProject(row) });
}

async function handleUpdateProject(req, res, id) {
  const existing = stmt.getProject.get(id);
  if (!existing) return sendError(res, 404, 'Project not found. It may have been deleted.');

  const body = await readJson(req);
  const { errors, data } = validateProject(body);
  if (Object.keys(errors).length) {
    return sendError(res, 422, 'Please fix the highlighted fields.', { fields: errors });
  }

  stmt.updateProject.run(
    data.projectName,
    data.name,
    data.fullPaymentPaise,
    data.paidPaise,
    new Date().toISOString(),
    id
  );
  return sendJson(res, 200, { project: toProject(stmt.getProject.get(id)) });
}

async function handleApi(req, res, url) {
  const { pathname } = url;
  const method = req.method || 'GET';

  if (method !== 'GET' && method !== 'HEAD' && !isSameOrigin(req)) {
    return sendError(res, 403, 'Cross-origin requests are not allowed.');
  }

  if (pathname === '/api/auth/login' && method === 'POST') return handleLogin(req, res);
  if (pathname === '/api/auth/logout' && method === 'POST') return handleLogout(req, res);

  const auth = getAuth(req);

  if (pathname === '/api/auth/me' && method === 'GET') {
    if (!auth) return sendError(res, 401, 'Not signed in.');
    return sendJson(res, 200, { user: auth.user });
  }

  // Every other API route requires a valid session.
  if (!auth) return sendError(res, 401, 'Your session has expired. Please sign in again.');

  if (pathname === '/api/projects' && method === 'GET') {
    const projects = stmt.listProjects.all().map(toProject);
    return sendJson(res, 200, { projects });
  }

  if (pathname === '/api/projects' && method === 'POST') {
    return handleCreateProject(req, res, auth);
  }

  const projectMatch = pathname.match(/^\/api\/projects\/([^/]+)$/);
  if (projectMatch) {
    const id = parseId(projectMatch[1]);
    if (!id) return sendError(res, 404, 'Project not found.');
    if (method === 'PUT' || method === 'PATCH') return handleUpdateProject(req, res, id);
    if (method === 'DELETE') {
      const existing = stmt.getProject.get(id);
      if (!existing) return sendError(res, 404, 'Project not found. It may have already been deleted.');
      stmt.deleteProject.run(id);
      return sendJson(res, 200, { success: true, id });
    }
    res.setHeader('Allow', 'PUT, DELETE');
    return sendError(res, 405, 'Method not allowed.');
  }

  return sendError(res, 404, 'API route not found.');
}

/* ------------------------------------------------------------------ */
/* Static files                                                        */
/* ------------------------------------------------------------------ */

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
};

function serveStatic(req, res, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return sendError(res, 400, 'Bad request.');
  }
  if (decoded.includes('\0')) return sendError(res, 400, 'Bad request.');

  let rel = decoded === '/' ? '/index.html' : decoded;
  const filePath = path.resolve(PUBLIC_DIR, '.' + rel);
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep)) {
    return sendError(res, 403, 'Forbidden.');
  }

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('404 - Not found');
    }
    const ext = path.extname(filePath).toLowerCase();
    const type = MIME_TYPES[ext] || 'application/octet-stream';
    const isFont = ext === '.woff2' || ext === '.woff';
    const cache = isFont ? 'public, max-age=31536000, immutable' : 'no-cache';
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': stat.size,
      'Cache-Control': cache,
    });
    if (req.method === 'HEAD') return res.end();
    const stream = fs.createReadStream(filePath);
    stream.on('error', () => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
    stream.pipe(res);
  });
}

/* ------------------------------------------------------------------ */
/* HTTP server                                                         */
/* ------------------------------------------------------------------ */

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data:; font-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
  );

  let url;
  try {
    url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  } catch {
    return sendError(res, 400, 'Bad request.');
  }

  try {
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
    } else if (req.method === 'GET' || req.method === 'HEAD') {
      serveStatic(req, res, url.pathname);
    } else {
      res.setHeader('Allow', 'GET, HEAD');
      sendError(res, 405, 'Method not allowed.');
    }
  } catch (error) {
    if (res.headersSent) {
      res.end();
      return;
    }
    const status = Number.isInteger(error && error.status) ? error.status : 500;
    if (status >= 500) console.error('[server error]', error);
    sendError(res, status, status >= 500 ? 'Something went wrong on the server. Please try again.' : error.message);
  }
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use. Try: set PORT=3001 && npm start`);
  } else {
    console.error('[server error]', error);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log('');
  console.log('  DTI ERP is running');
  console.log(`  Local URL : http://localhost:${PORT}`);
  console.log(`  Database  : ${DB_PATH}`);
  console.log('');
});

function shutdown() {
  server.close(() => {
    try { db.close(); } catch { /* ignore */ }
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 1500).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
