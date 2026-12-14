import { neon } from '@neondatabase/serverless';
import { handleCors } from '../_cors.js';
import {
  getPoliciesForQrExport,
  getPoliciesPaginated,
  getPoliciesSummary,
} from '../_policies-service.js';

const sql = neon(process.env.DATABASE_URL);

export default async function handler(req, res) {
  if (handleCors(req, res)) return;
  
  try {
    if (req.method === 'GET') {
      const { summary, fields, page, limit, search, full } = req.query || {};

      if (summary === 'true' || summary === '1') {
        const data = await getPoliciesSummary(sql);
        res.setHeader('Cache-Control', 'private, no-cache');
        return res.status(200).json(data);
      }

      if (fields === 'qr') {
        const rows = await getPoliciesForQrExport(sql);
        res.setHeader('Cache-Control', 'private, no-cache');
        return res.status(200).json(rows);
      }

      if (page !== undefined || limit !== undefined || search !== undefined) {
        const data = await getPoliciesPaginated(sql, {
          page,
          limit,
          search,
          full: full === 'true' || full === '1',
        });
        res.setHeader('Cache-Control', 'private, no-cache');
        return res.status(200).json(data);
      }

      const policies = await sql`SELECT * FROM yellow_card_policies ORDER BY id DESC`;
      return res.status(200).json(policies);
    }

    if (req.method === 'POST') {
      const {
        yellow_card_number, pic_name, policy_number, issued_on, issued_timestamp,
        valid_from, valid_upto, customer_name, vehicle_make, vehicle_reg_number,
        countries_covered, vehicle_engine_number, vehicle_chassis_number,
        vehicle_color, no_of_seats, issuing_nb_contact, secretariat_contact
      } = req.body;

      const result = await sql`
        INSERT INTO yellow_card_policies (
          yellow_card_number, pic_name, policy_number, issued_on, issued_timestamp,
          valid_from, valid_upto, customer_name, vehicle_make, vehicle_reg_number,
          countries_covered, vehicle_engine_number, vehicle_chassis_number,
          vehicle_color, no_of_seats, issuing_nb_contact, secretariat_contact
        ) VALUES (
          ${yellow_card_number}, ${pic_name}, ${policy_number}, ${issued_on}, ${issued_timestamp},
          ${valid_from}, ${valid_upto}, ${customer_name}, ${vehicle_make}, ${vehicle_reg_number},
          ${countries_covered}, ${vehicle_engine_number}, ${vehicle_chassis_number},
          ${vehicle_color}, ${no_of_seats}, ${issuing_nb_contact}, ${secretariat_contact}
        ) RETURNING *
      `;
      return res.status(201).json(result[0]);
    }

    res.setHeader('Allow', ['GET', 'POST']);
    return res.status(405).json({ error: `Method ${req.method} not allowed` });
  } catch (error) {
    console.error('API Error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}
