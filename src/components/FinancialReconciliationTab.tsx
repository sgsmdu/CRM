import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
  RefreshCw,
  ShieldCheck,
  Wrench,
  X,
} from 'lucide-react';
import { useSgs } from '../context/SgsContext';
import type {
  ReconciliationCategory,
  ReconciliationIssue,
  ReconciliationSeverity,
} from '../utils/financialReconciliation';
import { round2 } from '../utils/accounting';

const fmtInr = (n: number) =>
  round2(Number(n) || 0).toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(round2(Number(n) || 0)) ? 0 : 2,
    maximumFractionDigits: 2,
  });

const CATEGORY_LABELS: Record<ReconciliationCategory, string> = {
  missing_vendor_payment: 'Money Out Missing Vendor Link',
  orphaned_vendor_payment: 'Orphaned Vendor Payment',
  vendor_bill_paid_mismatch: 'Vendor Bill Paid Mismatch',
  invoice_paid_mismatch: 'Customer Invoice Paid Mismatch',
  bank_account_mismatch: 'Bank Account Link Mismatch',
  duplicate_reference: 'Duplicate Payment Reference',
  unallocated_payments_info: 'Unallocated Advances',
  loan_receivable_mismatch: 'Loan Receivable Mismatch',
  salary_cashflow_mismatch: 'Salary vs Money Out Mismatch',
};

