import { neon } from '@neondatabase/serverless';
import { handleCors } from '../_cors.js';
import { getLatestNbContact } from '../_policies-service.js';

const sql = neon(process.env.DATABASE_URL);

export default async function handler(req, res) {
  if (handleCors(req, res)) return;
  
  if (req.method !== 'GET') {
    res.setHeader('Allow', ['GET']);
    return res.status(405).json({ error: `Method ${req.method} not allowed` });
  }

  try {
    const { prefix } = req.query;
    
    if (!prefix || prefix.length < 2) {
      return res.status(400).json({ error: 'Country prefix required (min 2 characters)' });
    }

    const issuing_nb_contact = await getLatestNbContact(sql, prefix);
    res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');
    return res.status(200).json({ issuing_nb_contact });
  } catch (error) {
    console.error('API Error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}
