import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const mockUser = {
  id: 'user-1',
  email: 'test@assetpulse.dev',
  name: 'Test User',
};

const fromMock = vi.fn();

vi.mock('@/lib/db', () => ({
  supabase: {
    from: (...args: any[]) => fromMock(...args),
  },
}));

vi.mock('@/lib/session', () => ({
  withAuth: (handler: any) => {
    return async (req: NextRequest, context?: any) => handler(req, { user: mockUser }, context);
  },
  stripTenantFields: (body: any) => {
    const clone = { ...body };
    delete clone.userId;
    delete clone.id;
    return clone;
  },
}));

vi.mock('@/lib/audit', () => ({
  recordAuditLog: vi.fn().mockResolvedValue(undefined),
}));

import { GET as getFolders, POST as createFolder } from '@/app/api/folders/route';
import { PUT as updateFolder, DELETE as deleteFolder } from '@/app/api/folders/[id]/route';
import { GET as getDeposits } from '@/app/api/deposits/route';

function makeQueryChain(result: { data?: any; error?: any }) {
  const chain: any = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    neq: vi.fn(() => chain),
    is: vi.fn(() => chain),
    ilike: vi.fn(() => chain),
    order: vi.fn(() => chain),
    insert: vi.fn(() => chain),
    update: vi.fn(() => chain),
    delete: vi.fn(() => chain),
    single: vi.fn().mockResolvedValue(result),
    maybeSingle: vi.fn().mockResolvedValue(result),
    then: (resolve: any) => Promise.resolve(result).then(resolve),
  };
  return chain;
}

