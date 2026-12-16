import { getSql } from '../../lib/db.js';
import { handleCors } from '../../lib/cors.js';
import { verifyYellowCardPolicy } from '../../lib/policies-service.js';

export default async function handler(req, res) {
  if (handleCors(req, res)) return;
  
  if (req.method !== 'GET') {
    res.setHeader('Allow', ['GET']);
    return res.status(405).json({ error: `Method ${req.method} not allowed` });
  }

  const { yellow_card_number } = req.query;

  if (!yellow_card_number) {
    return res.status(400).json({ error: 'yellow_card_number is required' });
  }

  try {
    const { status, body } = await verifyYellowCardPolicy(getSql, yellow_card_number);
    res.setHeader('Cache-Control', 'public, max-age=15, s-maxage=60, stale-while-revalidate=300');
    return res.status(status).json(body);
  } catch (error) {
    console.error('API Error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}
