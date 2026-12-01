import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/db';
import { withAuth } from '@/lib/session';

/**
 * GET /api/institutions
 * Returns all distinct institutions (bank names) previously used by the authenticated user
 * in their deposits or audit logs, ordered by most recently used.
 */
export const GET = withAuth(async (request: NextRequest, { user }) => {
  try {
    // 1. Fetch distinct bank names from user's fixed deposits
    const { data: deposits, error: depErr } = await supabase
      .from('fixed_deposits')
      .select('bankName, updatedAt')
      .eq('userId', user.id)
      .order('updatedAt', { ascending: false });

    if (depErr) throw new Error(depErr.message);

    // 2. Fetch distinct bank names from user's audit logs (in case deposits were deleted/closed)
    const { data: auditLogs, error: auditErr } = await supabase
      .from('audit_logs')
      .select('bankName, createdAt')
      .eq('userId', user.id)
      .order('createdAt', { ascending: false });

    if (auditErr) throw new Error(auditErr.message);

    // 3. Build a distinct, recently used list
    const institutionMap = new Map<string, Date>();

    for (const d of deposits || []) {
      const name = d.bankName?.trim();
      if (name && !institutionMap.has(name)) {
        institutionMap.set(name, new Date(d.updatedAt));
      }
    }

    for (const a of auditLogs || []) {
      const name = a.bankName?.trim();
      if (name && !institutionMap.has(name)) {
        institutionMap.set(name, new Date(a.createdAt));
      }
    }

    // Sort by recent activity
    const userInstitutions = Array.from(institutionMap.entries())
      .sort((a, b) => b[1].getTime() - a[1].getTime())
      .map(([name]) => name);

    return NextResponse.json({
      success: true,
      institutions: userInstitutions,
    });
  } catch (error: any) {
    console.error('Error fetching user institutions:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch user institutions' },
      { status: 500 }
    );
  }
});
