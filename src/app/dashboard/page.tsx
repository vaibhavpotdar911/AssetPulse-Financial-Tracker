'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { DashboardNav } from '@/components/dashboard/dashboard-nav';
import { DepositModal } from '@/components/deposits/deposit-modal';
import { DispositionModal } from '@/components/deposits/disposition-modal';
import { RenewModal } from '@/components/deposits/renew-modal';
import { RenewSipModal } from '@/components/sips/renew-sip-modal';
import { useCurrency } from '@/components/providers/currency-provider';
import { formatDate } from '@/lib/utils';
import { useFolders } from '@/components/providers/folder-provider';
import { FolderBar } from '@/components/folders/folder-bar';
import {
  Wallet,
  TrendingUp,
  PiggyBank,
  ShieldCheck,
  AlertCircle,
  Plus,
  ArrowRight,
  History,
  Building2,
  Calendar,
  Loader2,
  AlertOctagon,
  Clock,
  Coins,
  RotateCw,
} from 'lucide-react';

export default function DashboardPage() {
  const { symbol, formatAmount } = useCurrency();
  const { activeFolderId, activeFolder, loading: foldersLoading, refreshFolders } = useFolders();
  const [deposits, setDeposits] = useState<any[]>([]);
  const [sips, setSips] = useState<any[]>([]);
  const [totalMonthlySip, setTotalMonthlySip] = useState(0);
  const [loading, setLoading] = useState(true);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [selectedDepositForClose, setSelectedDepositForClose] = useState<any | null>(null);
  const [renewingDeposit, setRenewingDeposit] = useState<any | null>(null);
  const [renewingSip, setRenewingSip] = useState<any | null>(null);

  const fetchSips = async () => {
    try {
      const sipRes = await fetch('/api/sips', { cache: 'no-store' });
      if (sipRes.ok) {
        const sData = await sipRes.json();
        if (sData.success) {
          setSips(sData.sips || []);
          setTotalMonthlySip(sData.totalMonthlyCommitment || 0);
        }
      }
    } catch {
      // Offline fallback
    }
  };

  const fetchDashboardData = async () => {
    try {
      setLoading(true);
      const depRes = await fetch(
        `/api/deposits?sortBy=maturityDate&sortOrder=asc&folderId=${encodeURIComponent(activeFolderId)}`,
        { cache: 'no-store' }
      );

      if (depRes.ok) {
        const data = await depRes.json();
        setDeposits(data);
      }
    } catch {
      // Offline fallback
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSips();
  }, []);

  useEffect(() => {
    if (!foldersLoading) {
      fetchDashboardData();
    }
  }, [activeFolderId, foldersLoading]);

  const handleDepositMutationSuccess = async () => {
    await Promise.all([fetchDashboardData(), refreshFolders(), fetchSips()]);
  };

  // Overview metrics calculations
  const activeDeposits = deposits.filter((d) => ['ACTIVE', 'MATURED'].includes(d.status));
  const totalPrincipal = activeDeposits.reduce((sum, d) => sum + (d.principalAmount || 0), 0);
  const totalAccruedInterest = activeDeposits.reduce((sum, d) => sum + (d.accruedInterest || 0), 0);
  const totalMaturityValue = activeDeposits.reduce((sum, d) => sum + (d.maturityAmount || 0), 0);

  // SIP & Recurring Deposit additions
  const totalSipInvested = sips.reduce((sum, s) => sum + (s.totalInvested || 0), 0);
  const totalNetWorth = totalPrincipal + totalAccruedInterest + totalSipInvested;

  // Matured & Unrenewed Contracts identification:
  // 1. Fixed Deposits: Either status is MATURED, or ACTIVE but past maturity date (isMatured or daysRemaining <= 0).
  //    (Exclude deposits that have already been renewed or closed/liquidated).
  const unrenewedMaturedDeposits = deposits.filter(
    (d) =>
      !d.isRenewed &&
      (d.status === 'MATURED' ||
        (d.status === 'ACTIVE' && (d.isMatured || d.daysRemaining === 0 || new Date(d.maturityDate) <= new Date())))
  );

  // 2. Recurring Deposits: RD SIP schedules that have completed their tenure or ended and not renewed
  const unrenewedMaturedRds = sips.filter(
    (s) =>
      s.assetType === 'RECURRING_DEPOSIT' &&
      !s.isRenewed &&
      (s.status === 'COMPLETED' ||
        (s.tenureMonths && s.installmentsExecuted >= s.tenureMonths) ||
        (s.endDate && new Date(s.endDate) <= new Date()))
  );

  const totalUnrenewedMaturedCount = unrenewedMaturedDeposits.length + unrenewedMaturedRds.length;

  const urgent7DaysDeposits = activeDeposits.filter(
    (d) => !d.isMatured && d.status !== 'MATURED' && d.daysRemaining > 0 && d.daysRemaining <= 7
  );

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      <DashboardNav />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
        {/* Header & Quick Actions */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950 dark:text-white">
              {activeFolder ? `${activeFolder.name} — Portfolio Overview` : 'Uncategorized — Portfolio Overview'}
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              {activeFolder?.description
                ? `${activeFolder.description} · Isolated folder totals & maturity horizon.`
                : 'Real-time fixed deposit accruals, performance metrics, and maturity horizon for the open folder.'}
            </p>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => setIsCreateOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-brand-emerald-600 hover:bg-brand-emerald-700 rounded-xl shadow-sm transition-all focus:ring-2 focus:ring-brand-emerald-500"
            >
              <Plus className="h-4 w-4" />
              <span>Add Deposit</span>
            </button>
            <Link
              href="/deposits"
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              <span>View All</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              href="/audit-logs"
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              <History className="h-3.5 w-3.5" />
              <span>Audit Ledger</span>
            </Link>
          </div>
        </div>

        <FolderBar />

        {/* Matured Unrenewed Contracts Reminder & Action Alert */}
        {totalUnrenewedMaturedCount > 0 && (
          <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-rose-500/15 via-rose-500/10 to-amber-500/10 border-2 border-rose-500/30 text-rose-950 dark:text-rose-100 shadow-md">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="h-10 w-10 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0 shadow-sm mt-0.5">
                  <AlertOctagon className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-rose-600 text-white">
                      Action Required
                    </span>
                    <span className="text-xs text-rose-700 dark:text-rose-300 font-semibold">
                      {totalUnrenewedMaturedCount} matured contract{totalUnrenewedMaturedCount > 1 ? 's' : ''} awaiting renewal or update
                    </span>
                  </div>
                  <h3 className="text-base font-extrabold text-slate-950 dark:text-white mt-1">
                    Matured Contracts Pending Renewal
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 max-w-2xl">
                    The following deposits/RDs have reached their maturity date and have not been renewed or updated in the app. Renew them with the same account number to carry forward your principal or record disposition:
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 self-start md:self-auto shrink-0">
                <Link
                  href="/deposits"
                  className="text-xs font-bold text-rose-600 dark:text-rose-400 hover:underline flex items-center gap-1"
                >
                  <span>Deposits</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
                <span className="text-slate-300 dark:text-slate-700">•</span>
                <Link
                  href="/sips"
                  className="text-xs font-bold text-rose-600 dark:text-rose-400 hover:underline flex items-center gap-1"
                >
                  <span>SIPs & RDs</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>

            {/* Matured Summary Chips */}
            <div className="mt-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {/* Fixed Deposits Matured & Unrenewed */}
              {unrenewedMaturedDeposits.map((fd) => {
                const daysOverdue = Math.max(
                  0,
                  Math.floor((new Date().getTime() - new Date(fd.maturityDate).getTime()) / (1000 * 60 * 60 * 24))
                );
                return (
                  <div
                    key={fd.id}
                    className="p-3 rounded-xl bg-white/80 dark:bg-slate-900/80 border border-rose-200/80 dark:border-rose-900/40 flex items-center justify-between gap-3 shadow-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-xs text-slate-900 dark:text-white truncate">
                          {fd.bankName}
                        </span>
                        <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                          FD
                        </span>
                      </div>
                      <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 block truncate">
                        {fd.accountNumber} • Payout: {formatAmount(Number(fd.maturityAmount))}
                      </span>
                      <span className="text-[10px] text-amber-600 dark:text-amber-400 font-medium">
                        {daysOverdue === 0 ? 'Matured today' : `Matured ${daysOverdue} day${daysOverdue > 1 ? 's' : ''} ago`} • Not renewed
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => setRenewingDeposit(fd)}
                        className="px-2.5 py-1.5 text-xs font-bold text-white bg-brand-emerald-600 hover:bg-brand-emerald-700 rounded-lg shadow-xs transition-colors flex items-center gap-1"
                        title="Renew with same account number"
                      >
                        <RotateCw className="h-3 w-3" />
                        <span>Renew</span>
                      </button>
                      <button
                        onClick={() => setSelectedDepositForClose(fd)}
                        className="px-2 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-950/40 rounded-lg transition-colors"
                      >
                        Liquidate
                      </button>
                    </div>
                  </div>
                );
              })}

              {/* Recurring Deposits Matured & Unrenewed */}
              {unrenewedMaturedRds.map((rd) => (
                <div
                  key={rd.id}
                  className="p-3 rounded-xl bg-white/80 dark:bg-slate-900/80 border border-amber-200/80 dark:border-amber-900/40 flex items-center justify-between gap-3 shadow-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold text-xs text-slate-900 dark:text-white truncate">
                        {rd.schemeName || rd.name}
                      </span>
                      <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                        RD
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 block truncate">
                      {rd.folioNumber || 'Folio: —'} • Total: {formatAmount(Number(rd.totalInvested || 0))}
                    </span>
                    <span className="text-[10px] text-amber-600 dark:text-amber-400 font-medium">
                      Tenure completed ({rd.installmentsExecuted || 0}/{rd.tenureMonths || '—'} inst.) • Not renewed
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => setRenewingSip(rd)}
                      className="px-2.5 py-1.5 text-xs font-bold text-white bg-brand-emerald-600 hover:bg-brand-emerald-700 rounded-lg shadow-xs transition-colors flex items-center gap-1"
                      title="Renew RD cycle"
                    >
                      <RotateCw className="h-3 w-3" />
                      <span>Renew RD</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {urgent7DaysDeposits.length > 0 && (
          <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-amber-500/15 via-orange-500/10 to-transparent border-2 border-amber-500/30 text-amber-950 dark:text-amber-100 shadow-sm">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="h-10 w-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-sm mt-0.5">
                  <Clock className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500 text-white">
                      7-Day Proximity Warning
                    </span>
                    <span className="text-xs text-amber-800 dark:text-amber-300 font-semibold">
                      {urgent7DaysDeposits.length} deposit{urgent7DaysDeposits.length > 1 ? 's' : ''} maturing soon
                    </span>
                  </div>
                  <h3 className="text-base font-extrabold text-slate-950 dark:text-white mt-1">
                    Deposits Maturing Within 7 Days
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 max-w-2xl">
                    Review rollover options and payout destination accounts prior to certificate maturity dates.
                  </p>
                </div>
              </div>

              <Link
                href="/deposits"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-amber-800 dark:text-amber-200 bg-amber-500/10 hover:bg-amber-500/20 rounded-lg border border-amber-500/30 transition-colors shrink-0 self-start md:self-auto"
              >
                <span>Prepare Disposition</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            {/* Summary pills */}
            <div className="mt-3.5 flex flex-wrap gap-2.5">
              {urgent7DaysDeposits.map((fd) => (
                <div
                  key={fd.id}
                  className="px-3 py-2 rounded-xl bg-white/70 dark:bg-slate-900/70 border border-amber-200/80 dark:border-amber-900/40 flex items-center gap-3 text-xs"
                >
                  <span className="font-bold text-slate-900 dark:text-white">
                    {fd.bankName} ({fd.accountNumber})
                  </span>
                  <span className="font-mono text-brand-emerald-600 dark:text-brand-emerald-400 font-semibold">
                    {formatAmount(Number(fd.maturityAmount))}
                  </span>
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-500/20 text-amber-800 dark:text-amber-300">
                    {fd.daysRemaining === 1 ? '1 day left' : `${fd.daysRemaining} days left`}
                  </span>
                  <button
                    onClick={() => setRenewingDeposit(fd)}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-brand-emerald-700 dark:text-brand-emerald-400 hover:underline"
                    title="Renew with same account number"
                  >
                    <RotateCw className="h-2.5 w-2.5" />
                    <span>Renew</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Wealth Command Center — Hero Net Worth & Allocation Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Card 1: Total Portfolio Net Worth */}
          <div className="p-5 rounded-2xl brand-glass border border-slate-200/80 dark:border-slate-800/80 shadow-sm relative overflow-hidden">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                Total Net Worth
              </span>
              <div className="h-8 w-8 rounded-lg bg-emerald-500/10 text-brand-emerald-600 flex items-center justify-center">
                <Wallet className="h-4 w-4" />
              </div>
            </div>
            <div className="text-2xl sm:text-3xl font-black font-mono text-slate-950 dark:text-white">
              {formatAmount(totalNetWorth)}
            </div>
            <span className="text-[11px] text-brand-emerald-600 dark:text-brand-emerald-400 font-semibold mt-1 block">
              FDs + Accrued Yield + SIP Capital
            </span>
          </div>

          {/* Card 2: Accrued Interest to Date */}
          <div className="p-5 rounded-2xl brand-glass border border-slate-200/80 dark:border-slate-800/80 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                Accrued FD Interest
              </span>
              <div className="h-8 w-8 rounded-lg bg-emerald-500/10 text-brand-emerald-600 flex items-center justify-center">
                <TrendingUp className="h-4 w-4" />
              </div>
            </div>
            <div className="text-2xl sm:text-3xl font-black font-mono text-brand-emerald-600 dark:text-brand-emerald-400">
              +{formatAmount(totalAccruedInterest)}
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 block">
              Earned yield up to today
            </span>
          </div>

          {/* Card 3: Estimated Maturity Value */}
          <div className="p-5 rounded-2xl brand-glass border border-slate-200/80 dark:border-slate-800/80 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                Total Maturity Amount
              </span>
              <div className="h-8 w-8 rounded-lg bg-indigo-500/10 text-indigo-600 flex items-center justify-center">
                <PiggyBank className="h-4 w-4" />
              </div>
            </div>
            <div className="text-2xl sm:text-3xl font-black font-mono text-indigo-600 dark:text-indigo-400">
              {formatAmount(totalMaturityValue)}
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 block">
              Principal + guaranteed maturity payout
            </span>
          </div>

          {/* Card 4: Active Contracts Count */}
          <div className="p-5 rounded-2xl brand-glass border border-slate-200/80 dark:border-slate-800/80 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                Active Contracts
              </span>
              <div className="h-8 w-8 rounded-lg bg-emerald-500/10 text-brand-emerald-600 flex items-center justify-center">
                <ShieldCheck className="h-4 w-4" />
              </div>
            </div>
            <div className="text-2xl sm:text-3xl font-black text-slate-950 dark:text-white">
              {activeDeposits.length + sips.filter((s) => s.status === 'ACTIVE').length}
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 block">
              {activeDeposits.length} FDs • {sips.filter((s) => s.status === 'ACTIVE').length} SIPs/RDs
            </span>
          </div>
        </div>

        {/* Recent Deposits Table */}
        <div className="brand-glass rounded-2xl border border-slate-200/80 dark:border-slate-800/80 overflow-hidden shadow-sm">
          <div className="p-5 border-b border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-950 dark:text-white">
                Upcoming & Active Deposits
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Sorted by nearest maturity date
              </p>
            </div>
            <Link
              href="/deposits"
              className="text-xs font-semibold text-brand-emerald-600 dark:text-brand-emerald-400 hover:underline flex items-center gap-1"
            >
              <span>Manage All</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {loading ? (
            <div className="p-12 text-center text-slate-400 flex flex-col items-center gap-2">
              <Loader2 className="h-6 w-6 animate-spin text-brand-emerald-600" />
              <span className="text-xs">Loading portfolio data...</span>
            </div>
          ) : activeDeposits.length === 0 ? (
            <div className="p-12 text-center">
              <div className="h-12 w-12 rounded-2xl bg-emerald-500/10 text-brand-emerald-600 flex items-center justify-center mx-auto mb-3">
                <Building2 className="h-6 w-6" />
              </div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-1">
                No active fixed deposits yet
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto mb-4">
                Add your first fixed deposit certificate to begin tracking compounding returns and maturity dates.
              </p>
              <button
                onClick={() => setIsCreateOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-brand-emerald-600 hover:bg-brand-emerald-700 rounded-lg shadow-sm"
              >
                <Plus className="h-4 w-4" />
                <span>Add Fixed Deposit</span>
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100/50 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-semibold uppercase tracking-wider text-[10px]">
                    <th className="py-3 px-4">Bank & Certificate</th>
                    <th className="py-3 px-4">Principal</th>
                    <th className="py-3 px-4">Annual Rate</th>
                    <th className="py-3 px-4">Accrued Interest</th>
                    <th className="py-3 px-4">Maturity Date</th>
                    <th className="py-3 px-4">Progress Horizon</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800/60">
                  {activeDeposits.slice(0, 6).map((fd) => {
                    const isMatured = fd.isMatured || fd.daysRemaining === 0;
                    return (
                      <tr key={fd.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors">
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            <div className="h-8 w-8 rounded-lg bg-emerald-500/10 text-brand-emerald-600 flex items-center justify-center font-bold text-xs shrink-0">
                              {fd.bankName.slice(0, 2).toUpperCase()}
                            </div>
                            <div>
                              <span className="font-semibold text-slate-900 dark:text-white block">
                                {fd.bankName}
                              </span>
                              <span className="text-[11px] text-slate-400 font-mono">
                                {fd.accountNumber}
                              </span>
                            </div>
                          </div>
                        </td>

                        <td className="py-3.5 px-4 font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {formatAmount(fd.principalAmount)}
                        </td>

                        <td className="py-3.5 px-4">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-brand-emerald-700 dark:text-brand-emerald-300">
                            {fd.annualRate}% ({fd.compoundingFrequency.toLowerCase().replace('_', ' ')})
                          </span>
                        </td>

                        <td className="py-3.5 px-4 font-mono text-brand-emerald-600 dark:text-brand-emerald-400 font-semibold">
                          +{formatAmount(Number(fd.accruedInterest || 0))}
                        </td>

                        <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300">
                          <div className="flex items-center gap-1.5">
                            <Calendar className="h-3.5 w-3.5 text-slate-400" />
                            <span>{formatDate(fd.maturityDate)}</span>
                          </div>
                        </td>

                        <td className="py-3.5 px-4 min-w-[140px]">
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[10px]">
                              <span className={`font-semibold ${isMatured ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500'}`}>
                                {isMatured ? 'Matured Today' : `${fd.daysRemaining} days left`}
                              </span>
                              <span className="text-slate-400">{fd.progressPercentage}%</span>
                            </div>
                            <div className="h-1.5 w-full bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${isMatured ? 'bg-amber-500' : 'bg-brand-emerald-500'}`}
                                style={{ width: `${Math.min(100, fd.progressPercentage)}%` }}
                              />
                            </div>
                          </div>
                        </td>

                        <td className="py-3.5 px-4 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              onClick={() => setRenewingDeposit(fd)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-brand-emerald-700 dark:text-brand-emerald-400 hover:text-brand-emerald-800 px-2 py-1 rounded hover:bg-emerald-50 dark:hover:bg-emerald-950/30 transition-colors"
                              title="Renew with same account number"
                            >
                              <RotateCw className="h-3 w-3" />
                              <span>Renew</span>
                            </button>
                            <button
                              onClick={() => setSelectedDepositForClose(fd)}
                              className="text-xs font-semibold text-rose-600 hover:text-rose-700 dark:text-rose-400 px-2 py-1 rounded hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors"
                            >
                              Close
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* SIP Schedules & Upcoming Outflow Calendar Preview */}
        <div className="brand-glass rounded-2xl border border-slate-200/80 dark:border-slate-800/80 overflow-hidden shadow-sm">
          <div className="p-5 border-b border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-950 dark:text-white flex items-center gap-2">
                <Coins className="h-4 w-4 text-brand-emerald-600" />
                <span>Upcoming Systematic Investments & Recurring Outflows</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Scheduled SIPs and Recurring Deposit deductions
              </p>
            </div>
            <Link
              href="/sips"
              className="inline-flex items-center gap-1 text-xs font-semibold text-brand-emerald-600 dark:text-brand-emerald-400 hover:underline"
            >
              <span>Manage SIPs</span>
              <ArrowRight className="h-3 w-3" />
            </Link>
          </div>

          {sips.length === 0 ? (
            <div className="p-8 text-center text-slate-400 space-y-2">
              <Coins className="h-8 w-8 mx-auto opacity-50" />
              <p className="text-xs">No active SIP or RD schedules set up yet.</p>
              <Link
                href="/sips"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-500/10 text-brand-emerald-700 dark:text-brand-emerald-300 border border-emerald-500/30"
              >
                <Plus className="h-3 w-3" />
                <span>Create SIP Schedule</span>
              </Link>
            </div>
          ) : (
            <div className="p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {sips.slice(0, 6).map((sip) => (
                <div
                  key={sip.id}
                  className="p-4 rounded-xl bg-slate-50/70 dark:bg-slate-900/70 border border-slate-200/60 dark:border-slate-800/60 flex items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <span className="font-bold text-slate-900 dark:text-white block line-clamp-1">
                      {sip.name}
                    </span>
                    <span className="text-[11px] text-slate-400 block">
                      Due: {formatDate(sip.nextExecutionDate)} • {sip.frequency.toLowerCase()}
                    </span>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="font-bold font-mono text-brand-emerald-600 dark:text-brand-emerald-400 block">
                      {formatAmount(sip.installmentAmount)}
                    </span>
                    <span className="text-[10px] text-slate-400">
                      {sip.assetType.replace('_', ' ')}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>

      <DepositModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        onSuccess={handleDepositMutationSuccess}
      />

      <DispositionModal
        isOpen={Boolean(selectedDepositForClose)}
        onClose={() => setSelectedDepositForClose(null)}
        onSuccess={handleDepositMutationSuccess}
        deposit={selectedDepositForClose}
        onRenew={(dep) => setRenewingDeposit(dep)}
      />

      <RenewModal
        isOpen={Boolean(renewingDeposit)}
        onClose={() => setRenewingDeposit(null)}
        onSuccess={handleDepositMutationSuccess}
        deposit={renewingDeposit}
      />

      <RenewSipModal
        isOpen={Boolean(renewingSip)}
        onClose={() => setRenewingSip(null)}
        onSuccess={fetchDashboardData}
        sip={renewingSip}
      />
    </div>
  );
}
