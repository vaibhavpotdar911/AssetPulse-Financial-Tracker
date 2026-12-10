import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/db';
import { withAuth } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/notifications
 * Multi-tenant notifications list scoped strictly to session user.
 * Supports unreadOnly, pagination (limit, offset/page), and notification type filtering.
 * Returns notifications array alongside total and unreadCount.
 */
export const GET = withAuth(async (request: NextRequest, { user }) => {
  try {
    const { searchParams } = new URL(request.url);
    const unreadOnlyParam = searchParams.get('unreadOnly')?.trim().toLowerCase();
    const typeParam = searchParams.get('type')?.trim().toUpperCase();
    const limitParam = parseInt(searchParams.get('limit') || '20', 10);
    const pageParam = parseInt(searchParams.get('page') || '1', 10);
    const offsetParam = searchParams.get('offset')
      ? parseInt(searchParams.get('offset')!, 10)
      : (Math.max(1, pageParam) - 1) * Math.max(1, limitParam);

    const limit = Math.min(Math.max(1, isNaN(limitParam) ? 20 : limitParam), 100);
    const offset = Math.max(0, isNaN(offsetParam) ? 0 : offsetParam);

    let listQuery = supabase
      .from('notifications')
      .select(
        '*, deposit:fixed_deposits(id, bankName, accountNumber, principalAmount, maturityAmount, maturityDate, status)',
        { count: 'exact' }
      )
      .eq('userId', user.id)
      .order('createdAt', { ascending: false })
      .range(offset, offset + limit - 1);

    if (unreadOnlyParam === 'true' || unreadOnlyParam === '1') {
      listQuery = listQuery.eq('isRead', false);
    }

    if (typeParam && typeParam !== 'ALL') {
      listQuery = listQuery.eq('type', typeParam);
    }

    const [listRes, unreadRes] = await Promise.all([
      listQuery,
      supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('userId', user.id)
        .eq('isRead', false),
    ]);

    if (listRes.error) throw new Error(listRes.error.message);
    if (unreadRes.error) throw new Error(unreadRes.error.message);

    const notifications = listRes.data || [];
    const total = listRes.count ?? 0;
    const unreadCount = unreadRes.count ?? 0;

    return NextResponse.json(
      {
        notifications,
        unreadCount,
        total,
        limit,
        offset,
      },
      {
        status: 200,
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate',
        },
      }
    );
  } catch (error: any) {
    console.error('[API /api/notifications GET] Internal Error:', {
      name: error?.name,
      code: error?.code,
      message: error?.message,
    });
    return NextResponse.json(
      { error: 'Failed to retrieve notifications.' },
      { status: 500 }
    );
  }
});
