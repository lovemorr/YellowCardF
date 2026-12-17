import { getSql } from '../../lib/db.js';
import { handleCors, parseJsonBody } from '../../lib/cors.js';
import { requireAuth } from '../../lib/auth.js';
import {
  createPolicyRecord,
  deletePoliciesBatch,
  getPoliciesForQrExport,
  getPoliciesPaginated,
  getPoliciesSummary,
} from '../../lib/policies-service.js';

export default async function handler(req, res) {
  if (handleCors(req, res)) return;

  try {
    if (req.method === 'GET') {
      const sql = getSql();
      const { summary, fields, page, limit, search, prefix, sort, full, ids } = req.query || {};

      if (summary === 'true' || summary === '1') {
        const data = await getPoliciesSummary(sql);
        res.setHeader('Cache-Control', 'private, no-cache');
        return res.status(200).json(data);
      }

      if (fields === 'qr' || fields === 'export') {
        const rows = await getPoliciesForQrExport(sql, {
          prefix,
          search,
          limit,
          ids,
          includeAllFields: fields === 'export',
        });
        res.setHeader('Cache-Control', 'private, no-cache');
        return res.status(200).json(rows);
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
        res.setHeader('Cache-Control', 'private, no-cache');
        return res.status(200).json(data);
      }

      const policies = await sql`SELECT * FROM yellow_card_policies ORDER BY id DESC`;
      return res.status(200).json(policies);
    }

    if (req.method === 'POST') {
      const actor = await requireAuth(req, res);
      if (!actor) return;

      const sql = getSql();
      const { status, body } = await createPolicyRecord(sql, parseJsonBody(req));
      return res.status(status).json(body);
    }

    if (req.method === 'DELETE') {
      const actor = await requireAuth(req, res);
      if (!actor) return;

      const sql = getSql();
      const payload = parseJsonBody(req);
      const { status, body } = await deletePoliciesBatch(sql, payload.ids ?? req.query?.ids);
      return res.status(status).json(body);
    }

    res.setHeader('Allow', ['GET', 'POST', 'DELETE']);
    return res.status(405).json({ error: `Method ${req.method} not allowed` });
  } catch (error) {
    console.error('API Error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}
