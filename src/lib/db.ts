/**
 * AssetPulse - Global Supabase Client Singleton & Health Check
 *
 * Uses @supabase/supabase-js over HTTPS (PostgREST), eliminating persistent
 * TCP connection pools and idle socket drops (P1001) in containerized/k3s environments.
 */

import dns from 'node:dns';
import net from 'node:net';
import https from 'node:https';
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

const supabaseHttpsAgent = new https.Agent({
  keepAlive: true,
  keepAliveMsecs: 60_000,
  maxSockets: 25,
  maxFreeSockets: 10,
});

function createKeepAliveFetch(): typeof fetch {
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (!urlStr.startsWith('https://')) {
      return fetch(input, init);
    }

    const parsed = new URL(urlStr);
    const headersObj: Record<string, string> = {};
    if (init?.headers) {
      const h = new Headers(init.headers);
      h.forEach((v, k) => {
        headersObj[k] = v;
      });
    }

    const bodyData =
      init?.body === undefined || init?.body === null
        ? undefined
        : typeof init.body === 'string' || Buffer.isBuffer(init.body)
          ? init.body
          : Buffer.from(await new Response(init.body).arrayBuffer());

    return new Promise<Response>((resolve, reject) => {
      const req = https.request(
        {
          protocol: parsed.protocol,
          hostname: parsed.hostname,
          port: parsed.port || 443,
          path: parsed.pathname + parsed.search,
          method: init?.method || 'GET',
          headers: headersObj,
          agent: supabaseHttpsAgent,
          family: 4,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
          res.on('end', () => {
            const respHeaders = new Headers();
            for (const [k, v] of Object.entries(res.headers)) {
              if (Array.isArray(v)) {
                v.forEach((val) => respHeaders.append(k, val));
              } else if (v !== undefined) {
                respHeaders.set(k, v);
              }
            }
            const status = res.statusCode || 200;
            // 204/205/304 must have null body in Web Fetch Response
            const body = status === 204 || status === 205 || status === 304 ? null : Buffer.concat(chunks);
            resolve(new Response(body, { status, statusText: res.statusMessage || '', headers: respHeaders }));
          });
        }
      );

      if (init?.signal) {
        if (init.signal.aborted) {
          req.destroy(new Error('Request aborted'));
          return;
        }
        init.signal.addEventListener('abort', () => req.destroy(new Error('Request aborted')), { once: true });
      }

      req.on('error', reject);
      if (bodyData !== undefined) {
        req.write(bodyData);
      }
      req.end();
    });
  };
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
    global: {
      fetch: createKeepAliveFetch(),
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
