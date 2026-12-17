import { isInvalidYellowCard } from './invalid-cards.js';

/**
 * Fetch dashboard summary stats, real 6-month trend, prefix distribution, and 5 recent policies.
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
    ),
    month_series AS (
      SELECT generate_series(
        DATE_TRUNC('month', CURRENT_TIMESTAMP) - INTERVAL '5 months',
        DATE_TRUNC('month', CURRENT_TIMESTAMP),
        INTERVAL '1 month'
      ) AS month_start
    ),
    monthly_counts AS (
      SELECT
        DATE_TRUNC('month', created_at) AS month_start,
        COUNT(*)::int AS count
      FROM yellow_card_policies
      WHERE created_at >= DATE_TRUNC('month', CURRENT_TIMESTAMP) - INTERVAL '5 months'
      GROUP BY 1
    ),
    monthly_trend AS (
      SELECT
        TO_CHAR(ms.month_start, 'YYYY-MM') AS ym,
        TO_CHAR(ms.month_start, 'Mon') AS month,
        COALESCE(mc.count, 0)::int AS policies
      FROM month_series ms
      LEFT JOIN monthly_counts mc ON mc.month_start = ms.month_start
      ORDER BY ms.month_start ASC
    )
    SELECT
      COALESCE((SELECT SUM(count)::int FROM prefix_counts), 0) AS total,
      COALESCE(
        (SELECT json_agg(json_build_object('name', name, 'count', count) ORDER BY count DESC) FROM prefix_counts),
        '[]'::json
      ) AS prefixes,
      COALESCE((SELECT json_agg(recent_rows) FROM recent_rows), '[]'::json) AS recent,
      COALESCE(
        (SELECT json_agg(json_build_object('ym', ym, 'month', month, 'policies', policies) ORDER BY ym ASC) FROM monthly_trend),
        '[]'::json
      ) AS monthly
  `;

  const row = rows[0] || {};
  const monthly = Array.isArray(row.monthly) ? row.monthly : [];
  const thisMonth = monthly.length > 0 ? Number(monthly[monthly.length - 1]?.policies ?? 0) : 0;
  const lastMonth = monthly.length > 1 ? Number(monthly[monthly.length - 2]?.policies ?? 0) : 0;

  return {
    total: Number(row.total ?? 0),
    prefixes: Array.isArray(row.prefixes) ? row.prefixes : [],
    recent: Array.isArray(row.recent) ? row.recent : [],
    monthly,
    thisMonth,
    lastMonth,
  };
}

/**
 * Parse comma-separated or array ID lists safely into positive unique integers.
 */
export function parseIdList(rawIds, maxCount = 5000) {
  if (!rawIds) return [];
  const list = Array.isArray(rawIds) ? rawIds : String(rawIds).split(',');
  const out = [];
  const seen = new Set();
  for (const item of list) {
    const num = Number.parseInt(String(item).trim(), 10);
    if (Number.isInteger(num) && num > 0 && !seen.has(num)) {
      seen.add(num);
      out.push(num);
      if (out.length >= maxCount) break;
    }
  }
  return out;
}

/**
 * Fetch policies for batch QR ZIP or CSV export with optional server-side filters.
 */
export async function getPoliciesForQrExport(
  sql,
  { prefix = '', search = '', limit = null, ids = null, includeAllFields = false } = {}
) {
  const parsedIds = parseIdList(ids, 5000);
  const normalizedPrefix = String(prefix || '').trim().toUpperCase();
  const activePrefix = normalizedPrefix && normalizedPrefix !== 'ALL' ? normalizedPrefix : '';
  const trimmedSearch = String(search || '').trim();
  const parsedLimit =
    limit !== null && limit !== undefined && String(limit).trim() !== ''
      ? Math.min(5000, Math.max(1, Number.parseInt(String(limit), 10) || 5000))
      : 5000;

  const hasIds = parsedIds.length > 0;
  const prefixPattern = activePrefix ? `${activePrefix}%` : '%';
  const searchPattern = trimmedSearch ? `%${trimmedSearch}%` : '%';

  if (includeAllFields) {
    return sql`
      SELECT
        id, yellow_card_number, pic_name, policy_number, issued_on, issued_timestamp,
        valid_from, valid_upto, customer_name, customer_address, vehicle_make,
        vehicle_reg_number, vehicle_color, vehicle_type, vehicle_usage,
        vehicle_engine_number, vehicle_chassis_number, no_of_seats,
        countries_covered, issuing_nb_contact, insurer_address, secretariat_contact,
        financial_premium, financial_tax, financial_total, serial_number, created_at
      FROM yellow_card_policies
      WHERE (${!hasIds} OR id = ANY(${parsedIds}))
        AND (${!activePrefix} OR UPPER(yellow_card_number) LIKE ${prefixPattern})
        AND (${!trimmedSearch} OR (
          yellow_card_number ILIKE ${searchPattern}
          OR customer_name ILIKE ${searchPattern}
          OR vehicle_reg_number ILIKE ${searchPattern}
          OR policy_number ILIKE ${searchPattern}
        ))
      ORDER BY id DESC
      LIMIT ${parsedLimit}
    `;
  }

  return sql`
    SELECT id, yellow_card_number, customer_name, vehicle_reg_number, valid_from, valid_upto
    FROM yellow_card_policies
    WHERE (${!hasIds} OR id = ANY(${parsedIds}))
      AND (${!activePrefix} OR UPPER(yellow_card_number) LIKE ${prefixPattern})
      AND (${!trimmedSearch} OR (
        yellow_card_number ILIKE ${searchPattern}
        OR customer_name ILIKE ${searchPattern}
        OR vehicle_reg_number ILIKE ${searchPattern}
        OR policy_number ILIKE ${searchPattern}
      ))
    ORDER BY id DESC
    LIMIT ${parsedLimit}
  `;
}

