import bcrypt from 'bcryptjs';
import { getSql } from '../../lib/db.js';
import { handleCors, parseJsonBody } from '../../lib/cors.js';
import { requireAuth } from '../../lib/auth.js';

export default async function handler(req, res) {
  if (handleCors(req, res)) return;

  const actor = await requireAuth(req, res);
  if (!actor) return;

  try {
    const sql = getSql();

    if (req.method === 'GET') {
      const users = await sql`
        SELECT id, username, created_at
        FROM admin_users
        ORDER BY id DESC
      `;
      res.setHeader('Cache-Control', 'private, no-store');
      return res.status(200).json({ users });
    }

    if (req.method === 'POST') {
      const payload = parseJsonBody(req);
      const username = String(payload.username || '').trim();
      const password = String(payload.password || '');

      if (username.length < 2) {
        return res.status(400).json({ error: 'Username must be at least 2 characters' });
      }
      if (password.length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters' });
      }

      const passwordHash = await bcrypt.hash(password, 10);
      try {
        const created = await sql`
          INSERT INTO admin_users (username, password_hash)
          VALUES (${username}, ${passwordHash})
          RETURNING id, username, created_at
        `;
        return res.status(201).json({
          success: true,
          message: 'User created',
          user: created[0],
        });
      } catch (err) {
        if (err?.code === '23505' || String(err?.message || '').toLowerCase().includes('duplicate')) {
          return res.status(409).json({ error: 'Username already exists' });
        }
        throw err;
      }
    }

    if (req.method === 'DELETE') {
      const payload = parseJsonBody(req);
      const targetId = Number.parseInt(String(req.query?.id ?? payload.id ?? ''), 10);
      if (!Number.isInteger(targetId) || targetId <= 0) {
        return res.status(400).json({ error: 'Valid user ID is required' });
      }
      if (targetId === actor.id) {
        return res.status(400).json({ error: 'You cannot delete your own active admin account' });
      }

      const deleted = await sql`
        DELETE FROM admin_users
        WHERE id = ${targetId}
        RETURNING id
      `;
      if (deleted.length === 0) {
        return res.status(404).json({ error: 'User not found' });
      }
      return res.status(200).json({ success: true, id: deleted[0].id });
    }

    res.setHeader('Allow', ['GET', 'POST', 'DELETE']);
    return res.status(405).json({ error: `Method ${req.method} not allowed` });
  } catch (error) {
    console.error('Admin users API error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}
