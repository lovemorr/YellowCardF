import { neon } from '@neondatabase/serverless';
import { handleCors } from '../_cors.js';
import { checkYellowCardExistence } from '../_policies-service.js';

const sql = neon(process.env.DATABASE_URL);

export default async function handler(req, res) {
  if (handleCors(req, res)) return;
  
  if (req.method !== 'GET') {
    res.setHeader('Allow', ['GET']);
    return res.status(405).json({ error: `Method ${req.method} not allowed` });
  }

  const { yellow_card_number, yellow_card_numbers } = req.query;

  if (!yellow_card_number && !yellow_card_numbers) {
    return res.status(400).json({ error: 'yellow_card_number or yellow_card_numbers is required' });
  }

  try {
    const data = await checkYellowCardExistence(sql, {
      yellowCardNumber: yellow_card_number,
      yellowCardNumbers: yellow_card_numbers,
    });
    return res.status(200).json(data);
  } catch (error) {
    console.error('API Error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}
