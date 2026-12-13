import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/db';
import { withAuth } from '@/lib/session';
import { calculateFixedDeposit, CompoundingFrequency } from '@/lib/financial';
import { formatDate } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export interface FlowNode {
  id: string;
  type:
    | 'OPENED'
    | 'RENEWED'
    | 'UPDATED'
    | 'MATURED'
    | 'CLOSED'
    | 'LIQUIDATED'
    | 'ROLLED_BACK'
    | 'DELETED'
    | 'ACTIVE_HOLDING';
  title: string;
  date: string;
  depositId: string | null;
  principalAmount: number;
  annualRate: number | null;
  compoundingFrequency: string | null;
  startDate: string | null;
  maturityDate: string | null;
  maturityAmount: number | null;
  realizedInterest: number | null;
  penaltyAmount: number | null;
  dispositionType: string | null;
  destinationAccount: string | null;
  rolloverOption: string | null;
  notes: string | null;
  moneyFlowLabel: string;
}

function parseSnapshot(raw: any): any {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(String(raw));
  } catch {
    return {};
  }
}

/**
 * GET /api/deposits/flow?depositId=... or ?accountNumber=...&bankName=...
 * Reconstructs the complete multi-year lifecycle flow of a Fixed Deposit chain
 * (opening -> maturities -> renewals -> updates -> closure/liquidation/rollback).
 */
