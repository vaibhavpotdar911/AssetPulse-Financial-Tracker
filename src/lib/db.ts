/**
 * AssetPulse - Global Supabase Client Singleton & Health Check
 *
 * Uses @supabase/supabase-js over HTTPS (PostgREST), eliminating persistent
 * TCP connection pools and idle socket drops (P1001) in containerized/k3s environments.
 */

import dns from 'node:dns';
import net from 'node:net';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// Prevent Node.js/undici IPv6 DNS & Happy Eyeballs fallback stalls in k3s/Alpine containers
try {
  dns.setDefaultResultOrder('ipv4first');
  net.setDefaultAutoSelectFamily(false);
} catch {
  // Ignore in non-Node runtimes
}

declare global {
  // eslint-disable-next-line no-var
  var __assetpulse_supabase: SupabaseClient | undefined;
}

export function getDatabaseType(): 'supabase' {
  return 'supabase';
}

export function getSafeDatabaseHost(): string {
  const urlStr = (process.env.SUPABASE_URL || '').trim();
  if (!urlStr) return 'none';
  try {
    return new URL(urlStr).host;
  } catch {
    return 'supabase';
  }
}

function createSupabaseClient(): SupabaseClient {
  const url = (process.env.SUPABASE_URL || '').trim();
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

  if (!url || !key) {
    console.warn('[AssetPulse DB] SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not set.');
  }

  return createClient(url || 'http://localhost:54321', key || 'missing-key', {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export const supabase: SupabaseClient =
  globalThis.__assetpulse_supabase ?? createSupabaseClient();

globalThis.__assetpulse_supabase = supabase;

export async function checkDatabaseConnection(): Promise<{
  connected: boolean;
  provider: 'supabase';
  error?: string;
}> {
  try {
    const { error } = await supabase
      .from('users')
      .select('id', { count: 'exact', head: true });

    if (error) {
      return {
        connected: false,
        provider: 'supabase',
        error: error.message,
      };
    }

    return { connected: true, provider: 'supabase' };
  } catch (err: any) {
    return {
      connected: false,
      provider: 'supabase',
      error: err?.message || 'Supabase connection failed',
    };
  }
}
