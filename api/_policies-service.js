import { isInvalidYellowCard } from './_invalid-cards.js';

/**
 * Fetch lightweight dashboard summary stats and 5 most recent policies in one query.
 */
export async function getPoliciesSummary(sql) {
  const rows = await sql`
    WITH prefix_counts AS (
      SELECT
        COALESCE(NULLIF(UPPER(LEFT(yellow_card_number, 2)), ''), 'XX') AS name,
        COUNT(*)::int AS count
      FROM yellow_card_policies
      GROUP BY 1
    ),
    recent_rows AS (
      SELECT id, yellow_card_number, customer_name, valid_from, valid_upto, created_at
      FROM yellow_card_policies
      ORDER BY id DESC
      LIMIT 5
    )
    SELECT
      COALESCE((SELECT SUM(count)::int FROM prefix_counts), 0) AS total,
      COALESCE(
        (SELECT json_agg(json_build_object('name', name, 'count', count) ORDER BY count DESC) FROM prefix_counts),
        '[]'::json
      ) AS prefixes,
      COALESCE((SELECT json_agg(recent_rows) FROM recent_rows), '[]'::json) AS recent
  `;

  const row = rows[0] || {};
  return {
    total: Number(row.total ?? 0),
    prefixes: Array.isArray(row.prefixes) ? row.prefixes : [],
    recent: Array.isArray(row.recent) ? row.recent : [],
  };
}

/**
 * Fetch minimal ID and yellow_card_number pairs for QR export.
 */
export async function getPoliciesForQrExport(sql) {
  return sql`
    SELECT id, yellow_card_number
    FROM yellow_card_policies
    ORDER BY id DESC
  `;
}

/**
 * Fetch paginated policies with optional server-side search.
 */
export async function getPoliciesPaginated(sql, { page = 1, limit = 25, search = '', full = false } = {}) {
  const safePage = Math.max(1, Number.parseInt(page, 10) || 1);
  const safeLimit = Math.min(200, Math.max(1, Number.parseInt(limit, 10) || 25));
  const offset = (safePage - 1) * safeLimit;
  const trimmedSearch = String(search || '').trim();

  let row;
  if (trimmedSearch) {
    const pattern = `%${trimmedSearch}%`;
    if (full) {
      const rows = await sql`
        WITH filtered AS (
          SELECT
            id, yellow_card_number, pic_name, policy_number, issued_on, issued_timestamp,
            valid_from, valid_upto, customer_name, vehicle_make, vehicle_reg_number,
            countries_covered, vehicle_engine_number, vehicle_chassis_number,
            vehicle_color, no_of_seats, issuing_nb_contact, secretariat_contact
          FROM yellow_card_policies
          WHERE yellow_card_number ILIKE ${pattern}
             OR customer_name ILIKE ${pattern}
             OR vehicle_reg_number ILIKE ${pattern}
        )
        SELECT
          (SELECT COUNT(*)::int FROM filtered) AS total,
          COALESCE(
            (SELECT json_agg(page_rows) FROM (
              SELECT * FROM filtered ORDER BY id DESC LIMIT ${safeLimit} OFFSET ${offset}
            ) page_rows),
            '[]'::json
          ) AS items
      `;
      row = rows[0];
    } else {
      const rows = await sql`
        WITH filtered AS (
          SELECT id, yellow_card_number, customer_name, vehicle_reg_number, valid_from, valid_upto
          FROM yellow_card_policies
          WHERE yellow_card_number ILIKE ${pattern}
             OR customer_name ILIKE ${pattern}
             OR vehicle_reg_number ILIKE ${pattern}
        )
        SELECT
          (SELECT COUNT(*)::int FROM filtered) AS total,
          COALESCE(
            (SELECT json_agg(page_rows) FROM (
              SELECT * FROM filtered ORDER BY id DESC LIMIT ${safeLimit} OFFSET ${offset}
            ) page_rows),
            '[]'::json
          ) AS items
      `;
      row = rows[0];
    }
  } else if (full) {
    const rows = await sql`
      SELECT
        (SELECT COUNT(*)::int FROM yellow_card_policies) AS total,
        COALESCE(
          (SELECT json_agg(page_rows) FROM (
            SELECT
              id, yellow_card_number, pic_name, policy_number, issued_on, issued_timestamp,
              valid_from, valid_upto, customer_name, vehicle_make, vehicle_reg_number,
              countries_covered, vehicle_engine_number, vehicle_chassis_number,
              vehicle_color, no_of_seats, issuing_nb_contact, secretariat_contact
            FROM yellow_card_policies
            ORDER BY id DESC
            LIMIT ${safeLimit} OFFSET ${offset}
          ) page_rows),
          '[]'::json
        ) AS items
    `;
    row = rows[0];
  } else {
    const rows = await sql`
      SELECT
        (SELECT COUNT(*)::int FROM yellow_card_policies) AS total,
        COALESCE(
          (SELECT json_agg(page_rows) FROM (
            SELECT id, yellow_card_number, customer_name, vehicle_reg_number, valid_from, valid_upto
            FROM yellow_card_policies
            ORDER BY id DESC
            LIMIT ${safeLimit} OFFSET ${offset}
          ) page_rows),
          '[]'::json
        ) AS items
    `;
    row = rows[0];
  }

  const total = Number(row?.total ?? 0);
  const items = Array.isArray(row?.items) ? row.items : [];

  return {
    items,
    total,
    page: safePage,
    limit: safeLimit,
    totalPages: Math.max(1, Math.ceil(total / safeLimit)),
  };
}

