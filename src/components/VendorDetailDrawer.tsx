import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  Ban,
  Building2,
  CheckCircle2,
  CreditCard,
  Download,
  Edit2,
  Eye,
  FileSpreadsheet,
  FileText,
  IndianRupee,
  Layers,
  Loader2,
  MapPin,
  Phone,
  Plus,
  Receipt,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react';
import { useSgs } from '../context/SgsContext';
import type { CashFlowEntry, Vendor, VendorBill } from '../types';
import {
  buildVendorCompleteLedger,
  exportVendorLedgerToCsv,
  filterVendorLedger,
  VendorLedgerFilter,
  VendorPaymentLedgerRow,
} from '../utils/vendorLedger';
import { formatAccountLabel } from '../utils/moneyFlow';
import { round2 } from '../utils/accounting';
import { generateA4PortraitPdfFromElement, triggerBlobDownload } from '../utils/pdfShare';
import { TransactionEditVoidModal, TransactionModalMode } from './TransactionEditVoidModal';

export type VendorDetailTab = 'payments' | 'bills' | 'advances';

interface VendorDetailDrawerProps {
  vendor: Vendor;
  initialTab?: VendorDetailTab;
  initialOutstandingOnly?: boolean;
  onClose: () => void;
  onMakePayment: (vendor: Vendor) => void;
  onEditVendor: (vendor: Vendor) => void;
  onNewBill: (vendor: Vendor) => void;
  onViewBill: (bill: VendorBill) => void;
  onEditBill: (bill: VendorBill) => void;
  onPayBill: (bill: VendorBill) => void;
}

const fmtInr = (n: number) =>
  round2(Number(n) || 0).toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(round2(Number(n) || 0)) ? 0 : 2,
    maximumFractionDigits: 2,
  });

