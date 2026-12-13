'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { DashboardNav } from '@/components/dashboard/dashboard-nav';
import { DiffInspector } from '@/components/audit/diff-inspector';
import { DepositFlowModal } from '@/components/deposits/deposit-flow-modal';
import { RollbackModal } from '@/components/deposits/rollback-modal';
import { RenewModal } from '@/components/deposits/renew-modal';
import { Select } from '@/components/ui/select';
import { DatePicker } from '@/components/ui/date-picker';
import { useCurrency } from '@/components/providers/currency-provider';
import { formatDateTime } from '@/lib/utils';
import {
  History,
  ShieldCheck,
  Search,
  ChevronDown,
  ChevronUp,
  Loader2,
  GitBranch,
  RotateCcw,
} from 'lucide-react';

const ACTION_FILTER_OPTIONS = [
  { value: 'ALL', label: 'All Actions' },
  { value: 'CREATED', label: 'CREATED (Certificate Issued)' },
  { value: 'UPDATED', label: 'UPDATED (Terms Modified)' },
  { value: 'CLOSED', label: 'CLOSED (Tenure Completed)' },
  { value: 'LIQUIDATED', label: 'LIQUIDATED (Early Exit)' },
  { value: 'ROLLED_BACK', label: 'ROLLED_BACK (Reopened / Corrected)' },
  { value: 'DELETED', label: 'DELETED' },
];

