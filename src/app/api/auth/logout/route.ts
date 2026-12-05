import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME, getRequestClearCookieOptions } from '@/lib/auth';

export async function POST(request: NextRequest) {
  try {
    const response = NextResponse.json(
      {
        success: true,
        message: 'Logged out successfully.',
      },
      { status: 200 }
    );

    // Set Max-Age=0 and past date to deterministically instruct client to delete cookie
    response.cookies.set(SESSION_COOKIE_NAME, '', getRequestClearCookieOptions(request));

    return response;
  } catch (error: any) {
    console.error('[API /api/auth/logout] Internal Error:', error);
    return NextResponse.json(
      { error: 'An unexpected error occurred during logout.' },
      { status: 500 }
    );
  }
}