export const FinancialReconciliationTab: React.FC = () => {
  const {
    theme,
    isAdmin,
    adminSettings,
    cashFlow,
    vendorBills,
    vendorPayments,
    vendorPaymentAllocations,
    invoices,
    invoicePayments,
    customerPaymentAllocations,
    moneyLentRecords,
    moneyLentRepayments,
    salaryPayments,
    runFinancialReconciliationAudit,
    applyFinancialReconciliationFix,
  } = useSgs();

  const isDark = theme === 'dark';

  const [auditNonce, setAuditNonce] = useState(0);
  const [severityFilter, setSeverityFilter] = useState<'all' | ReconciliationSeverity>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ReconciliationCategory>('all');
  const [confirmIssue, setConfirmIssue] = useState<ReconciliationIssue | null>(null);
  const [fixReason, setFixReason] = useState('');
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const report = useMemo(() => {
    void auditNonce;
    void cashFlow;
    void vendorBills;
    void vendorPayments;
    void vendorPaymentAllocations;
    void invoices;
    void invoicePayments;
    void customerPaymentAllocations;
    void moneyLentRecords;
    void moneyLentRepayments;
    void salaryPayments;
    return runFinancialReconciliationAudit();
  }, [
    auditNonce,
    cashFlow,
    vendorBills,
    vendorPayments,
    vendorPaymentAllocations,
    invoices,
    invoicePayments,
    customerPaymentAllocations,
    moneyLentRecords,
    moneyLentRepayments,
    salaryPayments,
    runFinancialReconciliationAudit,
  ]);

  const filteredIssues = useMemo(
    () =>
      report.issues.filter(issue => {
        if (severityFilter !== 'all' && issue.severity !== severityFilter) return false;
        if (categoryFilter !== 'all' && issue.category !== categoryFilter) return false;
        return true;
      }),
    [report.issues, severityFilter, categoryFilter]
  );

  const auditLog = adminSettings.reconciliationAuditLog || [];

  const handleConfirmApplyFix = (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmIssue) return;
    const trimmed = fixReason.trim();
    if (!trimmed) {
      setBanner({ type: 'error', text: 'Please enter a reason for this manual reconciliation correction.' });
      return;
    }
    const res = applyFinancialReconciliationFix(confirmIssue, trimmed);
    if (!res.success) {
      setBanner({ type: 'error', text: res.error || 'Could not apply reconciliation fix.' });
      return;
    }
    setBanner({
      type: 'success',
      text: `Reconciliation correction applied (${confirmIssue.title}) and recorded in the Audit Log.`,
    });
    setConfirmIssue(null);
    setFixReason('');
    setAuditNonce(n => n + 1);
  };

  return (
    <div className="space-y-4">
      {/* Top Status & Audit Action Bar */}
      <div
        className={`p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3 ${
          isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-xs'
        }`}
      >
        <div>
          <h3 className="text-base font-bold flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-500" />
            <span>Financial Data Audit &amp; Balance Reconciliation</span>
          </h3>
          <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Read-only integrity scanner across Money Flow, Vendor Hub, Purchase Bills, Customer Invoices, Money Lending, Bank Accounts &amp; Staff Salaries. Historical records are never overwritten automatically.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setAuditNonce(n => n + 1);
            setBanner({ type: 'success', text: 'Reconciliation scan refreshed from live database state.' });
          }}
          className="px-3.5 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Re-run Live Audit</span>
        </button>
      </div>

      {banner && (
        <div
          className={`p-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
            banner.type === 'success'
              ? isDark
                ? 'bg-emerald-950/40 border-emerald-800 text-emerald-300'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : isDark
                ? 'bg-rose-950/40 border-rose-800 text-rose-300'
                : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span className="flex items-center gap-2">
            {banner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            {banner.text}
          </span>
          <button type="button" onClick={() => setBanner(null)} className="cursor-pointer opacity-70 hover:opacity-100">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Health Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className={`p-3.5 rounded-xl border ${isDark ? 'bg-rose-950/20 border-rose-900/60' : 'bg-rose-50/70 border-rose-200'}`}>
          <div className="text-[10px] font-bold uppercase text-rose-600 dark:text-rose-400">Critical Mismatches</div>
          <div className="mt-1 text-2xl font-extrabold font-mono text-rose-600 dark:text-rose-400">
            {report.counts.critical}
          </div>
          <div className="text-[10px] text-slate-500">Orphaned / balance drift</div>
        </div>

        <div className={`p-3.5 rounded-xl border ${isDark ? 'bg-amber-950/20 border-amber-900/60' : 'bg-amber-50/70 border-amber-200'}`}>
          <div className="text-[10px] font-bold uppercase text-amber-600 dark:text-amber-400">Warnings</div>
          <div className="mt-1 text-2xl font-extrabold font-mono text-amber-600 dark:text-amber-400">
            {report.counts.warning}
          </div>
          <div className="text-[10px] text-slate-500">Missing links / duplicates</div>
        </div>

        <div className={`p-3.5 rounded-xl border ${isDark ? 'bg-blue-950/20 border-blue-900/60' : 'bg-blue-50/70 border-blue-200'}`}>
          <div className="text-[10px] font-bold uppercase text-blue-600 dark:text-blue-400">Info / Advances</div>
          <div className="mt-1 text-2xl font-extrabold font-mono text-blue-600 dark:text-blue-400">
            {report.counts.info}
          </div>
          <div className="text-[10px] text-slate-500">Unallocated advance credits</div>
        </div>

        <div className={`p-3.5 rounded-xl border ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
          <div className="text-[10px] font-bold uppercase text-slate-500">Money Flow Ledger</div>
          <div className="mt-1 text-2xl font-extrabold font-mono">
            {report.totalsSummary.activeCashFlowCount}
          </div>
          <div className="text-[10px] text-slate-500">
            Active · {report.totalsSummary.voidedCashFlowCount} voided (audit preserved)
          </div>
        </div>
      </div>

      {/* Cross-Module Reconciled Totals Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
        <div className={`p-3.5 rounded-xl border space-y-1.5 ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Vendor Reconciliation Totals</div>
          <div className="flex justify-between">
            <span>Total Purchase Bills:</span>
            <strong className="font-mono">₹{fmtInr(report.totalsSummary.totalVendorBilled)}</strong>
          </div>
          <div className="flex justify-between">
            <span>Allocated Bill Payments:</span>
            <strong className="font-mono text-emerald-600 dark:text-emerald-400">₹{fmtInr(report.totalsSummary.totalVendorPaid)}</strong>
          </div>
          <div className="flex justify-between">
            <span>Unallocated Vendor Advances:</span>
            <strong className="font-mono text-indigo-600 dark:text-indigo-400">₹{fmtInr(report.totalsSummary.totalVendorUnallocated)}</strong>
          </div>
          <div className="flex justify-between pt-1 border-t border-slate-200 dark:border-slate-800 font-bold">
            <span>Net Vendor Payable:</span>
            <span className="font-mono text-amber-600 dark:text-amber-400">
              ₹{fmtInr(Math.max(0, report.totalsSummary.totalVendorBilled - report.totalsSummary.totalVendorPaid - report.totalsSummary.totalVendorUnallocated))}
            </span>
          </div>
        </div>

        <div className={`p-3.5 rounded-xl border space-y-1.5 ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Customer Reconciliation Totals</div>
          <div className="flex justify-between">
            <span>Total Customer Invoiced:</span>
            <strong className="font-mono">₹{fmtInr(report.totalsSummary.totalCustomerBilled)}</strong>
          </div>
          <div className="flex justify-between">
            <span>Allocated Invoice Receipts:</span>
            <strong className="font-mono text-emerald-600 dark:text-emerald-400">₹{fmtInr(report.totalsSummary.totalCustomerPaid)}</strong>
          </div>
          <div className="flex justify-between">
            <span>Unallocated Customer Advances:</span>
            <strong className="font-mono text-cyan-600 dark:text-cyan-400">₹{fmtInr(report.totalsSummary.totalCustomerUnallocated)}</strong>
          </div>
          <div className="flex justify-between pt-1 border-t border-slate-200 dark:border-slate-800 font-bold">
            <span>Net Customer Receivable:</span>
            <span className="font-mono text-amber-600 dark:text-amber-400">
              ₹{fmtInr(Math.max(0, report.totalsSummary.totalCustomerBilled - report.totalsSummary.totalCustomerPaid - report.totalsSummary.totalCustomerUnallocated))}
            </span>
          </div>
        </div>

        <div className={`p-3.5 rounded-xl border space-y-1.5 ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Money Lending &amp; Audit Status</div>
          <div className="flex justify-between">
            <span>Total Loan Receivable:</span>
            <strong className="font-mono text-sky-600 dark:text-sky-400">₹{fmtInr(report.totalsSummary.totalLoanReceivable)}</strong>
          </div>
          <div className="flex justify-between">
            <span>Logged Manual Corrections:</span>
            <strong className="font-mono">{auditLog.length}</strong>
          </div>
          <div className="flex justify-between pt-1 border-t border-slate-200 dark:border-slate-800">
            <span>System Integrity:</span>
            {report.counts.critical === 0 && report.counts.warning === 0 ? (
              <span className="font-bold text-emerald-600 dark:text-emerald-400">100% Reconciled</span>
            ) : (
              <span className="font-bold text-amber-600 dark:text-amber-400">
                {report.counts.critical + report.counts.warning} item(s) to review
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Filter Bar + Issues List */}
      <div className={`rounded-2xl border overflow-hidden ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-xs'}`}>
        <div className={`px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2 ${isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
          <div className="text-xs font-bold uppercase tracking-wider">
            Detected Audit Findings ({filteredIssues.length})
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={severityFilter}
              onChange={e => setSeverityFilter(e.target.value as any)}
              className={`rounded-lg px-2.5 py-1.5 text-xs border ${
                isDark ? 'bg-slate-900 border-slate-700 text-slate-200' : 'bg-white border-slate-300 text-slate-800'
              }`}
            >
              <option value="all">All Severities ({report.counts.total})</option>
              <option value="critical">Critical ({report.counts.critical})</option>
              <option value="warning">Warning ({report.counts.warning})</option>
              <option value="info">Info ({report.counts.info})</option>
            </select>
            <select
              value={categoryFilter}
              onChange={e => setCategoryFilter(e.target.value as any)}
              className={`rounded-lg px-2.5 py-1.5 text-xs border ${
                isDark ? 'bg-slate-900 border-slate-700 text-slate-200' : 'bg-white border-slate-300 text-slate-800'
              }`}
            >
              <option value="all">All Categories</option>
              {(Object.keys(CATEGORY_LABELS) as ReconciliationCategory[]).map(cat => (
                <option key={cat} value={cat}>
                  {CATEGORY_LABELS[cat]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="p-4">
          {filteredIssues.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <CheckCircle2 className="w-10 h-10 mx-auto text-emerald-500" />
              <div className="text-sm font-bold text-emerald-600 dark:text-emerald-400">
                All Financial Balances Reconcile Cleanly
              </div>
              <p className="text-xs text-slate-500">
                No discrepancies found for the selected filter across Money Flow, Vendor Hub, Billing, Loans, and Salaries.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredIssues.map(issue => (
                <div
                  key={issue.id}
                  className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
                    issue.severity === 'critical'
                      ? isDark ? 'bg-rose-950/20 border-rose-900/60' : 'bg-rose-50/50 border-rose-200'
                      : issue.severity === 'warning'
                        ? isDark ? 'bg-amber-950/20 border-amber-900/60' : 'bg-amber-50/50 border-amber-200'
                        : isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {issue.severity === 'critical' ? (
                        <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
                      ) : issue.severity === 'warning' ? (
                        <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                      ) : (
                        <Info className="w-4 h-4 text-blue-500 shrink-0" />
                      )}
                      <span className="font-bold">{issue.title}</span>
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        {CATEGORY_LABELS[issue.category]}
                      </span>
                      {issue.entityName && (
                        <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                          · {issue.entityName}
                        </span>
                      )}
                    </div>
                    <p className={isDark ? 'text-slate-300' : 'text-slate-700'}>{issue.description}</p>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-slate-500">
                      <span>Record: {issue.recordId}</span>
                      {issue.expectedAmount !== undefined && (
                        <span>Expected: ₹{fmtInr(issue.expectedAmount)}</span>
                      )}
                      {issue.recordedAmount !== undefined && (
                        <span>Recorded: ₹{fmtInr(issue.recordedAmount)}</span>
                      )}
                      {issue.difference !== undefined && Math.abs(issue.difference) > 0.01 && (
                        <span className="font-bold text-rose-600 dark:text-rose-400">
                          Diff: ₹{fmtInr(issue.difference)}
                        </span>
                      )}
                    </div>
                  </div>

                  {issue.fixKind !== 'none' && (
                    <div className="shrink-0">
                      <button
                        type="button"
                        disabled={!isAdmin}
                        onClick={() => {
                          setConfirmIssue(issue);
                          setFixReason('');
                          setBanner(null);
                        }}
                        className="px-3 py-2 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                        title={isAdmin ? issue.fixLabel : 'Admin access required to apply reconciliation corrections'}
                      >
                        <Wrench className="w-3.5 h-3.5" />
                        <span>Review &amp; Fix</span>
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Persistent Reconciliation Audit Log */}
      <div className={`rounded-2xl border overflow-hidden ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-xs'}`}>
        <div className={`px-4 py-3 border-b flex items-center justify-between ${isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
          <div className="text-xs font-bold uppercase tracking-wider flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-blue-500" />
            <span>Reconciliation Audit Log ({auditLog.length})</span>
          </div>
          <span className="text-[11px] text-slate-500">Permanent record of all confirmed manual fixes</span>
        </div>

        <div className="p-4">
          {auditLog.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500">
              No manual reconciliation corrections have been applied yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs min-w-[640px]">
                <thead className={`text-[10px] uppercase border-b ${isDark ? 'text-slate-400 border-slate-800' : 'text-slate-600 border-slate-200'}`}>
                  <tr>
                    <th className="py-2 px-2.5">Timestamp</th>
                    <th className="py-2 px-2.5">Action</th>
                    <th className="py-2 px-2.5">Record ID</th>
                    <th className="py-2 px-2.5">Reason</th>
                    <th className="py-2 px-2.5 text-right">Previous → Corrected</th>
                    <th className="py-2 px-2.5">User</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${isDark ? 'divide-slate-800' : 'divide-slate-100'}`}>
                  {auditLog.slice(0, 50).map(log => (
                    <tr key={log.id}>
                      <td className="py-2 px-2.5 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                        {new Date(log.timestamp).toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 px-2.5 uppercase font-bold text-[10px] text-indigo-600 dark:text-indigo-400">
                        {log.action}
                      </td>
                      <td className="py-2 px-2.5 font-mono text-[11px]">{log.originalTransactionId}</td>
                      <td className="py-2 px-2.5">{log.reason}</td>
                      <td className="py-2 px-2.5 text-right font-mono whitespace-nowrap">
                        ₹{fmtInr(log.previousAmount || 0)} → ₹{fmtInr(log.correctedAmount || 0)}
                      </td>
                      <td className="py-2 px-2.5 text-slate-500">{log.performedBy}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Explicit Confirmation Modal before Applying Any Reconciliation Fix */}
      {confirmIssue && (
        <div
          className="fixed inset-0 z-70 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setConfirmIssue(null)}
        >
          <div
            onClick={e => e.stopPropagation()}
            className={`w-full max-w-lg rounded-2xl border shadow-2xl overflow-hidden ${
              isDark ? 'bg-slate-900 border-slate-700 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className={`px-5 py-3.5 border-b flex items-center justify-between ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
              <h3 className="text-sm font-bold flex items-center gap-2">
                <Wrench className="w-4 h-4 text-indigo-500" />
                <span>Confirm Manual Reconciliation Fix</span>
              </h3>
              <button
                type="button"
                onClick={() => setConfirmIssue(null)}
                className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmApplyFix} className="p-5 space-y-4 text-xs">
              <div className={`p-3.5 rounded-xl border space-y-1.5 ${isDark ? 'bg-indigo-950/30 border-indigo-900' : 'bg-indigo-50 border-indigo-200'}`}>
                <div className="font-bold text-indigo-700 dark:text-indigo-300">
                  {confirmIssue.fixLabel || 'Apply Reconciliation Correction'}
                </div>
                <p className={isDark ? 'text-slate-300' : 'text-slate-700'}>{confirmIssue.description}</p>
                <div className="flex flex-wrap gap-4 pt-1 font-mono text-[11px]">
                  <span>Record: {confirmIssue.recordId}</span>
                  {confirmIssue.recordedAmount !== undefined && (
                    <span>Recorded: ₹{fmtInr(confirmIssue.recordedAmount)}</span>
                  )}
                  {confirmIssue.expectedAmount !== undefined && (
                    <span>Expected: ₹{fmtInr(confirmIssue.expectedAmount)}</span>
                  )}
                </div>
              </div>

              <p className="text-[11px] text-slate-500">
                No historical records will be deleted. This correction will only adjust the mismatched linkage/summary and append a permanent entry to the Reconciliation Audit Log.
              </p>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Audit Reason for This Correction *
                </label>
                <input
                  type="text"
                  required
                  value={fixReason}
                  onChange={e => setFixReason(e.target.value)}
                  placeholder="e.g. Verified against bank statement and synced bill paid amount"
                  className={`w-full rounded-lg px-3 py-2 text-xs border ${
                    isDark ? 'bg-slate-950 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
                  }`}
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setConfirmIssue(null)}
                  className="px-4 py-2 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
                >
                  Confirm &amp; Apply Fix
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
