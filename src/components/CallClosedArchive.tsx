import React, { useMemo, useState } from 'react';
import {
  Archive,
  Calendar,
  CheckCircle2,
  Eye,
  FileText,
  Phone,
  RotateCcw,
  Search,
  X,
  AlertCircle,
  IndianRupee,
} from 'lucide-react';
import { JobCard, JobStatus } from '../types';
import { useSgs } from '../context/SgsContext';
import { getJobCardFinancialSummary } from '../utils/moneyFlow';

interface CallClosedArchiveProps {
  onSelectJob?: (job: JobCard) => void;
  onReopenedToast?: (message: string) => void;
}

const ACTIVE_REOPEN_STATUS_OPTIONS: { value: JobStatus; label: string }[] = [
  { value: 'in_process', label: 'In Process' },
  { value: 'received', label: 'Received (Inspection)' },
  { value: 'quotation_pending', label: 'Quotation Pending' },
  { value: 'waiting_parts', label: 'Waiting for Parts' },
  { value: 'customer_approval', label: 'Customer Approved' },
  { value: 'customer_discussion', label: 'Customer Discussion' },
  { value: 'work_completed', label: 'Work Completed' },
  { value: 'billed', label: 'Billed' },
  { value: 'payment_pending', label: 'Payment Pending' },
  { value: 'pickup_ready', label: 'Ready for Pickup' },
  { value: 'hold', label: 'On Hold' },
  { value: 'other', label: 'Other Stage' },
];

const getClosedTimestamp = (job: JobCard): string => {
  if (job.closureDetails?.closedAt) return job.closureDetails.closedAt;
  const tl = job.timeline || [];
  for (let i = tl.length - 1; i >= 0; i--) {
    const ev = tl[i];
    if (ev.stage === 'call_close' || ev.stage === 'delivered' || ev.newStatus === 'delivered') {
      return ev.timestamp;
    }
  }
  return job.updatedAt || job.intakeDate || '';
};

