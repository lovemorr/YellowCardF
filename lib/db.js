import { neon } from '@neondatabase/serverless';

let cachedSql = null;

/**
 * Lazily initialize and reuse the Neon HTTP SQL client so endpoints that do not
 * hit PostgreSQL (e.g. invalid card short-circuit) avoid cold-start setup.
 */
export function getSql() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not configured');
  }
  if (!cachedSql) {
    cachedSql = neon(process.env.DATABASE_URL);
  }
  return cachedSql;
}
