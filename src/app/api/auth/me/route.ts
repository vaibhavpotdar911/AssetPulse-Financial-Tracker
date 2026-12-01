import { NextRequest, NextResponse } from 'next/server';
import { supabase, getDatabaseType, getSafeDatabaseHost } from '@/lib/db';
import { getSessionFromRequest, SESSION_COOKIE_NAME } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const sessionUser = await getSessionFromRequest(request);

    if (!sessionUser) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    // Verify user record exists in database
    const { data: user, error: lookupErr } = await supabase
      .from('users')
      .select('id, email, name, createdAt')
      .eq('id', sessionUser.id)
      .maybeSingle();

    if (lookupErr) {
      throw new Error(lookupErr.message);
    }

    if (!user) {
      // Clear invalid/stale session cookie if user was deleted
      const response = NextResponse.json(
        { error: 'User account no longer exists.' },
        { status: 401 }
      );
      response.cookies.set(SESSION_COOKIE_NAME, '', {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        maxAge: 0,
        expires: new Date(0),
        secure: process.env.NODE_ENV === 'production',
      });
      return response;
    }

    return NextResponse.json(
      {
        success: true,
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          createdAt: user.createdAt,
        },
        id: user.id,
        email: user.email,
        name: user.name,
      },
      { status: 200 }
    );
  } catch (error: any) {
    console.error('[API /api/auth/me] Internal Error:', {
      name: error?.name,
      code: error?.code,
      clientVersion: error?.clientVersion,
      message: error?.message,
      hasDbUrl: Boolean(process.env.DATABASE_URL),
      dbType: getDatabaseType(),
      target: getSafeDatabaseHost(),
    });

    return NextResponse.json(
      { error: 'An unexpected error occurred while fetching user profile.' },
      { status: 500 }
    );
  }
}
