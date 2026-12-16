import express from 'express';
import { neon } from '@neondatabase/serverless';
import bcrypt from 'bcryptjs';
import { SignJWT, jwtVerify } from 'jose';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import 'dotenv/config';
import {
  checkYellowCardExistence,
  createPolicyRecord,
  deletePoliciesBatch,
  getLatestNbContact,
  getPoliciesForQrExport,
  getPoliciesPaginated,
  getPoliciesSummary,
  updatePolicyRecord,
  verifyYellowCardPolicy,
} from './lib/policies-service.js';

const app = express();
const PORT = 3000;
const sql = neon(process.env.DATABASE_URL);

// Middleware
app.use(cors({ origin: true, credentials: true }));
app.use(express.json());
app.use(cookieParser());
app.use(express.static('public'));
app.use(express.static('.'));

// Auth middleware
async function authMiddleware(req, res, next) {
  const token = req.cookies.token;
  if (!token) return res.status(401).json({ error: 'Not authenticated' });

  try {
    const secret = new TextEncoder().encode(process.env.JWT_SECRET);
    const { payload } = await jwtVerify(token, secret);
    req.user = payload;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid token' });
  }
}

// Auth routes
app.post('/api/auth/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'Username and password required' });

  try {
    const result = await sql`SELECT * FROM admin_users WHERE username = ${username}`;
    if (result.length === 0) return res.status(401).json({ error: 'Invalid credentials' });

    const user = result[0];
    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) return res.status(401).json({ error: 'Invalid credentials' });

    const secret = new TextEncoder().encode(process.env.JWT_SECRET);
    const token = await new SignJWT({ userId: user.id, username: user.username })
      .setProtectedHeader({ alg: 'HS256' })
      .setExpirationTime('24h')
      .sign(secret);

    res.cookie('token', token, { httpOnly: true, maxAge: 86400000 });
    res.json({ success: true, user: { id: user.id, username: user.username } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/auth/logout', (req, res) => {
  res.clearCookie('token');
  res.json({ success: true });
});

app.get('/api/auth/me', authMiddleware, (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  res.json({ user: { id: req.user.userId, username: req.user.username } });
});

app.get('/api/auth/users', authMiddleware, async (req, res) => {
  try {
    const users = await sql`SELECT id, username, created_at FROM admin_users ORDER BY id DESC`;
    res.json({ users });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.delete('/api/auth/users', authMiddleware, async (req, res) => {
  const targetId = Number.parseInt(String(req.query?.id ?? req.body?.id ?? ''), 10);
  if (!Number.isInteger(targetId) || targetId <= 0) {
    return res.status(400).json({ error: 'Valid user ID required' });
  }
  if (targetId === Number(req.user.userId)) {
    return res.status(400).json({ error: 'Cannot delete active admin user' });
  }
  try {
    const deleted = await sql`DELETE FROM admin_users WHERE id = ${targetId} RETURNING id`;
    if (deleted.length === 0) return res.status(404).json({ error: 'User not found' });
    res.json({ success: true, id: deleted[0].id });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/auth/register', authMiddleware, async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'Username and password required' });

  try {
    const passwordHash = await bcrypt.hash(password, 10);
    const created = await sql`
      INSERT INTO admin_users (username, password_hash)
      VALUES (${username.trim()}, ${passwordHash})
      RETURNING id, username, created_at
    `;
    res.status(201).json({ success: true, message: 'User created', user: created[0] });
  } catch (err) {
    if (err?.code === '23505' || err.message.includes('duplicate')) {
      return res.status(409).json({ error: 'Username already exists' });
    }
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Policy routes
app.get('/api/policies', async (req, res) => {
  try {
    const { summary, fields, page, limit, search, prefix, sort, full, ids } = req.query || {};

    if (summary === 'true' || summary === '1') {
      const data = await getPoliciesSummary(sql);
      return res.json(data);
    }

    if (fields === 'qr' || fields === 'export') {
      const rows = await getPoliciesForQrExport(sql, {
        prefix,
        search,
        limit,
        ids,
        includeAllFields: fields === 'export',
      });
      return res.json(rows);
    }

    if (page !== undefined || limit !== undefined || search !== undefined || prefix !== undefined || sort !== undefined) {
      const data = await getPoliciesPaginated(sql, {
        page,
        limit,
        search,
        prefix,
        sort,
        full: full === 'true' || full === '1',
      });
      return res.json(data);
    }

    const policies = await sql`SELECT * FROM yellow_card_policies ORDER BY id DESC`;
    res.json(policies);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/policies', authMiddleware, async (req, res) => {
  try {
    const { status, body } = await createPolicyRecord(sql, req.body);
    res.status(status).json(body);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.delete('/api/policies', authMiddleware, async (req, res) => {
  try {
    const { status, body } = await deletePoliciesBatch(sql, req.body?.ids ?? req.query?.ids);
    res.status(status).json(body);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.get('/api/policies/verify', async (req, res) => {
  const { yellow_card_number } = req.query;
  if (!yellow_card_number) return res.status(400).json({ error: 'yellow_card_number required' });

  try {
    const { status, body } = await verifyYellowCardPolicy(sql, yellow_card_number);
    res.setHeader('Cache-Control', 'public, max-age=15, s-maxage=60, stale-while-revalidate=300');
    res.status(status).json(body);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.get('/api/policies/check', async (req, res) => {
  const { yellow_card_number, yellow_card_numbers } = req.query;
  if (!yellow_card_number && !yellow_card_numbers) {
    return res.status(400).json({ error: 'yellow_card_number or yellow_card_numbers required' });
  }

  try {
    const data = await checkYellowCardExistence(sql, {
      yellowCardNumber: yellow_card_number,
      yellowCardNumbers: yellow_card_numbers,
    });
    res.json(data);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.get('/api/policies/nb-contact', async (req, res) => {
  const { prefix } = req.query;
  if (!prefix || prefix.length < 2) return res.status(400).json({ error: 'Country prefix required (min 2 characters)' });

  try {
    const issuing_nb_contact = await getLatestNbContact(sql, prefix);
    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=600, stale-while-revalidate=1200');
    res.json({ issuing_nb_contact });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.get('/api/policies/:id', async (req, res) => {
  try {
    const result = await sql`SELECT * FROM yellow_card_policies WHERE id = ${req.params.id} LIMIT 1`;
    if (result.length === 0) return res.status(404).json({ error: 'Not found' });
    res.json(result[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.put('/api/policies/:id', authMiddleware, async (req, res) => {
  try {
    const { status, body } = await updatePolicyRecord(sql, req.params.id, req.body);
    res.status(status).json(body);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.delete('/api/policies/:id', authMiddleware, async (req, res) => {
  try {
    const result = await sql`DELETE FROM yellow_card_policies WHERE id = ${req.params.id} RETURNING id`;
    if (result.length === 0) return res.status(404).json({ error: 'Not found' });
    res.json({ message: 'Deleted', id: result[0].id });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
  console.log(`Admin panel: http://localhost:${PORT}/admin.html`);
  console.log(`Generator: http://localhost:${PORT}/generator.html`);
});
