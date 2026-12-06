import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/db';
import { withAuth, stripTenantFields } from '@/lib/session';

export const dynamic = 'force-dynamic';

/**
 * POST /api/deposits/move-folder
 * Bulk-moves one or more Fixed Deposits belonging to the authenticated user
 * into a target folder (or Uncategorized when folderId is null / 'uncategorized').
 */
export const POST = withAuth(async (request: NextRequest, { user }) => {
  try {
    let rawBody: any;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request payload.' }, { status: 400 });
    }

    const body = stripTenantFields(rawBody);
    const depositIds = Array.isArray(body.depositIds)
      ? body.depositIds.map((id: any) => String(id).trim()).filter(Boolean)
      : [];

    if (depositIds.length === 0) {
      return NextResponse.json(
        { error: 'At least one depositId is required.' },
        { status: 400 }
      );
    }

    const rawFolderId = body.folderId;
    const folderId =
      rawFolderId &&
      String(rawFolderId).trim() !== '' &&
      String(rawFolderId).trim().toLowerCase() !== 'uncategorized'
        ? String(rawFolderId).trim()
        : null;

    if (folderId) {
      const { data: folderExists } = await supabase
        .from('deposit_folders')
        .select('id')
        .eq('id', folderId)
        .eq('userId', user.id)
        .maybeSingle();

      if (!folderExists) {
        return NextResponse.json(
          { error: 'Target folder does not exist.' },
          { status: 400 }
        );
      }
    }

    const { data: updated, error: updErr } = await supabase
      .from('fixed_deposits')
      .update({
        folderId,
        updatedAt: new Date().toISOString(),
      })
      .eq('userId', user.id)
      .in('id', depositIds)
      .select('id');

    if (updErr) {
      throw new Error(updErr.message);
    }

    return NextResponse.json(
      {
        success: true,
        movedCount: (updated || []).length,
        folderId,
      },
      { status: 200 }
    );
  } catch (error: any) {
    console.error('[API /api/deposits/move-folder POST] Internal Error:', error);
    return NextResponse.json(
      { error: 'Failed to move deposits to folder.' },
      { status: 500 }
    );
  }
});