export default function AuditLogsPage() {
  const { formatAmount } = useCurrency();
  const [logs, setLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionFilter, setActionFilter] = useState('ALL');
  const [bankQuery, setBankQuery] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);
  const [groupByAccount, setGroupByAccount] = useState(true);
  const [flowTarget, setFlowTarget] = useState<{ depositId?: string | null; accountNumber: string; bankName: string } | null>(null);
  const [rollbackDeposit, setRollbackDeposit] = useState<any | null>(null);
  const [renewingDeposit, setRenewingDeposit] = useState<any | null>(null);
  const [loadingRollbackId, setLoadingRollbackId] = useState<string | null>(null);

  const handleOpenRollback = async (log: any) => {
    if (!log.depositId) return;
    setLoadingRollbackId(log.id);
    try {
      const res = await fetch(`/api/deposits/${log.depositId}`);
      if (res.ok) {
        const dep = await res.json();
        if (dep.status === 'CLOSED' || dep.status === 'LIQUIDATED') {
          setRollbackDeposit(dep);
        } else {
          alert(`This deposit is currently ${dep.status} and cannot be rolled back.`);
        }
      }
    } finally {
      setLoadingRollbackId(null);
    }
  };

  const fetchLogs = React.useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (actionFilter !== 'ALL') params.set('action', actionFilter);
      if (bankQuery.trim()) params.set('bankName', bankQuery.trim());
      if (startDate) params.set('startDate', startDate);
      if (endDate) params.set('endDate', endDate);

      const res = await fetch(`/api/audit-logs?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setLogs(data);
      }
    } catch {
      // Offline fallback
    } finally {
      setLoading(false);
    }
  }, [actionFilter, bankQuery, startDate, endDate]);

  useEffect(() => {
    fetchLogs();
    return () => {
      // no-op
    };
  }, [fetchLogs]);

  // Group logs by (bankName, accountNumber) so each account shows a single latest row
  const displayedRows = useMemo(() => {
    if (!groupByAccount) {
      return logs.map((log) => ({
        key: log.id,
        latest: log,
        history: [log],
        totalRealizedInterest:
          log.realizedInterest !== null && log.realizedInterest !== undefined
            ? Number(log.realizedInterest)
            : null,
      }));
    }

    const groups = new Map<
      string,
      { key: string; latest: any; history: any[]; totalRealizedInterest: number | null }
    >();

    for (const log of logs) {
      const key = `${String(log.bankName || '').trim().toLowerCase()}::${String(log.accountNumber || '').trim().toLowerCase()}`;
      const existing = groups.get(key);
      const interest =
        log.realizedInterest !== null && log.realizedInterest !== undefined
          ? Number(log.realizedInterest)
          : null;

      if (!existing) {
        groups.set(key, {
          key,
          latest: log,
          history: [log],
          totalRealizedInterest: interest,
        });
      } else {
        existing.history.push(log);
        if (interest !== null) {
          existing.totalRealizedInterest = (existing.totalRealizedInterest ?? 0) + interest;
        }
      }
    }

    return Array.from(groups.values());
  }, [logs, groupByAccount]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    fetchLogs();
  };

  const getActionBadge = (action: string) => {
    switch (action) {
      case 'CREATED':
        return 'bg-emerald-500/10 text-brand-emerald-700 dark:text-brand-emerald-300 border-emerald-500/30';
      case 'UPDATED':
        return 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/30';
      case 'CLOSED':
        return 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30';
      case 'LIQUIDATED':
        return 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30';
      case 'DELETED':
        return 'bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/30';
      case 'ROLLED_BACK':
      case 'REOPENED':
        return 'bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/30';
      default:
        return 'bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/30';
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      <DashboardNav />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-brand-emerald-700 dark:text-brand-emerald-300 text-[11px] font-semibold mb-2">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Immutable Ledger Protection Active</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950 dark:text-white">
              Financial Audit Ledger
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              Append-only cryptographic timeline of all portfolio creations, recalculations, closures, and dispositions.
            </p>
          </div>
        </div>

        {/* Filter Toolbar */}
        <div className="relative z-30 p-4 rounded-2xl brand-glass border border-slate-200/80 dark:border-slate-800/80 shadow-sm flex flex-col md:flex-row md:items-center gap-4">
          <form onSubmit={handleSearchSubmit} className="relative flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              placeholder="Filter by bank name..."
              value={bankQuery}
              onChange={(e) => setBankQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-emerald-500 focus:outline-none"
            />
          </form>

          <div className="flex flex-wrap items-center gap-3">
            {/* Action Filter */}
            <div className="min-w-[180px]">
              <Select
                value={actionFilter}
                onChange={setActionFilter}
                options={ACTION_FILTER_OPTIONS}
                size="sm"
                placeholder="All Actions"
              />
            </div>

            {/* Date Range with custom DatePicker */}
            <div className="flex items-center gap-1.5 min-w-[280px]">
              <div className="flex-1">
                <DatePicker
                  value={startDate}
                  onChange={setStartDate}
                  placeholder="From date"
                  size="sm"
                />
              </div>
              <span className="text-slate-400 text-xs px-0.5">to</span>
              <div className="flex-1">
                <DatePicker
                  value={endDate}
                  onChange={setEndDate}
                  placeholder="To date"
                  size="sm"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={() => setGroupByAccount(!groupByAccount)}
              className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                groupByAccount
                  ? 'bg-emerald-500/10 border-emerald-500/40 text-brand-emerald-700 dark:text-brand-emerald-300'
                  : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
              title="Show one row per account number (latest state) or all raw events"
            >
              {groupByAccount ? '1 Row / Account' : 'All Events'}
            </button>

            {(startDate || endDate || bankQuery || actionFilter !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setStartDate('');
                  setEndDate('');
                  setBankQuery('');
                  setActionFilter('ALL');
                }}
                className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 underline"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        {/* Ledger Table */}
        <div className="relative z-10 brand-glass rounded-2xl border border-slate-200/80 dark:border-slate-800/80 overflow-hidden shadow-sm">
          {loading ? (
            <div className="p-16 text-center text-slate-400 flex flex-col items-center gap-2">
              <Loader2 className="h-6 w-6 animate-spin text-brand-emerald-600" />
              <span className="text-xs">Loading ledger entries...</span>
            </div>
          ) : logs.length === 0 ? (
            <div className="p-16 text-center">
              <History className="h-10 w-10 text-slate-400 mx-auto mb-2 opacity-50" />
              <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                No audit records found.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100/50 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-semibold uppercase tracking-wider text-[10px]">
                    <th className="py-3 px-4">Timestamp</th>
                    <th className="py-3 px-4">Action</th>
                    <th className="py-3 px-4">Bank & Account</th>
                    <th className="py-3 px-4">Principal</th>
                    <th className="py-3 px-4">Realized Yield</th>
                    <th className="py-3 px-4">Disposition Type</th>
                    <th className="py-3 px-4 text-right">Inspector</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800/60">
                  {displayedRows.map((row) => {
                    const log = row.latest;
                    const isExpanded = expandedLogId === row.key;
                    const eventCount = row.history.length;
                    return (
                      <React.Fragment key={row.key}>
                        <tr
                          className={`hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors ${
                            isExpanded ? 'bg-slate-50/80 dark:bg-slate-900/80' : ''
                          }`}
                        >
                          <td className="py-3.5 px-4 font-mono text-[11px] text-slate-500">
                            {formatDateTime(log.createdAt)}
                          </td>

                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wider border ${getActionBadge(
                                  log.action
                                )}`}
                              >
                                {log.action}
                              </span>
                              {groupByAccount && eventCount > 1 && (
                                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                  {eventCount} events
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="py-3.5 px-4">
                            <div className="font-semibold text-slate-900 dark:text-white">
                              {log.bankName}
                            </div>
                            <div className="text-[11px] text-slate-400 font-mono">
                              {log.accountNumber}
                            </div>
                          </td>

                          <td className="py-3.5 px-4 font-mono font-semibold text-slate-900 dark:text-white">
                            {formatAmount(log.principalAmount)}
                          </td>

                          <td className="py-3.5 px-4 font-mono">
                            {row.totalRealizedInterest !== null ? (
                              <span className="text-brand-emerald-600 dark:text-brand-emerald-400 font-semibold">
                                +{formatAmount(row.totalRealizedInterest)}
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>

                          <td className="py-3.5 px-4">
                            {log.dispositionType ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-500/10 text-amber-700 dark:text-amber-300">
                                {log.dispositionType}
                              </span>
                            ) : (
                              <span className="text-slate-400 text-[11px]">—</span>
                            )}
                          </td>

                          <td className="py-3.5 px-4 text-right">
                            <div className="inline-flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setFlowTarget({
                                    depositId: log.depositId,
                                    accountNumber: log.accountNumber,
                                    bankName: log.bankName,
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 transition-colors"
                                title="View multi-year FD flow diagram"
                              >
                                <GitBranch className="h-3.5 w-3.5" />
                                <span>Flow</span>
                              </button>
                              {(log.action === 'CLOSED' || log.action === 'LIQUIDATED') && log.depositId && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenRollback(log)}
                                  disabled={loadingRollbackId === log.id}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-purple-500/10 hover:bg-purple-500/20 text-purple-600 dark:text-purple-400 transition-colors disabled:opacity-50"
                                  title="Rollback closed deposit back to active/matured"
                                >
                                  <RotateCcw className="h-3.5 w-3.5" />
                                  <span>{loadingRollbackId === log.id ? '...' : 'Rollback'}</span>
                                </button>
                              )}
                              <button
                                onClick={() => setExpandedLogId(isExpanded ? null : row.key)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 transition-colors"
                              >
                                <span>{isExpanded ? 'Collapse' : 'Inspect'}</span>
                                {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                              </button>
                            </div>
                          </td>
                        </tr>

                        {/* Expanded Interactive Diff / Snapshot Inspector + Prior History */}
                        {isExpanded && (
                          <tr>
                            <td colSpan={7} className="p-4 bg-slate-950/80 space-y-4">
                              <DiffInspector log={log} />
                              {groupByAccount && row.history.length > 1 && (
                                <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 space-y-2">
                                  <div className="flex items-center justify-between">
                                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                                      Prior Events for #{log.accountNumber} ({row.history.length - 1})
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setFlowTarget({
                                          depositId: log.depositId,
                                          accountNumber: log.accountNumber,
                                          bankName: log.bankName,
                                        })
                                      }
                                      className="text-[11px] font-semibold text-indigo-400 hover:text-indigo-300"
                                    >
                                      Open Full Visual Flow →
                                    </button>
                                  </div>
                                  <div className="divide-y divide-slate-800/80">
                                    {row.history.slice(1).map((prev: any) => (
                                      <div key={prev.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                        <div className="flex items-center gap-2">
                                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${getActionBadge(prev.action)}`}>
                                            {prev.action}
                                          </span>
                                          <span className="font-mono text-slate-400">
                                            {formatDateTime(prev.createdAt)}
                                          </span>
                                          <span className="text-slate-300">
                                            Principal: {formatAmount(prev.principalAmount)}
                                          </span>
                                          {prev.realizedInterest !== null && prev.realizedInterest !== undefined && (
                                            <span className="text-emerald-400 font-mono">
                                              +{formatAmount(Number(prev.realizedInterest))}
                                            </span>
                                          )}
                                        </div>
                                        {prev.notes && (
                                          <span className="text-slate-400 truncate max-w-md">{prev.notes}</span>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </main>

      <DepositFlowModal
        isOpen={Boolean(flowTarget)}
        onClose={() => setFlowTarget(null)}
        depositId={flowTarget?.depositId}
        accountNumber={flowTarget?.accountNumber}
        bankName={flowTarget?.bankName}
      />

      <RollbackModal
        isOpen={Boolean(rollbackDeposit)}
        onClose={() => setRollbackDeposit(null)}
        onSuccess={fetchLogs}
        deposit={rollbackDeposit}
        onRenew={(dep) => setRenewingDeposit(dep)}
      />

      <RenewModal
        isOpen={Boolean(renewingDeposit)}
        onClose={() => setRenewingDeposit(null)}
        onSuccess={fetchLogs}
        deposit={renewingDeposit}
      />
    </div>
  );
}
