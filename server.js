import express from 'express';
import { neon } from '@neondatabase/serverless';
import bcrypt from 'bcryptjs';
import { SignJWT, jwtVerify } from 'jose';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import 'dotenv/config';
import {
  checkYellowCardExistence,
  getLatestNbContact,
  getPoliciesForQrExport,
  getPoliciesPaginated,
  getPoliciesSummary,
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

app.post('/api/auth/register', authMiddleware, async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'Username and password required' });

  try {
    const passwordHash = await bcrypt.hash(password, 10);
    await sql`INSERT INTO admin_users (username, password_hash) VALUES (${username}, ${passwordHash})`;
    res.json({ success: true, message: 'User created' });
  } catch (err) {
    if (err.message.includes('duplicate')) {
      return res.status(400).json({ error: 'Username already exists' });
    }
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Policy routes
app.get('/api/policies', async (req, res) => {
  try {
    const { summary, fields, page, limit, search, full } = req.query || {};

    if (summary === 'true' || summary === '1') {
      const data = await getPoliciesSummary(sql);
      return res.json(data);
    }

    if (fields === 'qr') {
      const rows = await getPoliciesForQrExport(sql);
      return res.json(rows);
    }

    if (page !== undefined || limit !== undefined || search !== undefined) {
      const data = await getPoliciesPaginated(sql, {
        page,
        limit,
        search,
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
  const p = req.body;
  try {
    // Auto-Increment Serial Number Logic
    const lastSerialResult = await sql`
      SELECT serial_number FROM yellow_card_policies 
      WHERE serial_number IS NOT NULL 
      ORDER BY id DESC LIMIT 1
    `;

    let nextSerialInt;
    if (lastSerialResult.length === 0 || !lastSerialResult[0].serial_number) {
      // First time: Start from User Provided Seed (Last was 0066173 -> Start at 0066174)
      nextSerialInt = 66174;
      console.log(`First run: No serial found. Starting at: ${nextSerialInt}`);
    } else {
      // Increment
      try {
        const lastVal = parseInt(lastSerialResult[0].serial_number.replace(/\D/g, ''));
        nextSerialInt = lastVal + 1;
      } catch (e) {
        nextSerialInt = 66174; // Fallback
      }
    }

    // Format as 7 digits with leading zeros (e.g. 0066174)
    const nextSerialStr = nextSerialInt.toString().padStart(7, '0');

    const result = await sql`
      INSERT INTO yellow_card_policies (
        yellow_card_number, pic_name, policy_number, issued_on, issued_timestamp,
        valid_from, valid_upto, customer_name, vehicle_make, vehicle_reg_number,
        countries_covered, vehicle_engine_number, vehicle_chassis_number,
        vehicle_color, no_of_seats, issuing_nb_contact, secretariat_contact,
        vehicle_type, vehicle_usage, customer_address, insurer_address,
        financial_premium, financial_tax, financial_total, serial_number
      ) VALUES (
        ${p.yellow_card_number}, ${p.pic_name}, ${p.policy_number}, ${p.issued_on}, ${p.issued_timestamp},
        ${p.valid_from}, ${p.valid_upto}, ${p.customer_name}, ${p.vehicle_make}, ${p.vehicle_reg_number},
        ${p.countries_covered}, ${p.vehicle_engine_number}, ${p.vehicle_chassis_number},
        ${p.vehicle_color}, ${p.no_of_seats}, ${p.issuing_nb_contact}, ${p.secretariat_contact},
        ${p.vehicle_type}, ${p.vehicle_usage}, ${p.customer_address}, ${p.insurer_address},
        ${p.financial_premium}, ${p.financial_tax}, ${p.financial_total}, ${nextSerialStr}
      ) RETURNING *
    `;
    res.status(201).json(result[0]);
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
  const p = req.body;
  try {
    const result = await sql`
      UPDATE yellow_card_policies SET
        yellow_card_number = ${p.yellow_card_number}, pic_name = ${p.pic_name},
        policy_number = ${p.policy_number}, issued_on = ${p.issued_on},
        issued_timestamp = ${p.issued_timestamp}, valid_from = ${p.valid_from},
        valid_upto = ${p.valid_upto}, customer_name = ${p.customer_name},
        vehicle_make = ${p.vehicle_make}, vehicle_reg_number = ${p.vehicle_reg_number},
        countries_covered = ${p.countries_covered}, vehicle_engine_number = ${p.vehicle_engine_number},
        vehicle_chassis_number = ${p.vehicle_chassis_number}, vehicle_color = ${p.vehicle_color},
        no_of_seats = ${p.no_of_seats}, issuing_nb_contact = ${p.issuing_nb_contact},
        secretariat_contact = ${p.secretariat_contact}, vehicle_type = ${p.vehicle_type},
        vehicle_usage = ${p.vehicle_usage}, customer_address = ${p.customer_address},
        insurer_address = ${p.insurer_address}, financial_premium = ${p.financial_premium},
        financial_tax = ${p.financial_tax}, financial_total = ${p.financial_total}
      WHERE id = ${req.params.id} RETURNING *
    `;
    if (result.length === 0) return res.status(404).json({ error: 'Not found' });
    res.json(result[0]);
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
