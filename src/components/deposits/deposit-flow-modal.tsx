'use client';

import React, { useState, useEffect } from 'react';
import {
  X,
  Loader2,
  GitBranch,
  Sparkles,
  RotateCw,
  CheckCircle2,
  AlertTriangle,
  ArrowDown,
  TrendingUp,
  Edit3,
  RotateCcw,
  Trash2,
  Landmark,
  Calendar,
  ArrowRight,
} from 'lucide-react';
import { useCurrency } from '@/components/providers/currency-provider';
import type { FlowNode } from '@/app/api/deposits/flow/route';

interface DepositFlowModalProps {
  isOpen: boolean;
  onClose: () => void;
  depositId?: string | null;
  accountNumber?: string | null;
  bankName?: string | null;
}

interface FlowResponse {
  summary: {
    bankName: string;
    accountNumber: string;
    initialPrincipal: number;
    currentOrFinalValue: number;
    totalRealizedInterest: number;
    currentAccruedInterest: number;
    renewalCount: number;
    spanStartDate: string | null;
    spanEndDate: string | null;
    currentStatus: string;
  };
  nodes: FlowNode[];
}

function getNodeVisuals(type: FlowNode['type']) {
  switch (type) {
    case 'OPENED':
      return {
        Icon: Sparkles,
        ring: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
        pill: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
        line: 'from-emerald-500/60 to-blue-500/40',
      };
    case 'RENEWED':
      return {
        Icon: RotateCw,
        ring: 'border-blue-500/40 bg-blue-500/10 text-blue-600 dark:text-blue-400',
        pill: 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/30',
        line: 'from-blue-500/60 to-emerald-500/40',
      };
    case 'UPDATED':
      return {
        Icon: Edit3,
        ring: 'border-indigo-500/40 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400',
        pill: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
        line: 'from-indigo-500/60 to-slate-400/40',
      };
    case 'MATURED':
      return {
        Icon: CheckCircle2,
        ring: 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400',
        pill: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30',
        line: 'from-amber-500/60 to-emerald-500/40',
      };
    case 'CLOSED':
      return {
        Icon: Landmark,
        ring: 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400',
        pill: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30',
        line: 'from-amber-500/60 to-slate-500/40',
      };
    case 'LIQUIDATED':
      return {
        Icon: AlertTriangle,
        ring: 'border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-400',
        pill: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30',
        line: 'from-rose-500/60 to-slate-500/40',
      };
    case 'ROLLED_BACK':
      return {
        Icon: RotateCcw,
        ring: 'border-purple-500/40 bg-purple-500/10 text-purple-600 dark:text-purple-400',
        pill: 'bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/30',
        line: 'from-purple-500/60 to-emerald-500/40',
      };
    case 'DELETED':
      return {
        Icon: Trash2,
        ring: 'border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400',
        pill: 'bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/30',
        line: 'from-red-500/60 to-slate-500/40',
      };
    case 'ACTIVE_HOLDING':
    default:
      return {
        Icon: TrendingUp,
        ring: 'border-emerald-500/50 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
        pill: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40',
        line: 'from-emerald-500/60 to-emerald-500/20',
      };
  }
}