export const GET = withAuth(async (request: NextRequest, { user }) => {
  try {
    const { searchParams } = new URL(request.url);
    const depositId = searchParams.get('depositId')?.trim();
    let accountNumber = searchParams.get('accountNumber')?.trim();
    let bankName = searchParams.get('bankName')?.trim();

    if (!depositId && !accountNumber) {
      return NextResponse.json(
        { error: 'depositId or accountNumber is required.' },
        { status: 400 }
      );
    }

    // 1. Resolve accountNumber & bankName from depositId if provided
    if (depositId && !accountNumber) {
      const { data: seedDeposit } = await supabase
        .from('fixed_deposits')
        .select('id, bankName, accountNumber')
        .eq('id', depositId)
        .eq('userId', user.id)
        .maybeSingle();

      if (seedDeposit) {
        accountNumber = seedDeposit.accountNumber;
        bankName = seedDeposit.bankName;
      } else {
        // Fallback: deposit might have been deleted, check audit_logs
        const { data: seedLog } = await supabase
          .from('audit_logs')
          .select('bankName, accountNumber')
          .eq('depositId', depositId)
          .eq('userId', user.id)
          .order('createdAt', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (seedLog) {
          accountNumber = seedLog.accountNumber;
          bankName = seedLog.bankName;
        }
      }
    }

    if (!accountNumber) {
      return NextResponse.json({ error: 'Deposit flow not found.' }, { status: 404 });
    }

    // 2. Fetch all deposits & audit logs for this accountNumber (and bankName if available)
    let depQuery = supabase
      .from('fixed_deposits')
      .select('*')
      .eq('userId', user.id)
      .eq('accountNumber', accountNumber);
    if (bankName) depQuery = depQuery.eq('bankName', bankName);

    let logQuery = supabase
      .from('audit_logs')
      .select('*')
      .eq('userId', user.id)
      .eq('accountNumber', accountNumber);
    if (bankName) logQuery = logQuery.eq('bankName', bankName);

    const [{ data: deposits, error: depErr }, { data: logs, error: logErr }] =
      await Promise.all([
        depQuery.order('startDate', { ascending: true }).order('createdAt', { ascending: true }),
        logQuery.order('createdAt', { ascending: true }),
      ]);

    if (depErr) throw new Error(depErr.message);
    if (logErr) throw new Error(logErr.message);

    const depList = deposits || [];
    const logList = logs || [];

    if (depList.length === 0 && logList.length === 0) {
      return NextResponse.json({ error: 'Deposit flow not found.' }, { status: 404 });
    }

    const depById = new Map<string, any>();
    for (const d of depList) depById.set(d.id, d);

    const nodes: FlowNode[] = [];
    let renewalCount = 0;
    let totalRealizedInterest = 0;

    // 3. Build chronological nodes from audit logs (or synthesize from deposits if logs are missing)
    if (logList.length > 0) {
      for (const log of logList) {
        const snap = parseSnapshot(log.snapshotData);
        const state = snap.newState || snap.previousState || depById.get(log.depositId) || {};
        const linkedDep = log.depositId ? depById.get(log.depositId) : null;

        if (log.action === 'CREATED') {
          const isRenewal = Boolean(snap.renewal || snap.priorDepositId);
          if (isRenewal) renewalCount += 1;

          const rate = linkedDep?.annualRate ?? state.annualRate ?? null;
          const comp = linkedDep?.compoundingFrequency ?? state.compoundingFrequency ?? null;
          const start = linkedDep?.startDate ?? state.startDate ?? log.createdAt;
          const matDate = linkedDep?.maturityDate ?? state.maturityDate ?? null;
          const matAmt = linkedDep?.maturityAmount ?? state.maturityAmount ?? null;
          const rollover = snap.rolloverOption || null;

          nodes.push({
            id: log.id,
            type: isRenewal ? 'RENEWED' : 'OPENED',
            title: isRenewal ? `Renewed (Cycle #${renewalCount + 1})` : 'Certificate Opened',
            date: start || log.createdAt,
            depositId: log.depositId || null,
            principalAmount: Number(log.principalAmount) || 0,
            annualRate: rate !== null ? Number(rate) : null,
            compoundingFrequency: comp,
            startDate: start,
            maturityDate: matDate,
            maturityAmount: matAmt !== null ? Number(matAmt) : null,
            realizedInterest: null,
            penaltyAmount: null,
            dispositionType: null,
            destinationAccount: null,
            rolloverOption: rollover,
            notes: log.notes || null,
            moneyFlowLabel: isRenewal
              ? `Rolled over ${Number(log.principalAmount).toLocaleString()} @ ${rate ?? '?'}%`
              : `Invested ${Number(log.principalAmount).toLocaleString()} @ ${rate ?? '?'}%`,
          });
        } else if (log.action === 'UPDATED') {
          const newState = snap.newState || linkedDep || {};
          nodes.push({
            id: log.id,
            type: 'UPDATED',
            title: 'Terms Modified',
            date: log.createdAt,
            depositId: log.depositId || null,
            principalAmount: Number(log.principalAmount) || 0,
            annualRate: newState.annualRate !== undefined ? Number(newState.annualRate) : null,
            compoundingFrequency: newState.compoundingFrequency || null,
            startDate: newState.startDate || null,
            maturityDate: newState.maturityDate || null,
            maturityAmount: newState.maturityAmount !== undefined ? Number(newState.maturityAmount) : null,
            realizedInterest: log.realizedInterest !== null ? Number(log.realizedInterest) : null,
            penaltyAmount: null,
            dispositionType: null,
            destinationAccount: null,
            rolloverOption: null,
            notes: log.notes || null,
            moneyFlowLabel: `Updated terms (${newState.annualRate ?? '?'}%)`,
          });
        } else if (log.action === 'CLOSED' || log.action === 'LIQUIDATED') {
          const realized = Number(log.realizedInterest) || 0;
          const penalty = Number(log.penaltyAmount) || 0;
          totalRealizedInterest += realized;
          const isReinvested = log.dispositionType === 'MATURED_REINVESTED';

          nodes.push({
            id: log.id,
            type: log.action === 'LIQUIDATED' ? 'LIQUIDATED' : 'CLOSED',
            title:
              log.action === 'LIQUIDATED'
                ? 'Prematurely Liquidated'
                : isReinvested
                  ? 'Matured & Reinvested'
                  : 'Matured & Closed',
            date: linkedDep?.maturityDate || snap.previousState?.maturityDate || log.createdAt,
            depositId: log.depositId || null,
            principalAmount: Number(log.principalAmount) || 0,
            annualRate: snap.previousState?.annualRate ?? null,
            compoundingFrequency: snap.previousState?.compoundingFrequency ?? null,
            startDate: snap.previousState?.startDate ?? null,
            maturityDate: snap.previousState?.maturityDate ?? null,
            maturityAmount: Number(log.principalAmount) + realized - penalty,
            realizedInterest: realized,
            penaltyAmount: penalty,
            dispositionType: log.dispositionType || null,
            destinationAccount: log.destinationAccount || null,
            rolloverOption: snap.rolloverOption || null,
            notes: log.notes || null,
            moneyFlowLabel: isReinvested
              ? `+${realized.toLocaleString()} interest → Reinvested`
              : `${(Number(log.principalAmount) + realized - penalty).toLocaleString()} → ${log.destinationAccount || log.dispositionType || 'Payout'}`,
          });
        } else if (log.action === 'ROLLED_BACK' || log.action === 'REOPENED') {
          nodes.push({
            id: log.id,
            type: 'ROLLED_BACK',
            title: 'Rolled Back / Reopened',
            date: log.createdAt,
            depositId: log.depositId || null,
            principalAmount: Number(log.principalAmount) || 0,
            annualRate: linkedDep?.annualRate ?? null,
            compoundingFrequency: linkedDep?.compoundingFrequency ?? null,
            startDate: linkedDep?.startDate ?? null,
            maturityDate: linkedDep?.maturityDate ?? null,
            maturityAmount: linkedDep?.maturityAmount ?? null,
            realizedInterest: null,
            penaltyAmount: null,
            dispositionType: null,
            destinationAccount: null,
            rolloverOption: null,
            notes: log.notes || null,
            moneyFlowLabel: 'Closure reversed — certificate reopened',
          });
        } else if (log.action === 'DELETED') {
          nodes.push({
            id: log.id,
            type: 'DELETED',
            title: 'Certificate Deleted',
            date: log.createdAt,
            depositId: log.depositId || null,
            principalAmount: Number(log.principalAmount) || 0,
            annualRate: null,
            compoundingFrequency: null,
            startDate: null,
            maturityDate: null,
            maturityAmount: null,
            realizedInterest: null,
            penaltyAmount: null,
            dispositionType: log.dispositionType || null,
            destinationAccount: log.destinationAccount || null,
            rolloverOption: null,
            notes: log.notes || null,
            moneyFlowLabel: 'Removed from portfolio',
          });
        }
      }
    } else {
      // Fallback if no audit logs exist for legacy records
      depList.forEach((d, idx) => {
        nodes.push({
          id: `dep-${d.id}`,
          type: idx === 0 ? 'OPENED' : 'RENEWED',
          title: idx === 0 ? 'Certificate Opened' : `Renewed (Cycle #${idx + 1})`,
          date: d.startDate,
          depositId: d.id,
          principalAmount: Number(d.principalAmount) || 0,
          annualRate: Number(d.annualRate),
          compoundingFrequency: d.compoundingFrequency,
          startDate: d.startDate,
          maturityDate: d.maturityDate,
          maturityAmount: Number(d.maturityAmount),
          realizedInterest: null,
          penaltyAmount: null,
          dispositionType: null,
          destinationAccount: null,
          rolloverOption: null,
          notes: d.notes || null,
          moneyFlowLabel: `Invested ${Number(d.principalAmount).toLocaleString()} @ ${d.annualRate}%`,
        });
      });
    }

    // 4. Append live current status node if latest deposit is ACTIVE or MATURED
    const latestDeposit = depList.length > 0 ? depList[depList.length - 1] : null;
    let currentAccruedInterest = 0;
    let currentOrFinalValue = 0;

    if (latestDeposit) {
      const metrics = calculateFixedDeposit({
        principal: latestDeposit.principalAmount,
        annualRate: latestDeposit.annualRate,
        compoundingFrequency: latestDeposit.compoundingFrequency as CompoundingFrequency,
        startDate: latestDeposit.startDate,
        maturityDate: latestDeposit.maturityDate,
        currentDate: new Date(),
      });

      if (latestDeposit.status === 'ACTIVE' || latestDeposit.status === 'MATURED') {
        currentAccruedInterest = metrics.accruedInterest;
        currentOrFinalValue = latestDeposit.principalAmount + metrics.accruedInterest;
        const isMatured = latestDeposit.status === 'MATURED' || metrics.isMatured;

        nodes.push({
          id: `live-${latestDeposit.id}`,
          type: isMatured ? 'MATURED' : 'ACTIVE_HOLDING',
          title: isMatured ? 'Matured — Awaiting Renewal / Action' : 'Currently Active & Accruing',
          date: new Date().toISOString(),
          depositId: latestDeposit.id,
          principalAmount: Number(latestDeposit.principalAmount),
          annualRate: Number(latestDeposit.annualRate),
          compoundingFrequency: latestDeposit.compoundingFrequency,
          startDate: latestDeposit.startDate,
          maturityDate: latestDeposit.maturityDate,
          maturityAmount: metrics.maturityAmount,
          realizedInterest: metrics.accruedInterest,
          penaltyAmount: null,
          dispositionType: null,
          destinationAccount: null,
          rolloverOption: null,
          notes: isMatured
            ? `Reached maturity on ${formatDate(latestDeposit.maturityDate)}`
            : `${metrics.daysRemaining} days remaining (${metrics.progressPercentage.toFixed(1)}% complete)`,
          moneyFlowLabel: isMatured
            ? `Matured at ${metrics.maturityAmount.toLocaleString()}`
            : `Accrued +${metrics.accruedInterest.toLocaleString()} → Target ${metrics.maturityAmount.toLocaleString()}`,
        });
      } else {
        // Closed / Liquidated
        const lastClosure = [...nodes]
          .reverse()
          .find((n) => n.type === 'CLOSED' || n.type === 'LIQUIDATED');
        currentOrFinalValue = lastClosure?.maturityAmount ?? latestDeposit.principalAmount;
      }
    }

    const firstNode = nodes[0];
    const lastNode = nodes[nodes.length - 1];

    return NextResponse.json(
      {
        summary: {
          bankName: bankName || latestDeposit?.bankName || logList[0]?.bankName || 'Unknown',
          accountNumber,
          initialPrincipal: firstNode?.principalAmount ?? 0,
          currentOrFinalValue,
          totalRealizedInterest,
          currentAccruedInterest,
          renewalCount,
          spanStartDate: firstNode?.date || null,
          spanEndDate: latestDeposit?.maturityDate || lastNode?.date || null,
          currentStatus: latestDeposit?.status || 'DELETED',
        },
        latestDeposit,
        nodes,
      },
      { status: 200 }
    );
  } catch (error: any) {
    console.error('[API /api/deposits/flow GET] Internal Error:', error);
    return NextResponse.json(
      { error: 'Failed to load deposit lifecycle flow.' },
      { status: 500 }
    );
  }
});
