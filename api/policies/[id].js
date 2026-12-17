import { getSql } from '../../lib/db.js';
import { handleCors, parseJsonBody } from '../../lib/cors.js';
import { requireAuth } from '../../lib/auth.js';
import { updatePolicyRecord } from '../../lib/policies-service.js';

export default async function handler(req, res) {
  if (handleCors(req, res)) return;

  const numericId = Number.parseInt(String(req.query?.id ?? ''), 10);
  if (!Number.isInteger(numericId) || numericId <= 0) {
    return res.status(400).json({ error: 'Valid numeric policy ID is required' });
  }

  try {
    if (req.method === 'GET') {
      const sql = getSql();
      const result = await sql`SELECT * FROM yellow_card_policies WHERE id = ${numericId} LIMIT 1`;
      if (result.length === 0) {
        return res.status(404).json({ error: 'Policy not found' });
      }
      res.setHeader('Cache-Control', 'private, no-store');
      return res.status(200).json(result[0]);
    }

    if (req.method === 'PUT') {
      const actor = await requireAuth(req, res);
      if (!actor) return;

      const sql = getSql();
      const { status, body } = await updatePolicyRecord(sql, numericId, parseJsonBody(req));
      return res.status(status).json(body);
    }

    if (req.method === 'DELETE') {
      const actor = await requireAuth(req, res);
      if (!actor) return;

      const sql = getSql();
      const result = await sql`
        DELETE FROM yellow_card_policies
        WHERE id = ${numericId}
        RETURNING id
      `;
      if (result.length === 0) {
        return res.status(404).json({ error: 'Policy not found' });
      }
      return res.status(200).json({ message: 'Policy deleted', id: result[0].id });
    }

    res.setHeader('Allow', ['GET', 'PUT', 'DELETE']);
    return res.status(405).json({ error: `Method ${req.method} not allowed` });
  } catch (error) {
    console.error('API Error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}
