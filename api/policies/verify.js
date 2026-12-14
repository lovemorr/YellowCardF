import { neon } from '@neondatabase/serverless';
import { handleCors } from '../_cors.js';
import { verifyYellowCardPolicy } from '../_policies-service.js';

const sql = neon(process.env.DATABASE_URL);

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
    const { status, body } = await verifyYellowCardPolicy(sql, yellow_card_number);
    res.setHeader('Cache-Control', 'public, max-age=10, stale-while-revalidate=30');
    return res.status(status).json(body);
  } catch (error) {
    console.error('API Error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}