describe('Unit Test: Deposit Folders API & Deposit Filtering', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('GET /api/folders aggregates folder stats and uncategorized bucket', async () => {
    const foldersChain = makeQueryChain({
      data: [
        { id: 'f-ret', userId: 'user-1', name: 'Retirement', color: 'blue', icon: 'piggy-bank', sortOrder: 1 },
        { id: 'f-fam', userId: 'user-1', name: 'Family Money', color: 'violet', icon: 'users', sortOrder: 2 },
      ],
      error: null,
    });
    const depositsChain = makeQueryChain({
      data: [
        { id: 'd1', folderId: 'f-ret', status: 'ACTIVE', principalAmount: 100000 },
        { id: 'd2', folderId: 'f-ret', status: 'CLOSED', principalAmount: 50000 },
        { id: 'd3', folderId: null, status: 'ACTIVE', principalAmount: 25000 },
      ],
      error: null,
    });

    fromMock.mockImplementation((table: string) => {
      if (table === 'deposit_folders') return foldersChain;
      if (table === 'fixed_deposits') return depositsChain;
      throw new Error(`Unexpected table ${table}`);
    });

    const req = new NextRequest('http://localhost:3000/api/folders');
    const res = await getFolders(req);
    expect(res.status).toBe(200);
    const data = await res.json();

    expect(data.folders).toHaveLength(2);
    expect(data.folders[0]).toMatchObject({
      id: 'f-ret',
      depositCount: 2,
      activeCount: 1,
      totalPrincipal: 100000,
    });
    expect(data.folders[1]).toMatchObject({
      id: 'f-fam',
      depositCount: 0,
      activeCount: 0,
      totalPrincipal: 0,
    });
    expect(data.uncategorized).toEqual({
      depositCount: 1,
      activeCount: 1,
      totalPrincipal: 25000,
    });
  });

  it('POST /api/folders rejects empty, reserved, invalid color, and duplicate names', async () => {
    const emptyReq = new NextRequest('http://localhost:3000/api/folders', {
      method: 'POST',
      body: JSON.stringify({ name: '   ' }),
    });
    expect((await createFolder(emptyReq)).status).toBe(400);

    const reservedReq = new NextRequest('http://localhost:3000/api/folders', {
      method: 'POST',
      body: JSON.stringify({ name: 'Uncategorized' }),
    });
    expect((await createFolder(reservedReq)).status).toBe(400);

    const badColorReq = new NextRequest('http://localhost:3000/api/folders', {
      method: 'POST',
      body: JSON.stringify({ name: 'Income', color: 'neon-pink' }),
    });
    expect((await createFolder(badColorReq)).status).toBe(400);

    fromMock.mockReturnValueOnce(
      makeQueryChain({
        data: [{ id: 'f-1', name: 'Retirement', sortOrder: 1 }],
        error: null,
      })
    );
    const dupReq = new NextRequest('http://localhost:3000/api/folders', {
      method: 'POST',
      body: JSON.stringify({ name: 'retirement' }),
    });
    expect((await createFolder(dupReq)).status).toBe(409);
  });

  it('POST /api/folders creates a valid folder (201)', async () => {
    const existingChain = makeQueryChain({
      data: [{ id: 'f-1', name: 'Retirement', sortOrder: 1 }],
      error: null,
    });
    const insertChain = makeQueryChain({
      data: {
        id: 'f-2',
        userId: 'user-1',
        name: 'Post-Death Receivables',
        description: 'Estate receivables',
        color: 'amber',
        icon: 'heart',
        sortOrder: 2,
      },
      error: null,
    });

    fromMock.mockReturnValueOnce(existingChain).mockReturnValueOnce(insertChain);

    const req = new NextRequest('http://localhost:3000/api/folders', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Post-Death Receivables',
        description: 'Estate receivables',
        color: 'amber',
        icon: 'heart',
      }),
    });
    const res = await createFolder(req);
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.name).toBe('Post-Death Receivables');
    expect(data.depositCount).toBe(0);
  });

  it('PUT /api/folders/[id] updates folder and DELETE /api/folders/[id] blocks non-empty folders', async () => {
    const findChain = makeQueryChain({
      data: { id: 'f-1', userId: 'user-1', name: 'Income', description: null, color: 'emerald', icon: 'folder', sortOrder: 1 },
      error: null,
    });
    const siblingsChain = makeQueryChain({ data: [], error: null });
    const updateChain = makeQueryChain({
      data: { id: 'f-1', userId: 'user-1', name: 'Salary Income', description: null, color: 'blue', icon: 'briefcase', sortOrder: 1 },
      error: null,
    });

    fromMock
      .mockReturnValueOnce(findChain)
      .mockReturnValueOnce(siblingsChain)
      .mockReturnValueOnce(updateChain);

    const putReq = new NextRequest('http://localhost:3000/api/folders/f-1', {
      method: 'PUT',
      body: JSON.stringify({ name: 'Salary Income', color: 'blue', icon: 'briefcase' }),
    });
    const putRes = await updateFolder(putReq, { params: Promise.resolve({ id: 'f-1' }) });
    expect(putRes.status).toBe(200);

    // DELETE blocked when folder contains deposits (409)
    const nonEmptyFindChain = makeQueryChain({ data: { id: 'f-1', name: 'Salary Income' }, error: null });
    const nonEmptyCountChain = makeQueryChain({ count: 3, error: null } as any);

    fromMock
      .mockReturnValueOnce(nonEmptyFindChain)
      .mockReturnValueOnce(nonEmptyCountChain);

    const blockedRes = await deleteFolder(
      new NextRequest('http://localhost:3000/api/folders/f-1', { method: 'DELETE' }),
      { params: Promise.resolve({ id: 'f-1' }) }
    );
    expect(blockedRes.status).toBe(409);

    // DELETE allowed when folder is empty (200)
    const emptyFindChain = makeQueryChain({ data: { id: 'f-1', name: 'Salary Income' }, error: null });
    const emptyCountChain = makeQueryChain({ count: 0, error: null } as any);
    const delChain = makeQueryChain({ data: null, error: null });

    fromMock
      .mockReturnValueOnce(emptyFindChain)
      .mockReturnValueOnce(emptyCountChain)
      .mockReturnValueOnce(delChain);

    const delReq = new NextRequest('http://localhost:3000/api/folders/f-1', { method: 'DELETE' });
    const delRes = await deleteFolder(delReq, { params: Promise.resolve({ id: 'f-1' }) });
    expect(delRes.status).toBe(200);
    expect(delChain.delete).toHaveBeenCalled();
  });

  it('GET /api/deposits applies folderId filtering for uncategorized and specific folders', async () => {
    const uncatChain = makeQueryChain({ data: [], error: null });
    fromMock.mockReturnValueOnce(uncatChain);

    await getDeposits(new NextRequest('http://localhost:3000/api/deposits?folderId=uncategorized'));
    expect(uncatChain.is).toHaveBeenCalledWith('folderId', null);

    const folderChain = makeQueryChain({ data: [], error: null });
    fromMock.mockReturnValueOnce(folderChain);

    await getDeposits(new NextRequest('http://localhost:3000/api/deposits?folderId=f-ret'));
    expect(folderChain.eq).toHaveBeenCalledWith('folderId', 'f-ret');
  });
});
