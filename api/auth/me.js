import { handleCors } from '../../lib/cors.js';
import { verifyRequestAuth } from '../../lib/auth.js';

export default async function handler(req, res) {
  if (handleCors(req, res)) return;

  if (req.method !== 'GET') {
    res.setHeader('Allow', ['GET']);
    return res.status(405).json({ error: `Method ${req.method} not allowed` });
  }

  const user = await verifyRequestAuth(req);
  if (!user) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  res.setHeader('Cache-Control', 'private, no-store');
  return res.status(200).json({ user });
}
