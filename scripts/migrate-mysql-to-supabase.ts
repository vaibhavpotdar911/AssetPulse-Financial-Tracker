/**
 * One-time MySQL -> Supabase (PostgreSQL) data migration script.
 *
 * Usage:
 *   SOURCE_DATABASE_URL="mysql://user:pass@host:3306/fintrack_app" \
 *   SUPABASE_URL="https://xxx.supabase.co" \
 *   SUPABASE_SERVICE_ROLE_KEY="your-service-role-key" \
 *   npx tsx scripts/migrate-mysql-to-supabase.ts
 *
 * Preserves all UUIDs, timestamps, and foreign-key relationships.
 * Safe to re-run (uses upsert on `id`).
 */

import { createClient } from '@supabase/supabase-js';

const TABLES_IN_ORDER = [
  'users',
  'fixed_deposits',
  'sip_schedules',
  'user_settings',
  'audit_logs',
  'notifications',
  'sip_executions',
] as const;

const BOOLEAN_COLUMNS: Record<string, string[]> = {
  fixed_deposits: ['isAutoRenew'],
  notifications: ['isRead'],
  user_settings: [
    'emailAlertsEnabled',
    'smtpSecure',
    'telegramAlertsEnabled',
    'notifyMaturedToday',
    'notify7Days',
    'notify14Days',
    'notify30Days',
  ],
};

function normalizeRow(table: string, row: Record<string, unknown>): Record<string, unknown> {
  const boolCols = BOOLEAN_COLUMNS[table] || [];
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(row)) {
    if (boolCols.includes(key) && val !== null && val !== undefined) {
      out[key] = Boolean(val);
    } else if (val instanceof Date) {
      out[key] = val.toISOString();
    } else {
      out[key] = val;
    }
  }
  return out;
}

async function main() {
  const sourceUrl = process.env.SOURCE_DATABASE_URL || process.env.DATABASE_URL;
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!sourceUrl || !sourceUrl.startsWith('mysql')) {
    throw new Error('SOURCE_DATABASE_URL (mysql://...) is required');
  }
  if (!supabaseUrl || !supabaseKey) {
    throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required');
  }

  // Dynamically import mysql2 so it is not a required runtime dependency of the app
  // @ts-expect-error mysql2 is only required when running this one-time migration script
  const mysql = await import('mysql2/promise');
  const conn = await mysql.createConnection(sourceUrl);
  const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  console.log('Connected to MySQL and Supabase. Starting migration...\n');

  for (const table of TABLES_IN_ORDER) {
    const [rows] = await conn.query(`SELECT * FROM \`${table}\``);
    const records = (rows as Record<string, unknown>[]).map((r) => normalizeRow(table, r));

    if (records.length === 0) {
      console.log(`- ${table}: 0 rows (skipped)`);
      continue;
    }

    const chunkSize = 500;
    for (let i = 0; i < records.length; i += chunkSize) {
      const chunk = records.slice(i, i + chunkSize);
      const { error } = await supabase.from(table).upsert(chunk, { onConflict: 'id' });
      if (error) {
        throw new Error(`Failed upserting into ${table}: ${error.message}`);
      }
    }

    const { count, error: countErr } = await supabase
      .from(table)
      .select('*', { count: 'exact', head: true });

    if (countErr) {
      throw new Error(`Failed counting ${table} in Supabase: ${countErr.message}`);
    }

    console.log(`- ${table}: MySQL=${records.length} -> Supabase=${count}`);
  }

  await conn.end();
  console.log('\nMigration complete!');
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