/**
 * Verify a Yellow Card number, short-circuiting known-invalid cards before hitting PostgreSQL.
 */
export async function verifyYellowCardPolicy(getSqlFn, yellowCardNumber) {
  if (isInvalidYellowCard(yellowCardNumber)) {
    return {
      status: 200,
      body: { found: true, valid: false, policy: null },
    };
  }

  const sql = typeof getSqlFn === 'function' && !getSqlFn.raw ? getSqlFn() : getSqlFn;
  const result = await sql`
    SELECT
      id, yellow_card_number, pic_name, policy_number, issued_on, issued_timestamp,
      valid_from, valid_upto, customer_name, vehicle_make, vehicle_reg_number,
      countries_covered, vehicle_engine_number, vehicle_chassis_number,
      vehicle_color, no_of_seats, issuing_nb_contact, secretariat_contact
    FROM yellow_card_policies
    WHERE yellow_card_number = ${yellowCardNumber}
    LIMIT 1
  `;

  if (result.length === 0) {
    return {
      status: 404,
      body: { found: false, valid: false, message: 'Policy not found' },
    };
  }

  return {
    status: 200,
    body: { found: true, valid: true, policy: result[0] },
  };
}

/**
 * Check single or batched Yellow Card number existence.
 */
export async function checkYellowCardExistence(sql, { yellowCardNumber, yellowCardNumbers }) {
  if (yellowCardNumbers) {
    const rawList = Array.isArray(yellowCardNumbers)
      ? yellowCardNumbers
      : String(yellowCardNumbers).split(',');
    const candidates = [...new Set(rawList.map((s) => s.trim()).filter(Boolean))].slice(0, 50);

    if (candidates.length === 0) {
      return { existing: [] };
    }

    const result = await sql`
      SELECT yellow_card_number
      FROM yellow_card_policies
      WHERE yellow_card_number = ANY(${candidates})
    `;
    return { existing: result.map((r) => r.yellow_card_number) };
  }

  const result = await sql`
    SELECT 1 FROM yellow_card_policies WHERE yellow_card_number = ${yellowCardNumber} LIMIT 1
  `;
  return { exists: result.length > 0 };
}

/**
 * Find the most recent issuing NB contact matching a 2+ character country prefix.
 */
export async function getLatestNbContact(sql, prefix) {
  const normalizedPrefix = String(prefix).trim().toUpperCase();
  const result = await sql`
    SELECT issuing_nb_contact
    FROM yellow_card_policies
    WHERE yellow_card_number LIKE ${normalizedPrefix + '%'}
      AND issuing_nb_contact IS NOT NULL
      AND issuing_nb_contact != ''
    ORDER BY id DESC
    LIMIT 1
  `;
  return result.length > 0 ? result[0].issuing_nb_contact : null;
}