/**
 * Fetch paginated policies with optional server-side search, prefix filter, and sort order.
 */
export async function getPoliciesPaginated(
  sql,
  { page = 1, limit = 25, search = '', prefix = '', sort = 'newest', full = false } = {}
) {
  const safePage = Math.max(1, Number.parseInt(page, 10) || 1);
  const safeLimit = Math.min(200, Math.max(1, Number.parseInt(limit, 10) || 25));
  const offset = (safePage - 1) * safeLimit;
  const trimmedSearch = String(search || '').trim();
  const normalizedPrefix = String(prefix || '').trim().toUpperCase();
  const activePrefix = normalizedPrefix && normalizedPrefix !== 'ALL' ? normalizedPrefix : '';
  const safeSort = ['newest', 'oldest', 'card', 'customer'].includes(sort) ? sort : 'newest';

  const hasFilter = Boolean(trimmedSearch || activePrefix);
  const prefixPattern = activePrefix ? `${activePrefix}%` : '%';
  const searchPattern = trimmedSearch ? `%${trimmedSearch}%` : '%';

  let row;
  if (hasFilter) {
    if (full) {
      const rows = await sql`
        WITH filtered AS (
          SELECT
            id, yellow_card_number, pic_name, policy_number, issued_on, issued_timestamp,
            valid_from, valid_upto, customer_name, vehicle_make, vehicle_reg_number,
            countries_covered, vehicle_engine_number, vehicle_chassis_number,
            vehicle_color, no_of_seats, issuing_nb_contact, secretariat_contact
          FROM yellow_card_policies
          WHERE (${!activePrefix} OR UPPER(yellow_card_number) LIKE ${prefixPattern})
            AND (${!trimmedSearch} OR (
              yellow_card_number ILIKE ${searchPattern}
              OR customer_name ILIKE ${searchPattern}
              OR vehicle_reg_number ILIKE ${searchPattern}
              OR policy_number ILIKE ${searchPattern}
            ))
        )
        SELECT
          (SELECT COUNT(*)::int FROM filtered) AS total,
          COALESCE(
            (SELECT json_agg(page_rows) FROM (
              SELECT * FROM filtered
              ORDER BY
                CASE WHEN ${safeSort === 'card'} THEN yellow_card_number END ASC,
                CASE WHEN ${safeSort === 'customer'} THEN LOWER(COALESCE(customer_name, '')) END ASC,
                CASE WHEN ${safeSort === 'oldest'} THEN id END ASC,
                id DESC
              LIMIT ${safeLimit} OFFSET ${offset}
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
          WHERE (${!activePrefix} OR UPPER(yellow_card_number) LIKE ${prefixPattern})
            AND (${!trimmedSearch} OR (
              yellow_card_number ILIKE ${searchPattern}
              OR customer_name ILIKE ${searchPattern}
              OR vehicle_reg_number ILIKE ${searchPattern}
              OR policy_number ILIKE ${searchPattern}
            ))
        )
        SELECT
          (SELECT COUNT(*)::int FROM filtered) AS total,
          COALESCE(
            (SELECT json_agg(page_rows) FROM (
              SELECT * FROM filtered
              ORDER BY
                CASE WHEN ${safeSort === 'card'} THEN yellow_card_number END ASC,
                CASE WHEN ${safeSort === 'customer'} THEN LOWER(COALESCE(customer_name, '')) END ASC,
                CASE WHEN ${safeSort === 'oldest'} THEN id END ASC,
                id DESC
              LIMIT ${safeLimit} OFFSET ${offset}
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
            ORDER BY
              CASE WHEN ${safeSort === 'card'} THEN yellow_card_number END ASC,
              CASE WHEN ${safeSort === 'customer'} THEN LOWER(COALESCE(customer_name, '')) END ASC,
              CASE WHEN ${safeSort === 'oldest'} THEN id END ASC,
              id DESC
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
            ORDER BY
              CASE WHEN ${safeSort === 'card'} THEN yellow_card_number END ASC,
              CASE WHEN ${safeSort === 'customer'} THEN LOWER(COALESCE(customer_name, '')) END ASC,
              CASE WHEN ${safeSort === 'oldest'} THEN id END ASC,
              id DESC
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

function normalizeOptionalString(val) {
  if (val === undefined || val === null) return null;
  const s = String(val);
  return s;
}

/**
 * Create a new policy record with auto-incremented serial number fallback and duplicate-key reporting.
 */
export async function createPolicyRecord(sql, payload = {}) {
  const yellowCardNumber = String(payload.yellow_card_number || '').trim().toUpperCase();
  if (!yellowCardNumber) {
    return { status: 400, body: { error: 'Yellow Card Number is required' } };
  }

  let serialNumber = normalizeOptionalString(payload.serial_number)?.trim() || null;
  if (!serialNumber) {
    const lastSerialRows = await sql`
      SELECT serial_number
      FROM yellow_card_policies
      WHERE serial_number IS NOT NULL AND serial_number ~ '^[0-9]+$'
      ORDER BY id DESC
      LIMIT 1
    `;
    const lastDigits = lastSerialRows[0]?.serial_number
      ? Number.parseInt(lastSerialRows[0].serial_number, 10)
      : 66173;
    const nextSerial = Number.isFinite(lastDigits) ? lastDigits + 1 : 66174;
    serialNumber = String(nextSerial).padStart(7, '0');
  }

  try {
    const result = await sql`
      INSERT INTO yellow_card_policies (
        yellow_card_number, pic_name, policy_number, issued_on, issued_timestamp,
        valid_from, valid_upto, customer_name, vehicle_make, vehicle_reg_number,
        countries_covered, vehicle_engine_number, vehicle_chassis_number,
        vehicle_color, no_of_seats, issuing_nb_contact, secretariat_contact,
        vehicle_type, vehicle_usage, customer_address, insurer_address,
        financial_premium, financial_tax, financial_total, serial_number
      ) VALUES (
        ${yellowCardNumber},
        ${normalizeOptionalString(payload.pic_name)},
        ${normalizeOptionalString(payload.policy_number)},
        ${normalizeOptionalString(payload.issued_on)},
        ${normalizeOptionalString(payload.issued_timestamp)},
        ${normalizeOptionalString(payload.valid_from)},
        ${normalizeOptionalString(payload.valid_upto)},
        ${normalizeOptionalString(payload.customer_name)},
        ${normalizeOptionalString(payload.vehicle_make)},
        ${normalizeOptionalString(payload.vehicle_reg_number)},
        ${normalizeOptionalString(payload.countries_covered)},
        ${normalizeOptionalString(payload.vehicle_engine_number)},
        ${normalizeOptionalString(payload.vehicle_chassis_number)},
        ${normalizeOptionalString(payload.vehicle_color)},
        ${normalizeOptionalString(payload.no_of_seats)},
        ${normalizeOptionalString(payload.issuing_nb_contact)},
        ${normalizeOptionalString(payload.secretariat_contact)},
        ${normalizeOptionalString(payload.vehicle_type)},
        ${normalizeOptionalString(payload.vehicle_usage)},
        ${normalizeOptionalString(payload.customer_address)},
        ${normalizeOptionalString(payload.insurer_address)},
        ${normalizeOptionalString(payload.financial_premium)},
        ${normalizeOptionalString(payload.financial_tax)},
        ${normalizeOptionalString(payload.financial_total)},
        ${serialNumber}
      )
      RETURNING *
    `;
    return { status: 201, body: result[0] };
  } catch (err) {
    if (err?.code === '23505' || String(err?.message || '').toLowerCase().includes('duplicate')) {
      return { status: 409, body: { error: `Yellow Card number "${yellowCardNumber}" already exists` } };
    }
    throw err;
  }
}

/**
 * Update an existing policy record safely.
 */
export async function updatePolicyRecord(sql, id, payload = {}) {
  const numericId = Number.parseInt(String(id), 10);
  if (!Number.isInteger(numericId) || numericId <= 0) {
    return { status: 400, body: { error: 'Valid policy ID is required' } };
  }

  const yellowCardNumber = String(payload.yellow_card_number || '').trim().toUpperCase();
  if (!yellowCardNumber) {
    return { status: 400, body: { error: 'Yellow Card Number is required' } };
  }

  try {
    const result = await sql`
      UPDATE yellow_card_policies SET
        yellow_card_number = ${yellowCardNumber},
        pic_name = ${normalizeOptionalString(payload.pic_name)},
        policy_number = ${normalizeOptionalString(payload.policy_number)},
        issued_on = ${normalizeOptionalString(payload.issued_on)},
        issued_timestamp = ${normalizeOptionalString(payload.issued_timestamp)},
        valid_from = ${normalizeOptionalString(payload.valid_from)},
        valid_upto = ${normalizeOptionalString(payload.valid_upto)},
        customer_name = ${normalizeOptionalString(payload.customer_name)},
        vehicle_make = ${normalizeOptionalString(payload.vehicle_make)},
        vehicle_reg_number = ${normalizeOptionalString(payload.vehicle_reg_number)},
        countries_covered = ${normalizeOptionalString(payload.countries_covered)},
        vehicle_engine_number = ${normalizeOptionalString(payload.vehicle_engine_number)},
        vehicle_chassis_number = ${normalizeOptionalString(payload.vehicle_chassis_number)},
        vehicle_color = ${normalizeOptionalString(payload.vehicle_color)},
        no_of_seats = ${normalizeOptionalString(payload.no_of_seats)},
        issuing_nb_contact = ${normalizeOptionalString(payload.issuing_nb_contact)},
        secretariat_contact = ${normalizeOptionalString(payload.secretariat_contact)},
        vehicle_type = ${normalizeOptionalString(payload.vehicle_type)},
        vehicle_usage = ${normalizeOptionalString(payload.vehicle_usage)},
        customer_address = ${normalizeOptionalString(payload.customer_address)},
        insurer_address = ${normalizeOptionalString(payload.insurer_address)},
        financial_premium = ${normalizeOptionalString(payload.financial_premium)},
        financial_tax = ${normalizeOptionalString(payload.financial_tax)},
        financial_total = ${normalizeOptionalString(payload.financial_total)},
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ${numericId}
      RETURNING *
    `;

    if (result.length === 0) {
      return { status: 404, body: { error: 'Policy not found' } };
    }
    return { status: 200, body: result[0] };
  } catch (err) {
    if (err?.code === '23505' || String(err?.message || '').toLowerCase().includes('duplicate')) {
      return { status: 409, body: { error: `Yellow Card number "${yellowCardNumber}" already exists` } };
    }
    throw err;
  }
}

/**
 * Delete multiple policy IDs in a single query.
 */
export async function deletePoliciesBatch(sql, rawIds) {
  const ids = parseIdList(rawIds, 500);
  if (ids.length === 0) {
    return { status: 400, body: { error: 'At least one valid policy ID is required' } };
  }

  const deleted = await sql`
    DELETE FROM yellow_card_policies
    WHERE id = ANY(${ids})
    RETURNING id
  `;
  return {
    status: 200,
    body: {
      deletedCount: deleted.length,
      deletedIds: deleted.map((r) => r.id),
    },
  };
}

/**
 * Verify a Yellow Card number, short-circuiting known-invalid cards before hitting PostgreSQL.
 */
export async function verifyYellowCardPolicy(getSqlFn, yellowCardNumber) {
  const normalizedCard = String(yellowCardNumber || '').trim().toUpperCase();
  if (isInvalidYellowCard(normalizedCard)) {
    return {
      status: 200,
      body: { found: true, valid: false, policy: null },
    };
  }

  const isSqlClient =
    typeof getSqlFn?.transaction === 'function' ||
    typeof getSqlFn?.query === 'function' ||
    Boolean(getSqlFn?.raw);
  const sql = typeof getSqlFn === 'function' && !isSqlClient ? getSqlFn() : getSqlFn;
  const result = await sql`
    SELECT
      id, yellow_card_number, pic_name, policy_number, issued_on, issued_timestamp,
      valid_from, valid_upto, customer_name, vehicle_make, vehicle_reg_number,
      countries_covered, vehicle_engine_number, vehicle_chassis_number,
      vehicle_color, no_of_seats, issuing_nb_contact, secretariat_contact
    FROM yellow_card_policies
    WHERE yellow_card_number = ${normalizedCard}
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
    const candidates = [...new Set(rawList.map((s) => String(s).trim().toUpperCase()).filter(Boolean))].slice(0, 50);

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

  const normalizedCard = String(yellowCardNumber || '').trim().toUpperCase();
  if (!normalizedCard) {
    return { exists: false };
  }

  const result = await sql`
    SELECT 1 FROM yellow_card_policies WHERE yellow_card_number = ${normalizedCard} LIMIT 1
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
