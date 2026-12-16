import { jwtVerify } from 'jose';
import { handleCors } from '../../lib/cors.js';

export default async function handler(req, res) {
  if (handleCors(req, res)) return;
  
  if (req.method !== 'GET') {
    res.setHeader('Allow', ['GET']);
    return res.status(405).json({ error: `Method ${req.method} not allowed` });
  }

  const cookies = req.headers.cookie || '';
  const token = cookies.split(';').find(c => c.trim().startsWith('token='))?.split('=')[1];

  if (!token) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  try {
    const secret = new TextEncoder().encode(process.env.JWT_SECRET);
    const { payload } = await jwtVerify(token, secret);

    if (!payload?.userId || !payload?.username) {
      return res.status(401).json({ error: 'Invalid token' });
    }

    res.setHeader('Cache-Control', 'private, no-store');
    return res.status(200).json({ user: { id: payload.userId, username: payload.username } });
  } catch (error) {
    console.error('Auth check error:', error);
    return res.status(401).json({ error: 'Invalid token' });
  }
}
