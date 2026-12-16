import { jwtVerify } from 'jose';

/**
 * Extract the JWT cookie named `token` from an incoming HTTP request.
 */
export function getTokenFromRequest(req) {
  const cookies = req.headers?.cookie || '';
  if (!cookies) return null;
  const tokenCookie = cookies
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith('token='));
  return tokenCookie ? tokenCookie.slice('token='.length) : null;
}

/**
 * Verify the caller's JWT cookie without querying PostgreSQL.
 */
export async function verifyRequestAuth(req) {
  const token = getTokenFromRequest(req);
  if (!token || !process.env.JWT_SECRET) return null;

  try {
    const secret = new TextEncoder().encode(process.env.JWT_SECRET);
    const { payload } = await jwtVerify(token, secret);
    if (!payload?.userId || !payload?.username) return null;
    return {
      id: Number(payload.userId),
      username: String(payload.username),
    };
  } catch {
    return null;
  }
}

/**
 * Enforce an authenticated admin session on API handlers, responding with 401 otherwise.
 */
export async function requireAuth(req, res) {
  const user = await verifyRequestAuth(req);
  if (!user) {
    res.status(401).json({ error: 'Not authenticated' });
    return null;
  }
  return user;
}
