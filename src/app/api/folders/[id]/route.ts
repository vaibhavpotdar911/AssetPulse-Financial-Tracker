import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/db';
import { withAuth, stripTenantFields } from '@/lib/session';
import { VALID_FOLDER_COLORS, VALID_FOLDER_ICONS } from '@/lib/folder-constants';

export const dynamic = 'force-dynamic';

async function resolveId(routeParams: any): Promise<string | null> {
  if (!routeParams) return null;
  if (typeof routeParams.id === 'string') return routeParams.id;
  if (routeParams.params) {
    const resolved = await routeParams.params;
    return resolved?.id || null;
  }
  return null;
}

/**
 * PUT /api/folders/[id]
 * Updates a deposit folder's name, description, color, icon, or sortOrder.
 */
export const PUT = withAuth(async (request: NextRequest, { user }, routeParams) => {
  try {
    const id = await resolveId(routeParams);
    if (!id) {
      return NextResponse.json({ error: 'Folder not found' }, { status: 404 });
    }

    const { data: existing } = await supabase
      .from('deposit_folders')
      .select('*')
      .eq('id', id)
      .eq('userId', user.id)
      .maybeSingle();

    if (!existing) {
      return NextResponse.json({ error: 'Folder not found' }, { status: 404 });
    }

    let rawBody: any;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request payload.' }, { status: 400 });
    }

    const body = stripTenantFields(rawBody);
    const name = body.name !== undefined ? String(body.name).trim() : existing.name;
    const description =
      body.description !== undefined
        ? body.description
          ? String(body.description).trim()
          : null
        : existing.description;
    const color =
      body.color !== undefined ? String(body.color).trim().toLowerCase() : existing.color;
    const icon =
      body.icon !== undefined ? String(body.icon).trim().toLowerCase() : existing.icon;
    const sortOrder =
      body.sortOrder !== undefined ? Number(body.sortOrder) : existing.sortOrder;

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
      return NextResponse.json({ error: 'Invalid folder color.' }, { status: 400 });
    }
    if (!(VALID_FOLDER_ICONS as readonly string[]).includes(icon)) {
      return NextResponse.json({ error: 'Invalid folder icon.' }, { status: 400 });
    }

    // Check case-insensitive duplicate excluding self
    const { data: siblings } = await supabase
      .from('deposit_folders')
      .select('id, name')
      .eq('userId', user.id)
      .neq('id', id);

    const duplicate = (siblings || []).find(
      (f: any) => f.name.toLowerCase() === name.toLowerCase()
    );
    if (duplicate) {
      return NextResponse.json(
        { error: `A folder named "${duplicate.name}" already exists.` },
        { status: 409 }
      );
    }

    const { data: updated, error: updErr } = await supabase
      .from('deposit_folders')
      .update({
        name,
        description,
        color,
        icon,
        sortOrder: isNaN(sortOrder) ? existing.sortOrder : sortOrder,
        updatedAt: new Date().toISOString(),
      })
      .eq('id', existing.id)
      .eq('userId', user.id)
      .select('*')
      .single();

    if (updErr || !updated) {
      throw new Error(updErr?.message || 'Failed to update folder');
    }

    return NextResponse.json(updated, { status: 200 });
  } catch (error: any) {
    console.error('[API /api/folders/[id] PUT] Internal Error:', error);
    return NextResponse.json({ error: 'Failed to update folder.' }, { status: 500 });
  }
});

/**
 * DELETE /api/folders/[id]
 * Deletes a deposit folder. Any fixed deposits inside it are safely moved to Uncategorized (folderId = null).
 */
export const DELETE = withAuth(async (_request: NextRequest, { user }, routeParams) => {
  try {
    const id = await resolveId(routeParams);
    if (!id) {
      return NextResponse.json({ error: 'Folder not found' }, { status: 404 });
    }

    const { data: existing } = await supabase
      .from('deposit_folders')
      .select('id, name')
      .eq('id', id)
      .eq('userId', user.id)
      .maybeSingle();

    if (!existing) {
      return NextResponse.json({ error: 'Folder not found' }, { status: 404 });
    }

    // Gate: Prevent deleting a folder that still contains any fixed deposits
    const { count: depositCount, error: countErr } = await supabase
      .from('fixed_deposits')
      .select('id', { count: 'exact', head: true })
      .eq('folderId', existing.id)
      .eq('userId', user.id);

    if (countErr) {
      throw new Error(countErr.message);
    }

    if ((depositCount ?? 0) > 0) {
      return NextResponse.json(
        {
          error: `Cannot delete folder "${existing.name}" because it still contains ${depositCount} deposit${depositCount === 1 ? '' : 's'}. Move them to another folder or Uncategorized first.`,
        },
        { status: 409 }
      );
    }

    const { error: delErr } = await supabase
      .from('deposit_folders')
      .delete()
      .eq('id', existing.id)
      .eq('userId', user.id);

    if (delErr) {
      throw new Error(delErr.message);
    }

    return NextResponse.json(
      {
        success: true,
        message: `Folder "${existing.name}" deleted.`,
      },
      { status: 200 }
    );
  } catch (error: any) {
    console.error('[API /api/folders/[id] DELETE] Internal Error:', error);
    return NextResponse.json({ error: 'Failed to delete folder.' }, { status: 500 });
  }
});
