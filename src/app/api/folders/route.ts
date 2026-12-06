import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/db';
import { withAuth, stripTenantFields } from '@/lib/session';

import { VALID_FOLDER_COLORS, VALID_FOLDER_ICONS } from '@/lib/folder-constants';

export const dynamic = 'force-dynamic';

/**
 * GET /api/folders
 * Returns all deposit folders for the authenticated user, enriched with
 * deposit counts and active principal totals, plus an `uncategorized` summary.
 */
export const GET = withAuth(async (_request: NextRequest, { user }) => {
  try {
    const tDbStart = Date.now();
    const [{ data: folders, error: foldersErr }, { data: deposits, error: depErr }] =
      await Promise.all([
        supabase
          .from('deposit_folders')
          .select('*')
          .eq('userId', user.id)
          .order('sortOrder', { ascending: true })
          .order('createdAt', { ascending: true }),
        supabase
          .from('fixed_deposits')
          .select('id, folderId, status, principalAmount')
          .eq('userId', user.id),
      ]);
    const dbMs = Date.now() - tDbStart;

    if (foldersErr) throw new Error(foldersErr.message);
    if (depErr) throw new Error(depErr.message);

    const statsByFolder = new Map<
      string,
      { depositCount: number; activeCount: number; totalPrincipal: number }
    >();
    const uncategorized = {
      depositCount: 0,
      activeCount: 0,
      totalPrincipal: 0,
    };

    for (const d of deposits || []) {
      const isActive = d.status === 'ACTIVE' || d.status === 'MATURED';
      const principal = Number(d.principalAmount) || 0;

      if (!d.folderId) {
        uncategorized.depositCount += 1;
        if (isActive) {
          uncategorized.activeCount += 1;
          uncategorized.totalPrincipal += principal;
        }
      } else {
        const current = statsByFolder.get(d.folderId) || {
          depositCount: 0,
          activeCount: 0,
          totalPrincipal: 0,
        };
        current.depositCount += 1;
        if (isActive) {
          current.activeCount += 1;
          current.totalPrincipal += principal;
        }
        statsByFolder.set(d.folderId, current);
      }
    }

    const enrichedFolders = (folders || []).map((f: any) => {
      const stats = statsByFolder.get(f.id) || {
        depositCount: 0,
        activeCount: 0,
        totalPrincipal: 0,
      };
      return {
        ...f,
        depositCount: stats.depositCount,
        activeCount: stats.activeCount,
        totalPrincipal: stats.totalPrincipal,
      };
    });

    return NextResponse.json(
      {
        folders: enrichedFolders,
        uncategorized,
      },
      {
        status: 200,
        headers: {
          'Server-Timing': `db;dur=${dbMs}`,
          'Cache-Control': 'no-store, no-cache, must-revalidate, private',
        },
      }
    );
  } catch (error: any) {
    console.error('[API /api/folders GET] Internal Error:', error);
    return NextResponse.json(
      { error: 'Failed to retrieve deposit folders.' },
      { status: 500 }
    );
  }
});

/**
 * POST /api/folders
 * Creates a new deposit folder scoped to the authenticated user.
 */
export const POST = withAuth(async (request: NextRequest, { user }) => {
  try {
    let rawBody: any;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json(
        { error: 'Invalid JSON request payload.' },
        { status: 400 }
      );
    }

    const body = stripTenantFields(rawBody);
    const name = String(body.name || '').trim();
    const description = body.description ? String(body.description).trim() : null;
    const color = body.color ? String(body.color).trim().toLowerCase() : 'emerald';
    const icon = body.icon ? String(body.icon).trim().toLowerCase() : 'folder';

    if (!name) {
      return NextResponse.json({ error: 'Folder name is required.' }, { status: 400 });
    }
    if (name.length > 60) {
      return NextResponse.json(
        { error: 'Folder name must be 60 characters or less.' },
        { status: 400 }
      );
    }
    if (name.toLowerCase() === 'uncategorized') {
      return NextResponse.json(
        { error: '"Uncategorized" is a reserved folder name.' },
        { status: 400 }
      );
    }
    if (!(VALID_FOLDER_COLORS as readonly string[]).includes(color)) {
      return NextResponse.json(
        { error: `Invalid folder color. Must be one of: ${VALID_FOLDER_COLORS.join(', ')}.` },
        { status: 400 }
      );
    }
    if (!(VALID_FOLDER_ICONS as readonly string[]).includes(icon)) {
      return NextResponse.json(
        { error: `Invalid folder icon. Must be one of: ${VALID_FOLDER_ICONS.join(', ')}.` },
        { status: 400 }
      );
    }

    // Check case-insensitive duplicate for this user
    const { data: existingFolders } = await supabase
      .from('deposit_folders')
      .select('id, name, sortOrder')
      .eq('userId', user.id);

    const duplicate = (existingFolders || []).find(
      (f: any) => f.name.toLowerCase() === name.toLowerCase()
    );
    if (duplicate) {
      return NextResponse.json(
        { error: `A folder named "${duplicate.name}" already exists.` },
        { status: 409 }
      );
    }

    const maxSortOrder = (existingFolders || []).reduce(
      (max: number, f: any) => Math.max(max, Number(f.sortOrder) || 0),
      0
    );

    const now = new Date().toISOString();
    const { data: created, error: createErr } = await supabase
      .from('deposit_folders')
      .insert({
        id: crypto.randomUUID(),
        userId: user.id,
        name,
        description,
        color,
        icon,
        sortOrder: maxSortOrder + 1,
        createdAt: now,
        updatedAt: now,
      })
      .select('*')
      .single();

    if (createErr || !created) {
      throw new Error(createErr?.message || 'Failed to create folder');
    }

    return NextResponse.json(
      {
        ...created,
        depositCount: 0,
        activeCount: 0,
        totalPrincipal: 0,
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error('[API /api/folders POST] Internal Error:', error);
    return NextResponse.json(
      { error: 'Failed to create deposit folder.' },
      { status: 500 }
    );
  }
});