export const VendorDetailDrawer: React.FC<VendorDetailDrawerProps> = ({
  vendor,
  initialTab = 'payments',
  initialOutstandingOnly = false,
  onClose,
  onMakePayment,
  onEditVendor,
  onNewBill,
  onViewBill,
  onEditBill,
  onPayBill,
}) => {
  const {
    vendorBills,
    vendorPayments,
    vendorPaymentAllocations,
    cashFlow,
    bankAccounts,
    allocateVendorAdvanceToBills,
    adminSettings,
    theme,
  } = useSgs();

  const isDark = theme === 'dark';

  const [activeTab, setActiveTab] = useState<VendorDetailTab>(initialTab);
  const [filter, setFilter] = useState<VendorLedgerFilter>({
    dateFrom: '',
    dateTo: '',
    billId: 'all',
    paymentMode: 'all',
    outstandingOnly: initialOutstandingOnly,
  });

  // Payment detail & edit/void modal state
  const [selectedPayment, setSelectedPayment] = useState<VendorPaymentLedgerRow | null>(null);
  const [txModalState, setTxModalState] = useState<{ entry: CashFlowEntry; mode: TransactionModalMode } | null>(null);

  const openPaymentAction = (row: VendorPaymentLedgerRow, mode: TransactionModalMode) => {
    const cf = row.cashFlowEntryId ? cashFlow.find(c => c.id === row.cashFlowEntryId) : undefined;
    if (!cf) {
      setExportFeedback({
        type: 'error',
        text: 'This legacy payment record is not linked to a Money Flow entry. Use Admin Hub → Audit & Reconciliation to inspect.',
      });
      return;
    }
    setSelectedPayment(null);
    setTxModalState({ entry: cf, mode });
  };

  // Advance allocator state
  const [selectedAdvanceId, setSelectedAdvanceId] = useState<string>('');
  const [advanceDraftAmounts, setAdvanceDraftAmounts] = useState<Record<string, string>>({});
  const [advanceFeedback, setAdvanceFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Export feedback state
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [exportFeedback, setExportFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const pdfReportRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab, vendor.id]);

  useEffect(() => {
    setFilter(prev => ({ ...prev, outstandingOnly: initialOutstandingOnly }));
  }, [initialOutstandingOnly, vendor.id]);

  // Live full vendor ledger (always synchronized with Money Flow, Vendor Payments, Allocations & Bills)
  const ledger = useMemo(
    () =>
      buildVendorCompleteLedger({
        vendor,
        vendorBills,
        vendorPayments,
        vendorPaymentAllocations,
        cashFlow,
        bankAccounts,
      }),
    [vendor, vendorBills, vendorPayments, vendorPaymentAllocations, cashFlow, bankAccounts]
  );

  const filtered = useMemo(() => filterVendorLedger(ledger, filter), [ledger, filter]);

  const pendingBills = useMemo(
    () => ledger.billBreakdown.filter(b => b.balance > 0.01),
    [ledger.billBreakdown]
  );

  // Keep selected advance synced with available advances
  useEffect(() => {
    if (ledger.advances.length === 0) {
      setSelectedAdvanceId('');
    } else if (!selectedAdvanceId || !ledger.advances.some(a => a.allocationId === selectedAdvanceId)) {
      setSelectedAdvanceId(ledger.advances[0].allocationId);
    }
  }, [ledger.advances, selectedAdvanceId]);

  const activeAdvance = useMemo(
    () => ledger.advances.find(a => a.allocationId === selectedAdvanceId) || ledger.advances[0] || null,
    [ledger.advances, selectedAdvanceId]
  );

  const totalDraftAdvanceAlloc = useMemo(
    () =>
      round2(
        Object.values(advanceDraftAmounts).reduce((sum, raw) => {
          const val = parseFloat(raw);
          return sum + (Number.isFinite(val) && val > 0 ? val : 0);
        }, 0)
      ),
    [advanceDraftAmounts]
  );

  const remainingSelectedAdvance = useMemo(
    () => round2(Math.max(0, (activeAdvance?.availableAmount || 0) - totalDraftAdvanceAlloc)),
    [activeAdvance, totalDraftAdvanceAlloc]
  );

  const hasActiveFilters = Boolean(
    filter.dateFrom ||
      filter.dateTo ||
      (filter.billId && filter.billId !== 'all') ||
      (filter.paymentMode && filter.paymentMode !== 'all') ||
      filter.outstandingOnly
  );

  const handleClearFilters = () => {
    setFilter({
      dateFrom: '',
      dateTo: '',
      billId: 'all',
      paymentMode: 'all',
      outstandingOnly: false,
    });
  };

  const handleAutoDistributeAdvance = () => {
    if (!activeAdvance) return;
    let remaining = round2(activeAdvance.availableAmount);
    const nextDraft: Record<string, string> = {};
    // Distribute FIFO (oldest bills first)
    const oldestFirst = [...pendingBills].sort((a, b) =>
      (a.bill.invoiceDate || '').localeCompare(b.bill.invoiceDate || '')
    );
    for (const row of oldestFirst) {
      if (remaining <= 0.01) break;
      const take = round2(Math.min(remaining, row.balance));
      if (take > 0) {
        nextDraft[row.bill.id] = String(take);
        remaining = round2(remaining - take);
      }
    }
    setAdvanceDraftAmounts(nextDraft);
    setAdvanceFeedback(null);
  };

  const handleApplyAdvanceAllocation = () => {
    setAdvanceFeedback(null);
    if (!activeAdvance) {
      setAdvanceFeedback({ type: 'error', text: 'No unallocated vendor advance available.' });
      return;
    }

    const billAllocations: { vendorBillId: string; amount: number }[] = [];
    for (const row of pendingBills) {
      const val = round2(parseFloat(advanceDraftAmounts[row.bill.id] || '0') || 0);
      if (val <= 0) continue;
      if (val > round2(row.balance + 0.01)) {
        setAdvanceFeedback({
          type: 'error',
          text: `Allocated amount for ${row.bill.invoiceNumber} (₹${fmtInr(val)}) exceeds its pending balance (₹${fmtInr(row.balance)}).`,
        });
        return;
      }
      billAllocations.push({ vendorBillId: row.bill.id, amount: val });
    }

    if (billAllocations.length === 0) {
      setAdvanceFeedback({
        type: 'error',
        text: 'Enter an allocation amount on at least one pending purchase bill (or click Auto-Fill Oldest First).',
      });
      return;
    }

    const totalRequested = round2(billAllocations.reduce((s, x) => s + x.amount, 0));
    if (totalRequested > round2(activeAdvance.availableAmount + 0.01)) {
      setAdvanceFeedback({
        type: 'error',
        text: `Total allocation (₹${fmtInr(totalRequested)}) exceeds selected advance balance (₹${fmtInr(activeAdvance.availableAmount)}).`,
      });
      return;
    }

    const res = allocateVendorAdvanceToBills({
      vendorId: vendor.id,
      vendorName: vendor.name,
      sourceAllocationId: activeAdvance.allocationId,
      billAllocations,
    });

    if (!res.success) {
      setAdvanceFeedback({ type: 'error', text: res.error || 'Could not allocate advance.' });
      return;
    }

    setAdvanceDraftAmounts({});
    setAdvanceFeedback({
      type: 'success',
      text: `₹${fmtInr(res.totalAllocated)} advance allocated across ${billAllocations.length} bill${billAllocations.length > 1 ? 's' : ''}. No duplicate Money Out entry was created.`,
    });
  };

  const handleExportCsv = () => {
    try {
      const csv = exportVendorLedgerToCsv(ledger, filtered.paymentHistory, filtered.billBreakdown);
      const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
      const safeVendor = (vendor.name || 'Vendor').replace(/[^a-zA-Z0-9_-]+/g, '_');
      const today = new Date().toISOString().split('T')[0];
      const fileName = `Vendor_Ledger_${safeVendor}_${today}.csv`;

      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 10000);

      setExportFeedback({ type: 'success', text: `Excel / CSV ledger downloaded (${fileName}).` });
    } catch {
      setExportFeedback({ type: 'error', text: 'Failed to export Excel / CSV file.' });
    }
  };

  const handleExportPdf = async () => {
    if (!pdfReportRef.current || isExportingPdf) return;
    setIsExportingPdf(true);
    setExportFeedback(null);
    try {
      const safeVendor = (vendor.name || 'Vendor').replace(/[^a-zA-Z0-9_-]+/g, '_');
      const today = new Date().toISOString().split('T')[0];
      const { blob, fileName } = await generateA4PortraitPdfFromElement(
        pdfReportRef.current,
        `Vendor_Ledger_${safeVendor}_${today}.pdf`
      );
      triggerBlobDownload(blob, fileName);
      setExportFeedback({ type: 'success', text: `A4 PDF ledger downloaded (${fileName}).` });
    } catch (err) {
      console.error('Vendor Ledger PDF export failed:', err);
      setExportFeedback({ type: 'error', text: 'Could not generate PDF ledger. Please try again.' });
    } finally {
      setIsExportingPdf(false);
    }
  };

  const filteredPaidOutTotal = useMemo(
    () => round2(filtered.paymentHistory.reduce((s, p) => s + p.amount, 0)),
    [filtered.paymentHistory]
  );

  const filteredBillTotal = useMemo(
    () => round2(filtered.billBreakdown.reduce((s, b) => s + b.billAmount, 0)),
    [filtered.billBreakdown]
  );

  const filteredBillBalanceTotal = useMemo(
    () => round2(filtered.billBreakdown.reduce((s, b) => s + b.balance, 0)),
    [filtered.billBreakdown]
  );

  const todayIso = new Date().toISOString().split('T')[0];

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        onClick={e => e.stopPropagation()}
        className={`w-full max-w-6xl max-h-[94vh] flex flex-col rounded-2xl border shadow-2xl overflow-hidden ${
          isDark ? 'bg-slate-900 border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        {/* Top Header */}
        <div
          className={`px-4 sm:px-6 py-4 border-b flex items-start justify-between gap-3 shrink-0 ${
            isDark ? 'bg-slate-950/80 border-slate-800' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
                <Building2 className="w-4 h-4" />
              </div>
              <h2 className="text-base sm:text-lg font-bold tracking-tight truncate">{vendor.name}</h2>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                  isDark ? 'bg-slate-800 text-slate-300' : 'bg-white text-slate-700 border border-slate-200'
                }`}
              >
                {vendor.category || 'Spares'}
              </span>
              {ledger.summary.unallocatedVendorAdvance > 0.01 && (
                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-600 text-white">
                  Advance Credit: ₹{fmtInr(ledger.summary.unallocatedVendorAdvance)}
                </span>
              )}
            </div>
            <div className={`mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
              {vendor.phone && (
                <span className="inline-flex items-center gap-1 font-mono">
                  <Phone className="w-3 h-3 text-blue-500" />
                  {vendor.phone}
                </span>
              )}
              {vendor.gstin && (
                <span className="font-mono">
                  GSTIN: <strong className={isDark ? 'text-slate-200' : 'text-slate-800'}>{vendor.gstin}</strong>
                </span>
              )}
              {vendor.upiId && (
                <span className="inline-flex items-center gap-1 font-mono text-emerald-600 dark:text-emerald-400">
                  <CreditCard className="w-3 h-3" />
                  {vendor.upiId}
                </span>
              )}
              {vendor.address && (
                <span className="inline-flex items-center gap-1 truncate max-w-md">
                  <MapPin className="w-3 h-3 text-rose-500 shrink-0" />
                  {vendor.address}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onEditVendor(vendor)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border inline-flex items-center gap-1 cursor-pointer transition-colors ${
                isDark ? 'border-slate-700 text-slate-300 hover:bg-slate-800' : 'border-slate-300 text-slate-700 hover:bg-white'
              }`}
            >
              <Edit2 className="w-3.5 h-3.5 text-blue-500" />
              <span className="hidden sm:inline">Edit Vendor</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className={`p-1.5 rounded-lg cursor-pointer transition-colors ${
                isDark ? 'text-slate-400 hover:bg-slate-800 hover:text-white' : 'text-slate-500 hover:bg-slate-200/70 hover:text-slate-900'
              }`}
              title="Close Vendor Details"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* A. Vendor Account Summary Cards (All 5 Separate Values + Excess Credit if > 0) */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
            <div className={`p-3 rounded-xl border ${isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">1. Total Purchase</div>
              <div className="mt-1 text-base sm:text-lg font-extrabold font-mono">
                ₹{fmtInr(ledger.summary.totalPurchaseAmount)}
              </div>
              <div className="text-[10px] text-slate-500">
                {ledger.summary.totalBillCount} bill{ledger.summary.totalBillCount === 1 ? '' : 's'} ({ledger.summary.pendingBillCount} pending)
              </div>
            </div>

            <div className={`p-3 rounded-xl border ${isDark ? 'bg-blue-950/20 border-blue-900/50' : 'bg-blue-50/70 border-blue-200'}`}>
              <div className="text-[10px] font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                2. Allocated Paid
              </div>
              <div className="mt-1 text-base sm:text-lg font-extrabold font-mono text-blue-700 dark:text-blue-400">
                ₹{fmtInr(ledger.summary.totalAllocatedPayments)}
              </div>
              <div className="text-[10px] text-blue-700/80 dark:text-blue-400/80">
                Matched to bills
              </div>
            </div>

            <div className={`p-3 rounded-xl border ${isDark ? 'bg-indigo-950/25 border-indigo-800/60' : 'bg-indigo-50/80 border-indigo-200'}`}>
              <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-400">
                3. Unallocated / Advance
              </div>
              <div className="mt-1 text-base sm:text-lg font-extrabold font-mono text-indigo-700 dark:text-indigo-300">
                ₹{fmtInr(ledger.summary.unallocatedVendorAdvance)}
              </div>
              <div className="text-[10px] text-indigo-700/80 dark:text-indigo-400/80">
                {ledger.advances.length} active credit{ledger.advances.length === 1 ? '' : 's'}
              </div>
            </div>

            <div className={`p-3 rounded-xl border ${isDark ? 'bg-emerald-950/20 border-emerald-900/50' : 'bg-emerald-50/70 border-emerald-200'}`}>
              <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                4. Total Paid Amount
              </div>
              <div className="mt-1 text-base sm:text-lg font-extrabold font-mono text-emerald-700 dark:text-emerald-400">
                ₹{fmtInr(ledger.summary.totalPaidOut)}
              </div>
              <div className="text-[10px] text-emerald-700/80 dark:text-emerald-400/80">
                Allocated + Advance ({ledger.paymentHistory.length} tx)
              </div>
            </div>

            <div className={`p-3 rounded-xl border col-span-2 sm:col-span-1 ${isDark ? 'bg-amber-950/20 border-amber-900/50' : 'bg-amber-50/70 border-amber-200'}`}>
              <div className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                5. Net Outstanding
              </div>
              <div className="mt-1 text-base sm:text-lg font-extrabold font-mono text-amber-700 dark:text-amber-400">
                ₹{fmtInr(ledger.summary.totalOutstandingBalance)}
              </div>
              <div className="text-[10px] text-amber-700/80 dark:text-amber-400/80">
                {ledger.summary.excessCreditBalance > 0.01
                  ? `Excess Vendor Credit: ₹${fmtInr(ledger.summary.excessCreditBalance)}`
                  : ledger.summary.billWiseOutstanding > ledger.summary.totalOutstandingBalance + 0.01
                    ? `Bill-wise due: ₹${fmtInr(ledger.summary.billWiseOutstanding)}`
                    : 'Net payable (≥ ₹0)'}
              </div>
            </div>
          </div>

          {/* E. Quick Actions + Export Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onMakePayment(vendor)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white shadow-xs transition-colors cursor-pointer"
              >
                <ArrowDownLeft className="w-3.5 h-3.5" />
                <span>Make Payment (Money Out)</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('payments')}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  activeTab === 'payments'
                    ? 'bg-blue-600 text-white border-blue-600'
                    : isDark
                      ? 'bg-slate-950 border-slate-800 text-slate-300 hover:bg-slate-800'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Wallet className="w-3.5 h-3.5" />
                <span>View Payment History ({ledger.paymentHistory.length})</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('bills');
                  setFilter(prev => ({ ...prev, outstandingOnly: true }));
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  activeTab === 'bills' && filter.outstandingOnly
                    ? 'bg-amber-600 text-white border-amber-600'
                    : isDark
                      ? 'bg-slate-950 border-slate-800 text-slate-300 hover:bg-slate-800'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Receipt className="w-3.5 h-3.5" />
                <span>View Outstanding Bills ({ledger.summary.pendingBillCount})</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('advances')}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  activeTab === 'advances'
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : isDark
                      ? 'bg-slate-950 border-slate-800 text-slate-300 hover:bg-slate-800'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  Allocate Advance
                  {ledger.summary.unallocatedVendorAdvance > 0.01
                    ? ` (₹${fmtInr(ledger.summary.unallocatedVendorAdvance)})`
                    : ''}
                </span>
              </button>

              <button
                type="button"
                onClick={() => onNewBill(vendor)}
                className={`inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  isDark
                    ? 'bg-slate-950 border-slate-800 text-blue-400 hover:bg-slate-800'
                    : 'bg-blue-50 border-blue-200 text-blue-700 hover:bg-blue-100'
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Bill</span>
              </button>
            </div>

            {/* F. Reports Export */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportPdf}
                disabled={isExportingPdf}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer disabled:opacity-60 ${
                  isDark
                    ? 'bg-slate-950 border-slate-700 text-slate-200 hover:bg-slate-800'
                    : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50'
                }`}
              >
                {isExportingPdf ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5 text-rose-500" />}
                <span>{isExportingPdf ? 'Generating PDF...' : 'Export PDF'}</span>
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  isDark
                    ? 'bg-slate-950 border-slate-700 text-emerald-400 hover:bg-slate-800'
                    : 'bg-white border-slate-300 text-emerald-700 hover:bg-emerald-50'
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Export Excel</span>
              </button>
            </div>
          </div>

          {exportFeedback && (
            <div
              className={`px-3 py-2 rounded-lg text-xs font-medium flex items-center justify-between gap-2 border ${
                exportFeedback.type === 'success'
                  ? isDark
                    ? 'bg-emerald-950/40 border-emerald-800 text-emerald-300'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : isDark
                    ? 'bg-rose-950/40 border-rose-800 text-rose-300'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              <span className="flex items-center gap-1.5">
                {exportFeedback.type === 'success' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                )}
                {exportFeedback.text}
              </span>
              <button type="button" onClick={() => setExportFeedback(null)} className="cursor-pointer opacity-70 hover:opacity-100">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Section Switch Tabs + Ledger Filters */}
          <div
            className={`p-3 rounded-xl border space-y-3 ${
              isDark ? 'bg-slate-950/50 border-slate-800' : 'bg-slate-50/80 border-slate-200'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {(
                  [
                    { id: 'payments', label: 'Money Out – Payment History', count: filtered.paymentHistory.length },
                    { id: 'bills', label: 'Bill-wise Outstanding', count: filtered.billBreakdown.length },
                    { id: 'advances', label: 'Vendor Advances & Allocate', count: ledger.advances.length },
                  ] as const
                ).map(t => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTab(t.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      activeTab === t.id
                        ? 'bg-slate-900 text-white dark:bg-blue-600'
                        : isDark
                          ? 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                          : 'text-slate-600 hover:bg-white hover:text-slate-900'
                    }`}
                  >
                    {t.label}{' '}
                    <span className="ml-1 opacity-75 font-mono">({t.count})</span>
                  </button>
                ))}
              </div>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleClearFilters}
                  className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Clear Filters
                </button>
              )}
            </div>

            {/* Filter Controls (Date-wise, Bill-wise, Payment Mode, Outstanding-only) */}
            {activeTab !== 'advances' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 items-end">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">From Date</label>
                  <input
                    type="date"
                    value={filter.dateFrom || ''}
                    onChange={e => setFilter(prev => ({ ...prev, dateFrom: e.target.value }))}
                    className={`w-full rounded-lg px-2.5 py-1.5 text-xs border ${
                      isDark ? 'bg-slate-900 border-slate-700 text-slate-100' : 'bg-white border-slate-300 text-slate-900'
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">To Date</label>
                  <input
                    type="date"
                    value={filter.dateTo || ''}
                    onChange={e => setFilter(prev => ({ ...prev, dateTo: e.target.value }))}
                    className={`w-full rounded-lg px-2.5 py-1.5 text-xs border ${
                      isDark ? 'bg-slate-900 border-slate-700 text-slate-100' : 'bg-white border-slate-300 text-slate-900'
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Bill Filter</label>
                  <select
                    value={filter.billId || 'all'}
                    onChange={e => setFilter(prev => ({ ...prev, billId: e.target.value }))}
                    className={`w-full rounded-lg px-2.5 py-1.5 text-xs border ${
                      isDark ? 'bg-slate-900 border-slate-700 text-slate-100' : 'bg-white border-slate-300 text-slate-900'
                    }`}
                  >
                    <option value="all">All Purchase Bills & Advances</option>
                    <option value="advance_only">Vendor Advances Only</option>
                    {ledger.billBreakdown.map(row => (
                      <option key={row.bill.id} value={row.bill.id}>
                        {row.bill.invoiceNumber} (₹{fmtInr(row.billAmount)})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Payment Mode</label>
                  <select
                    value={filter.paymentMode || 'all'}
                    onChange={e => setFilter(prev => ({ ...prev, paymentMode: e.target.value }))}
                    className={`w-full rounded-lg px-2.5 py-1.5 text-xs border ${
                      isDark ? 'bg-slate-900 border-slate-700 text-slate-100' : 'bg-white border-slate-300 text-slate-900'
                    }`}
                  >
                    <option value="all">All Payment Modes</option>
                    <option value="cash">Cash</option>
                    <option value="upi">UPI</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="card">Card</option>
                    <option value="cheque">Cheque</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <label className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer select-none border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                  <input
                    type="checkbox"
                    checked={Boolean(filter.outstandingOnly)}
                    onChange={e => setFilter(prev => ({ ...prev, outstandingOnly: e.target.checked }))}
                    className="rounded border-slate-400 text-amber-600 focus:ring-amber-500"
                  />
                  <span>Outstanding Only</span>
                </label>
              </div>
            )}
          </div>

          {/* B. MONEY OUT – PAYMENT HISTORY */}
          {activeTab === 'payments' && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-500">
                  Showing <strong>{filtered.paymentHistory.length}</strong> Money Out payment{filtered.paymentHistory.length === 1 ? '' : 's'} · Total:{' '}
                  <strong className="font-mono text-emerald-700 dark:text-emerald-400">₹{fmtInr(filteredPaidOutTotal)}</strong>
                </span>
                <span className="text-[11px] text-slate-400">Click any payment row to view full transaction & allocation details</span>
              </div>

              {filtered.paymentHistory.length === 0 ? (
                <div
                  className={`py-10 text-center rounded-xl border text-xs ${
                    isDark ? 'bg-slate-950/40 border-slate-800 text-slate-400' : 'bg-slate-50 border-slate-200 text-slate-500'
                  }`}
                >
                  No Money Out payments match the current filter for {vendor.name}.
                </div>
              ) : (
                <div className={`rounded-xl border overflow-x-auto ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
                  <table className="w-full text-xs text-left min-w-[820px]">
                    <thead
                      className={`text-[10px] uppercase tracking-wider font-bold border-b ${
                        isDark ? 'bg-slate-950 text-slate-400 border-slate-800' : 'bg-slate-50 text-slate-600 border-slate-200'
                      }`}
                    >
                      <tr>
                        <th className="px-3 py-2.5">Date</th>
                        <th className="px-3 py-2.5">Payment ID</th>
                        <th className="px-3 py-2.5 text-right">Amount</th>
                        <th className="px-3 py-2.5">Mode</th>
                        <th className="px-3 py-2.5">Cash / Bank Account</th>
                        <th className="px-3 py-2.5">Reference No</th>
                        <th className="px-3 py-2.5">Linked Purchase Bill(s)</th>
                        <th className="px-3 py-2.5">Remarks</th>
                        <th className="px-3 py-2.5 text-center">Status</th>
                        <th className="px-3 py-2.5 text-center">Actions</th>
                      </tr>
                    </thead>
                    <tbody className={`divide-y ${isDark ? 'divide-slate-800/80' : 'divide-slate-100'}`}>
                      {filtered.paymentHistory.map(row => (
                        <tr
                          key={row.id}
                          onClick={() => setSelectedPayment(row)}
                          className={`cursor-pointer transition-colors ${
                            isDark ? 'hover:bg-slate-800/60' : 'hover:bg-blue-50/50'
                          }`}
                        >
                          <td className="px-3 py-2.5 font-mono whitespace-nowrap">{row.date}</td>
                          <td className="px-3 py-2.5 font-mono font-semibold text-blue-600 dark:text-blue-400 whitespace-nowrap">
                            {row.paymentId}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                            ₹{fmtInr(row.amount)}
                          </td>
                          <td className="px-3 py-2.5 uppercase font-semibold whitespace-nowrap">{row.paymentMode}</td>
                          <td className="px-3 py-2.5 whitespace-nowrap">{row.accountLabel}</td>
                          <td className="px-3 py-2.5 font-mono text-slate-500 whitespace-nowrap">
                            {row.referenceNumber || '—'}
                          </td>
                          <td className="px-3 py-2.5">
                            {row.linkedBills.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {row.linkedBills.map(lb => (
                                  <span
                                    key={`${row.id}-${lb.vendorBillId}`}
                                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold ${
                                      isDark
                                        ? 'bg-blue-950/60 text-blue-300 border border-blue-800/60'
                                        : 'bg-blue-50 text-blue-700 border border-blue-200'
                                    }`}
                                  >
                                    <span>{lb.vendorBillNumber}</span>
                                    <span className="opacity-75">(₹{fmtInr(lb.amount)})</span>
                                  </span>
                                ))}
                                {row.unallocatedAmount > 0.01 && (
                                  <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300">
                                    +₹{fmtInr(row.unallocatedAmount)} Advance
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300">
                                Vendor Advance
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-slate-500 max-w-[180px] truncate" title={row.remarks || ''}>
                            {row.remarks || '—'}
                          </td>
                          <td className="px-3 py-2.5 text-center whitespace-nowrap">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                row.status === 'Advance'
                                  ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300'
                                  : row.status === 'Partial Advance'
                                    ? 'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300'
                                    : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                              }`}
                            >
                              {row.status}
                            </span>
                          </td>
                          <td
                            className="px-3 py-2.5 text-center whitespace-nowrap"
                            onClick={e => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center gap-1">
                              {row.cashFlowEntryId && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openPaymentAction(row, 'edit')}
                                    className="p-1 rounded text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950 cursor-pointer"
                                    title="Edit Money Out payment & recalculate bills"
                                  >
                                    <Edit2 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openPaymentAction(row, 'void')}
                                    className="p-1 rounded text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950 cursor-pointer"
                                    title="Void / Reverse Money Out payment"
                                  >
                                    <Ban className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* C. BILL-WISE OUTSTANDING DETAILS */}
          {activeTab === 'bills' && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-500">
                  Showing <strong>{filtered.billBreakdown.length}</strong> bill{filtered.billBreakdown.length === 1 ? '' : 's'} · Total:{' '}
                  <strong className="font-mono">₹{fmtInr(filteredBillTotal)}</strong> · Outstanding:{' '}
                  <strong className="font-mono text-amber-700 dark:text-amber-400">₹{fmtInr(filteredBillBalanceTotal)}</strong>
                </span>
              </div>

              {filtered.billBreakdown.length === 0 ? (
                <div
                  className={`py-10 text-center rounded-xl border text-xs ${
                    isDark ? 'bg-slate-950/40 border-slate-800 text-slate-400' : 'bg-slate-50 border-slate-200 text-slate-500'
                  }`}
                >
                  No purchase bills match the selected filters.
                </div>
              ) : (
                <div className={`rounded-xl border overflow-x-auto ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
                  <table className="w-full text-xs text-left min-w-[760px]">
                    <thead
                      className={`text-[10px] uppercase tracking-wider font-bold border-b ${
                        isDark ? 'bg-slate-950 text-slate-400 border-slate-800' : 'bg-slate-50 text-slate-600 border-slate-200'
                      }`}
                    >
                      <tr>
                        <th className="px-3 py-2.5">Bill No</th>
                        <th className="px-3 py-2.5">Bill Date</th>
                        <th className="px-3 py-2.5 text-right">Bill Amount</th>
                        <th className="px-3 py-2.5 text-right">Paid</th>
                        <th className="px-3 py-2.5 text-right">Balance</th>
                        <th className="px-3 py-2.5">Allocations / Payments Breakdown</th>
                        <th className="px-3 py-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className={`divide-y ${isDark ? 'divide-slate-800/80' : 'divide-slate-100'}`}>
                      {filtered.billBreakdown.map(row => (
                        <tr key={row.bill.id} className={isDark ? 'hover:bg-slate-800/40' : 'hover:bg-slate-50'}>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => onViewBill(row.bill)}
                              className="font-mono font-bold text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              <span>{row.bill.invoiceNumber}</span>
                            </button>
                            <div className="mt-0.5 flex items-center gap-1">
                              <span
                                className={`text-[9px] px-1.5 py-0.2 rounded font-bold uppercase ${
                                  row.bill.isGstBill === false
                                    ? 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                    : 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
                                }`}
                              >
                                {row.bill.isGstBill === false ? 'No GST' : 'GST'}
                              </span>
                              <span
                                className={`text-[9px] px-1.5 py-0.2 rounded font-bold uppercase ${
                                  row.balance <= 0.01
                                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                    : row.paidAmount > 0
                                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                      : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                                }`}
                              >
                                {row.balance <= 0.01 ? 'PAID' : row.paidAmount > 0 ? 'PARTIAL' : 'PENDING'}
                              </span>
                            </div>
                          </td>
                          <td className="px-3 py-2.5 font-mono whitespace-nowrap">{row.bill.invoiceDate}</td>
                          <td className="px-3 py-2.5 text-right font-mono font-bold whitespace-nowrap">
                            ₹{fmtInr(row.billAmount)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                            ₹{fmtInr(row.paidAmount)}
                          </td>
                          <td
                            className={`px-3 py-2.5 text-right font-mono font-bold whitespace-nowrap ${
                              row.balance > 0.01 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-400'
                            }`}
                          >
                            ₹{fmtInr(row.balance)}
                          </td>
                          <td className="px-3 py-2.5">
                            {row.allocations.length === 0 ? (
                              <span className="text-[11px] italic text-slate-400">No payments allocated yet</span>
                            ) : (
                              <div className="flex flex-wrap gap-1">
                                {row.allocations.map(alloc => (
                                  <span
                                    key={alloc.id}
                                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium border ${
                                      alloc.isAdvanceAdjustment
                                        ? isDark
                                          ? 'bg-indigo-950/60 border-indigo-800 text-indigo-300'
                                          : 'bg-indigo-50 border-indigo-200 text-indigo-800'
                                        : isDark
                                          ? 'bg-slate-900 border-slate-700 text-slate-300'
                                          : 'bg-slate-100 border-slate-200 text-slate-700'
                                    }`}
                                    title={alloc.notes || `${alloc.date} via ${alloc.accountLabel}`}
                                  >
                                    <span className="font-mono font-bold">₹{fmtInr(alloc.amount)}</span>
                                    <span className="opacity-75">
                                      {alloc.isAdvanceAdjustment ? 'Advance Adj' : alloc.paymentMode.toUpperCase()} · {alloc.date}
                                    </span>
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => onViewBill(row.bill)}
                                className="px-2 py-1 rounded text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 cursor-pointer"
                              >
                                View
                              </button>
                              <button
                                type="button"
                                onClick={() => onEditBill(row.bill)}
                                className="px-2 py-1 rounded text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 cursor-pointer"
                              >
                                Edit
                              </button>
                              {row.balance > 0.01 && (
                                <button
                                  type="button"
                                  onClick={() => onPayBill(row.bill)}
                                  className="px-2 py-1 rounded text-[11px] font-bold bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                                >
                                  Pay
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* D. VENDOR ADVANCE & ZERO-DUPLICATE ALLOCATOR */}
          {activeTab === 'advances' && (
            <div className="space-y-4">
              {/* Advance Summary List */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div
                  className={`p-4 rounded-xl border space-y-3 ${
                    isDark ? 'bg-slate-950/50 border-slate-800' : 'bg-slate-50/70 border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-indigo-500" />
                      <span>Vendor Advance Records</span>
                    </h3>
                    <button
                      type="button"
                      onClick={() => onMakePayment(vendor)}
                      className="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer inline-flex items-center gap-1"
                    >
                      <Plus className="w-3 h-3" />
                      Record New Advance (Money Out)
                    </button>
                  </div>

                  {ledger.allAdvanceAllocations.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-500">
                      No vendor advances recorded for {vendor.name}. Use <strong>Make Payment (Money Out)</strong> to pay an advance before receiving bills.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {ledger.allAdvanceAllocations.map(alloc => {
                        const avail = round2(Math.max(0, Number(alloc.unallocatedAmount) || 0));
                        const allocated = round2(Math.max(0, (Number(alloc.totalAmount) || 0) - avail));
                        const isSelected = activeAdvance?.allocationId === alloc.id;
                        const accountLbl = formatAccountLabel(
                          alloc.accountType,
                          alloc.bankAccountId,
                          bankAccounts,
                          alloc.paymentMode
                        );

                        return (
                          <div
                            key={alloc.id}
                            onClick={() => {
                              if (avail > 0.01) {
                                setSelectedAdvanceId(alloc.id);
                                setAdvanceDraftAmounts({});
                                setAdvanceFeedback(null);
                              }
                            }}
                            className={`p-3 rounded-xl border text-xs transition-all ${
                              avail > 0.01 ? 'cursor-pointer' : 'opacity-70'
                            } ${
                              isSelected
                                ? isDark
                                  ? 'bg-indigo-950/40 border-indigo-500 ring-1 ring-indigo-500/40'
                                  : 'bg-indigo-50 border-indigo-400 ring-1 ring-indigo-400/30'
                                : isDark
                                  ? 'bg-slate-900 border-slate-800 hover:border-slate-700'
                                  : 'bg-white border-slate-200 hover:border-indigo-300'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-bold">{alloc.date}</span>
                                <span className="uppercase px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                                  {alloc.paymentMode}
                                </span>
                                <span className="text-[11px] text-slate-500">{accountLbl}</span>
                              </div>
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                  avail > 0.01
                                    ? 'bg-indigo-600 text-white'
                                    : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                }`}
                              >
                                {avail > 0.01 ? `₹${fmtInr(avail)} Unallocated` : 'Fully Adjusted'}
                              </span>
                            </div>

                            <div className="mt-2 grid grid-cols-3 gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800 font-mono text-[11px]">
                              <div>
                                <span className="block text-[9px] font-sans uppercase text-slate-500">Original Paid</span>
                                <strong className="text-slate-900 dark:text-white">₹{fmtInr(alloc.totalAmount)}</strong>
                              </div>
                              <div>
                                <span className="block text-[9px] font-sans uppercase text-slate-500">Allocated</span>
                                <strong className="text-emerald-700 dark:text-emerald-400">₹{fmtInr(allocated)}</strong>
                              </div>
                              <div>
                                <span className="block text-[9px] font-sans uppercase text-slate-500">Remaining</span>
                                <strong className="text-indigo-700 dark:text-indigo-300">₹{fmtInr(avail)}</strong>
                              </div>
                            </div>

                            {(alloc.transactionRef || alloc.notes) && (
                              <div className="mt-1.5 text-[11px] text-slate-500 flex flex-wrap gap-x-3">
                                {alloc.transactionRef && <span className="font-mono">Ref: {alloc.transactionRef}</span>}
                                {alloc.notes && <span className="italic truncate">{alloc.notes}</span>}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Multi-Bill Advance Allocator */}
                <div
                  className={`p-4 rounded-xl border space-y-3 ${
                    isDark ? 'bg-slate-950/50 border-slate-800' : 'bg-white border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wider flex items-center gap-1.5">
                        <Layers className="w-4 h-4 text-emerald-500" />
                        <span>Allocate Advance to Purchase Bills</span>
                      </h3>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Adjusts selected advance onto 1 or multiple bills without creating duplicate Money Out entries.
                      </p>
                    </div>
                    {activeAdvance && pendingBills.length > 0 && (
                      <button
                        type="button"
                        onClick={handleAutoDistributeAdvance}
                        className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:border-indigo-800 dark:text-indigo-300 cursor-pointer shrink-0"
                      >
                        Auto-Fill Oldest First
                      </button>
                    )}
                  </div>

                  {advanceFeedback && (
                    <div
                      className={`p-2.5 rounded-lg text-xs font-medium border flex items-start gap-2 ${
                        advanceFeedback.type === 'success'
                          ? isDark
                            ? 'bg-emerald-950/40 border-emerald-800 text-emerald-300'
                            : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : isDark
                            ? 'bg-rose-950/40 border-rose-800 text-rose-300'
                            : 'bg-rose-50 border-rose-200 text-rose-800'
                      }`}
                    >
                      {advanceFeedback.type === 'success' ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                      ) : (
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      )}
                      <span>{advanceFeedback.text}</span>
                    </div>
                  )}

                  {!activeAdvance ? (
                    <div className="py-8 text-center text-xs text-slate-500">
                      No unallocated advance credit available to allocate.
                    </div>
                  ) : pendingBills.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-500">
                      All purchase bills for {vendor.name} are already paid. Your ₹{fmtInr(activeAdvance.availableAmount)} advance will remain available for future purchase bills.
                    </div>
                  ) : (
                    <>
                      <div
                        className={`p-2.5 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-2 ${
                          isDark ? 'bg-indigo-950/30 border-indigo-900' : 'bg-indigo-50/70 border-indigo-200'
                        }`}
                      >
                        <span>
                          Selected Advance ({activeAdvance.date}):{' '}
                          <strong className="font-mono">₹{fmtInr(activeAdvance.availableAmount)}</strong>
                        </span>
                        <span>
                          Allocating: <strong className="font-mono text-emerald-700 dark:text-emerald-400">₹{fmtInr(totalDraftAdvanceAlloc)}</strong> · Left:{' '}
                          <strong className="font-mono text-indigo-700 dark:text-indigo-300">₹{fmtInr(remainingSelectedAdvance)}</strong>
                        </span>
                      </div>

                      <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                        {pendingBills.map(row => (
                          <div
                            key={row.bill.id}
                            className={`p-2.5 rounded-lg border flex items-center justify-between gap-3 text-xs ${
                              isDark ? 'bg-slate-900 border-slate-800' : 'bg-slate-50 border-slate-200'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="font-mono font-bold">{row.bill.invoiceNumber}</div>
                              <div className="text-[11px] text-slate-500">
                                {row.bill.invoiceDate} · Bill ₹{fmtInr(row.billAmount)} · Pending{' '}
                                <strong className="text-amber-700 dark:text-amber-400 font-mono">₹{fmtInr(row.balance)}</strong>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <div className="relative">
                                <IndianRupee className="w-3 h-3 absolute left-2 top-1/2 -translate-y-1/2 text-slate-400" />
                                <input
                                  type="number"
                                  min="0"
                                  max={row.balance}
                                  step="0.01"
                                  placeholder="0"
                                  value={advanceDraftAmounts[row.bill.id] || ''}
                                  onChange={e =>
                                    setAdvanceDraftAmounts(prev => ({
                                      ...prev,
                                      [row.bill.id]: e.target.value,
                                    }))
                                  }
                                  className={`w-28 rounded-lg pl-6 pr-2 py-1.5 text-xs font-mono font-bold text-right border ${
                                    isDark ? 'bg-slate-950 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
                                  }`}
                                />
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  const currentVal = parseFloat(advanceDraftAmounts[row.bill.id] || '0') || 0;
                                  const maxAllowable = round2(Math.min(row.balance, remainingSelectedAdvance + currentVal));
                                  setAdvanceDraftAmounts(prev => ({
                                    ...prev,
                                    [row.bill.id]: maxAllowable > 0 ? String(maxAllowable) : '',
                                  }));
                                }}
                                className="px-2 py-1.5 rounded-lg text-[10px] font-bold border border-slate-300 dark:border-slate-700 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                Max
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="flex justify-end pt-1">
                        <button
                          type="button"
                          onClick={handleApplyAdvanceAllocation}
                          disabled={totalDraftAdvanceAlloc <= 0}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50 cursor-pointer transition-colors"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Confirm Advance Allocation (₹{fmtInr(totalDraftAdvanceAlloc)})</span>
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Payment Transaction Details Sub-Modal */}
      {selectedPayment && (
        <div
          className="fixed inset-0 z-60 bg-slate-950/75 flex items-center justify-center p-4"
          onClick={e => {
            e.stopPropagation();
            setSelectedPayment(null);
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            className={`w-full max-w-lg rounded-2xl border shadow-2xl overflow-hidden ${
              isDark ? 'bg-slate-900 border-slate-700 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div
              className={`px-5 py-3.5 border-b flex items-center justify-between ${
                isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'
              }`}
            >
              <div>
                <h3 className="text-sm font-bold flex items-center gap-1.5">
                  <Eye className="w-4 h-4 text-blue-500" />
                  <span>Money Out Payment Details</span>
                </h3>
                <p className="text-[11px] font-mono text-slate-500">ID: {selectedPayment.paymentId}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPayment(null)}
                className="p-1 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className={`p-3 rounded-xl border ${isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                  <div className="text-[10px] uppercase font-bold text-slate-500">Payment Amount</div>
                  <div className="mt-1 text-lg font-extrabold font-mono text-emerald-700 dark:text-emerald-400">
                    ₹{fmtInr(selectedPayment.amount)}
                  </div>
                </div>
                <div className={`p-3 rounded-xl border ${isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                  <div className="text-[10px] uppercase font-bold text-slate-500">Status</div>
                  <div className="mt-1 text-sm font-bold">{selectedPayment.status}</div>
                  <div className="text-[10px] text-slate-500 mt-0.5">{selectedPayment.date}</div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-y-2.5 gap-x-4 border-t border-b py-3 border-slate-200 dark:border-slate-800">
                <div>
                  <span className="block text-[10px] uppercase text-slate-500 font-bold">Vendor</span>
                  <span className="font-semibold">{vendor.name}</span>
                </div>
                <div>
                  <span className="block text-[10px] uppercase text-slate-500 font-bold">Payment Mode</span>
                  <span className="uppercase font-semibold">{selectedPayment.paymentMode}</span>
                </div>
                <div>
                  <span className="block text-[10px] uppercase text-slate-500 font-bold">Cash / Bank Account</span>
                  <span className="font-semibold">{selectedPayment.accountLabel}</span>
                </div>
                <div>
                  <span className="block text-[10px] uppercase text-slate-500 font-bold">Reference / UTR No</span>
                  <span className="font-mono">{selectedPayment.referenceNumber || '—'}</span>
                </div>
                {selectedPayment.cashFlowEntryId && (
                  <div className="col-span-2">
                    <span className="block text-[10px] uppercase text-slate-500 font-bold">Money Flow Entry ID</span>
                    <span className="font-mono text-[11px] text-slate-500">{selectedPayment.cashFlowEntryId}</span>
                  </div>
                )}
              </div>

              {/* Linked Bills Breakdown */}
              <div className="space-y-1.5">
                <div className="text-[10px] uppercase font-bold text-slate-500">Bill Allocation Breakdown</div>
                {selectedPayment.linkedBills.length > 0 ? (
                  <div className="space-y-1.5">
                    {selectedPayment.linkedBills.map(lb => (
                      <div
                        key={lb.vendorBillId}
                        className={`px-3 py-2 rounded-lg border flex items-center justify-between ${
                          isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <span className="font-mono font-bold text-blue-600 dark:text-blue-400">
                          {lb.vendorBillNumber}
                        </span>
                        <span className="font-mono font-bold">₹{fmtInr(lb.amount)}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="px-3 py-2 rounded-lg bg-indigo-50 text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300 font-medium">
                    Recorded as Unallocated Vendor Advance (not yet applied to a purchase bill).
                  </div>
                )}
                {selectedPayment.unallocatedAmount > 0.01 && selectedPayment.linkedBills.length > 0 && (
                  <div className="px-3 py-2 rounded-lg bg-indigo-50 text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300 flex items-center justify-between font-semibold">
                    <span>Remaining Vendor Advance</span>
                    <span className="font-mono">₹{fmtInr(selectedPayment.unallocatedAmount)}</span>
                  </div>
                )}
              </div>

              {selectedPayment.remarks && (
                <div>
                  <span className="block text-[10px] uppercase font-bold text-slate-500 mb-1">Remarks</span>
                  <p className={`p-2.5 rounded-lg border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                    {selectedPayment.remarks}
                  </p>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  {selectedPayment.cashFlowEntryId && (
                    <>
                      <button
                        type="button"
                        onClick={() => openPaymentAction(selectedPayment, 'edit')}
                        className="px-3 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                        <span>Edit Payment</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openPaymentAction(selectedPayment, 'void')}
                        className="px-3 py-1.5 rounded-lg text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        <span>Void / Reverse</span>
                      </button>
                    </>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedPayment(null)}
                  className="px-4 py-1.5 rounded-lg text-xs font-bold bg-slate-900 text-white dark:bg-blue-600 cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Central Edit / Void Transaction Modal */}
      {txModalState && (
        <TransactionEditVoidModal
          entry={cashFlow.find(c => c.id === txModalState.entry.id) || txModalState.entry}
          initialMode={txModalState.mode}
          onClose={() => setTxModalState(null)}
          onSuccess={(msg) => setExportFeedback({ type: 'success', text: msg })}
        />
      )}

      {/* Off-screen Printable A4 Portrait Vendor Ledger Report Container for PDF Export */}
      <div
        aria-hidden="true"
        className="fixed -left-[9999px] top-0 w-[794px] bg-white text-slate-900 pointer-events-none"
      >
        <div ref={pdfReportRef} className="p-8 bg-white text-slate-900 font-sans space-y-5">
          <div className="flex items-start justify-between border-b-2 border-slate-900 pb-3">
            <div>
              <h1 className="text-lg font-extrabold tracking-tight text-slate-900">
                {adminSettings.workshopName || 'Spider Grid Solutions'}
              </h1>
              <p className="text-xs text-slate-600">Vendor Account Statement & Money Out Ledger</p>
            </div>
            <div className="text-right text-xs">
              <div className="font-bold">Generated: {todayIso}</div>
              {(filter.dateFrom || filter.dateTo) && (
                <div className="text-slate-600">
                  Period: {filter.dateFrom || 'Start'} to {filter.dateTo || 'Present'}
                </div>
              )}
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs flex justify-between gap-4">
            <div>
              <div className="text-[10px] uppercase font-bold text-slate-500">Vendor</div>
              <div className="text-sm font-bold text-slate-900">{vendor.name}</div>
              {vendor.address && <div className="text-slate-600">{vendor.address}</div>}
            </div>
            <div className="text-right space-y-0.5 font-mono">
              {vendor.phone && <div>Phone: {vendor.phone}</div>}
              {vendor.gstin && <div>GSTIN: {vendor.gstin}</div>}
              {vendor.upiId && <div>UPI: {vendor.upiId}</div>}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 text-xs">
            <div className="p-2.5 border border-slate-200 rounded">
              <div className="text-[10px] uppercase text-slate-500 font-bold">Total Purchase ({ledger.summary.totalBillCount} Bills)</div>
              <div className="text-sm font-bold font-mono">₹{fmtInr(ledger.summary.totalPurchaseAmount)}</div>
            </div>
            <div className="p-2.5 border border-slate-200 rounded">
              <div className="text-[10px] uppercase text-slate-500 font-bold">Total Paid (Money Out)</div>
              <div className="text-sm font-bold font-mono text-emerald-700">₹{fmtInr(ledger.summary.totalPaidOut)}</div>
            </div>
            <div className="p-2.5 border border-slate-200 rounded">
              <div className="text-[10px] uppercase text-slate-500 font-bold">Outstanding / Unallocated Adv</div>
              <div className="text-sm font-bold font-mono text-amber-700">
                ₹{fmtInr(ledger.summary.totalOutstandingBalance)}
                {ledger.summary.unallocatedVendorAdvance > 0.01 ? ` (Adv ₹${fmtInr(ledger.summary.unallocatedVendorAdvance)})` : ''}
              </div>
            </div>
          </div>

          <div>
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 mb-2">
              Bill-wise Outstanding Details ({filtered.billBreakdown.length})
            </h2>
            <table className="w-full text-[11px] border-collapse border border-slate-300">
              <thead>
                <tr className="bg-slate-100 text-left">
                  <th className="border border-slate-300 px-2 py-1.5">Bill No</th>
                  <th className="border border-slate-300 px-2 py-1.5">Date</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">Bill Amt</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">Paid</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">Balance</th>
                  <th className="border border-slate-300 px-2 py-1.5">Status</th>
                </tr>
              </thead>
              <tbody>
                {filtered.billBreakdown.map(b => (
                  <tr key={b.bill.id}>
                    <td className="border border-slate-300 px-2 py-1 font-mono font-semibold">{b.bill.invoiceNumber}</td>
                    <td className="border border-slate-300 px-2 py-1 font-mono">{b.bill.invoiceDate}</td>
                    <td className="border border-slate-300 px-2 py-1 text-right font-mono">₹{fmtInr(b.billAmount)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-right font-mono">₹{fmtInr(b.paidAmount)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-right font-mono font-bold">₹{fmtInr(b.balance)}</td>
                    <td className="border border-slate-300 px-2 py-1 uppercase">{b.bill.paymentStatus}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div>
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 mb-2">
              Money Out – Payment History ({filtered.paymentHistory.length})
            </h2>
            <table className="w-full text-[10.5px] border-collapse border border-slate-300">
              <thead>
                <tr className="bg-slate-100 text-left">
                  <th className="border border-slate-300 px-2 py-1.5">Date</th>
                  <th className="border border-slate-300 px-2 py-1.5">Payment ID</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">Amount</th>
                  <th className="border border-slate-300 px-2 py-1.5">Mode / Account</th>
                  <th className="border border-slate-300 px-2 py-1.5">Linked Bills / Advance</th>
                  <th className="border border-slate-300 px-2 py-1.5">Status</th>
                </tr>
              </thead>
              <tbody>
                {filtered.paymentHistory.map(p => (
                  <tr key={p.id}>
                    <td className="border border-slate-300 px-2 py-1 font-mono">{p.date}</td>
                    <td className="border border-slate-300 px-2 py-1 font-mono">{p.paymentId}</td>
                    <td className="border border-slate-300 px-2 py-1 text-right font-mono font-bold">₹{fmtInr(p.amount)}</td>
                    <td className="border border-slate-300 px-2 py-1">
                      {p.paymentMode.toUpperCase()} · {p.accountLabel}
                    </td>
                    <td className="border border-slate-300 px-2 py-1">
                      {p.linkedBills.length > 0
                        ? p.linkedBills.map(lb => `${lb.vendorBillNumber} (₹${fmtInr(lb.amount)})`).join(', ')
                        : 'Vendor Advance'}
                    </td>
                    <td className="border border-slate-300 px-2 py-1">{p.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="pt-3 border-t border-slate-300 text-[10px] text-slate-500 text-center">
            {adminSettings.workshopName || 'Spider Grid Solutions'} · Computer-Generated Vendor Statement
          </div>
        </div>
      </div>
    </div>
  );
};