const toIsoDateOnly = (raw?: string): string => {
  if (!raw) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return '';
  const y = parsed.getFullYear();
  const m = String(parsed.getMonth() + 1).padStart(2, '0');
  const d = String(parsed.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const formatDisplayDate = (raw?: string): string => {
  if (!raw) return '—';
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  return parsed.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
};

const getLatestJobNote = (job: JobCard): string => {
  if (job.closureDetails?.finalNotes && job.closureDetails.finalNotes.trim()) {
    return job.closureDetails.finalNotes.trim();
  }
  const tl = job.timeline || [];
  for (let i = tl.length - 1; i >= 0; i--) {
    if (tl[i].notes && tl[i].notes!.trim()) {
      return tl[i].notes!.trim();
    }
  }
  if (job.technicianNotes && job.technicianNotes.trim()) {
    return job.technicianNotes.trim();
  }
  return 'No notes recorded';
};

export const CallClosedArchive: React.FC<CallClosedArchiveProps> = ({
  onSelectJob,
  onReopenedToast,
}) => {
  const {
    jobCards = [],
    quotations = [],
    invoices = [],
    invoicePayments = [],
    reopenJobCard,
    theme,
  } = useSgs();
  const isDark = theme === 'dark';

  const [searchQuery, setSearchQuery] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [reopenTargetJob, setReopenTargetJob] = useState<JobCard | null>(null);
  const [reopenStatus, setReopenStatus] = useState<JobStatus>('in_process');
  const [reopenNotes, setReopenNotes] = useState('');

  const closedJobs = useMemo(() => {
    return jobCards
      .filter(j => j.status === 'delivered')
      .map(job => {
        const closedTs = getClosedTimestamp(job);
        const closedDateIso = toIsoDateOnly(closedTs);
        const fin = getJobCardFinancialSummary(job, quotations, invoices, invoicePayments);
        const latestNotes = getLatestJobNote(job);
        return { job, closedTs, closedDateIso, fin, latestNotes };
      })
      .sort((a, b) => (b.closedTs || '').localeCompare(a.closedTs || ''));
  }, [jobCards, quotations, invoices, invoicePayments]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return closedJobs.filter(({ job, closedDateIso, latestNotes }) => {
      if (dateFrom && closedDateIso && closedDateIso < dateFrom) return false;
      if (dateTo && closedDateIso && closedDateIso > dateTo) return false;
      if (!q) return true;
      return (
        (job.customerName || '').toLowerCase().includes(q) ||
        (job.jobId || '').toLowerCase().includes(q) ||
        (job.customerPhone || '').toLowerCase().includes(q) ||
        (job.deviceBrand || '').toLowerCase().includes(q) ||
        (job.deviceModel || '').toLowerCase().includes(q) ||
        (job.issueDescription || '').toLowerCase().includes(q) ||
        latestNotes.toLowerCase().includes(q)
      );
    });
  }, [closedJobs, searchQuery, dateFrom, dateTo]);

  const totals = useMemo(() => {
    return filteredRows.reduce(
      (acc, r) => ({
        billed: acc.billed + r.fin.totalBilled,
        paid: acc.paid + r.fin.totalPaid,
        pending: acc.pending + r.fin.totalPending,
      }),
      { billed: 0, paid: 0, pending: 0 }
    );
  }, [filteredRows]);

  const openReopenModal = (job: JobCard) => {
    const prev = job.closureDetails?.previousStatus;
    const defaultStatus: JobStatus =
      prev && prev !== 'delivered' && ACTIVE_REOPEN_STATUS_OPTIONS.some(o => o.value === prev)
        ? prev
        : 'in_process';
    setReopenTargetJob(job);
    setReopenStatus(defaultStatus);
    setReopenNotes('');
  };

  const handleConfirmReopen = () => {
    if (!reopenTargetJob) return;
    const updated = reopenJobCard(reopenTargetJob.id, {
      targetStatus: reopenStatus,
      notes: reopenNotes.trim() || undefined,
    });
    const statusLabel =
      ACTIVE_REOPEN_STATUS_OPTIONS.find(o => o.value === reopenStatus)?.label || reopenStatus;
    const jobNum = reopenTargetJob.jobId;
    setReopenTargetJob(null);
    setReopenNotes('');
    if (updated && onReopenedToast) {
      onReopenedToast(`Job #${jobNum} reopened and moved back to Job Card List (${statusLabel}).`);
    }
  };

  const hasFilters = Boolean(searchQuery.trim() || dateFrom || dateTo);

  return (
    <div className="space-y-4">
      {/* Header Summary Strip */}
      <div
        className={`rounded-2xl border p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
          isDark
            ? 'bg-slate-900/90 border-slate-800 text-slate-100'
            : 'bg-white border-slate-200 text-slate-900 shadow-xs'
        }`}
      >
        <div className="flex items-start gap-3">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              isDark
                ? 'bg-emerald-950/70 text-emerald-400 border border-emerald-800/60'
                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
            }`}
          >
            <Archive className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold flex items-center gap-2">
              <span>Call Closed &amp; Delivered</span>
              <span
                className={`text-xs font-mono font-bold px-2 py-0.5 rounded-md ${
                  isDark ? 'bg-slate-800 text-emerald-300' : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                {filteredRows.length} {filteredRows.length === 1 ? 'Job' : 'Jobs'}
              </span>
            </h2>
            <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Completed and delivered Job Cards archived here. Reopen any record anytime with full history preserved.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 sm:gap-3 shrink-0">
          <div
            className={`px-3 py-2 rounded-xl border ${
              isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Final Billed
            </p>
            <p className="text-xs sm:text-sm font-mono font-bold mt-0.5">
              ₹{totals.billed.toLocaleString('en-IN')}
            </p>
          </div>
          <div
            className={`px-3 py-2 rounded-xl border ${
              isDark ? 'bg-emerald-950/30 border-emerald-900/60' : 'bg-emerald-50 border-emerald-200'
            }`}
          >
            <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              Total Paid
            </p>
            <p className="text-xs sm:text-sm font-mono font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
              ₹{totals.paid.toLocaleString('en-IN')}
            </p>
          </div>
          <div
            className={`px-3 py-2 rounded-xl border ${
              totals.pending > 0
                ? isDark
                  ? 'bg-rose-950/30 border-rose-900/60'
                  : 'bg-rose-50 border-rose-200'
                : isDark
                  ? 'bg-slate-950 border-slate-800'
                  : 'bg-slate-50 border-slate-200'
            }`}
          >
            <p className="text-[10px] font-semibold uppercase tracking-wider text-rose-600 dark:text-rose-400">
              Pending
            </p>
            <p
              className={`text-xs sm:text-sm font-mono font-bold mt-0.5 ${
                totals.pending > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500'
              }`}
            >
              ₹{totals.pending.toLocaleString('en-IN')}
            </p>
          </div>
        </div>
      </div>

      {/* Search & Date Filters */}
      <div
        className={`rounded-2xl border p-3.5 grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end ${
          isDark ? 'bg-slate-900/80 border-slate-800' : 'bg-white border-slate-200 shadow-xs'
        }`}
      >
        <div className="md:col-span-6">
          <label
            className={`block text-[11px] font-semibold mb-1 ${
              isDark ? 'text-slate-400' : 'text-slate-600'
            }`}
          >
            Search Closed Jobs
          </label>
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Customer name, Job Card #, phone, device, or notes..."
              className={`w-full rounded-xl pl-9 pr-3 py-2 text-xs focus:outline-none border ${
                isDark
                  ? 'bg-slate-950 border-slate-800 text-slate-100 placeholder:text-slate-500'
                  : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400'
              }`}
            />
          </div>
        </div>

        <div className="md:col-span-2">
          <label
            className={`block text-[11px] font-semibold mb-1 ${
              isDark ? 'text-slate-400' : 'text-slate-600'
            }`}
          >
            Closed From
          </label>
          <input
            type="date"
            value={dateFrom}
            onChange={e => setDateFrom(e.target.value)}
            className={`w-full rounded-xl px-2.5 py-2 text-xs font-mono border focus:outline-none ${
              isDark
                ? 'bg-slate-950 border-slate-800 text-slate-200'
                : 'bg-slate-50 border-slate-200 text-slate-800'
            }`}
          />
        </div>

        <div className="md:col-span-2">
          <label
            className={`block text-[11px] font-semibold mb-1 ${
              isDark ? 'text-slate-400' : 'text-slate-600'
            }`}
          >
            Closed To
          </label>
          <input
            type="date"
            value={dateTo}
            onChange={e => setDateTo(e.target.value)}
            className={`w-full rounded-xl px-2.5 py-2 text-xs font-mono border focus:outline-none ${
              isDark
                ? 'bg-slate-950 border-slate-800 text-slate-200'
                : 'bg-slate-50 border-slate-200 text-slate-800'
            }`}
          />
        </div>

        <div className="md:col-span-2 flex justify-end">
          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setDateFrom('');
                setDateTo('');
              }}
              className={`w-full px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border cursor-pointer transition-colors ${
                isDark
                  ? 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                  : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <X className="w-3.5 h-3.5" />
              <span>Clear Filters</span>
            </button>
          )}
        </div>
      </div>

      {/* Empty State */}
      {filteredRows.length === 0 ? (
        <div
          className={`rounded-2xl border p-10 text-center ${
            isDark ? 'bg-slate-900/60 border-slate-800 text-slate-400' : 'bg-white border-slate-200 text-slate-500'
          }`}
        >
          <CheckCircle2 className="w-10 h-10 mx-auto mb-2.5 opacity-40" />
          <p className="text-sm font-semibold">
            {closedJobs.length === 0
              ? 'No Call Closed & Delivered Job Cards yet.'
              : 'No closed Job Cards match your current search or date filters.'}
          </p>
          <p className="text-xs mt-1 opacity-80">
            When you click Call Close on an active Job Card, it automatically moves here while preserving all records.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredRows.map(({ job, closedTs, fin, latestNotes }) => (
            <div
              key={job.id}
              className={`rounded-2xl border p-4 transition-all ${
                isDark
                  ? 'bg-slate-900/90 border-slate-800 hover:border-slate-700'
                  : 'bg-white border-slate-200 hover:border-slate-300 shadow-xs'
              }`}
            >
              <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                {/* Left: Customer + Job Meta */}
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-black px-2 py-0.5 rounded-md bg-blue-600/15 text-blue-600 dark:text-blue-400 border border-blue-500/30">
                      {job.jobId}
                    </span>
                    <span className="text-sm font-bold truncate">{job.customerName}</span>
                    {job.customerPhone && (
                      <a
                        href={`tel:${job.customerPhone}`}
                        className={`inline-flex items-center gap-1 text-xs font-mono px-2 py-0.5 rounded-md border ${
                          isDark
                            ? 'bg-slate-950 border-slate-800 text-slate-300 hover:text-white'
                            : 'bg-slate-50 border-slate-200 text-slate-700 hover:text-slate-900'
                        }`}
                      >
                        <Phone className="w-3 h-3 text-emerald-500" />
                        <span>{job.customerPhone}</span>
                      </a>
                    )}
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                      <CheckCircle2 className="w-3 h-3" />
                      <span>Call Closed &amp; Delivered</span>
                    </span>
                  </div>

                  {/* Job Description */}
                  <p className={`text-xs ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                    <span className="font-semibold">
                      {[job.deviceBrand, job.deviceModel].filter(Boolean).join(' ') || job.category}
                    </span>
                    {job.issueDescription ? ` — ${job.issueDescription}` : ''}
                  </p>

                  {/* Closed Date + Latest Notes */}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400 pt-0.5">
                    <span className="inline-flex items-center gap-1 font-medium">
                      <Calendar className="w-3.5 h-3.5 text-slate-400" />
                      <span>Closed: <strong className={isDark ? 'text-slate-200' : 'text-slate-700'}>{formatDisplayDate(closedTs)}</strong></span>
                      {job.closureDetails?.closedBy && (
                        <span className="opacity-75">by {job.closureDetails.closedBy}</span>
                      )}
                    </span>
                    <span className="inline-flex items-center gap-1 min-w-0">
                      <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate max-w-md" title={latestNotes}>
                        Latest Notes: <strong className={isDark ? 'text-slate-300' : 'text-slate-700'}>{latestNotes}</strong>
                      </span>
                    </span>
                  </div>
                </div>

                {/* Right: Financial Figures & Actions */}
                <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row items-stretch sm:items-center gap-3 shrink-0">
                  <div className="grid grid-cols-3 gap-2 text-right">
                    <div
                      className={`px-2.5 py-1.5 rounded-lg border ${
                        isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <span className="block text-[9.5px] uppercase font-semibold text-slate-500">
                        Final Bill
                      </span>
                      <span className="font-mono text-xs font-bold">
                        ₹{fin.totalBilled.toLocaleString('en-IN')}
                      </span>
                    </div>
                    <div
                      className={`px-2.5 py-1.5 rounded-lg border ${
                        isDark ? 'bg-emerald-950/25 border-emerald-900/50' : 'bg-emerald-50/80 border-emerald-200'
                      }`}
                    >
                      <span className="block text-[9.5px] uppercase font-semibold text-emerald-600 dark:text-emerald-400">
                        Paid
                      </span>
                      <span className="font-mono text-xs font-bold text-emerald-600 dark:text-emerald-400">
                        ₹{fin.totalPaid.toLocaleString('en-IN')}
                      </span>
                    </div>
                    <div
                      className={`px-2.5 py-1.5 rounded-lg border ${
                        fin.totalPending > 0
                          ? isDark
                            ? 'bg-rose-950/25 border-rose-900/50'
                            : 'bg-rose-50 border-rose-200'
                          : isDark
                            ? 'bg-slate-950 border-slate-800'
                            : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <span className="block text-[9.5px] uppercase font-semibold text-rose-600 dark:text-rose-400">
                        Pending
                      </span>
                      <span
                        className={`font-mono text-xs font-bold ${
                          fin.totalPending > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-400'
                        }`}
                      >
                        ₹{fin.totalPending.toLocaleString('en-IN')}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 justify-end">
                    {onSelectJob && (
                      <button
                        type="button"
                        onClick={() => onSelectJob(job)}
                        className={`px-3 py-2 rounded-xl text-xs font-semibold border flex items-center gap-1.5 cursor-pointer transition-colors ${
                          isDark
                            ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                            : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Details</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openReopenModal(job)}
                      className="px-3 py-2 rounded-xl text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reopen Job Card</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Reopen Job Card Confirmation Modal */}
      {reopenTargetJob && (
        <div className="sgs-modal-backdrop">
          <div
            className={`sgs-modal-sheet sm:max-w-md border shadow-2xl p-5 space-y-4 ${
              isDark ? 'bg-slate-900 border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0">
                  <RotateCcw className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold">Reopen Job Card?</h3>
                  <p className={`text-xs font-mono ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    {reopenTargetJob.jobId} · {reopenTargetJob.customerName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReopenTargetJob(null)}
                className="p-1 text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                isDark
                  ? 'bg-blue-950/30 border-blue-900/60 text-blue-200'
                  : 'bg-blue-50 border-blue-200 text-blue-900'
              }`}
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-blue-500" />
              <p className="leading-relaxed">
                This Job Card will be moved out of <strong>Call Closed &amp; Delivered</strong> and returned to the active Job Card List. Original Job Card Number, quotations, invoices, payment history, and work notes are 100% preserved.
              </p>
            </div>

            <div className="space-y-3">
              <div>
                <label
                  className={`block text-xs font-semibold mb-1 ${
                    isDark ? 'text-slate-300' : 'text-slate-700'
                  }`}
                >
                  Select Active Status After Reopening *
                </label>
                <select
                  value={reopenStatus}
                  onChange={e => setReopenStatus(e.target.value as JobStatus)}
                  className={`w-full rounded-xl px-3 py-2 text-xs font-semibold border focus:outline-none ${
                    isDark
                      ? 'bg-slate-950 border-slate-700 text-slate-100'
                      : 'bg-white border-slate-300 text-slate-900'
                  }`}
                >
                  {ACTIVE_REOPEN_STATUS_OPTIONS.map(opt => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  className={`block text-xs font-semibold mb-1 ${
                    isDark ? 'text-slate-300' : 'text-slate-700'
                  }`}
                >
                  Reopen Reason / Notes (Optional)
                </label>
                <textarea
                  rows={2}
                  value={reopenNotes}
                  onChange={e => setReopenNotes(e.target.value)}
                  placeholder="e.g. Customer returned for warranty check / pending payment follow-up..."
                  className={`w-full rounded-xl px-3 py-2 text-xs border focus:outline-none resize-none ${
                    isDark
                      ? 'bg-slate-950 border-slate-700 text-slate-100 placeholder:text-slate-500'
                      : 'bg-white border-slate-300 text-slate-900 placeholder:text-slate-400'
                  }`}
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setReopenTargetJob(null)}
                className={`px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                  isDark ? 'bg-slate-800 text-slate-300 hover:bg-slate-700' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmReopen}
                className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 cursor-pointer flex items-center gap-1.5 shadow-sm"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Confirm Reopen</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