export function DepositFlowModal({
  isOpen,
  onClose,
  depositId,
  accountNumber,
  bankName,
}: DepositFlowModalProps) {
  const { formatAmount } = useCurrency();
  const [flow, setFlow] = useState<FlowResponse | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || (!depositId && !accountNumber)) return;

    const loadFlow = async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (depositId) params.set('depositId', depositId);
        if (accountNumber) params.set('accountNumber', accountNumber);
        if (bankName) params.set('bankName', bankName);

        const res = await fetch(`/api/deposits/flow?${params.toString()}`);
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Failed to load FD lifecycle flow.');
        }
        setFlow(data);
        if (Array.isArray(data.nodes) && data.nodes.length > 0) {
          setSelectedNodeId(data.nodes[data.nodes.length - 1].id);
        }
      } catch (err: any) {
        setError(err.message || 'Unable to load lifecycle flow.');
      } finally {
        setLoading(false);
      }
    };

    loadFlow();
  }, [isOpen, depositId, accountNumber, bankName]);

  if (!isOpen) return null;

  const selectedNode =
    flow?.nodes.find((n) => n.id === selectedNodeId) || flow?.nodes[0] || null;

  const totalInterest =
    (flow?.summary.totalRealizedInterest || 0) +
    (flow?.summary.currentAccruedInterest || 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm overflow-y-auto">
      <div className="relative w-full max-w-4xl bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden my-6 max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <GitBranch className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <span>{flow?.summary.bankName || bankName || 'Fixed Deposit'} — Lifecycle Flow</span>
                {flow?.summary.currentStatus && (
                  <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                    {flow.summary.currentStatus}
                  </span>
                )}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                Account #{flow?.summary.accountNumber || accountNumber || '—'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-6">
          {loading ? (
            <div className="py-16 flex flex-col items-center gap-3 text-slate-400">
              <Loader2 className="h-7 w-7 animate-spin text-emerald-600" />
              <span className="text-xs">Reconstructing multi-year FD flow...</span>
            </div>
          ) : error ? (
            <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs">
              {error}
            </div>
          ) : flow ? (
            <>
              {/* Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                    Initial Principal
                  </span>
                  <span className="text-base font-bold font-mono text-slate-900 dark:text-white mt-0.5 block">
                    {formatAmount(flow.summary.initialPrincipal)}
                  </span>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                    Current / Final Value
                  </span>
                  <span className="text-base font-bold font-mono text-indigo-600 dark:text-indigo-400 mt-0.5 block">
                    {formatAmount(flow.summary.currentOrFinalValue)}
                  </span>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                    Total Interest Earned
                  </span>
                  <span className="text-base font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-0.5 block">
                    +{formatAmount(totalInterest)}
                  </span>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                    Renewals & Span
                  </span>
                  <span className="text-sm font-bold text-slate-900 dark:text-white mt-0.5 block">
                    {flow.summary.renewalCount} renewal{flow.summary.renewalCount === 1 ? '' : 's'}
                  </span>
                  {flow.summary.spanStartDate && flow.summary.spanEndDate && (
                    <span className="text-[10px] text-slate-400 font-mono">
                      {new Date(flow.summary.spanStartDate).getFullYear()} →{' '}
                      {new Date(flow.summary.spanEndDate).getFullYear()}
                    </span>
                  )}
                </div>
              </div>

              {/* Interactive Flow + Details Split */}
              <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
                {/* Left: Connected Flow Diagram */}
                <div className="lg:col-span-3 space-y-1">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
                    Chronological Money Flow (Click any node to inspect)
                  </div>

                  {flow.nodes.map((node, index) => {
                    const isLast = index === flow.nodes.length - 1;
                    const isSelected = selectedNode?.id === node.id;
                    const { Icon, ring, pill } = getNodeVisuals(node.type);

                    return (
                      <div key={node.id} className="relative">
                        <button
                          type="button"
                          onClick={() => setSelectedNodeId(node.id)}
                          className={`w-full text-left p-3.5 rounded-xl border transition-all flex items-start gap-3.5 ${
                            isSelected
                              ? 'border-emerald-500 bg-emerald-500/5 dark:bg-emerald-500/10 ring-1 ring-emerald-500/40 shadow-sm'
                              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/40 hover:border-slate-300 dark:hover:border-slate-700'
                          }`}
                        >
                          <div
                            className={`h-9 w-9 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${ring}`}
                          >
                            <Icon className="h-4 w-4" />
                          </div>

                          <div className="flex-1 min-w-0">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-bold text-sm text-slate-900 dark:text-white">
                                {node.title}
                              </span>
                              <span className="text-[11px] font-mono text-slate-400 flex items-center gap-1">
                                <Calendar className="h-3 w-3" />
                                {new Date(node.date).toLocaleDateString()}
                              </span>
                            </div>

                            <div className="mt-1.5 flex flex-wrap items-center gap-2">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border ${pill}`}
                              >
                                <ArrowRight className="h-3 w-3" />
                                {node.moneyFlowLabel}
                              </span>
                              {node.destinationAccount && (
                                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                                  Dest: {node.destinationAccount}
                                </span>
                              )}
                            </div>
                          </div>
                        </button>

                        {!isLast && (
                          <div className="flex justify-center py-1">
                            <div className="flex flex-col items-center text-slate-400 dark:text-slate-600">
                              <div className="w-0.5 h-3 bg-slate-300 dark:bg-slate-700" />
                              <ArrowDown className="h-3.5 w-3.5 -my-0.5" />
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Right: Selected Node Inspector */}
                <div className="lg:col-span-2">
                  <div className="sticky top-0 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 space-y-4">
                    <div className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Stage Details
                    </div>

                    {selectedNode ? (
                      <div className="space-y-3 text-xs">
                        <div>
                          <div className="text-base font-bold text-slate-900 dark:text-white">
                            {selectedNode.title}
                          </div>
                          <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                            {new Date(selectedNode.date).toLocaleString()}
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                          <div>
                            <span className="text-[10px] text-slate-400 uppercase block">Principal</span>
                            <span className="font-mono font-semibold text-slate-900 dark:text-white">
                              {formatAmount(selectedNode.principalAmount)}
                            </span>
                          </div>
                          {selectedNode.annualRate !== null && (
                            <div>
                              <span className="text-[10px] text-slate-400 uppercase block">Interest Rate</span>
                              <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                                {selectedNode.annualRate}% p.a.
                              </span>
                            </div>
                          )}
                          {selectedNode.maturityAmount !== null && (
                            <div>
                              <span className="text-[10px] text-slate-400 uppercase block">
                                {selectedNode.type === 'CLOSED' || selectedNode.type === 'LIQUIDATED'
                                  ? 'Final Payout'
                                  : 'Maturity Value'}
                              </span>
                              <span className="font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                                {formatAmount(selectedNode.maturityAmount)}
                              </span>
                            </div>
                          )}
                          {selectedNode.realizedInterest !== null && (
                            <div>
                              <span className="text-[10px] text-slate-400 uppercase block">
                                {selectedNode.type === 'ACTIVE_HOLDING' ? 'Accrued Interest' : 'Realized Interest'}
                              </span>
                              <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                                +{formatAmount(selectedNode.realizedInterest)}
                              </span>
                            </div>
                          )}
                          {selectedNode.penaltyAmount !== null && selectedNode.penaltyAmount > 0 && (
                            <div>
                              <span className="text-[10px] text-slate-400 uppercase block">Penalty</span>
                              <span className="font-mono font-semibold text-rose-600 dark:text-rose-400">
                                -{formatAmount(selectedNode.penaltyAmount)}
                              </span>
                            </div>
                          )}
                          {selectedNode.compoundingFrequency && (
                            <div>
                              <span className="text-[10px] text-slate-400 uppercase block">Compounding</span>
                              <span className="font-medium text-slate-700 dark:text-slate-300">
                                {selectedNode.compoundingFrequency.replace('_', ' ')}
                              </span>
                            </div>
                          )}
                        </div>

                        {(selectedNode.startDate || selectedNode.maturityDate) && (
                          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1">
                            {selectedNode.startDate && (
                              <div className="flex justify-between">
                                <span className="text-slate-400">Start Date</span>
                                <span className="font-mono text-slate-700 dark:text-slate-300">
                                  {new Date(selectedNode.startDate).toLocaleDateString()}
                                </span>
                              </div>
                            )}
                            {selectedNode.maturityDate && (
                              <div className="flex justify-between">
                                <span className="text-slate-400">Maturity Date</span>
                                <span className="font-mono text-slate-700 dark:text-slate-300">
                                  {new Date(selectedNode.maturityDate).toLocaleDateString()}
                                </span>
                              </div>
                            )}
                          </div>
                        )}

                        {(selectedNode.dispositionType || selectedNode.destinationAccount || selectedNode.rolloverOption) && (
                          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1">
                            {selectedNode.rolloverOption && (
                              <div className="flex justify-between">
                                <span className="text-slate-400">Rollover</span>
                                <span className="font-semibold text-blue-600 dark:text-blue-400">
                                  {selectedNode.rolloverOption.replace('_', ' ')}
                                </span>
                              </div>
                            )}
                            {selectedNode.dispositionType && (
                              <div className="flex justify-between">
                                <span className="text-slate-400">Disposition</span>
                                <span className="font-semibold text-amber-600 dark:text-amber-400">
                                  {selectedNode.dispositionType}
                                </span>
                              </div>
                            )}
                            {selectedNode.destinationAccount && (
                              <div className="flex justify-between gap-2">
                                <span className="text-slate-400 shrink-0">Destination</span>
                                <span className="font-mono text-right text-slate-800 dark:text-slate-200 truncate">
                                  {selectedNode.destinationAccount}
                                </span>
                              </div>
                            )}
                          </div>
                        )}

                        {selectedNode.notes && (
                          <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                            <span className="text-[10px] text-slate-400 uppercase block mb-1">Notes</span>
                            <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                              {selectedNode.notes}
                            </p>
                          </div>
                        )}
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
