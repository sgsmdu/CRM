import React from 'react';
import { 
  Wrench, 
  IndianRupee, 
  TrendingUp, 
  Clock, 
  AlertCircle, 
  Plus, 
  Receipt, 
  CheckCircle2, 
  Layers,
  ChevronRight,
  Wallet,
  CalendarCheck
} from 'lucide-react';
import { useSgs } from '../context/SgsContext';
import { JobCard, JobStatus } from '../types';
import { computeActiveJobStatusSummary } from '../utils/accounting';
import { NavTab } from './Navbar';

interface DashboardOverviewProps {
  onNavigate: (tab: NavTab) => void;
  onOpenJobsByStatus?: (status: JobStatus | 'all') => void;
  onOpenContactsLending?: () => void;
  onOpenStaffAttendance?: () => void;
  onOpenNewJobModal: () => void;
  onOpenVendorBillModal: () => void;
  onOpenNewCustomerModal: () => void;
  onSelectJobForWhatsApp: (job: JobCard) => void;
  onOpenGoogleSheetsModal?: () => void;
  onShowJob?: (job: JobCard) => void;
}

export const DashboardOverview: React.FC<DashboardOverviewProps> = ({
  onNavigate,
  onOpenJobsByStatus,
  onOpenContactsLending,
  onOpenStaffAttendance,
  onOpenNewJobModal,
}) => {
  const { customers, jobCards, inventory, vendorBills, cashFlow, theme } = useSgs();
  const isDark = theme === 'dark';

  // Calculations
  const totalIncome = cashFlow
    .filter(c => c.type === 'income')
    .reduce((sum, c) => sum + c.amount, 0);

  const totalExpense = cashFlow
    .filter(c => c.type === 'expense')
    .reduce((sum, c) => sum + c.amount, 0);

  const netBalance = totalIncome - totalExpense;

  const activeJobs = jobCards.filter(j => j.status !== 'delivered');
  const quotationPendingJobs = jobCards.filter(j => j.status === 'quotation_pending');
  const lowStockItems = inventory.filter(i => i.currentStock <= i.minStockAlert);

  // Group lead references from 31 Golden Customers
  const referenceCounts = customers.reduce((acc, c) => {
    const ref = c.reference?.trim() || 'Direct Walk-in';
    acc[ref] = (acc[ref] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  const sortedReferences = Object.entries(referenceCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);

  // Category breakdown of active jobs
  const categoryCounts = activeJobs.reduce((acc, j) => {
    acc[j.category] = (acc[j.category] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  const statusLabelMap: Record<JobStatus, { label: string; color: string }> = {
    received: { label: 'Received', color: isDark ? 'text-sky-400 bg-sky-950/40 border-sky-800' : 'text-sky-700 bg-sky-50 border-sky-200' },
    in_process: { label: 'In Process', color: isDark ? 'text-amber-400 bg-amber-950/40 border-amber-800' : 'text-amber-700 bg-amber-50 border-amber-200' },
    quotation_pending: { label: 'Quotation Pending', color: isDark ? 'text-orange-400 bg-orange-950/40 border-orange-800' : 'text-orange-700 bg-orange-50 border-orange-200' },
    waiting_parts: { label: 'Waiting Parts', color: isDark ? 'text-purple-400 bg-purple-950/40 border-purple-800' : 'text-purple-700 bg-purple-50 border-purple-200' },
    customer_approval: { label: 'Customer Approved', color: isDark ? 'text-teal-400 bg-teal-950/40 border-teal-800' : 'text-teal-700 bg-teal-50 border-teal-200' },
    customer_discussion: { label: 'Discussion', color: isDark ? 'text-indigo-400 bg-indigo-950/40 border-indigo-800' : 'text-indigo-700 bg-indigo-50 border-indigo-200' },
    work_completed: { label: 'Work Completed', color: isDark ? 'text-green-400 bg-green-950/40 border-green-800' : 'text-green-700 bg-green-50 border-green-200' },
    billed: { label: 'Billed', color: isDark ? 'text-cyan-400 bg-cyan-950/40 border-cyan-800' : 'text-cyan-700 bg-cyan-50 border-cyan-200' },
    payment_pending: { label: 'Payment Pending', color: isDark ? 'text-yellow-400 bg-yellow-950/40 border-yellow-800' : 'text-yellow-800 bg-yellow-50 border-yellow-200' },
    pickup_ready: { label: 'Pickup Ready', color: isDark ? 'text-blue-400 bg-blue-950/40 border-blue-800' : 'text-blue-700 bg-blue-50 border-blue-200' },
    completed: { label: 'Ready for Delivery', color: isDark ? 'text-emerald-400 bg-emerald-950/40 border-emerald-800' : 'text-emerald-700 bg-emerald-50 border-emerald-200' },
    delivered: { label: 'Delivered', color: isDark ? 'text-slate-400 bg-slate-900 border-slate-800' : 'text-slate-600 bg-slate-100 border-slate-200' },
    hold: { label: 'On Hold', color: isDark ? 'text-rose-400 bg-rose-950/40 border-rose-800' : 'text-rose-700 bg-rose-50 border-rose-200' },
    other: { label: 'Other Stage', color: isDark ? 'text-violet-400 bg-violet-950/40 border-violet-800' : 'text-violet-700 bg-violet-50 border-violet-200' },
  };

  return (
    <div className="sgs-page">
      
      {/* Top Banner & Quick Operations Header */}
      <div 
        className={`flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-3 sm:p-4 rounded-xl border transition-colors ${
          isDark 
            ? 'bg-slate-900/90 border-slate-800 shadow-sm' 
            : 'bg-white border-slate-200/90 shadow-xs'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-white dark:bg-slate-950 p-1 flex items-center justify-center border border-slate-200 dark:border-slate-800 shadow-xs shrink-0">
            <img 
              src="/assets/aistudio/Final_logo51_79c6a806.png" 
              alt="Spider Grid Solutions" 
              className="w-full h-full object-contain select-none" 
            />
          </div>
          <div className="min-w-0">
            <div className={`flex flex-wrap items-center gap-1.5 text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider ${
              isDark ? 'text-blue-400' : 'text-blue-700'
            }`}>
              <span className="truncate">Spider Grid Solutions</span>
              <span>·</span>
              <span>Madurai Tech Hub</span>
            </div>
            <h1 className={`text-base sm:text-lg md:text-xl font-bold tracking-tight truncate ${isDark ? 'text-white' : 'text-slate-900'}`}>
              Workshop CRM & Service Operations
            </h1>
            <p className={`text-xs mt-0.5 line-clamp-1 ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
              <strong className={isDark ? 'text-slate-200' : 'text-blue-900'}>{customers.length} Customers</strong> · {activeJobs.length} active jobs · {vendorBills.length} vendor bills
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => (onOpenContactsLending ? onOpenContactsLending() : onNavigate('money_flow'))}
            className={`h-9 flex items-center justify-center gap-1.5 px-3 text-xs font-semibold rounded-lg border transition-all cursor-pointer whitespace-nowrap ${
              isDark
                ? 'text-sky-300 hover:text-white bg-sky-950/60 hover:bg-sky-700 border-sky-800'
                : 'text-sky-800 hover:text-sky-950 bg-sky-50 hover:bg-sky-100 border-sky-200'
            }`}
          >
            <Wallet className="w-3.5 h-3.5 text-sky-500 shrink-0" />
            <span>Contacts &amp; Money Lending</span>
          </button>
          <button
            type="button"
            onClick={() => (onOpenStaffAttendance ? onOpenStaffAttendance() : onNavigate('employees'))}
            className={`h-9 flex items-center justify-center gap-1.5 px-3 text-xs font-semibold rounded-lg border transition-all cursor-pointer whitespace-nowrap ${
              isDark
                ? 'text-indigo-300 hover:text-white bg-indigo-950/60 hover:bg-indigo-700 border-indigo-800'
                : 'text-indigo-800 hover:text-indigo-950 bg-indigo-50 hover:bg-indigo-100 border-indigo-200'
            }`}
          >
            <CalendarCheck className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
            <span>Staff Attendance</span>
          </button>
          <button
            type="button"
            onClick={() => (onOpenJobsByStatus ? onOpenJobsByStatus('all') : onNavigate('job_card_list'))}
            className={`h-9 flex items-center justify-center gap-1.5 px-3 text-xs font-semibold rounded-lg border transition-all cursor-pointer whitespace-nowrap ${
              isDark
                ? 'text-slate-200 hover:text-white bg-slate-800 hover:bg-slate-700 border-slate-700'
                : 'text-slate-800 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 border-slate-200'
            }`}
          >
            <Wrench className="w-3.5 h-3.5 text-blue-500 shrink-0" />
            <span>Open Job Card List</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('call_closed')}
            className={`h-9 flex items-center justify-center gap-1.5 px-3 text-xs font-semibold rounded-lg border transition-all cursor-pointer whitespace-nowrap ${
              isDark
                ? 'text-emerald-300 hover:text-white bg-emerald-950/60 hover:bg-emerald-700 border-emerald-800'
                : 'text-emerald-800 hover:text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border-emerald-200'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            <span>Call Closed ({jobCards.length - activeJobs.length})</span>
          </button>
        </div>
      </div>

      {/* KPI Metrics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        {/* Total Inflow */}
        <div className={`p-3 sm:p-3.5 rounded-xl border transition-colors min-w-0 ${
          isDark 
            ? 'bg-slate-900/80 border-slate-800 hover:border-slate-700' 
            : 'bg-white border-slate-200/90 shadow-xs hover:border-blue-300'
        }`}>
          <div className={`flex items-center justify-between gap-1 text-[11px] sm:text-xs mb-1.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            <span className="font-medium truncate">Total Inflow</span>
            <span className={`p-1 rounded-lg shrink-0 ${isDark ? 'bg-emerald-950/60 text-emerald-400' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'}`}>
              <IndianRupee className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className={`text-lg sm:text-xl font-bold font-mono tabular-nums truncate ${isDark ? 'text-white' : 'text-slate-900'}`}>
            ₹{totalIncome.toLocaleString('en-IN')}
          </div>
          <div className={`flex items-center gap-1 text-[10px] sm:text-[11px] mt-1 font-medium truncate ${isDark ? 'text-emerald-400' : 'text-emerald-700'}`}>
            <TrendingUp className="w-3 h-3 shrink-0" />
            <span className="truncate">Service fees & sales</span>
          </div>
        </div>

        {/* Vendor & Workshop Outflows */}
        <div className={`p-3 sm:p-3.5 rounded-xl border transition-colors min-w-0 ${
          isDark 
            ? 'bg-slate-900/80 border-slate-800 hover:border-slate-700' 
            : 'bg-white border-slate-200/90 shadow-xs hover:border-blue-300'
        }`}>
          <div className={`flex items-center justify-between gap-1 text-[11px] sm:text-xs mb-1.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            <span className="font-medium truncate">Vendor Outflow</span>
            <span className={`p-1 rounded-lg shrink-0 ${isDark ? 'bg-rose-950/60 text-rose-400' : 'bg-rose-50 text-rose-700 border border-rose-200'}`}>
              <Receipt className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className={`text-lg sm:text-xl font-bold font-mono tabular-nums truncate ${isDark ? 'text-white' : 'text-slate-900'}`}>
            ₹{totalExpense.toLocaleString('en-IN')}
          </div>
          <div className={`flex items-center gap-1 text-[10px] sm:text-[11px] mt-1 truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            <span className="truncate">{vendorBills.length} vendor invoices</span>
          </div>
        </div>

        {/* Net Cash Balance */}
        <div className={`p-3 sm:p-3.5 rounded-xl border transition-colors min-w-0 ${
          isDark 
            ? 'bg-slate-900/80 border-slate-800 hover:border-slate-700' 
            : 'bg-white border-slate-200/90 shadow-xs hover:border-blue-300'
        }`}>
          <div className={`flex items-center justify-between gap-1 text-[11px] sm:text-xs mb-1.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            <span className="font-medium truncate">Net Balance</span>
            <span className={`p-1 rounded-lg shrink-0 ${isDark ? 'bg-indigo-950/60 text-indigo-400' : 'bg-blue-50 text-blue-700 border border-blue-200'}`}>
              <Layers className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className={`text-lg sm:text-xl font-bold font-mono tabular-nums truncate ${netBalance >= 0 ? (isDark ? 'text-emerald-400' : 'text-emerald-700') : (isDark ? 'text-rose-400' : 'text-rose-600')}`}>
            ₹{netBalance.toLocaleString('en-IN')}
          </div>
          <div className={`flex items-center gap-1 text-[10px] sm:text-[11px] mt-1 truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            <span className="truncate">Operating margin</span>
          </div>
        </div>

        {/* Active Jobs & Quotation Pipeline */}
        <div className={`p-3 sm:p-3.5 rounded-xl border transition-colors min-w-0 ${
          isDark 
            ? 'bg-slate-900/80 border-slate-800 hover:border-slate-700' 
            : 'bg-white border-slate-200/90 shadow-xs hover:border-blue-300'
        }`}>
          <div className={`flex items-center justify-between gap-1 text-[11px] sm:text-xs mb-1.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            <span className="font-medium truncate">Active Pipeline</span>
            <span className={`p-1 rounded-lg shrink-0 ${isDark ? 'bg-amber-950/60 text-amber-400' : 'bg-amber-50 text-amber-700 border border-amber-200'}`}>
              <Clock className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className={`text-lg sm:text-xl font-bold font-mono tabular-nums flex flex-wrap items-baseline gap-x-1.5 ${isDark ? 'text-white' : 'text-slate-900'}`}>
            <span>{activeJobs.length}</span>
            <span className={`text-[11px] font-semibold font-sans ${isDark ? 'text-amber-400' : 'text-amber-700'}`}>
              ({quotationPendingJobs.length} Quote)
            </span>
          </div>
          <div className={`flex items-center gap-1 text-[10px] sm:text-[11px] mt-1 truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            <span className="truncate">Laptops · CCTV · Printers</span>
          </div>
        </div>
      </div>

      {/* Main Grid: Active Work Orders + Side Widgets */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 sm:gap-4">
        
        {/* Left Column: Job Card Status Summary (2 cols wide, clickable -> filtered Job Card List) */}
        <div className="lg:col-span-2 space-y-3">
          {(() => {
            const statusSummary = computeActiveJobStatusSummary(jobCards);
            return (
              <div className={`p-3.5 sm:p-4 rounded-xl border ${
                isDark ? 'bg-slate-900/90 border-slate-800' : 'bg-white border-slate-200/90 shadow-xs'
              }`}>
                <div className={`flex items-center justify-between gap-2 pb-3 mb-3 border-b ${
                  isDark ? 'border-slate-800' : 'border-slate-200'
                }`}>
                  <div>
                    <h2 className={`text-base font-bold flex items-center gap-2 ${isDark ? 'text-white' : 'text-slate-900'}`}>
                      <span>Job Card Status Summary</span>
                      <span className={`px-2 py-0.5 rounded-md text-xs font-mono font-bold ${
                        isDark ? 'bg-blue-950/70 text-blue-300 border border-blue-800' : 'bg-blue-50 text-blue-700 border border-blue-200'
                      }`}>
                        {statusSummary.totalActive} Pending
                      </span>
                    </h2>
                    <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                      Click any status to open the filtered Job Card List (excludes Call Closed &amp; Delivered)
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => (onOpenJobsByStatus ? onOpenJobsByStatus('all') : onNavigate('job_card_list'))}
                    className={`flex items-center gap-1 text-xs font-semibold cursor-pointer shrink-0 ${
                      isDark ? 'text-blue-400 hover:text-blue-300' : 'text-blue-600 hover:text-blue-700'
                    }`}
                  >
                    <span>All Active</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                {statusSummary.items.length === 0 ? (
                  <div className={`p-8 text-center rounded-xl border border-dashed text-xs space-y-2 ${
                    isDark ? 'bg-slate-950/40 border-slate-800 text-slate-400' : 'bg-slate-50 border-slate-200 text-slate-500'
                  }`}>
                    <p className="font-medium">No pending Job Cards right now.</p>
                    <button
                      type="button"
                      onClick={onOpenNewJobModal}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Create Job Card
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {statusSummary.items.map(item => {
                      const meta = statusLabelMap[item.status];
                      const pct = statusSummary.totalActive > 0
                        ? Math.round((item.count / statusSummary.totalActive) * 100)
                        : 0;
                      return (
                        <button
                          key={item.status}
                          type="button"
                          onClick={() =>
                            onOpenJobsByStatus ? onOpenJobsByStatus(item.status) : onNavigate('job_card_list')
                          }
                          className={`group p-3.5 rounded-xl border text-left transition-all flex items-center justify-between gap-3 cursor-pointer ${
                            isDark
                              ? 'bg-slate-950/70 border-slate-800 hover:border-blue-600/70 hover:bg-slate-800/70'
                              : 'bg-slate-50/70 border-slate-200 hover:border-blue-400 hover:bg-blue-50/40'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold border truncate ${meta?.color || ''}`}>
                                {item.label}
                              </span>
                            </div>
                            <div className={`text-[11px] mt-1.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                              {pct}% of pending queue · View filtered jobs
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className={`text-2xl font-bold font-mono tabular-nums ${
                              isDark ? 'text-white' : 'text-slate-900'
                            }`}>
                              {item.count}
                            </span>
                            <ChevronRight className={`w-4 h-4 transition-transform group-hover:translate-x-0.5 ${
                              isDark ? 'text-slate-500 group-hover:text-blue-400' : 'text-slate-400 group-hover:text-blue-600'
                            }`} />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}
        </div>

        {/* Right Column: Lead References & Inventory Alerts (1 col wide) */}
        <div className="space-y-3 sm:space-y-4">
          
          {/* Golden Customer Lead Sources */}
          <div className={`p-3 sm:p-3.5 rounded-xl border ${
            isDark ? 'bg-slate-900/80 border-slate-800' : 'bg-white border-slate-200/90 shadow-xs'
          }`}>
            <div className={`flex items-center justify-between pb-2 mb-3 border-b ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
              <div>
                <h3 className={`text-xs font-bold uppercase tracking-wider ${isDark ? 'text-white' : 'text-slate-900'}`}>Top Lead & Reach Sources</h3>
                <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>How customers reached Spider Grid Solutions</p>
              </div>
              <button
                onClick={() => onNavigate('customers')}
                className={`text-[11px] font-semibold cursor-pointer ${isDark ? 'text-blue-400 hover:text-blue-300' : 'text-blue-600 hover:text-blue-700'}`}
              >
                Directory
              </button>
            </div>

            <div className="space-y-2">
              {sortedReferences.map(([source, count], idx) => (
                <div key={idx} className="flex items-center justify-between text-xs py-1">
                  <div className="flex items-center gap-2">
                    <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-mono font-semibold ${
                      isDark ? 'bg-slate-800 text-slate-300' : 'bg-blue-100 text-blue-700'
                    }`}>
                      {idx + 1}
                    </span>
                    <span className={`font-medium ${isDark ? 'text-slate-300' : 'text-slate-800'}`}>{source}</span>
                  </div>
                  <span className={`font-mono text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>{count} customers</span>
                </div>
              ))}
            </div>
          </div>

          {/* Low Stock Alerts */}
          <div className={`p-3 sm:p-3.5 rounded-xl border ${
            isDark ? 'bg-slate-900/80 border-slate-800' : 'bg-white border-slate-200/90 shadow-xs'
          }`}>
            <div className={`flex items-center justify-between pb-2 mb-2.5 border-b ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
              <div className="flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 text-amber-500" />
                <h3 className={`text-xs font-bold uppercase tracking-wider ${isDark ? 'text-white' : 'text-slate-900'}`}>Stock & Spares Notice</h3>
              </div>
              <button
                onClick={() => onNavigate('inventory')}
                className={`text-[11px] font-semibold cursor-pointer ${isDark ? 'text-blue-400 hover:text-blue-300' : 'text-blue-600 hover:text-blue-700'}`}
              >
                Inventory
              </button>
            </div>

            {lowStockItems.length === 0 ? (
              <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>All critical spare parts are sufficiently stocked.</p>
            ) : (
              <div className="space-y-1.5">
                {lowStockItems.map((item, idx) => (
                  <div key={`${item.id}-${idx}`} className={`p-2 rounded-lg border flex items-center justify-between gap-2 text-xs ${
                    isDark ? 'bg-amber-950/20 border-amber-900/40' : 'bg-amber-50/60 border-amber-200'
                  }`}>
                    <div className="min-w-0">
                      <div className={`font-medium truncate ${isDark ? 'text-slate-200' : 'text-slate-800'}`}>{item.name}</div>
                      <div className={`text-[11px] truncate ${isDark ? 'text-slate-500' : 'text-slate-500'}`}>{item.category}</div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className={`font-mono font-bold ${isDark ? 'text-amber-400' : 'text-amber-700'}`}>{item.currentStock} left</div>
                      <div className={`text-[10px] ${isDark ? 'text-slate-500' : 'text-slate-500'}`}>Min: {item.minStockAlert}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Category Service Distribution */}
          <div className={`p-3 sm:p-3.5 rounded-xl border ${
            isDark ? 'bg-slate-900/80 border-slate-800' : 'bg-white border-slate-200/90 shadow-xs'
          }`}>
            <h3 className={`text-xs font-bold uppercase tracking-wider mb-2 ${isDark ? 'text-white' : 'text-slate-900'}`}>Category Workload</h3>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className={`p-2.5 rounded-lg border ${
                isDark ? 'bg-slate-950 border-slate-800' : 'bg-blue-50/60 border-blue-100'
              }`}>
                <span className={`text-[11px] block ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Laptops</span>
                <span className={`text-base font-bold font-mono ${isDark ? 'text-white' : 'text-blue-950'}`}>{categoryCounts.laptop || 0}</span>
              </div>
              <div className={`p-2.5 rounded-lg border ${
                isDark ? 'bg-slate-950 border-slate-800' : 'bg-blue-50/60 border-blue-100'
              }`}>
                <span className={`text-[11px] block ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>CCTV Systems</span>
                <span className={`text-base font-bold font-mono ${isDark ? 'text-white' : 'text-blue-950'}`}>{categoryCounts.cctv || 0}</span>
              </div>
              <div className={`p-2.5 rounded-lg border ${
                isDark ? 'bg-slate-950 border-slate-800' : 'bg-blue-50/60 border-blue-100'
              }`}>
                <span className={`text-[11px] block ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Desktops</span>
                <span className={`text-base font-bold font-mono ${isDark ? 'text-white' : 'text-blue-950'}`}>{categoryCounts.desktop || 0}</span>
              </div>
              <div className={`p-2.5 rounded-lg border ${
                isDark ? 'bg-slate-950 border-slate-800' : 'bg-blue-50/60 border-blue-100'
              }`}>
                <span className={`text-[11px] block ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Printers & Others</span>
                <span className={`text-base font-bold font-mono ${isDark ? 'text-white' : 'text-blue-950'}`}>{(categoryCounts.printer || 0) + (categoryCounts.network || 0) + (categoryCounts.general || 0)}</span>
              </div>
            </div>
          </div>

        </div>

      </div>

    </div>
  );
};
