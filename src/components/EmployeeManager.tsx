import { todayLocal } from '../utils/accounting';
import React, { useState, useMemo, useEffect } from 'react';
import { 
  Users, 
  Calendar, 
  DollarSign, 
  Send, 
  Plus, 
  CheckCircle2, 
  Clock, 
  AlertCircle, 
  Wrench, 
  MessageSquare, 
  Phone, 
  Trash2, 
  Edit3, 
  Share2, 
  Check, 
  UserPlus, 
  Layers, 
  ArrowUp, 
  ArrowDown, 
  ExternalLink,
  Briefcase,
  FileText,
  Paperclip,
  Printer,
  ChevronLeft,
  ChevronRight,
  X,
  Sparkles,
  CreditCard,
  Award,
  Eye,
  SlidersHorizontal,
  Ban,
} from 'lucide-react';
import { useSgs } from '../context/SgsContext';
import {
  Employee,
  AttendanceStatus,
  PaymentMode,
  PaymentModeChoice,
  PaymentAccountType,
  JobCard,
  SalaryPayment,
  SalaryAdjustmentItem,
} from '../types';
import { PaymentAccountSelector } from './PaymentAccountSelector';
import { mapChoiceToPaymentMode, paymentModeToChoice, validatePaymentAccountSelection } from '../utils/moneyFlow';
import { getMonthlyStaffSalarySummary, calculateEmployeeMonthlySalary } from '../utils/advancedFinance';

interface EmployeeManagerProps {
  initialSubTab?: 'roster' | 'attendance' | 'salary';
  navigationNonce?: number;
}

export const EmployeeManager: React.FC<EmployeeManagerProps> = ({
  initialSubTab = 'roster',
  navigationNonce = 0,
}) => {
  const { 
    employees, 
    addEmployee, 
    updateEmployee, 
    deleteEmployee,
    attendanceRecords,
    markAttendance,
    updateAttendanceRecord,
    salaryPayments,
    salaryAdvances,
    recordSalaryPayment,
    recordSalaryInstallment,
    editSalaryInstallment,
    voidSalaryInstallment,
    updateSalaryAdjustments,
    bankAccounts,
    jobCards,
    workAllocations,
    allocateWorkToEmployee,
    removeWorkAllocation,
    shareJobToEmployeeWhatsApp,
    canDelete,
    theme 
  } = useSgs();

  const isDark = theme === 'dark';

  const [activeSubTab, setActiveSubTab] = useState<'roster' | 'attendance' | 'salary'>(initialSubTab);

  useEffect(() => {
    if (initialSubTab) {
      setActiveSubTab(initialSubTab);
    }
  }, [initialSubTab, navigationNonce]);

  // Work Allocation Drawer State
  const [selectedEmpForAllocation, setSelectedEmpForAllocation] = useState<Employee | null>(null);
  const [selectedJobId, setSelectedJobId] = useState<string>('');
  const [workNotes, setWorkNotes] = useState<string>('');
  const [workPriorityOrder, setWorkPriorityOrder] = useState<number>(1);
  const [shareSuccessToast, setShareSuccessToast] = useState<string | null>(null);

  // Monthly Attendance Calendar Modal State (Module 3 - Requirement 3)
  const [selectedEmpForCalendar, setSelectedEmpForCalendar] = useState<Employee | null>(null);
  const [calendarMonth, setCalendarMonth] = useState<string>(() => todayLocal().substring(0, 7));
  const [editingDayRecord, setEditingDayRecord] = useState<{
    date: string;
    status: AttendanceStatus;
    checkInTime?: string;
    checkOutTime?: string;
    overtimeHours?: number;
    notes?: string;
  } | null>(null);

  // Multi-Payment Installment Modal State (live computed from attendance + payments)
  const [payingInstallmentEmpId, setPayingInstallmentEmpId] = useState<string | null>(null);
  const [installmentAmount, setInstallmentAmount] = useState<number>(0);
  const [installmentDate, setInstallmentDate] = useState<string>(() => todayLocal());
  const [installmentMode, setInstallmentMode] = useState<PaymentMode>('upi');
  const [instModeChoice, setInstModeChoice] = useState<PaymentModeChoice>('upi');
  const [instAccountType, setInstAccountType] = useState<PaymentAccountType>(() =>
    bankAccounts.length > 0 ? 'bank' : 'cash'
  );
  const [instBankId, setInstBankId] = useState<string>(() => bankAccounts[0]?.id || '');
  const [instModalError, setInstModalError] = useState<string | null>(null);
  const [installmentRef, setInstallmentRef] = useState<string>('');
  const [installmentNotes, setInstallmentNotes] = useState<string>('');

  // Detailed Wage Slip Modal (live computed by employeeId + salaryMonth)
  const [viewingWageSlipEmpId, setViewingWageSlipEmpId] = useState<string | null>(null);
  const [editingSalaryInst, setEditingSalaryInst] = useState<{
    mode: 'edit' | 'void';
    salaryPaymentId: string;
    installmentId: string;
    amount: string;
    paymentDate: string;
    paymentMode: PaymentMode;
    accountType: PaymentAccountType;
    bankAccountId: string;
    referenceNumber: string;
    notes: string;
    reason: string;
    error?: string;
  } | null>(null);

  // Approved Additional Earnings & Deductions Modal State
  const [adjustingEmpId, setAdjustingEmpId] = useState<string | null>(null);
  const [draftAdditionalEarnings, setDraftAdditionalEarnings] = useState<SalaryAdjustmentItem[]>([]);
  const [draftDeductions, setDraftDeductions] = useState<SalaryAdjustmentItem[]>([]);
  const [newAddReason, setNewAddReason] = useState<string>('');
  const [newAddAmount, setNewAddAmount] = useState<string>('');
  const [newDedReason, setNewDedReason] = useState<string>('');
  const [newDedAmount, setNewDedAmount] = useState<string>('');

  // General toast notification
  const [empToast, setEmpToast] = useState<string | null>(null);
  const showEmpToast = (msg: string) => {
    setEmpToast(msg);
    setTimeout(() => setEmpToast(null), 3500);
  };

  // Add / Edit Employee Modal
  const [isAddEmpModalOpen, setIsAddEmpModalOpen] = useState(false);
  const [editingEmpId, setEditingEmpId] = useState<string | null>(null);
  const [empName, setEmpName] = useState('');
  const [empPhone, setEmpPhone] = useState('');
  const [empRole, setEmpRole] = useState('Senior Chip-Level Technician');
  const [empDailySalary, setEmpDailySalary] = useState<number>(750);
  const [empMonthlySalary, setEmpMonthlySalary] = useState<number>(19500);
  const [empSalaryType, setEmpSalaryType] = useState<'monthly' | 'daily'>('daily');
  const [empSalaryEffectiveDate, setEmpSalaryEffectiveDate] = useState<string>(() => todayLocal());
  const [empSalaryPaymentDay, setEmpSalaryPaymentDay] = useState<number>(5);
  const [empPreferredMode, setEmpPreferredMode] = useState<PaymentMode>('upi');
  const [empPreferredAccountType, setEmpPreferredAccountType] = useState<PaymentAccountType>(() =>
    bankAccounts.length > 0 ? 'bank' : 'cash'
  );
  const [empPreferredBankId, setEmpPreferredBankId] = useState<string>(() => bankAccounts[0]?.id || '');
  const [empSalaryStatus, setEmpSalaryStatus] = useState<'active' | 'paused'>('active');
  const [empSalaryNotes, setEmpSalaryNotes] = useState('');
  const [empUpiId, setEmpUpiId] = useState('');
  const [empNotes, setEmpNotes] = useState('');

  const handleOpenAddEmployee = () => {
    setEditingEmpId(null);
    setEmpName('');
    setEmpPhone('');
    setEmpRole('Senior Chip-Level Technician');
    setEmpDailySalary(750);
    setEmpMonthlySalary(19500);
    setEmpSalaryType('daily');
    setEmpSalaryEffectiveDate(todayLocal());
    setEmpSalaryPaymentDay(5);
    setEmpPreferredMode('upi');
    setEmpPreferredAccountType(bankAccounts.length > 0 ? 'bank' : 'cash');
    setEmpPreferredBankId(bankAccounts[0]?.id || '');
    setEmpSalaryStatus('active');
    setEmpSalaryNotes('');
    setEmpUpiId('');
    setEmpNotes('');
    setIsAddEmpModalOpen(true);
  };

  const handleOpenEditEmployee = (emp: Employee) => {
    setEditingEmpId(emp.id);
    setEmpName(emp.name);
    setEmpPhone(emp.phone);
    setEmpRole(emp.role);
    setEmpDailySalary(emp.dailySalary || 750);
    setEmpMonthlySalary(emp.monthlySalary || (emp.dailySalary * 26));
    setEmpSalaryType(emp.salaryType || 'daily');
    setEmpSalaryEffectiveDate(emp.salaryEffectiveDate || emp.joiningDate || todayLocal());
    setEmpSalaryPaymentDay(emp.salaryPaymentDay || 5);
    setEmpPreferredMode(emp.preferredPaymentMode || 'upi');
    setEmpPreferredAccountType(emp.preferredAccountType || (bankAccounts.length > 0 ? 'bank' : 'cash'));
    setEmpPreferredBankId(emp.preferredBankAccountId || bankAccounts[0]?.id || '');
    setEmpSalaryStatus(emp.salaryStatus || 'active');
    setEmpSalaryNotes(emp.salaryNotes || '');
    setEmpUpiId(emp.upiId || '');
    setEmpNotes(emp.notes || '');
    setIsAddEmpModalOpen(true);
  };

  const handleDeleteEmployee = (emp: Employee) => {
    if (confirm(`Are you sure you want to permanently remove "${emp.name}" from the staff roster?\n\nThis will remove their profile and unassign active tasks.`)) {
      deleteEmployee(emp.id);
      showEmpToast(`Staff member ${emp.name} removed successfully.`);
      if (editingEmpId === emp.id) {
        setIsAddEmpModalOpen(false);
        setEditingEmpId(null);
      }
    }
  };

  // Attendance Date
  const [attendanceDate, setAttendanceDate] = useState(() => todayLocal());

  // Salary Month (YYYY-MM)
  const currentMonth = todayLocal().substring(0, 7);
  const [salaryMonth, setSalaryMonth] = useState<string>(currentMonth);

  const monthlySalarySummary = useMemo(
    () =>
      getMonthlyStaffSalarySummary(
        employees,
        salaryPayments,
        attendanceRecords,
        salaryAdvances,
        salaryMonth
      ),
    [employees, salaryPayments, attendanceRecords, salaryAdvances, salaryMonth]
  );

  // Pay Salary Modal
  const [payingEmp, setPayingEmp] = useState<Employee | null>(null);
  const [payAdvanceDeduction, setPayAdvanceDeduction] = useState<number>(0);
  const [payBonus, setPayBonus] = useState<number>(0);
  const [payMode, setPayMode] = useState<PaymentMode>('upi');
  const [payModeChoice, setPayModeChoice] = useState<PaymentModeChoice>('upi');
  const [payAccountType, setPayAccountType] = useState<PaymentAccountType>(() =>
    bankAccounts.length > 0 ? 'bank' : 'cash'
  );
  const [payBankId, setPayBankId] = useState<string>(() => bankAccounts[0]?.id || '');
  const [payModalError, setPayModalError] = useState<string | null>(null);
  const [payRef, setPayRef] = useState('');

  // Pending Jobs available for allocation (only active pending jobs, excluding work_completed, completed, delivered, billed)
  const pendingJobs = useMemo(() => {
    return jobCards.filter(j => 
      j.status !== 'work_completed' &&
      j.status !== 'completed' && 
      j.status !== 'delivered' &&
      j.status !== 'billed'
    );
  }, [jobCards]);

  // Open Allocation Modal for an Employee
  const handleOpenAllocationForEmp = (emp: Employee) => {
    setSelectedEmpForAllocation(emp);
    // Find if this employee already has an allocation or set default
    const firstPending = pendingJobs.find(j => j.assignedEmployeeId !== emp.id);
    setSelectedJobId(firstPending?.id || (pendingJobs[0]?.id || ''));
    setWorkNotes('Please diagnose and service this device with high priority.');
    setWorkPriorityOrder(1);
  };

  // Handle Share to WhatsApp & Update Job Card & Add to Job Card Timeline
  const handleShareToWhatsApp = () => {
    if (!selectedEmpForAllocation || !selectedJobId) {
      showEmpToast('Please select a pending job to allocate.');
      return;
    }

    const job = jobCards.find(j => j.id === selectedJobId);
    if (!job) return;

    // Trigger WhatsApp share and auto-timeline logging via context
    shareJobToEmployeeWhatsApp(
      selectedEmpForAllocation.id,
      job.id,
      workNotes,
      workPriorityOrder
    );

    setShareSuccessToast(`Job #${job.jobId} shared to ${selectedEmpForAllocation.name} via WhatsApp & logged in Job Card Timeline!`);
    setTimeout(() => setShareSuccessToast(null), 4000);
  };

  // Handle Add or Edit Employee
  const handleSaveEmployee = (e: React.FormEvent) => {
    e.preventDefault();
    if (!empName.trim() || !empPhone.trim()) return;

    if (editingEmpId) {
      const updatedData: Partial<Employee> = {
        name: empName.trim(),
        phone: empPhone.trim(),
        role: empRole.trim(),
        salaryType: empSalaryType,
        dailySalary: empDailySalary || 700,
        monthlySalary: empMonthlySalary || (empDailySalary * 26),
        salaryEffectiveDate: empSalaryEffectiveDate || undefined,
        salaryPaymentDay: Math.max(1, Math.min(31, Number(empSalaryPaymentDay) || 5)),
        preferredPaymentMode: empPreferredMode,
        preferredAccountType: empPreferredAccountType,
        preferredBankAccountId: empPreferredAccountType === 'bank' ? empPreferredBankId : undefined,
        salaryStatus: empSalaryStatus,
        salaryNotes: empSalaryNotes.trim() || undefined,
        upiId: empUpiId.trim(),
        notes: empNotes.trim()
      };
      updateEmployee(editingEmpId, updatedData);
      showEmpToast(`Updated profile for ${empName.trim()}`);
      if (selectedEmpForCalendar && selectedEmpForCalendar.id === editingEmpId) {
        setSelectedEmpForCalendar(prev => prev ? { ...prev, ...updatedData } : null);
      }
    } else {
      addEmployee({
        name: empName.trim(),
        phone: empPhone.trim(),
        role: empRole.trim(),
        salaryType: empSalaryType,
        dailySalary: empDailySalary || 700,
        monthlySalary: empMonthlySalary || (empDailySalary * 26),
        salaryEffectiveDate: empSalaryEffectiveDate || todayLocal(),
        salaryPaymentDay: Math.max(1, Math.min(31, Number(empSalaryPaymentDay) || 5)),
        preferredPaymentMode: empPreferredMode,
        preferredAccountType: empPreferredAccountType,
        preferredBankAccountId: empPreferredAccountType === 'bank' ? empPreferredBankId : undefined,
        salaryStatus: empSalaryStatus,
        salaryNotes: empSalaryNotes.trim() || undefined,
        joiningDate: todayLocal(),
        status: 'active',
        upiId: empUpiId.trim(),
        notes: empNotes.trim()
      });
      showEmpToast(`Added new staff member: ${empName.trim()}`);
    }

    setIsAddEmpModalOpen(false);
    setEditingEmpId(null);
    setEmpName('');
    setEmpPhone('');
    setEmpRole('Senior Chip-Level Technician');
    setEmpDailySalary(750);
    setEmpMonthlySalary(19500);
    setEmpUpiId('');
    setEmpNotes('');
  };

  // Get today's attendance for an employee
  const getEmpAttendance = (empId: string, date: string): AttendanceStatus | null => {
    const rec = attendanceRecords.find(a => a.employeeId === empId && a.date === date);
    return rec ? rec.status : null;
  };

  // Calculate Monthly Stats for an Employee
  const getMonthlyAttendanceSummary = (empId: string, monthStr: string) => {
    const monthRecs = attendanceRecords.filter(a => a.employeeId === empId && a.date.startsWith(monthStr));
    const presentCount = monthRecs.filter(a => a.status === 'present').length;
    const halfDayCount = monthRecs.filter(a => a.status === 'half_day').length;
    const absentCount = monthRecs.filter(a => a.status === 'absent').length;
    const leaveCount = monthRecs.filter(a => a.status === 'leave').length;

    return {
      presentCount,
      halfDayCount,
      absentCount,
      leaveCount,
      effectiveDays: presentCount + (halfDayCount * 0.5)
    };
  };

  // Month navigation for Attendance Calendar Modal
  const handlePrevMonth = () => {
    const [y, m] = calendarMonth.split('-').map(Number);
    const prevDate = new Date(y, m - 2, 1);
    const yr = prevDate.getFullYear();
    const mo = String(prevDate.getMonth() + 1).padStart(2, '0');
    setCalendarMonth(`${yr}-${mo}`);
  };

  const handleNextMonth = () => {
    const [y, m] = calendarMonth.split('-').map(Number);
    const nextDate = new Date(y, m, 1);
    const yr = nextDate.getFullYear();
    const mo = String(nextDate.getMonth() + 1).padStart(2, '0');
    setCalendarMonth(`${yr}-${mo}`);
  };

  // Save individual day attendance from Calendar Modal
  const handleSaveDayAttendance = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEmpForCalendar || !editingDayRecord) return;

    updateAttendanceRecord(
      selectedEmpForCalendar.id,
      editingDayRecord.date,
      editingDayRecord.status,
      editingDayRecord.notes,
      editingDayRecord.checkInTime,
      editingDayRecord.checkOutTime,
      editingDayRecord.overtimeHours
    );

    showEmpToast(`Attendance saved for ${selectedEmpForCalendar.name} on ${editingDayRecord.date}`);
    setEditingDayRecord(null);
  };

  // Live calculations for currently open Multi-Paid, Wage Slip, and Adjustments modals
  const payingInstallmentEmp = useMemo(
    () => (payingInstallmentEmpId ? employees.find(e => e.id === payingInstallmentEmpId) || null : null),
    [payingInstallmentEmpId, employees]
  );
  const payingInstallmentCalc = useMemo(
    () =>
      payingInstallmentEmp
        ? calculateEmployeeMonthlySalary(
            payingInstallmentEmp,
            attendanceRecords,
            salaryPayments,
            salaryAdvances,
            salaryMonth
          )
        : null,
    [payingInstallmentEmp, attendanceRecords, salaryPayments, salaryAdvances, salaryMonth]
  );

  const viewingWageSlipEmp = useMemo(
    () => (viewingWageSlipEmpId ? employees.find(e => e.id === viewingWageSlipEmpId) || null : null),
    [viewingWageSlipEmpId, employees]
  );
  const viewingWageSlipCalc = useMemo(
    () =>
      viewingWageSlipEmp
        ? calculateEmployeeMonthlySalary(
            viewingWageSlipEmp,
            attendanceRecords,
            salaryPayments,
            salaryAdvances,
            salaryMonth
          )
        : null,
    [viewingWageSlipEmp, attendanceRecords, salaryPayments, salaryAdvances, salaryMonth]
  );

  const adjustingEmp = useMemo(
    () => (adjustingEmpId ? employees.find(e => e.id === adjustingEmpId) || null : null),
    [adjustingEmpId, employees]
  );
  const adjustingCalc = useMemo(
    () =>
      adjustingEmp
        ? calculateEmployeeMonthlySalary(
            adjustingEmp,
            attendanceRecords,
            salaryPayments,
            salaryAdvances,
            salaryMonth
          )
        : null,
    [adjustingEmp, attendanceRecords, salaryPayments, salaryAdvances, salaryMonth]
  );

  const handleOpenAdjustmentsModal = (emp: Employee) => {
    const calc = calculateEmployeeMonthlySalary(
      emp,
      attendanceRecords,
      salaryPayments,
      salaryAdvances,
      salaryMonth
    );
    setAdjustingEmpId(emp.id);
    setDraftAdditionalEarnings(calc.additionalEarningItems.map(a => ({ ...a })));
    setDraftDeductions(calc.deductionItems.map(d => ({ ...d })));
    setNewAddReason('');
    setNewAddAmount('');
    setNewDedReason('');
    setNewDedAmount('');
  };

  const handleSaveAdjustments = () => {
    if (!adjustingEmp) return;
    updateSalaryAdjustments(adjustingEmp.id, salaryMonth, {
      additionalEarnings: draftAdditionalEarnings,
      deductions: draftDeductions,
    });
    showEmpToast(`Saved salary adjustments for ${adjustingEmp.name} (${salaryMonth})`);
    setAdjustingEmpId(null);
  };

  // Handle Multi-Payment Installment submission
  const handleConfirmInstallmentPayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingInstallmentEmp || !payingInstallmentCalc || installmentAmount <= 0) return;
    setInstModalError(null);

    const check = validatePaymentAccountSelection({
      paymentModeChoice: instModeChoice,
      accountType: instAccountType,
      bankAccountId: instBankId,
      bankAccounts,
      transactionRef: installmentRef,
    });
    if (!check.valid) {
      setInstModalError(check.error || 'Please select a valid Cash or Bank Account.');
      return;
    }

    const resolvedMode = mapChoiceToPaymentMode(instModeChoice, installmentMode);

    recordSalaryInstallment(
      payingInstallmentEmp.id,
      salaryMonth,
      {
        amount: Number(installmentAmount),
        paymentDate: installmentDate,
        paymentMode: resolvedMode,
        paymentModeChoice: instModeChoice,
        accountType: check.resolvedAccountType,
        bankAccountId: check.resolvedBankAccountId,
        referenceNumber: installmentRef.trim() || `PAY-${Date.now().toString().slice(-4)}`,
        notes: installmentNotes.trim() || `Multi-paid installment for ${salaryMonth}`,
        paidBy: 'Admin'
      },
      payingInstallmentCalc.netPayable
    );

    showEmpToast(`Payment of ₹${Number(installmentAmount).toLocaleString('en-IN')} recorded for ${payingInstallmentEmp.name}`);
    setPayingInstallmentEmpId(null);
    setInstallmentAmount(0);
    setInstallmentRef('');
    setInstallmentNotes('');
    setInstModalError(null);
  };

  // Handle Pay Salary Submission
  const handleConfirmSalaryPayment = () => {
    if (!payingEmp) return;
    setPayModalError(null);

    const check = validatePaymentAccountSelection({
      paymentModeChoice: payModeChoice,
      accountType: payAccountType,
      bankAccountId: payBankId,
      bankAccounts,
      transactionRef: payRef,
    });
    if (!check.valid) {
      setPayModalError(check.error || 'Please select a valid Cash or Bank Account.');
      return;
    }

    const summary = getMonthlyAttendanceSummary(payingEmp.id, salaryMonth);
    const calculatedBase = payingEmp.dailySalary 
      ? Math.round(payingEmp.dailySalary * summary.effectiveDays)
      : (payingEmp.monthlySalary || 18000);

    const netPayable = Math.max(0, calculatedBase + payBonus - payAdvanceDeduction);
    const resolvedMode = mapChoiceToPaymentMode(payModeChoice, payMode);

    recordSalaryPayment({
      employeeId: payingEmp.id,
      month: salaryMonth,
      baseSalary: payingEmp.monthlySalary || (payingEmp.dailySalary * 26),
      daysPresent: summary.presentCount,
      halfDays: summary.halfDayCount,
      absentDays: summary.absentCount,
      calculatedSalary: calculatedBase,
      advanceDeduction: payAdvanceDeduction,
      bonus: payBonus,
      netPaid: netPayable,
      paymentDate: todayLocal(),
      paymentMode: resolvedMode,
      paymentModeChoice: payModeChoice,
      accountType: check.resolvedAccountType,
      bankAccountId: check.resolvedBankAccountId,
      referenceNumber: payRef || `SAL-${payingEmp.name.substring(0, 3).toUpperCase()}-${salaryMonth}`,
      status: 'paid',
      notes: `Salary for ${salaryMonth} (${summary.effectiveDays} working days)`
    });

    setPayingEmp(null);
    setPayAdvanceDeduction(0);
    setPayBonus(0);
    setPayRef('');
    setPayModalError(null);
  };

  return (
    <div className="sgs-page animate-in fade-in duration-200">
      {empToast && (
        <div className="fixed top-6 right-6 z-50 bg-purple-600 text-white px-4 py-2.5 rounded-xl shadow-xl flex items-center gap-2 text-xs font-semibold animate-in fade-in slide-in-from-top-2">
          <Sparkles className="w-4 h-4" />
          <span>{empToast}</span>
        </div>
      )}
      
      {/* Top Banner */}
      <div className={`p-3.5 sm:p-4 rounded-xl border transition-all ${
        isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-sm'
      }`}>
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 sm:gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-purple-600/10 text-purple-600 flex items-center justify-center shrink-0">
              <Users className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h1 className={`text-lg sm:text-xl font-bold leading-tight ${isDark ? 'text-white' : 'text-slate-900'}`}>
                Staff, Attendance & Work Allocation
              </h1>
              <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                Click employee name to open attachment, assign pending call, set work order priority, and send instant WhatsApp instructions
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              onClick={handleOpenAddEmployee}
              className="w-full sm:w-auto flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 shadow-sm cursor-pointer transition-all"
            >
              <UserPlus className="w-4 h-4" />
              <span>+ Add New Staff</span>
            </button>
          </div>
        </div>

        {/* Sub-tabs */}
        <div className="flex items-center gap-1.5 mt-3.5 border-t border-slate-200 dark:border-slate-800 pt-3 overflow-x-auto scrollbar-thin">
          <button
            onClick={() => setActiveSubTab('roster')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
              activeSubTab === 'roster'
                ? 'bg-purple-600 text-white shadow-md shadow-purple-500/20'
                : (isDark ? 'text-slate-400 hover:text-white hover:bg-slate-800' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100')
            }`}
          >
            <Briefcase className="w-3.5 h-3.5" />
            <span>Staff Roster & Work Allocation</span>
            <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
              activeSubTab === 'roster' ? 'bg-purple-700 text-white' : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
            }`}>
              {employees.length} Staff
            </span>
          </button>

          <button
            onClick={() => setActiveSubTab('attendance')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
              activeSubTab === 'attendance'
                ? 'bg-purple-600 text-white shadow-md shadow-purple-500/20'
                : (isDark ? 'text-slate-400 hover:text-white hover:bg-slate-800' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100')
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>Daily Attendance</span>
          </button>

          <button
            onClick={() => setActiveSubTab('salary')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
              activeSubTab === 'salary'
                ? 'bg-purple-600 text-white shadow-md shadow-purple-500/20'
                : (isDark ? 'text-slate-400 hover:text-white hover:bg-slate-800' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100')
            }`}
          >
            <DollarSign className="w-3.5 h-3.5" />
            <span>Monthly Salary & Slips</span>
          </button>
        </div>
      </div>

      {/* Success Banner */}
      {shareSuccessToast && (
        <div className="p-4 rounded-xl bg-emerald-500 text-white flex items-center justify-between text-xs font-semibold shadow-lg animate-in slide-in-from-top-2 duration-200">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{shareSuccessToast}</span>
          </div>
          <button onClick={() => setShareSuccessToast(null)} className="opacity-80 hover:opacity-100">✕</button>
        </div>
      )}

      {/* SUB-TAB 1: ROSTER & WORK ALLOCATION */}
      {activeSubTab === 'roster' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            {employees.map(emp => {
              const assignedJobs = jobCards.filter(j => j.assignedEmployeeId === emp.id && j.status !== 'work_completed' && j.status !== 'completed' && j.status !== 'delivered' && j.status !== 'billed');
              const todayAtt = getEmpAttendance(emp.id, todayLocal());

              return (
                <div
                  key={emp.id}
                  className={`p-3.5 sm:p-4 rounded-xl border transition-all flex flex-col justify-between ${
                    isDark ? 'bg-slate-900 border-slate-800 hover:border-purple-500/50' : 'bg-white border-slate-200 hover:border-purple-400 shadow-sm'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between">
                      <div>
                        {/* Clickable Employee Name */}
                        <button
                          type="button"
                          onClick={() => handleOpenAllocationForEmp(emp)}
                          className="text-left font-bold text-base text-blue-600 hover:text-blue-500 hover:underline flex items-center gap-1.5 cursor-pointer group"
                          title="Click to open attachment and allocate pending jobs"
                        >
                          <span>{emp.name}</span>
                          <Paperclip className="w-3.5 h-3.5 opacity-60 group-hover:opacity-100" />
                        </button>
                        <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          {emp.role}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenEditEmployee(emp)}
                          className="p-1 rounded-md text-slate-400 hover:text-blue-500 hover:bg-blue-500/10 cursor-pointer transition-colors"
                          title={`Edit ${emp.name}'s profile, daily wage rate, and role`}
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => handleDeleteEmployee(emp)}
                            className="p-1 rounded-md text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer transition-colors"
                            title={`Delete ${emp.name} from staff roster (Admin Only)`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded uppercase ${
                          todayAtt === 'present' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' :
                          todayAtt === 'half_day' ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' :
                          'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-400'
                        }`}>
                          {todayAtt || 'Not Marked'}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1.5 text-xs">
                      <div className="flex items-center gap-2 text-slate-500">
                        <Phone className="w-3.5 h-3.5 text-slate-400" />
                        <span className="font-mono">{emp.phone}</span>
                      </div>
                      <div className="flex items-center gap-2 text-slate-500">
                        <DollarSign className="w-3.5 h-3.5 text-emerald-500" />
                        <span>Daily: <strong>₹{emp.dailySalary}</strong> / Mo: <strong>₹{emp.monthlySalary || emp.dailySalary * 26}</strong></span>
                      </div>
                      {emp.upiId && (
                        <div className="text-[11px] font-mono text-purple-600 dark:text-purple-400">
                          UPI: {emp.upiId}
                        </div>
                      )}
                    </div>

                    {/* Assigned Jobs Badge */}
                    <div className={`p-2.5 rounded-xl border ${
                      assignedJobs.length > 0 
                        ? (isDark ? 'bg-purple-950/20 border-purple-900/60' : 'bg-purple-50/60 border-purple-200')
                        : (isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200')
                    }`}>
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-600 dark:text-slate-400">Active Work Order:</span>
                        <span className="font-bold font-mono text-purple-600">{assignedJobs.length} Assigned</span>
                      </div>
                      {assignedJobs.length > 0 && (
                        <div className="mt-1.5 space-y-1">
                          {assignedJobs.slice(0, 2).map((j, idx) => (
                            <div key={`${j.id}-${idx}`} className="text-[11px] truncate flex items-center justify-between">
                              <span className="font-mono font-bold text-blue-600">{j.jobId}</span>
                              <span className="text-slate-500 truncate max-w-[120px]">{j.deviceBrand}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Attachment & Work Allocation Action Button */}
                  <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => handleOpenAllocationForEmp(emp)}
                      className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-white bg-purple-600 hover:bg-purple-700 shadow-sm cursor-pointer transition-all"
                    >
                      <Paperclip className="w-3.5 h-3.5" />
                      <span>Work Allocation & WhatsApp</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SUB-TAB 2: DAILY ATTENDANCE */}
      {activeSubTab === 'attendance' && (
        <div className="space-y-4">
          <div className={`p-4 rounded-2xl border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 ${
            isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
          }`}>
            <div className="flex items-center gap-3">
              <Calendar className="w-5 h-5 text-purple-600" />
              <div>
                <h3 className={`text-sm font-bold ${isDark ? 'text-white' : 'text-slate-900'}`}>
                  Staff Attendance Register
                </h3>
                <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Select date and tap status to record daily staff attendance
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500">Date:</span>
              <input
                type="date"
                value={attendanceDate}
                onChange={(e) => setAttendanceDate(e.target.value)}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold focus:outline-none ${
                  isDark ? 'bg-slate-950 border border-slate-800 text-white' : 'bg-slate-50 border border-slate-300 text-slate-900'
                }`}
              />
            </div>
          </div>

          {/* Attendance Table */}
          <div className={`rounded-2xl border overflow-hidden ${
            isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-sm'
          }`}>
            <div className="overflow-x-auto scrollbar-thin">
              <table className="w-full text-left text-xs min-w-[620px]">
              <thead className={`border-b text-[11px] font-semibold uppercase ${
                isDark ? 'bg-slate-950 text-slate-400 border-slate-800' : 'bg-slate-50 text-slate-600 border-slate-200'
              }`}>
                <tr>
                  <th className="py-3 px-4">Employee Name</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4 text-center">Status</th>
                  <th className="py-3 px-4">Mark Attendance</th>
                  <th className="py-3 px-4">Monthly Present</th>
                </tr>
              </thead>
              <tbody className={`divide-y font-sans ${isDark ? 'divide-slate-800 text-slate-200' : 'divide-slate-100 text-slate-800'}`}>
                {employees.map(emp => {
                  const currentStatus = getEmpAttendance(emp.id, attendanceDate);
                  const monthSummary = getMonthlyAttendanceSummary(emp.id, attendanceDate.substring(0, 7));

                  return (
                    <tr key={emp.id} className={isDark ? 'hover:bg-slate-800/40' : 'hover:bg-slate-50'}>
                      <td className="py-3.5 px-4 font-bold text-sm">
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedEmpForCalendar(emp);
                              setCalendarMonth(attendanceDate.substring(0, 7));
                            }}
                            className="group hover:text-purple-600 cursor-pointer flex items-center gap-2 text-left font-bold"
                            title="Click name to view monthly working & leave calendar, and edit attendance"
                          >
                            <span className="p-1.5 rounded-lg bg-purple-500/10 text-purple-600 group-hover:bg-purple-600 group-hover:text-white transition-colors">
                              <Calendar className="w-4 h-4 shrink-0" />
                            </span>
                            <div>
                              <span className={`block hover:underline text-sm ${isDark ? 'text-white' : 'text-slate-900'}`}>{emp.name}</span>
                              <span className="text-[10px] text-purple-600 dark:text-purple-400 font-semibold block">Click for Monthly Working & Leaves ↗</span>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEditEmployee(emp)}
                            className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold text-blue-600 bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-900 border border-blue-200 dark:border-blue-800 cursor-pointer transition-colors shadow-2xs shrink-0"
                            title={`Edit ${emp.name}'s details, wage rate, role, and phone`}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Edit Staff</span>
                          </button>
                        </div>
                        <span className="block text-[11px] font-mono text-slate-400 font-normal mt-1">{emp.phone}</span>
                      </td>
                      <td className="py-3.5 px-4 text-slate-500">{emp.role}</td>
                      <td className="py-3.5 px-4 text-center">
                        <span className={`inline-block px-2.5 py-1 rounded-full text-[10px] font-bold uppercase ${
                          currentStatus === 'present' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' :
                          currentStatus === 'half_day' ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' :
                          currentStatus === 'absent' ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300' :
                          'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                        }`}>
                          {currentStatus ? currentStatus.replace('_', ' ') : 'Pending'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => markAttendance(emp.id, attendanceDate, 'present')}
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                              currentStatus === 'present'
                                ? 'bg-emerald-600 text-white shadow-xs'
                                : (isDark ? 'bg-slate-800 text-slate-300 hover:bg-emerald-950 hover:text-emerald-400' : 'bg-slate-100 text-slate-700 hover:bg-emerald-100 hover:text-emerald-800')
                            }`}
                          >
                            Present
                          </button>

                          <button
                            type="button"
                            onClick={() => markAttendance(emp.id, attendanceDate, 'half_day')}
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                              currentStatus === 'half_day'
                                ? 'bg-amber-600 text-white shadow-xs'
                                : (isDark ? 'bg-slate-800 text-slate-300 hover:bg-amber-950 hover:text-amber-400' : 'bg-slate-100 text-slate-700 hover:bg-amber-100 hover:text-amber-800')
                            }`}
                          >
                            Half Day
                          </button>

                          <button
                            type="button"
                            onClick={() => markAttendance(emp.id, attendanceDate, 'absent')}
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                              currentStatus === 'absent'
                                ? 'bg-rose-600 text-white shadow-xs'
                                : (isDark ? 'bg-slate-800 text-slate-300 hover:bg-rose-950 hover:text-rose-400' : 'bg-slate-100 text-slate-700 hover:bg-rose-100 hover:text-rose-800')
                            }`}
                          >
                            Absent
                          </button>

                          <button
                            type="button"
                            onClick={() => markAttendance(emp.id, attendanceDate, 'leave')}
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                              currentStatus === 'leave'
                                ? 'bg-slate-600 text-white shadow-xs'
                                : (isDark ? 'bg-slate-800 text-slate-300 hover:bg-slate-700' : 'bg-slate-100 text-slate-700 hover:bg-slate-200')
                            }`}
                          >
                            Leave
                          </button>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-mono font-semibold text-purple-600">
                        {monthSummary.presentCount} Full + {monthSummary.halfDayCount} Half ({monthSummary.effectiveDays} Days)
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 3: MONTHLY SALARY & SLIPS */}
      {activeSubTab === 'salary' && (
        <div className="space-y-4">
          <div className={`p-4 rounded-2xl border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 ${
            isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
          }`}>
            <div className="flex items-center gap-3">
              <DollarSign className="w-5 h-5 text-emerald-600" />
              <div>
                <h3 className={`text-sm font-bold ${isDark ? 'text-white' : 'text-slate-900'}`}>
                  Staff Salary Register & Wage Slip
                </h3>
                <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Calculated from attendance days × daily wage with advance and bonus adjustments
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500">Salary Month:</span>
              <input
                type="month"
                value={salaryMonth}
                onChange={(e) => setSalaryMonth(e.target.value)}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold focus:outline-none ${
                  isDark ? 'bg-slate-950 border border-slate-800 text-white' : 'bg-slate-50 border border-slate-300 text-slate-900'
                }`}
              />
            </div>
          </div>

          {/* Monthly Staff Salary KPI Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className={`p-3.5 rounded-xl border ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
              <span className="text-[10px] font-bold uppercase text-slate-400">Active Staff</span>
              <div className="mt-1 text-xl font-bold font-mono">{monthlySalarySummary.totalStaff}</div>
            </div>
            <div className={`p-3.5 rounded-xl border ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
              <span className="text-[10px] font-bold uppercase text-blue-500">Monthly Net Payable</span>
              <div className="mt-1 text-xl font-bold font-mono text-blue-600 dark:text-blue-400">
                ₹{monthlySalarySummary.totalMonthlySalaryCommitment.toLocaleString('en-IN')}
              </div>
            </div>
            <div className={`p-3.5 rounded-xl border ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
              <span className="text-[10px] font-bold uppercase text-emerald-500">Paid This Month</span>
              <div className="mt-1 text-xl font-bold font-mono text-emerald-600">
                ₹{monthlySalarySummary.paidThisMonth.toLocaleString('en-IN')}
              </div>
            </div>
            <div className={`p-3.5 rounded-xl border ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
              <span className="text-[10px] font-bold uppercase text-amber-500">Balance Due</span>
              <div className="mt-1 text-xl font-bold font-mono text-amber-600">
                ₹{monthlySalarySummary.pendingThisMonth.toLocaleString('en-IN')}
              </div>
            </div>
            <div className={`p-3.5 rounded-xl border ${
              monthlySalarySummary.totalExcessPaid > 0
                ? (isDark ? 'bg-indigo-950/40 border-indigo-800' : 'bg-indigo-50 border-indigo-200')
                : (isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200')
            }`}>
              <span className="text-[10px] font-bold uppercase text-indigo-500">Excess Paid / Adv</span>
              <div className="mt-1 text-xl font-bold font-mono text-indigo-600 dark:text-indigo-400">
                ₹{monthlySalarySummary.totalExcessPaid.toLocaleString('en-IN')}
              </div>
            </div>
            <div className={`p-3.5 rounded-xl border ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
              <span className="text-[10px] font-bold uppercase text-purple-500">Active Advances</span>
              <div className="mt-1 text-xl font-bold font-mono text-purple-600">
                ₹{monthlySalarySummary.activeAdvanceBalance.toLocaleString('en-IN')}
              </div>
            </div>
          </div>

          {/* Salary Table */}
          <div className={`rounded-2xl border overflow-hidden ${
            isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-sm'
          }`}>
            <div className="overflow-x-auto scrollbar-thin">
              <table className="w-full text-left text-xs min-w-[920px]">
              <thead className={`border-b text-[11px] font-semibold uppercase ${
                isDark ? 'bg-slate-950 text-slate-400 border-slate-800' : 'bg-slate-50 text-slate-600 border-slate-200'
              }`}>
                <tr>
                  <th className="py-3 px-4">Employee</th>
                  <th className="py-3 px-3">Wage Rate</th>
                  <th className="py-3 px-3">Days Worked</th>
                  <th className="py-3 px-3 text-right">Gross Earnings</th>
                  <th className="py-3 px-3 text-right">Add. / Deduct.</th>
                  <th className="py-3 px-3 text-right">Net Payable</th>
                  <th className="py-3 px-3 text-right">Paid So Far</th>
                  <th className="py-3 px-3 text-right">Balance Due</th>
                  <th className="py-3 px-3 text-right">Excess / Adv</th>
                  <th className="py-3 px-3 text-center">Status</th>
                  <th className="py-3 px-4 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className={`divide-y font-sans ${isDark ? 'divide-slate-800 text-slate-200' : 'divide-slate-100 text-slate-800'}`}>
                {employees.map(emp => {
                  const calc = calculateEmployeeMonthlySalary(
                    emp,
                    attendanceRecords,
                    salaryPayments,
                    salaryAdvances,
                    salaryMonth
                  );

                  return (
                    <tr key={emp.id} className={isDark ? 'hover:bg-slate-800/40' : 'hover:bg-slate-50'}>
                      <td className="py-3.5 px-4 font-bold">
                        <span className={isDark ? 'text-white' : 'text-slate-900'}>{emp.name}</span>
                        <span className="block text-[11px] font-normal text-slate-400">{emp.role}</span>
                      </td>
                      <td className="py-3.5 px-3 font-mono font-semibold whitespace-nowrap">
                        {calc.salaryType === 'monthly'
                          ? `₹${(emp.monthlySalary || calc.dailyWage * 26).toLocaleString('en-IN')}/mo`
                          : `₹${calc.dailyWage.toLocaleString('en-IN')}/day`}
                      </td>
                      <td className="py-3.5 px-3 font-mono text-purple-600 dark:text-purple-400 font-bold whitespace-nowrap">
                        {calc.effectiveDays} Days
                        <span className="block text-[10px] font-normal text-slate-400">
                          {calc.fullDays} Full, {calc.halfDays} Half
                        </span>
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono font-semibold whitespace-nowrap">
                        ₹{calc.grossEarnings.toLocaleString('en-IN')}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono text-[11px] whitespace-nowrap">
                        {calc.totalAdditionalEarnings === 0 && calc.totalDeductions === 0 ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          <div className="space-y-0.5">
                            {calc.totalAdditionalEarnings > 0 && (
                              <span className="block text-emerald-600 font-semibold">
                                +₹{calc.totalAdditionalEarnings.toLocaleString('en-IN')}
                              </span>
                            )}
                            {calc.totalDeductions > 0 && (
                              <span className="block text-rose-500 font-semibold">
                                -₹{calc.totalDeductions.toLocaleString('en-IN')}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono font-bold text-blue-600 dark:text-blue-400 whitespace-nowrap">
                        ₹{calc.netPayable.toLocaleString('en-IN')}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono font-bold text-emerald-600 whitespace-nowrap">
                        ₹{calc.totalPaid.toLocaleString('en-IN')}
                        {calc.paymentLedger.length > 0 && (
                          <span className="block text-[10px] font-normal text-slate-400">
                            ({calc.paymentLedger.length} payment{calc.paymentLedger.length > 1 ? 's' : ''})
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono font-bold whitespace-nowrap">
                        {calc.balanceDue > 0 ? (
                          <span className="text-amber-500">₹{calc.balanceDue.toLocaleString('en-IN')}</span>
                        ) : (
                          <span className="text-emerald-500 font-normal">₹0 (Cleared)</span>
                        )}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono font-bold whitespace-nowrap">
                        {calc.excessPaid > 0 ? (
                          <span className="inline-block px-2 py-0.5 rounded-md bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">
                            ₹{calc.excessPaid.toLocaleString('en-IN')}
                          </span>
                        ) : (
                          <span className="text-slate-400 font-normal">₹0</span>
                        )}
                      </td>
                      <td className="py-3.5 px-3 text-center whitespace-nowrap">
                        <span className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          calc.status === 'excess_paid'
                            ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300'
                            : calc.status === 'paid'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                            : calc.status === 'partial'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                            : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-400'
                        }`}>
                          {calc.status === 'excess_paid'
                            ? 'Excess Paid'
                            : calc.status === 'paid'
                            ? 'Full Paid'
                            : calc.status === 'partial'
                            ? 'Partial Paid'
                            : 'Unpaid'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <div className="flex items-center justify-center gap-1.5 flex-wrap">
                          {/* Multi Paid / Partial Payment Trigger */}
                          <button
                            type="button"
                            onClick={() => {
                              setPayingInstallmentEmpId(emp.id);
                              setInstallmentAmount(calc.balanceDue > 0 ? calc.balanceDue : 500);
                              setInstallmentDate(todayLocal());
                              setInstModeChoice(emp.preferredPaymentMode ? paymentModeToChoice(emp.preferredPaymentMode) : 'upi');
                              setInstallmentMode(emp.preferredPaymentMode || 'upi');
                              setInstAccountType(emp.preferredAccountType || (bankAccounts.length > 0 ? 'bank' : 'cash'));
                              setInstBankId(emp.preferredBankAccountId || bankAccounts[0]?.id || '');
                              setInstallmentRef(`UPI-${emp.phone.substring(Math.max(0, emp.phone.length - 4))}`);
                              setInstallmentNotes(calc.balanceDue > 0 ? 'Salary payout / partial installment' : 'Salary advance / incentive payout');
                              setInstModalError(null);
                            }}
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1 shadow-xs ${
                              calc.balanceDue > 0
                                ? 'text-white bg-emerald-600 hover:bg-emerald-700'
                                : (isDark ? 'text-emerald-300 bg-emerald-950/60 border border-emerald-800 hover:bg-emerald-900' : 'text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100')
                            }`}
                            title="Record Multi-Paid partial payment or advance"
                          >
                            <CreditCard className="w-3 h-3" />
                            <span>{calc.balanceDue > 0 ? '+ Multi Paid' : '+ Pay'}</span>
                          </button>

                          {/* Approved Earnings / Deductions Adjustments */}
                          <button
                            type="button"
                            onClick={() => handleOpenAdjustmentsModal(emp)}
                            className={`px-2 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer flex items-center gap-1 ${
                              (calc.totalAdditionalEarnings > 0 || calc.totalDeductions > 0)
                                ? (isDark ? 'border-purple-700 bg-purple-950/40 text-purple-300 hover:bg-purple-900/50' : 'border-purple-200 bg-purple-50 text-purple-700 hover:bg-purple-100')
                                : (isDark ? 'border-slate-700 text-slate-300 hover:bg-slate-800' : 'border-slate-200 text-slate-700 hover:bg-slate-100')
                            }`}
                            title="Manage approved additional earnings & deductions"
                          >
                            <SlidersHorizontal className="w-3 h-3" />
                            <span>Adjust</span>
                          </button>

                          {/* Wage Slip & Breakdown */}
                          <button
                            type="button"
                            onClick={() => setViewingWageSlipEmpId(emp.id)}
                            className={`px-2 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer flex items-center gap-1 ${
                              isDark ? 'border-slate-700 text-slate-300 hover:bg-slate-800' : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                            }`}
                            title="View Wage Slip & Installment Records"
                          >
                            <Eye className="w-3 h-3 text-blue-500" />
                            <span>Wage Slip</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* WORK ALLOCATION & ATTACHMENT MODAL / DRAWER (Triggered on Emp Name click) */}
      {selectedEmpForAllocation && (
        <div className="sgs-modal-backdrop">
          <div className={`sgs-modal-sheet sm:max-w-2xl animate-in fade-in zoom-in-95 duration-200 ${
            isDark ? 'bg-slate-900 border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'
          }`}>
            {/* Header */}
            <div className={`px-6 py-4 border-b flex items-center justify-between shrink-0 ${
              isDark ? 'border-slate-800' : 'border-slate-200'
            }`}>
              <div className="flex items-center gap-2.5">
                <Paperclip className="w-5 h-5 text-purple-600" />
                <div>
                  <h3 className={`text-base font-bold ${isDark ? 'text-white' : 'text-slate-900'}`}>
                    Work Allocation & Attachment: {selectedEmpForAllocation.name}
                  </h3>
                  <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    Select pending service call, add work instructions, set priority, and share to technician WhatsApp
                  </p>
                </div>
              </div>
              <button
                onClick={() => setSelectedEmpForAllocation(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Body */}
            <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1">
              
              {/* Employee Quick Info */}
              <div className={`p-3.5 rounded-xl border flex items-center justify-between text-xs ${
                isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'
              }`}>
                <div>
                  <span className="text-slate-400 block text-[10px] uppercase font-bold">Assigned Technician</span>
                  <p className="font-bold text-sm text-purple-600">{selectedEmpForAllocation.name}</p>
                  <p className="text-slate-500">{selectedEmpForAllocation.role}</p>
                </div>
                <div className="text-right">
                  <span className="text-slate-400 block text-[10px] uppercase font-bold">WhatsApp Phone</span>
                  <p className="font-mono font-bold text-emerald-600">{selectedEmpForAllocation.phone}</p>
                </div>
              </div>

              {/* 1. Select on Pending Call */}
              <div>
                <label className={`block text-xs font-bold uppercase tracking-wider mb-1.5 ${
                  isDark ? 'text-slate-300' : 'text-slate-700'
                }`}>
                  1. Select on Pending Call / Job Card *
                </label>
                <select
                  value={selectedJobId}
                  onChange={(e) => setSelectedJobId(e.target.value)}
                  className={`w-full rounded-xl px-3.5 py-2.5 text-xs font-medium focus:outline-none ${
                    isDark ? 'bg-slate-950 border border-slate-700 text-slate-100' : 'bg-white border border-slate-300 text-slate-900'
                  }`}
                >
                  <option value="">-- Choose a Pending Call / Job --</option>
                  {pendingJobs.map((job, idx) => (
                    <option key={`${job.id}-${idx}`} value={job.id}>
                      {job.jobId} - {job.customerName} ({job.deviceBrand}) - Problem: {job.issueDescription.substring(0, 35)}... [{job.status.toUpperCase()}]
                    </option>
                  ))}
                </select>
                <span className="text-[10px] text-slate-400 mt-1 block">
                  Showing {pendingJobs.length} active service calls awaiting diagnosis or completion.
                </span>
              </div>

              {/* Preview of Selected Job */}
              {(() => {
                const job = jobCards.find(j => j.id === selectedJobId);
                if (!job) return null;
                return (
                  <div className={`p-4 rounded-xl border space-y-2 text-xs ${
                    isDark ? 'bg-blue-950/20 border-blue-900/60' : 'bg-blue-50 border-blue-200'
                  }`}>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-blue-600">{job.jobId}</span>
                        <span className="uppercase text-[10px] font-bold px-1.5 py-0.2 rounded bg-blue-100 text-blue-800">
                          {job.status.replace('_', ' ')}
                        </span>
                      </div>
                      <span className="text-slate-500 font-mono">Customer: {job.customerPhone}</span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-1 border-t border-blue-200/50 dark:border-blue-900/50">
                      <div>
                        <span className="text-slate-400 text-[10px]">Customer:</span>
                        <p className="font-semibold">{job.customerName} ({job.customerArea || 'Madurai'})</p>
                      </div>
                      <div>
                        <span className="text-slate-400 text-[10px]">Device:</span>
                        <p className="font-semibold">{job.deviceBrand} · {job.category}</p>
                      </div>
                    </div>

                    <div>
                      <span className="text-slate-400 text-[10px]">Reported Issue:</span>
                      <p className="font-medium text-slate-700 dark:text-slate-300">{job.issueDescription}</p>
                    </div>
                  </div>
                );
              })()}

              {/* 2. Add Note & Instructions */}
              <div>
                <label className={`block text-xs font-bold uppercase tracking-wider mb-1.5 ${
                  isDark ? 'text-slate-300' : 'text-slate-700'
                }`}>
                  2. Add Note / Technician Work Order Instructions *
                </label>
                <textarea
                  rows={3}
                  value={workNotes}
                  onChange={(e) => setWorkNotes(e.target.value)}
                  placeholder="e.g. Check backlight inverter IC, replace keyboard, test charging IC power rail..."
                  className={`w-full rounded-xl px-3.5 py-2.5 text-xs focus:outline-none ${
                    isDark ? 'bg-slate-950 border border-slate-700 text-slate-100' : 'bg-white border border-slate-300 text-slate-900'
                  }`}
                />
              </div>

              {/* 3. Change the Job Order / Priority */}
              <div>
                <label className={`block text-xs font-bold uppercase tracking-wider mb-1.5 ${
                  isDark ? 'text-slate-300' : 'text-slate-700'
                }`}>
                  3. Change the Job Order / Work Priority *
                </label>
                <div className="grid grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setWorkPriorityOrder(1)}
                    className={`p-3 rounded-xl border text-center transition-all cursor-pointer ${
                      workPriorityOrder === 1
                        ? 'bg-rose-600 text-white border-rose-600 shadow-md shadow-rose-500/20'
                        : (isDark ? 'bg-slate-950 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-700')
                    }`}
                  >
                    <span className="block text-sm font-bold">Priority #1</span>
                    <span className="text-[10px] opacity-80">Do First / Urgent</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setWorkPriorityOrder(2)}
                    className={`p-3 rounded-xl border text-center transition-all cursor-pointer ${
                      workPriorityOrder === 2
                        ? 'bg-amber-600 text-white border-amber-600 shadow-md shadow-amber-500/20'
                        : (isDark ? 'bg-slate-950 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-700')
                    }`}
                  >
                    <span className="block text-sm font-bold">Priority #2</span>
                    <span className="text-[10px] opacity-80">Next in Queue</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setWorkPriorityOrder(3)}
                    className={`p-3 rounded-xl border text-center transition-all cursor-pointer ${
                      workPriorityOrder === 3
                        ? 'bg-blue-600 text-white border-blue-600 shadow-md shadow-blue-500/20'
                        : (isDark ? 'bg-slate-950 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-700')
                    }`}
                  >
                    <span className="block text-sm font-bold">Priority #3</span>
                    <span className="text-[10px] opacity-80">Normal Service</span>
                  </button>
                </div>
              </div>

            </div>

            {/* Footer with Share to WhatsApp Button */}
            <div className={`px-6 py-4 border-t flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0 ${
              isDark ? 'border-slate-800 bg-slate-950' : 'border-slate-200 bg-slate-50'
            }`}>
              <span className="text-xs text-slate-400">
                Auto-updates Job Card timeline upon sharing
              </span>

              <div className="flex items-center gap-2.5 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setSelectedEmpForAllocation(null)}
                  className="flex-1 sm:flex-none px-4 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 cursor-pointer"
                >
                  Cancel
                </button>

                <button
                  type="button"
                  onClick={handleShareToWhatsApp}
                  className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 shadow-md shadow-emerald-500/20 cursor-pointer transition-all"
                >
                  <Share2 className="w-4 h-4" />
                  <span>Share to Employee WhatsApp & Add to Timeline</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PAY SALARY MODAL */}
      {payingEmp && (
        <div className="sgs-modal-backdrop">
          <div className={`sgs-modal-sheet sm:max-w-md block overflow-y-auto p-4 sm:p-5 space-y-3.5 ${
            isDark ? 'bg-slate-900 border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'
          }`}>
            <h3 className="text-base font-bold">Record Salary Payment</h3>
            <p className="text-xs text-slate-500">
              Staff: <strong>{payingEmp.name}</strong> · Month: <strong>{salaryMonth}</strong>
            </p>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-400 font-semibold mb-1">Advance / Loan Deduction (₹)</label>
                <input
                  type="number"
                  value={payAdvanceDeduction}
                  onChange={(e) => setPayAdvanceDeduction(Number(e.target.value))}
                  className={`w-full rounded-lg px-3 py-2 text-xs font-mono ${
                    isDark ? 'bg-slate-950 border border-slate-800' : 'bg-slate-50 border border-slate-300'
                  }`}
                />
              </div>

              <div>
                <label className="block text-slate-400 font-semibold mb-1">Bonus / Incentive (₹)</label>
                <input
                  type="number"
                  value={payBonus}
                  onChange={(e) => setPayBonus(Number(e.target.value))}
                  className={`w-full rounded-lg px-3 py-2 text-xs font-mono ${
                    isDark ? 'bg-slate-950 border border-slate-800' : 'bg-slate-50 border border-slate-300'
                  }`}
                />
              </div>

              <PaymentAccountSelector
                paymentModeChoice={payModeChoice}
                onChangePaymentModeChoice={(c) => {
                  setPayModeChoice(c);
                  setPayMode(mapChoiceToPaymentMode(c));
                }}
                accountType={payAccountType}
                onChangeAccountType={setPayAccountType}
                bankAccountId={payBankId}
                onChangeBankAccountId={setPayBankId}
                transactionRef={payRef}
                onChangeTransactionRef={setPayRef}
                bankAccounts={bankAccounts}
                isDark={isDark}
                labelPrefix="Pay Salary From"
              />

              {payModalError && (
                <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/40 text-rose-500 text-xs font-semibold">
                  {payModalError}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setPayingEmp(null)}
                className="px-4 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmSalaryPayment}
                className="px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-sm"
              >
                Confirm Payment
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ADD / EDIT EMPLOYEE MODAL */}
      {isAddEmpModalOpen && (
        <div className="sgs-modal-backdrop z-[60]">
          <div className={`sgs-modal-sheet sm:max-w-lg block overflow-y-auto p-4 sm:p-5 space-y-3.5 ${
            isDark ? 'bg-slate-900 border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'
          }`}>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">
                {editingEmpId ? 'Edit Employee Profile' : 'Add New Workshop Staff Member'}
              </h3>
              <button
                type="button"
                onClick={() => setIsAddEmpModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveEmployee} className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-400 font-semibold mb-1">Staff Full Name *</label>
                <input
                  type="text"
                  required
                  value={empName}
                  onChange={(e) => setEmpName(e.target.value)}
                  placeholder="e.g. Anand Babu"
                  className={`w-full rounded-lg px-3 py-2 text-xs ${
                    isDark ? 'bg-slate-950 border border-slate-800' : 'bg-slate-50 border border-slate-300'
                  }`}
                />
              </div>

              <div>
                <label className="block text-slate-400 font-semibold mb-1">WhatsApp Phone Number *</label>
                <input
                  type="tel"
                  required
                  value={empPhone}
                  onChange={(e) => setEmpPhone(e.target.value)}
                  placeholder="e.g. 9842100005"
                  className={`w-full rounded-lg px-3 py-2 text-xs font-mono ${
                    isDark ? 'bg-slate-950 border border-slate-800' : 'bg-slate-50 border border-slate-300'
                  }`}
                />
              </div>

              <div>
                <label className="block text-slate-400 font-semibold mb-1">Role / Specialization</label>
                <input
                  type="text"
                  value={empRole}
                  onChange={(e) => setEmpRole(e.target.value)}
                  placeholder="e.g. Senior Chip-Level Technician"
                  className={`w-full rounded-lg px-3 py-2 text-xs ${
                    isDark ? 'bg-slate-950 border border-slate-800' : 'bg-slate-50 border border-slate-300'
                  }`}
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-slate-400 font-semibold mb-1">Salary Basis</label>
                  <select
                    value={empSalaryType}
                    onChange={(e) => setEmpSalaryType(e.target.value as 'monthly' | 'daily')}
                    className={`w-full rounded-lg px-2.5 py-2 text-xs font-semibold ${
                      isDark ? 'bg-slate-950 border border-slate-800' : 'bg-slate-50 border border-slate-300'
                    }`}
                  >
                    <option value="daily">Daily Wage</option>
                    <option value="monthly">Monthly Fixed</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-400 font-semibold mb-1">Daily Wage (₹)</label>
                  <input
                    type="number"
                    value={empDailySalary}
                    onChange={(e) => setEmpDailySalary(Number(e.target.value))}
                    className={`w-full rounded-lg px-3 py-2 text-xs font-mono ${
                      isDark ? 'bg-slate-950 border border-slate-800' : 'bg-slate-50 border border-slate-300'
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-slate-400 font-semibold mb-1">Monthly Salary (₹)</label>
                  <input
                    type="number"
                    value={empMonthlySalary}
                    onChange={(e) => setEmpMonthlySalary(Number(e.target.value))}
                    className={`w-full rounded-lg px-3 py-2 text-xs font-mono ${
                      isDark ? 'bg-slate-950 border border-slate-800' : 'bg-slate-50 border border-slate-300'
                    }`}
                  />
                </div>
              </div>

              {/* Salary Schedule & Payment Profile */}
              <div className={`p-3 rounded-xl border space-y-2.5 ${
                isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'
              }`}>
                <span className="text-[10px] font-bold uppercase text-purple-500 block">
                  Salary Schedule &amp; Preferred Payment Account
                </span>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-slate-400 text-[10px] font-semibold mb-1">Effective Date</label>
                    <input
                      type="date"
                      value={empSalaryEffectiveDate}
                      onChange={(e) => setEmpSalaryEffectiveDate(e.target.value)}
                      className={`w-full rounded-lg px-2 py-1.5 text-xs font-mono ${
                        isDark ? 'bg-slate-900 border border-slate-700' : 'bg-white border border-slate-300'
                      }`}
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 text-[10px] font-semibold mb-1">Pay Day (1-31)</label>
                    <input
                      type="number"
                      min="1"
                      max="31"
                      value={empSalaryPaymentDay}
                      onChange={(e) => setEmpSalaryPaymentDay(Number(e.target.value))}
                      className={`w-full rounded-lg px-2 py-1.5 text-xs font-mono ${
                        isDark ? 'bg-slate-900 border border-slate-700' : 'bg-white border border-slate-300'
                      }`}
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 text-[10px] font-semibold mb-1">Salary Status</label>
                    <select
                      value={empSalaryStatus}
                      onChange={(e) => setEmpSalaryStatus(e.target.value as 'active' | 'paused')}
                      className={`w-full rounded-lg px-2 py-1.5 text-xs font-semibold ${
                        isDark ? 'bg-slate-900 border border-slate-700' : 'bg-white border border-slate-300'
                      }`}
                    >
                      <option value="active">Active</option>
                      <option value="paused">Paused</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-slate-400 text-[10px] font-semibold mb-1">Preferred Mode</label>
                    <select
                      value={empPreferredMode}
                      onChange={(e) => setEmpPreferredMode(e.target.value as PaymentMode)}
                      className={`w-full rounded-lg px-2 py-1.5 text-xs ${
                        isDark ? 'bg-slate-900 border border-slate-700' : 'bg-white border border-slate-300'
                      }`}
                    >
                      <option value="upi">UPI</option>
                      <option value="bank_transfer">Bank Transfer</option>
                      <option value="cash">Cash</option>
                      <option value="cheque">Cheque</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-400 text-[10px] font-semibold mb-1">Pay From Account</label>
                    <select
                      value={empPreferredAccountType}
                      onChange={(e) => setEmpPreferredAccountType(e.target.value as PaymentAccountType)}
                      className={`w-full rounded-lg px-2 py-1.5 text-xs ${
                        isDark ? 'bg-slate-900 border border-slate-700' : 'bg-white border border-slate-300'
                      }`}
                    >
                      <option value="bank">Bank Account</option>
                      <option value="cash">Cash Account</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-400 text-[10px] font-semibold mb-1">Bank Account</label>
                    <select
                      value={empPreferredBankId}
                      disabled={empPreferredAccountType !== 'bank'}
                      onChange={(e) => setEmpPreferredBankId(e.target.value)}
                      className={`w-full rounded-lg px-2 py-1.5 text-xs disabled:opacity-50 ${
                        isDark ? 'bg-slate-900 border border-slate-700' : 'bg-white border border-slate-300'
                      }`}
                    >
                      <option value="">-- Any --</option>
                      {bankAccounts.map(b => (
                        <option key={b.id} value={b.id}>{b.bankName}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-slate-400 text-[10px] font-semibold mb-1">Salary Notes</label>
                  <input
                    type="text"
                    value={empSalaryNotes}
                    onChange={(e) => setEmpSalaryNotes(e.target.value)}
                    placeholder="Increment terms or payout instructions"
                    className={`w-full rounded-lg px-2.5 py-1.5 text-xs ${
                      isDark ? 'bg-slate-900 border border-slate-700' : 'bg-white border border-slate-300'
                    }`}
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-400 font-semibold mb-1">UPI ID for Salary Transfer</label>
                <input
                  type="text"
                  value={empUpiId}
                  onChange={(e) => setEmpUpiId(e.target.value)}
                  placeholder="name@okaxis / upi"
                  className={`w-full rounded-lg px-3 py-2 text-xs font-mono ${
                    isDark ? 'bg-slate-950 border border-slate-800' : 'bg-slate-50 border border-slate-300'
                  }`}
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                {editingEmpId && canDelete ? (
                  <button
                    type="button"
                    onClick={() => {
                      const emp = employees.find(e => e.id === editingEmpId);
                      if (emp) handleDeleteEmployee(emp);
                    }}
                    className="px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg border border-rose-300 dark:border-rose-900 cursor-pointer flex items-center gap-1.5"
                    title="Permanently remove staff member (Admin Only)"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete Staff
                  </button>
                ) : <div />}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsAddEmpModalOpen(false);
                      setEditingEmpId(null);
                    }}
                    className="px-4 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-sm cursor-pointer"
                  >
                    {editingEmpId ? 'Save Profile Changes' : 'Save Employee'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 1. MONTHLY ATTENDANCE CALENDAR & EDIT MODAL (Module 3 - Requirement 3) */}
      {selectedEmpForCalendar && (
        <div className="sgs-modal-backdrop">
          <div className={`sgs-modal-sheet sm:max-w-4xl animate-in fade-in zoom-in-95 duration-200 ${
            isDark ? 'bg-slate-900 border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'
          }`}>
            {/* Modal Header */}
            <div className={`px-6 py-4 border-b flex items-center justify-between shrink-0 ${
              isDark ? 'border-slate-800' : 'border-slate-200'
            }`}>
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-purple-600/10 text-purple-600 flex items-center justify-center shrink-0">
                  <Calendar className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-bold flex items-center gap-2">
                      <span>{selectedEmpForCalendar.name}</span>
                      <span className="text-xs font-normal text-slate-400">({selectedEmpForCalendar.role})</span>
                    </h3>
                    <button
                      type="button"
                      onClick={() => handleOpenEditEmployee(selectedEmpForCalendar)}
                      className="flex items-center gap-1.5 px-3 py-1 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-sm cursor-pointer transition-all"
                      title="Edit employee profile details, wage rates, role and phone"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Edit Staff Profile</span>
                    </button>
                  </div>
                  <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    Monthly Working, Leave & Attendance Calendar · Click any day to edit status
                  </p>
                </div>
              </div>

              {/* Month Navigation Controls */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePrevMonth}
                  className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                    isDark ? 'border-slate-800 hover:bg-slate-800 text-slate-300' : 'border-slate-300 hover:bg-slate-100 text-slate-700'
                  }`}
                  title="Previous Month"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <input
                  type="month"
                  value={calendarMonth}
                  onChange={(e) => setCalendarMonth(e.target.value)}
                  className={`px-3 py-1.5 text-xs font-bold rounded-lg border focus:outline-none ${
                    isDark ? 'bg-slate-950 border-slate-800 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'
                  }`}
                />
                <button
                  type="button"
                  onClick={handleNextMonth}
                  className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                    isDark ? 'border-slate-800 hover:bg-slate-800 text-slate-300' : 'border-slate-300 hover:bg-slate-100 text-slate-700'
                  }`}
                  title="Next Month"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSelectedEmpForCalendar(null);
                    setEditingDayRecord(null);
                  }}
                  className="p-1.5 ml-2 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1">
              
              {/* Monthly Summary Cards */}
              {(() => {
                const summary = getMonthlyAttendanceSummary(selectedEmpForCalendar.id, calendarMonth);
                const [y, m] = calendarMonth.split('-').map(Number);
                const totalDaysInMonth = new Date(y, m, 0).getDate();
                const estimatedEarnings = Math.round(selectedEmpForCalendar.dailySalary * summary.effectiveDays);

                return (
                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
                    <div className={`p-3 rounded-xl border text-center ${
                      isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'
                    }`}>
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">Total Days</span>
                      <span className="text-lg font-bold font-mono">{totalDaysInMonth}</span>
                    </div>

                    <div className={`p-3 rounded-xl border text-center ${
                      isDark ? 'bg-emerald-950/30 border-emerald-900/60' : 'bg-emerald-50 border-emerald-200'
                    }`}>
                      <span className="text-[10px] uppercase font-bold text-emerald-600 block">🟢 Present</span>
                      <span className="text-lg font-bold font-mono text-emerald-600">{summary.presentCount}</span>
                    </div>

                    <div className={`p-3 rounded-xl border text-center ${
                      isDark ? 'bg-amber-950/30 border-amber-900/60' : 'bg-amber-50 border-amber-200'
                    }`}>
                      <span className="text-[10px] uppercase font-bold text-amber-600 block">🟡 Half Day</span>
                      <span className="text-lg font-bold font-mono text-amber-600">{summary.halfDayCount}</span>
                    </div>

                    <div className={`p-3 rounded-xl border text-center ${
                      isDark ? 'bg-blue-950/30 border-blue-900/60' : 'bg-blue-50 border-blue-200'
                    }`}>
                      <span className="text-[10px] uppercase font-bold text-blue-600 block">🔵 Leave / Off</span>
                      <span className="text-lg font-bold font-mono text-blue-600">{summary.leaveCount}</span>
                    </div>

                    <div className={`p-3 rounded-xl border text-center ${
                      isDark ? 'bg-rose-950/30 border-rose-900/60' : 'bg-rose-50 border-rose-200'
                    }`}>
                      <span className="text-[10px] uppercase font-bold text-rose-600 block">🔴 Absent</span>
                      <span className="text-lg font-bold font-mono text-rose-600">{summary.absentCount}</span>
                    </div>

                    <div className={`p-3 rounded-xl border text-center ${
                      isDark ? 'bg-purple-950/30 border-purple-900/60' : 'bg-purple-50 border-purple-200'
                    }`}>
                      <span className="text-[10px] uppercase font-bold text-purple-600 block">Effective Work</span>
                      <span className="text-lg font-bold font-mono text-purple-600">
                        {summary.effectiveDays}d <span className="text-xs font-normal">· ₹{estimatedEarnings.toLocaleString('en-IN')}</span>
                      </span>
                    </div>
                  </div>
                );
              })()}

              {/* Monthly Interactive Calendar Grid */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    {new Date(calendarMonth + '-01').toLocaleDateString('en-US', { month: 'long', year: 'numeric' })} Calendar View
                  </h4>
                  <span className="text-[11px] text-slate-400">
                    Tap any day to edit status, hours & notes
                  </span>
                </div>

                {/* Day headers */}
                <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-bold text-slate-400 uppercase py-1">
                  <span>Sun</span>
                  <span>Mon</span>
                  <span>Tue</span>
                  <span>Wed</span>
                  <span>Thu</span>
                  <span>Fri</span>
                  <span>Sat</span>
                </div>

                {/* Calendar Days */}
                {(() => {
                  const [y, m] = calendarMonth.split('-').map(Number);
                  const totalDays = new Date(y, m, 0).getDate();
                  const startDayOfWeek = new Date(y, m - 1, 1).getDay();

                  const blanks = Array.from({ length: startDayOfWeek }, (_, i) => i);
                  const days = Array.from({ length: totalDays }, (_, i) => i + 1);

                  return (
                    <div className="grid grid-cols-7 gap-1.5">
                      {blanks.map(b => (
                        <div key={`blank-${b}`} className="min-h-[64px] rounded-xl opacity-20 border border-transparent" />
                      ))}

                      {days.map(d => {
                        const dateStr = `${calendarMonth}-${String(d).padStart(2, '0')}`;
                        const record = attendanceRecords.find(a => a.employeeId === selectedEmpForCalendar.id && a.date === dateStr);
                        const status = record?.status;
                        const isSelected = editingDayRecord?.date === dateStr;

                        return (
                          <div
                            key={dateStr}
                            onClick={() => {
                              setEditingDayRecord({
                                date: dateStr,
                                status: status || 'present',
                                checkInTime: record?.checkInTime || '09:00 AM',
                                checkOutTime: record?.checkOutTime || '07:30 PM',
                                overtimeHours: record?.overtimeHours || 0,
                                notes: record?.notes || ''
                              });
                            }}
                            className={`min-h-[64px] p-2 rounded-xl border flex flex-col justify-between transition-all cursor-pointer text-left ${
                              isSelected
                                ? 'ring-2 ring-purple-600 border-purple-600 shadow-md scale-[1.02]'
                                : isDark
                                ? 'bg-slate-950/70 border-slate-800 hover:border-slate-700 hover:bg-slate-900'
                                : 'bg-slate-50 border-slate-200 hover:border-slate-300 hover:bg-white'
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <span className={`text-xs font-bold font-mono ${
                                isSelected ? 'text-purple-600' : isDark ? 'text-slate-300' : 'text-slate-700'
                              }`}>
                                {d}
                              </span>
                              {status === 'present' && <span className="w-2 h-2 rounded-full bg-emerald-500" title="Present" />}
                              {status === 'half_day' && <span className="w-2 h-2 rounded-full bg-amber-500" title="Half Day" />}
                              {status === 'absent' && <span className="w-2 h-2 rounded-full bg-rose-500" title="Absent" />}
                              {status === 'leave' && <span className="w-2 h-2 rounded-full bg-blue-500" title="Leave" />}
                            </div>

                            <div className="mt-1">
                              {status ? (
                                <span className={`inline-block px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                                  status === 'present' ? 'bg-emerald-500/10 text-emerald-600 border border-emerald-500/20' :
                                  status === 'half_day' ? 'bg-amber-500/10 text-amber-600 border border-amber-500/20' :
                                  status === 'absent' ? 'bg-rose-500/10 text-rose-600 border border-rose-500/20' :
                                  'bg-blue-500/10 text-blue-600 border border-blue-500/20'
                                }`}>
                                  {status === 'half_day' ? 'Half Day' : status}
                                </span>
                              ) : (
                                <span className="text-[10px] text-slate-400 font-mono">
                                  —
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>

              {/* Day Attendance Edit Form (Requirement 3: "edit option for individual emp") */}
              {editingDayRecord && (
                <div className={`p-4 rounded-xl border animate-in fade-in slide-in-from-bottom-2 ${
                  isDark ? 'bg-slate-950 border-purple-800/60' : 'bg-purple-50/50 border-purple-200'
                }`}>
                  <div className="flex items-center justify-between mb-3 pb-2 border-b border-purple-200/50 dark:border-purple-900/50">
                    <h4 className="text-xs font-bold text-purple-700 dark:text-purple-300 flex items-center gap-2">
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Edit Attendance: {new Date(editingDayRecord.date).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</span>
                    </h4>
                    <button
                      type="button"
                      onClick={() => setEditingDayRecord(null)}
                      className="text-xs text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      Close
                    </button>
                  </div>

                  <form onSubmit={handleSaveDayAttendance} className="space-y-3 text-xs">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {/* Status Selector */}
                      <div className="col-span-2 sm:col-span-1">
                        <label className="block text-slate-400 font-semibold mb-1">Status *</label>
                        <select
                          value={editingDayRecord.status}
                          onChange={(e) => setEditingDayRecord({ ...editingDayRecord, status: e.target.value as AttendanceStatus })}
                          className={`w-full rounded-lg px-2.5 py-1.5 text-xs font-bold ${
                            isDark ? 'bg-slate-900 border border-slate-700 text-white' : 'bg-white border border-slate-300 text-slate-900'
                          }`}
                        >
                          <option value="present">🟢 Present</option>
                          <option value="half_day">🟡 Half Day</option>
                          <option value="absent">🔴 Absent</option>
                          <option value="leave">🔵 Leave / Off</option>
                        </select>
                      </div>

                      {/* Check-in Time */}
                      <div>
                        <label className="block text-slate-400 font-semibold mb-1">Check In</label>
                        <input
                          type="text"
                          value={editingDayRecord.checkInTime || ''}
                          onChange={(e) => setEditingDayRecord({ ...editingDayRecord, checkInTime: e.target.value })}
                          placeholder="09:00 AM"
                          className={`w-full rounded-lg px-2.5 py-1.5 text-xs font-mono ${
                            isDark ? 'bg-slate-900 border border-slate-700 text-white' : 'bg-white border border-slate-300 text-slate-900'
                          }`}
                        />
                      </div>

                      {/* Check-out Time */}
                      <div>
                        <label className="block text-slate-400 font-semibold mb-1">Check Out</label>
                        <input
                          type="text"
                          value={editingDayRecord.checkOutTime || ''}
                          onChange={(e) => setEditingDayRecord({ ...editingDayRecord, checkOutTime: e.target.value })}
                          placeholder="07:30 PM"
                          className={`w-full rounded-lg px-2.5 py-1.5 text-xs font-mono ${
                            isDark ? 'bg-slate-900 border border-slate-700 text-white' : 'bg-white border border-slate-300 text-slate-900'
                          }`}
                        />
                      </div>

                      {/* Overtime Hours */}
                      <div>
                        <label className="block text-slate-400 font-semibold mb-1">Overtime (Hrs)</label>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          value={editingDayRecord.overtimeHours || 0}
                          onChange={(e) => setEditingDayRecord({ ...editingDayRecord, overtimeHours: Number(e.target.value) })}
                          className={`w-full rounded-lg px-2.5 py-1.5 text-xs font-mono ${
                            isDark ? 'bg-slate-900 border border-slate-700 text-white' : 'bg-white border border-slate-300 text-slate-900'
                          }`}
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-slate-400 font-semibold mb-1">Remarks / Location Note</label>
                      <input
                        type="text"
                        value={editingDayRecord.notes || ''}
                        onChange={(e) => setEditingDayRecord({ ...editingDayRecord, notes: e.target.value })}
                        placeholder="e.g. Madurai client site service / CCTV camera installation"
                        className={`w-full rounded-lg px-2.5 py-1.5 text-xs ${
                          isDark ? 'bg-slate-900 border border-slate-700 text-white' : 'bg-white border border-slate-300 text-slate-900'
                        }`}
                      />
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setEditingDayRecord(null)}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="px-4 py-1.5 rounded-lg text-xs font-bold text-white bg-purple-600 hover:bg-purple-700 shadow-xs cursor-pointer"
                      >
                        Save Attendance Record
                      </button>
                    </div>
                  </form>
                </div>
              )}

            </div>

            {/* Modal Footer */}
            <div className={`px-6 py-3 border-t flex items-center justify-between shrink-0 ${
              isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'
            }`}>
              <span className="text-[11px] text-slate-400">
                Staff: {selectedEmpForCalendar.name} · Wage: ₹{selectedEmpForCalendar.dailySalary}/day
              </span>
              <button
                type="button"
                onClick={() => {
                  setSelectedEmpForCalendar(null);
                  setEditingDayRecord(null);
                }}
                className="px-4 py-1.5 text-xs font-bold rounded-lg bg-slate-800 hover:bg-slate-700 text-white cursor-pointer"
              >
                Close Calendar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2. MULTI-PAID INSTALLMENT MODAL (Live Attendance + Ledger Calculation) */}
      {payingInstallmentEmp && payingInstallmentCalc && (
        <div className="sgs-modal-backdrop">
          <div className={`sgs-modal-sheet sm:max-w-lg block overflow-y-auto p-4 sm:p-5 space-y-3.5 animate-in fade-in zoom-in-95 duration-150 ${
            isDark ? 'bg-slate-900 border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'
          }`}>
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-600/10 text-emerald-600 flex items-center justify-center">
                  <CreditCard className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold">Multi-Paid Salary Installment</h3>
                  <p className="text-xs text-slate-400">
                    {payingInstallmentEmp.name} · {salaryMonth} · {payingInstallmentCalc.fullDays} Full, {payingInstallmentCalc.halfDays} Half Days
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPayingInstallmentEmpId(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Payout Summary Breakdown */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
              <div className={`p-2.5 rounded-xl border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                <span className="text-[10px] uppercase font-bold text-slate-400 block">Gross Earnings</span>
                <span className="text-sm font-bold font-mono">₹{payingInstallmentCalc.grossEarnings.toLocaleString('en-IN')}</span>
              </div>
              <div className={`p-2.5 rounded-xl border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                <span className="text-[10px] uppercase font-bold text-blue-500 block">Net Payable</span>
                <span className="text-sm font-bold font-mono text-blue-600 dark:text-blue-400">₹{payingInstallmentCalc.netPayable.toLocaleString('en-IN')}</span>
              </div>
              <div className={`p-2.5 rounded-xl border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                <span className="text-[10px] uppercase font-bold text-emerald-500 block">Total Paid</span>
                <span className="text-sm font-bold font-mono text-emerald-600">₹{payingInstallmentCalc.totalPaid.toLocaleString('en-IN')}</span>
              </div>
              <div className={`p-2.5 rounded-xl border ${isDark ? 'bg-amber-950/30 border-amber-900/60' : 'bg-amber-50 border-amber-200'}`}>
                <span className="text-[10px] uppercase font-bold text-amber-600 block">Balance Due</span>
                <span className="text-sm font-bold font-mono text-amber-600">₹{payingInstallmentCalc.balanceDue.toLocaleString('en-IN')}</span>
              </div>
            </div>

            {(payingInstallmentCalc.totalAdditionalEarnings > 0 || payingInstallmentCalc.totalDeductions > 0) && (
              <div className={`px-3 py-2 rounded-xl border text-[11px] flex flex-wrap items-center justify-between gap-2 ${
                isDark ? 'bg-slate-950 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-600'
              }`}>
                <span>Gross ₹{payingInstallmentCalc.grossEarnings.toLocaleString('en-IN')}</span>
                {payingInstallmentCalc.totalAdditionalEarnings > 0 && (
                  <span className="text-emerald-600 font-semibold">+ Add. ₹{payingInstallmentCalc.totalAdditionalEarnings.toLocaleString('en-IN')}</span>
                )}
                {payingInstallmentCalc.totalDeductions > 0 && (
                  <span className="text-rose-500 font-semibold">- Deduct. ₹{payingInstallmentCalc.totalDeductions.toLocaleString('en-IN')}</span>
                )}
                <span className="font-bold">= Net ₹{payingInstallmentCalc.netPayable.toLocaleString('en-IN')}</span>
              </div>
            )}

            {payingInstallmentCalc.excessPaid > 0 && (
              <div className={`p-2.5 rounded-xl border text-xs flex items-center justify-between ${
                isDark ? 'bg-indigo-950/40 border-indigo-800 text-indigo-200' : 'bg-indigo-50 border-indigo-200 text-indigo-800'
              }`}>
                <span className="font-semibold">Excess Paid / Employee Advance:</span>
                <span className="font-mono font-bold">₹{payingInstallmentCalc.excessPaid.toLocaleString('en-IN')}</span>
              </div>
            )}

            {/* Form */}
            <form onSubmit={handleConfirmInstallmentPayment} className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-400 font-semibold mb-1">
                  Payment Amount to Pay Now (₹) *
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400">₹</span>
                  <input
                    type="number"
                    required
                    min="1"
                    value={installmentAmount}
                    onChange={(e) => setInstallmentAmount(Number(e.target.value))}
                    className={`w-full pl-8 pr-3 py-2 rounded-xl text-sm font-mono font-bold focus:outline-none ${
                      isDark ? 'bg-slate-950 border border-slate-700 text-white' : 'bg-slate-50 border border-slate-300 text-slate-900'
                    }`}
                  />
                </div>
                {payingInstallmentCalc.balanceDue > 0 && (
                  <div className="flex items-center gap-1.5 mt-1.5">
                    <span className="text-[10px] text-slate-400">Quick fill:</span>
                    <button
                      type="button"
                      onClick={() => setInstallmentAmount(payingInstallmentCalc.balanceDue)}
                      className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/10 text-amber-600 hover:bg-amber-500/20 cursor-pointer"
                    >
                      Full Balance (₹{payingInstallmentCalc.balanceDue.toLocaleString('en-IN')})
                    </button>
                    <button
                      type="button"
                      onClick={() => setInstallmentAmount(Math.round(payingInstallmentCalc.balanceDue / 2))}
                      className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-500/10 text-blue-600 hover:bg-blue-500/20 cursor-pointer"
                    >
                      Half (₹{Math.round(payingInstallmentCalc.balanceDue / 2).toLocaleString('en-IN')})
                    </button>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-slate-400 font-semibold mb-1">Payment Date *</label>
                <input
                  type="date"
                  required
                  value={installmentDate}
                  onChange={(e) => setInstallmentDate(e.target.value)}
                  className={`w-full rounded-xl px-3 py-2 text-xs font-bold ${
                    isDark ? 'bg-slate-950 border border-slate-700 text-white' : 'bg-slate-50 border border-slate-300 text-slate-900'
                  }`}
                />
              </div>

              <PaymentAccountSelector
                paymentModeChoice={instModeChoice}
                onChangePaymentModeChoice={(c) => {
                  setInstModeChoice(c);
                  setInstallmentMode(mapChoiceToPaymentMode(c));
                }}
                accountType={instAccountType}
                onChangeAccountType={setInstAccountType}
                bankAccountId={instBankId}
                onChangeBankAccountId={setInstBankId}
                transactionRef={installmentRef}
                onChangeTransactionRef={setInstallmentRef}
                bankAccounts={bankAccounts}
                isDark={isDark}
                labelPrefix="Pay Installment From"
              />

              <div>
                <label className="block text-slate-400 font-semibold mb-1">Payment Notes / Description</label>
                <input
                  type="text"
                  value={installmentNotes}
                  onChange={(e) => setInstallmentNotes(e.target.value)}
                  placeholder="e.g. Mid-month wage installment or festival advance"
                  className={`w-full rounded-xl px-3 py-2 text-xs ${
                    isDark ? 'bg-slate-950 border border-slate-700 text-white' : 'bg-slate-50 border border-slate-300 text-slate-900'
                  }`}
                />
              </div>

              {instModalError && (
                <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/40 text-rose-500 text-xs font-semibold">
                  {instModalError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setPayingInstallmentEmpId(null)}
                  className="px-4 py-2 text-xs rounded-xl font-medium border border-slate-300 dark:border-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-md shadow-emerald-600/20 cursor-pointer"
                >
                  Record ₹{installmentAmount.toLocaleString('en-IN')} Payment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 2B. APPROVED ADDITIONAL EARNINGS & DEDUCTIONS MODAL */}
      {adjustingEmp && adjustingCalc && (
        <div className="sgs-modal-backdrop">
          <div className={`sgs-modal-sheet sm:max-w-xl animate-in fade-in zoom-in-95 duration-150 ${
            isDark ? 'bg-slate-900 border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'
          }`}>
            <div className={`px-5 py-4 border-b flex items-center justify-between shrink-0 ${
              isDark ? 'border-slate-800' : 'border-slate-200'
            }`}>
              <div className="flex items-center gap-2.5">
                <SlidersHorizontal className="w-5 h-5 text-purple-600" />
                <div>
                  <h3 className="text-base font-bold">Approved Earnings & Deductions</h3>
                  <p className="text-xs text-slate-400">{adjustingEmp.name} · Month: {salaryMonth}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAdjustingEmpId(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1 text-xs">
              {(() => {
                const draftAddTotal = draftAdditionalEarnings.reduce((s, a) => s + (Number(a.amount) || 0), 0);
                const draftDedTotal = draftDeductions.reduce((s, d) => s + (Number(d.amount) || 0), 0);
                const previewNet = Math.max(0, adjustingCalc.grossEarnings + draftAddTotal - draftDedTotal);
                const previewBalance = Math.max(0, previewNet - adjustingCalc.totalPaid);
                const previewExcess = Math.max(0, adjustingCalc.totalPaid - previewNet);
                return (
                  <>
                    <div className={`p-3 rounded-xl border grid grid-cols-2 sm:grid-cols-4 gap-2 text-center ${
                      isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'
                    }`}>
                      <div>
                        <span className="text-[10px] uppercase font-bold text-slate-400 block">Gross Earnings</span>
                        <span className="font-mono font-bold text-sm">₹{adjustingCalc.grossEarnings.toLocaleString('en-IN')}</span>
                      </div>
                      <div>
                        <span className="text-[10px] uppercase font-bold text-blue-500 block">Preview Net Payable</span>
                        <span className="font-mono font-bold text-sm text-blue-600">₹{previewNet.toLocaleString('en-IN')}</span>
                      </div>
                      <div>
                        <span className="text-[10px] uppercase font-bold text-emerald-500 block">Total Paid</span>
                        <span className="font-mono font-bold text-sm text-emerald-600">₹{adjustingCalc.totalPaid.toLocaleString('en-IN')}</span>
                      </div>
                      <div>
                        <span className="text-[10px] uppercase font-bold text-amber-500 block">
                          {previewExcess > 0 ? 'Excess / Adv' : 'Balance Due'}
                        </span>
                        <span className={`font-mono font-bold text-sm ${previewExcess > 0 ? 'text-indigo-500' : 'text-amber-600'}`}>
                          ₹{(previewExcess > 0 ? previewExcess : previewBalance).toLocaleString('en-IN')}
                        </span>
                      </div>
                    </div>

                    {/* Approved Additional Earnings */}
                    <div className={`p-3.5 rounded-xl border space-y-2.5 ${
                      isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-emerald-50/40 border-emerald-200/70'
                    }`}>
                      <h4 className="font-bold text-emerald-600 uppercase text-[11px]">
                        Approved Additional Earnings (Bonus / Overtime / Allowance)
                      </h4>
                      {draftAdditionalEarnings.length === 0 ? (
                        <p className="text-slate-400 italic text-[11px]">No additional earnings recorded.</p>
                      ) : (
                        <div className="space-y-1.5">
                          {draftAdditionalEarnings.map((item) => (
                            <div
                              key={item.id}
                              className={`flex items-center justify-between px-3 py-1.5 rounded-lg border ${
                                isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-emerald-100'
                              }`}
                            >
                              <span className="font-medium">{item.reason}</span>
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-bold text-emerald-600">+₹{item.amount.toLocaleString('en-IN')}</span>
                                <button
                                  type="button"
                                  onClick={() => setDraftAdditionalEarnings(prev => prev.filter(x => x.id !== item.id))}
                                  className="text-rose-500 hover:text-rose-600 cursor-pointer"
                                  title="Remove"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="flex flex-col sm:flex-row gap-2 pt-1">
                        <input
                          type="text"
                          value={newAddReason}
                          onChange={e => setNewAddReason(e.target.value)}
                          placeholder="Reason (e.g. Overtime / Site Bonus)"
                          className={`flex-1 rounded-lg px-3 py-1.5 border ${
                            isDark ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
                          }`}
                        />
                        <input
                          type="number"
                          min="1"
                          value={newAddAmount}
                          onChange={e => setNewAddAmount(e.target.value)}
                          placeholder="Amount ₹"
                          className={`w-full sm:w-28 rounded-lg px-3 py-1.5 border font-mono ${
                            isDark ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const amt = Number(newAddAmount);
                            if (!newAddReason.trim() || !(amt > 0)) return;
                            setDraftAdditionalEarnings(prev => [
                              ...prev,
                              { id: `add-${Date.now()}`, reason: newAddReason.trim(), amount: amt, date: todayLocal() }
                            ]);
                            setNewAddReason('');
                            setNewAddAmount('');
                          }}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                        >
                          + Add
                        </button>
                      </div>
                    </div>

                    {/* Approved Deductions */}
                    <div className={`p-3.5 rounded-xl border space-y-2.5 ${
                      isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-rose-50/40 border-rose-200/70'
                    }`}>
                      <h4 className="font-bold text-rose-500 uppercase text-[11px]">
                        Approved Deductions (Advance Recovery / Damage / Penalty)
                      </h4>
                      {draftDeductions.length === 0 ? (
                        <p className="text-slate-400 italic text-[11px]">No deductions recorded. Net Payable equals Gross + Additional Earnings.</p>
                      ) : (
                        <div className="space-y-1.5">
                          {draftDeductions.map((item) => (
                            <div
                              key={item.id}
                              className={`flex items-center justify-between px-3 py-1.5 rounded-lg border ${
                                isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-rose-100'
                              }`}
                            >
                              <span className="font-medium">{item.reason}</span>
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-bold text-rose-500">-₹{item.amount.toLocaleString('en-IN')}</span>
                                <button
                                  type="button"
                                  onClick={() => setDraftDeductions(prev => prev.filter(x => x.id !== item.id))}
                                  className="text-rose-500 hover:text-rose-600 cursor-pointer"
                                  title="Remove"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="flex flex-col sm:flex-row gap-2 pt-1">
                        <input
                          type="text"
                          value={newDedReason}
                          onChange={e => setNewDedReason(e.target.value)}
                          placeholder="Deduction reason (e.g. Salary Advance Recovery)"
                          className={`flex-1 rounded-lg px-3 py-1.5 border ${
                            isDark ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
                          }`}
                        />
                        <input
                          type="number"
                          min="1"
                          value={newDedAmount}
                          onChange={e => setNewDedAmount(e.target.value)}
                          placeholder="Amount ₹"
                          className={`w-full sm:w-28 rounded-lg px-3 py-1.5 border font-mono ${
                            isDark ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const amt = Number(newDedAmount);
                            if (!newDedReason.trim() || !(amt > 0)) return;
                            setDraftDeductions(prev => [
                              ...prev,
                              { id: `ded-${Date.now()}`, reason: newDedReason.trim(), amount: amt, date: todayLocal() }
                            ]);
                            setNewDedReason('');
                            setNewDedAmount('');
                          }}
                          className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer"
                        >
                          + Add
                        </button>
                      </div>
                    </div>
                  </>
                );
              })()}
            </div>

            <div className={`px-5 py-3 border-t flex items-center justify-end gap-2 shrink-0 ${
              isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'
            }`}>
              <button
                type="button"
                onClick={() => setAdjustingEmpId(null)}
                className="px-4 py-2 text-xs rounded-xl font-medium border border-slate-300 dark:border-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveAdjustments}
                className="px-4 py-2 text-xs font-bold text-white bg-purple-600 hover:bg-purple-700 rounded-xl cursor-pointer"
              >
                Save Adjustments
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. DETAILED WAGE SLIP & PAYMENT LOGS MODAL (Live Attendance & Ledger Calculation) */}
      {viewingWageSlipEmp && viewingWageSlipCalc && (
        <div className="sgs-modal-backdrop">
          <div className={`sgs-modal-sheet sm:max-w-2xl animate-in fade-in zoom-in-95 duration-200 ${
            isDark ? 'bg-slate-900 border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'
          }`}>
            {/* Header */}
            <div className={`px-6 py-4 border-b flex items-center justify-between shrink-0 ${
              isDark ? 'border-slate-800' : 'border-slate-200'
            }`}>
              <div className="flex items-center gap-2.5">
                <FileText className="w-5 h-5 text-purple-600" />
                <div>
                  <h3 className="text-base font-bold">Official Staff Wage Slip & Payment Voucher</h3>
                  <p className="text-xs text-slate-400">Month: {salaryMonth} · Spider Grid Solutions</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer shadow-xs"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Slip</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewingWageSlipEmpId(null)}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Printable Content */}
            <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1">
              
              {/* Firm Letterhead */}
              <div className="flex items-start justify-between pb-4 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <h2 className="text-lg font-bold tracking-tight text-blue-600">SPIDER GRID SOLUTIONS</h2>
                  <p className="text-xs text-slate-500">CCTV Surveillance, Computer Hardware & Networking Systems</p>
                  <p className="text-xs text-slate-500">Madurai, Tamil Nadu · Ph: 9176795665</p>
                </div>
                <div className="text-right">
                  <span className="inline-block px-2.5 py-1 rounded text-xs font-mono font-bold bg-purple-600/10 text-purple-600">
                    WAGE SLIP #{salaryMonth}
                  </span>
                  <p className="text-[11px] text-slate-400 mt-1">Date: {new Date().toLocaleDateString('en-IN')}</p>
                </div>
              </div>

              {/* Employee Particulars */}
              <div className={`p-4 rounded-xl border grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs ${
                isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'
              }`}>
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Employee Name</span>
                  <p className="font-bold text-sm">{viewingWageSlipEmp.name}</p>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Designation</span>
                  <p className="font-medium text-slate-600 dark:text-slate-300">{viewingWageSlipEmp.role}</p>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Contact Phone</span>
                  <p className="font-mono">{viewingWageSlipEmp.phone}</p>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">
                    {viewingWageSlipCalc.salaryType === 'monthly' ? 'Monthly Salary Rate' : 'Daily Wage Rate'}
                  </span>
                  <p className="font-mono font-bold text-purple-600">
                    {viewingWageSlipCalc.salaryType === 'monthly'
                      ? `₹${(viewingWageSlipEmp.monthlySalary || viewingWageSlipCalc.dailyWage * 26).toLocaleString('en-IN')} / mo`
                      : `₹${viewingWageSlipCalc.dailyWage.toLocaleString('en-IN')} / day`}
                  </p>
                </div>
              </div>

              {/* Attendance & Earnings Breakdown Table */}
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">Earnings & Approved Adjustments</h4>
                <div className={`rounded-xl border overflow-hidden text-xs ${
                  isDark ? 'border-slate-800' : 'border-slate-200'
                }`}>
                  <div className="overflow-x-auto scrollbar-thin">
                    <table className="w-full text-left min-w-[480px]">
                      <thead className={`border-b text-[11px] font-semibold uppercase ${
                        isDark ? 'bg-slate-950 text-slate-400 border-slate-800' : 'bg-slate-50 text-slate-600 border-slate-200'
                      }`}>
                        <tr>
                          <th className="py-2.5 px-3">Description</th>
                          <th className="py-2.5 px-3 text-center">Days / Units</th>
                          <th className="py-2.5 px-3 text-right">Rate</th>
                          <th className="py-2.5 px-3 text-right">Amount (₹)</th>
                        </tr>
                      </thead>
                      <tbody className={`divide-y ${isDark ? 'divide-slate-800' : 'divide-slate-100'}`}>
                        {viewingWageSlipCalc.salaryType === 'daily' ? (
                          <>
                            <tr>
                              <td className="py-2.5 px-3 font-semibold">Full Days Worked</td>
                              <td className="py-2.5 px-3 text-center font-mono">{viewingWageSlipCalc.fullDays} Full Days</td>
                              <td className="py-2.5 px-3 text-right font-mono">₹{viewingWageSlipCalc.dailyWage.toLocaleString('en-IN')}</td>
                              <td className="py-2.5 px-3 text-right font-mono font-bold">
                                ₹{(viewingWageSlipCalc.fullDays * viewingWageSlipCalc.dailyWage).toLocaleString('en-IN')}
                              </td>
                            </tr>
                            {viewingWageSlipCalc.halfDays > 0 && (
                              <tr>
                                <td className="py-2 px-3 font-semibold">Half Days Worked</td>
                                <td className="py-2 px-3 text-center font-mono">{viewingWageSlipCalc.halfDays} Half Days</td>
                                <td className="py-2 px-3 text-right font-mono">₹{(viewingWageSlipCalc.dailyWage / 2).toLocaleString('en-IN')}</td>
                                <td className="py-2 px-3 text-right font-mono font-bold">
                                  ₹{(viewingWageSlipCalc.halfDays * (viewingWageSlipCalc.dailyWage / 2)).toLocaleString('en-IN')}
                                </td>
                              </tr>
                            )}
                          </>
                        ) : (
                          <tr>
                            <td className="py-2.5 px-3 font-semibold">Monthly Base Salary</td>
                            <td className="py-2.5 px-3 text-center font-mono">
                              {viewingWageSlipCalc.effectiveDays} Days ({viewingWageSlipCalc.fullDays} Full, {viewingWageSlipCalc.halfDays} Half)
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono">₹{(viewingWageSlipEmp.monthlySalary || viewingWageSlipCalc.dailyWage * 26).toLocaleString('en-IN')}</td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold">
                              ₹{viewingWageSlipCalc.grossEarnings.toLocaleString('en-IN')}
                            </td>
                          </tr>
                        )}

                        <tr className={isDark ? 'bg-slate-950/40 font-semibold' : 'bg-slate-50/70 font-semibold'}>
                          <td colSpan={3} className="py-2 px-3 text-right text-slate-500">Gross Earnings:</td>
                          <td className="py-2 px-3 text-right font-mono font-bold">
                            ₹{viewingWageSlipCalc.grossEarnings.toLocaleString('en-IN')}
                          </td>
                        </tr>

                        {viewingWageSlipCalc.additionalEarningItems.map((item) => (
                          <tr key={item.id}>
                            <td className="py-2 px-3 text-emerald-600 font-medium">+ {item.reason}</td>
                            <td className="py-2 px-3 text-center font-mono text-slate-400">Approved Addition</td>
                            <td className="py-2 px-3 text-right font-mono">—</td>
                            <td className="py-2 px-3 text-right font-mono font-semibold text-emerald-600">
                              +₹{item.amount.toLocaleString('en-IN')}
                            </td>
                          </tr>
                        ))}

                        {viewingWageSlipCalc.deductionItems.map((item) => (
                          <tr key={item.id}>
                            <td className="py-2 px-3 text-rose-500 font-medium">- {item.reason}</td>
                            <td className="py-2 px-3 text-center font-mono text-slate-400">Approved Deduction</td>
                            <td className="py-2 px-3 text-right font-mono">—</td>
                            <td className="py-2 px-3 text-right font-mono font-semibold text-rose-500">
                              -₹{item.amount.toLocaleString('en-IN')}
                            </td>
                          </tr>
                        ))}

                        <tr className={isDark ? 'bg-slate-950/80 font-bold' : 'bg-slate-50 font-bold'}>
                          <td colSpan={3} className="py-2.5 px-3 text-right">Net Payable for Month:</td>
                          <td className="py-2.5 px-3 text-right font-mono text-purple-600 text-sm">
                            ₹{viewingWageSlipCalc.netPayable.toLocaleString('en-IN')}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* Installment Payment Logs Table */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Payment Installment Logs ({viewingWageSlipCalc.paymentLedger.length} record{viewingWageSlipCalc.paymentLedger.length === 1 ? '' : 's'})
                  </h4>
                  <div className="flex items-center gap-3">
                    <span className={`text-xs font-bold font-mono ${viewingWageSlipCalc.balanceDue > 0 ? 'text-amber-500' : 'text-emerald-500'}`}>
                      Balance Due: ₹{viewingWageSlipCalc.balanceDue.toLocaleString('en-IN')}
                    </span>
                    {viewingWageSlipCalc.excessPaid > 0 && (
                      <span className="text-xs font-bold font-mono px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">
                        Excess Paid / Advance: ₹{viewingWageSlipCalc.excessPaid.toLocaleString('en-IN')}
                      </span>
                    )}
                  </div>
                </div>

                <div className={`rounded-xl border overflow-hidden text-xs ${
                  isDark ? 'border-slate-800' : 'border-slate-200'
                }`}>
                  <div className="overflow-x-auto scrollbar-thin">
                    <table className="w-full text-left min-w-[480px]">
                      <thead className={`border-b text-[10px] font-semibold uppercase ${
                        isDark ? 'bg-slate-950 text-slate-400 border-slate-800' : 'bg-slate-50 text-slate-600 border-slate-200'
                      }`}>
                        <tr>
                          <th className="py-2 px-3">Date</th>
                          <th className="py-2 px-3">Mode</th>
                          <th className="py-2 px-3">Reference #</th>
                          <th className="py-2 px-3">Remarks</th>
                          <th className="py-2 px-3 text-right">Amount Paid</th>
                          <th className="py-2 px-3 text-center print:hidden">Actions</th>
                        </tr>
                      </thead>
                      <tbody className={`divide-y ${isDark ? 'divide-slate-800' : 'divide-slate-100'}`}>
                        {viewingWageSlipCalc.paymentLedger.length > 0 ? (
                          viewingWageSlipCalc.paymentLedger.map((p, pIdx) => (
                            <tr key={p.id || pIdx}>
                              <td className="py-2 px-3 font-mono">{p.paymentDate}</td>
                              <td className="py-2 px-3 uppercase text-[10px] font-bold text-slate-500">{p.paymentMode}</td>
                              <td className="py-2 px-3 font-mono text-slate-500">{p.referenceNumber || '—'}</td>
                              <td className="py-2 px-3 text-slate-400 truncate max-w-[160px]">{p.notes || 'Salary Installment'}</td>
                              <td className="py-2 px-3 text-right font-mono font-bold text-emerald-600">₹{p.amount.toLocaleString('en-IN')}</td>
                              <td className="py-2 px-3 text-center whitespace-nowrap print:hidden">
                                {(() => {
                                  const salDoc = salaryPayments.find(
                                    s => s.employeeId === viewingWageSlipEmp.id && s.month === salaryMonth
                                  );
                                  if (!salDoc || !p.id || p.id.startsWith('legacy-')) return null;
                                  return (
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setEditingSalaryInst({
                                            mode: 'edit',
                                            salaryPaymentId: salDoc.id,
                                            installmentId: p.id,
                                            amount: String(p.amount),
                                            paymentDate: p.paymentDate,
                                            paymentMode: p.paymentMode || 'upi',
                                            accountType: p.accountType || (p.paymentMode === 'cash' ? 'cash' : 'bank'),
                                            bankAccountId: p.bankAccountId || bankAccounts[0]?.id || '',
                                            referenceNumber: p.referenceNumber || '',
                                            notes: p.notes || '',
                                            reason: '',
                                          })
                                        }
                                        className="p-1 rounded text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950 cursor-pointer"
                                        title="Edit salary payment installment"
                                      >
                                        <Edit3 className="w-3.5 h-3.5" />
                                      </button>
                                      {canDelete && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setEditingSalaryInst({
                                              mode: 'void',
                                              salaryPaymentId: salDoc.id,
                                              installmentId: p.id,
                                              amount: String(p.amount),
                                              paymentDate: p.paymentDate,
                                              paymentMode: p.paymentMode || 'upi',
                                              accountType: p.accountType || (p.paymentMode === 'cash' ? 'cash' : 'bank'),
                                              bankAccountId: p.bankAccountId || bankAccounts[0]?.id || '',
                                              referenceNumber: p.referenceNumber || '',
                                              notes: p.notes || '',
                                              reason: '',
                                            })
                                          }
                                          className="p-1 rounded text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950 cursor-pointer"
                                          title="Void / Reverse salary payment"
                                        >
                                          <Ban className="w-3.5 h-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  );
                                })()}
                              </td>
                            </tr>
                          ))
                        ) : (
                          <tr>
                            <td colSpan={6} className="py-4 text-center text-slate-400 italic">
                              No payment installments recorded yet for this month.
                            </td>
                          </tr>
                        )}
                        <tr className={isDark ? 'bg-slate-950/80 font-bold' : 'bg-slate-50 font-bold'}>
                          <td colSpan={4} className="py-2.5 px-3 text-right">Total Paid So Far:</td>
                          <td className="py-2.5 px-3 text-right font-mono text-emerald-600 text-sm">
                            ₹{viewingWageSlipCalc.totalPaid.toLocaleString('en-IN')}
                          </td>
                          <td className="print:hidden" />
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* Clear Final Settlement Summary Box */}
              <div className={`p-3.5 rounded-xl border grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs ${
                isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'
              }`}>
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Gross Earnings</span>
                  <span className="font-mono font-bold">₹{viewingWageSlipCalc.grossEarnings.toLocaleString('en-IN')}</span>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Deductions</span>
                  <span className="font-mono font-bold text-rose-500">₹{viewingWageSlipCalc.totalDeductions.toLocaleString('en-IN')}</span>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-blue-500 block">Net Payable</span>
                  <span className="font-mono font-bold text-blue-600">₹{viewingWageSlipCalc.netPayable.toLocaleString('en-IN')}</span>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-emerald-500 block">Total Paid</span>
                  <span className="font-mono font-bold text-emerald-600">₹{viewingWageSlipCalc.totalPaid.toLocaleString('en-IN')}</span>
                </div>
                <div>
                  <span className={`text-[10px] uppercase font-bold block ${viewingWageSlipCalc.excessPaid > 0 ? 'text-indigo-500' : 'text-amber-500'}`}>
                    {viewingWageSlipCalc.excessPaid > 0 ? 'Excess / Advance' : 'Balance Due'}
                  </span>
                  <span className={`font-mono font-bold ${viewingWageSlipCalc.excessPaid > 0 ? 'text-indigo-600' : 'text-amber-600'}`}>
                    ₹{(viewingWageSlipCalc.excessPaid > 0 ? viewingWageSlipCalc.excessPaid : viewingWageSlipCalc.balanceDue).toLocaleString('en-IN')}
                  </span>
                </div>
              </div>

              {/* Signatures & Stamp */}
              <div className="grid grid-cols-2 pt-6 text-center text-xs text-slate-400">
                <div className="border-t border-slate-300 dark:border-slate-700 pt-2 mx-8">
                  <p className="font-medium text-slate-600 dark:text-slate-300">Employee Signature</p>
                  <p className="text-[10px] text-slate-400">I acknowledge receipt of wages</p>
                </div>
                <div className="border-t border-slate-300 dark:border-slate-700 pt-2 mx-8">
                  <p className="font-medium text-slate-600 dark:text-slate-300">Authorized Signatory</p>
                  <p className="text-[10px] text-slate-400">Spider Grid Solutions</p>
                </div>
              </div>

            </div>
          </div>
        </div>
      )}
      {/* Edit / Void Salary Payment Installment Modal */}
      {editingSalaryInst && (
        <div
          className="fixed inset-0 z-70 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setEditingSalaryInst(null)}
        >
          <div
            onClick={e => e.stopPropagation()}
            className={`w-full max-w-md rounded-2xl border shadow-2xl overflow-hidden ${
              isDark ? 'bg-slate-900 border-slate-700 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div
              className={`px-5 py-3.5 border-b flex items-center justify-between ${
                editingSalaryInst.mode === 'void'
                  ? isDark ? 'bg-rose-950/50 border-rose-900' : 'bg-rose-50 border-rose-200'
                  : isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'
              }`}
            >
              <h3 className="text-sm font-bold flex items-center gap-2">
                {editingSalaryInst.mode === 'edit' ? (
                  <>
                    <Edit3 className="w-4 h-4 text-indigo-500" />
                    <span>Edit Salary Payment</span>
                  </>
                ) : (
                  <>
                    <Ban className="w-4 h-4 text-rose-500" />
                    <span>Void / Reverse Salary Payment</span>
                  </>
                )}
              </h3>
              <button
                type="button"
                onClick={() => setEditingSalaryInst(null)}
                className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={e => {
                e.preventDefault();
                if (editingSalaryInst.mode === 'edit') {
                  const amt = parseFloat(editingSalaryInst.amount);
                  if (!Number.isFinite(amt) || amt <= 0) {
                    setEditingSalaryInst(prev => prev ? { ...prev, error: 'Amount must be greater than ₹0.' } : null);
                    return;
                  }
                  const res = editSalaryInstallment({
                    salaryPaymentId: editingSalaryInst.salaryPaymentId,
                    installmentId: editingSalaryInst.installmentId,
                    amount: amt,
                    paymentDate: editingSalaryInst.paymentDate,
                    paymentMode: editingSalaryInst.paymentMode,
                    accountType: editingSalaryInst.accountType,
                    bankAccountId: editingSalaryInst.accountType === 'bank' ? editingSalaryInst.bankAccountId : undefined,
                    referenceNumber: editingSalaryInst.referenceNumber.trim(),
                    notes: editingSalaryInst.notes.trim(),
                    reason: editingSalaryInst.reason.trim() || 'Salary payment updated',
                  });
                  if (!res.success) {
                    setEditingSalaryInst(prev => prev ? { ...prev, error: res.error || 'Could not update payment.' } : null);
                    return;
                  }
                  showEmpToast('Salary payment updated & Money Flow recalculated.');
                  setEditingSalaryInst(null);
                } else {
                  if (!editingSalaryInst.reason.trim()) {
                    setEditingSalaryInst(prev => prev ? { ...prev, error: 'Please provide a reason for voiding this salary payment.' } : null);
                    return;
                  }
                  const res = voidSalaryInstallment({
                    salaryPaymentId: editingSalaryInst.salaryPaymentId,
                    installmentId: editingSalaryInst.installmentId,
                    reason: editingSalaryInst.reason.trim(),
                  });
                  if (!res.success) {
                    setEditingSalaryInst(prev => prev ? { ...prev, error: res.error || 'Could not void payment.' } : null);
                    return;
                  }
                  showEmpToast('Salary payment voided & Cash/Bank balance restored.');
                  setEditingSalaryInst(null);
                }
              }}
              className="p-5 space-y-3.5 text-xs"
            >
              {editingSalaryInst.error && (
                <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-medium">
                  {editingSalaryInst.error}
                </div>
              )}

              {editingSalaryInst.mode === 'edit' ? (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Amount (₹) *</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        value={editingSalaryInst.amount}
                        onChange={e => setEditingSalaryInst(prev => prev ? { ...prev, amount: e.target.value, error: undefined } : null)}
                        className={`w-full rounded-lg px-3 py-2 text-xs font-mono font-bold border ${
                          isDark ? 'bg-slate-950 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
                        }`}
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Payment Date *</label>
                      <input
                        type="date"
                        required
                        value={editingSalaryInst.paymentDate}
                        onChange={e => setEditingSalaryInst(prev => prev ? { ...prev, paymentDate: e.target.value } : null)}
                        className={`w-full rounded-lg px-3 py-2 text-xs border ${
                          isDark ? 'bg-slate-950 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
                        }`}
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Mode</label>
                      <select
                        value={editingSalaryInst.paymentMode}
                        onChange={e => {
                          const m = e.target.value as PaymentMode;
                          setEditingSalaryInst(prev => prev ? {
                            ...prev,
                            paymentMode: m,
                            accountType: m === 'cash' ? 'cash' : 'bank',
                            bankAccountId: m === 'cash' ? '' : (prev.bankAccountId || bankAccounts[0]?.id || ''),
                          } : null);
                        }}
                        className={`w-full rounded-lg px-3 py-2 text-xs border ${
                          isDark ? 'bg-slate-950 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
                        }`}
                      >
                        <option value="cash">Cash</option>
                        <option value="upi">UPI</option>
                        <option value="bank_transfer">Bank Transfer</option>
                        <option value="cheque">Cheque</option>
                        <option value="other">Other</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Paid From Account</label>
                      <select
                        value={editingSalaryInst.accountType === 'cash' ? 'CASH' : editingSalaryInst.bankAccountId}
                        onChange={e => {
                          const val = e.target.value;
                          setEditingSalaryInst(prev => prev ? {
                            ...prev,
                            accountType: val === 'CASH' ? 'cash' : 'bank',
                            bankAccountId: val === 'CASH' ? '' : val,
                            paymentMode: val === 'CASH' ? 'cash' : (prev.paymentMode === 'cash' ? 'upi' : prev.paymentMode),
                          } : null);
                        }}
                        className={`w-full rounded-lg px-3 py-2 text-xs border ${
                          isDark ? 'bg-slate-950 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
                        }`}
                      >
                        <option value="CASH">Cash in Hand</option>
                        {bankAccounts.map(b => (
                          <option key={b.id} value={b.id}>{b.bankName}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Reference #</label>
                      <input
                        type="text"
                        value={editingSalaryInst.referenceNumber}
                        onChange={e => setEditingSalaryInst(prev => prev ? { ...prev, referenceNumber: e.target.value } : null)}
                        className={`w-full rounded-lg px-3 py-2 text-xs font-mono border ${
                          isDark ? 'bg-slate-950 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
                        }`}
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Remarks</label>
                      <input
                        type="text"
                        value={editingSalaryInst.notes}
                        onChange={e => setEditingSalaryInst(prev => prev ? { ...prev, notes: e.target.value } : null)}
                        className={`w-full rounded-lg px-3 py-2 text-xs border ${
                          isDark ? 'bg-slate-950 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
                        }`}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Edit Reason (Audit)</label>
                    <input
                      type="text"
                      value={editingSalaryInst.reason}
                      onChange={e => setEditingSalaryInst(prev => prev ? { ...prev, reason: e.target.value } : null)}
                      placeholder="e.g. Corrected bank account or amount"
                      className={`w-full rounded-lg px-3 py-2 text-xs border ${
                        isDark ? 'bg-slate-950 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
                      }`}
                    />
                  </div>
                </>
              ) : (
                <>
                  <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200">
                    Voiding this <strong>₹{Number(editingSalaryInst.amount).toLocaleString('en-IN')}</strong> salary payment will recalculate the employee's paid total and restore the linked Cash / Bank balance in Money Flow.
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Reason for Void / Reversal *</label>
                    <input
                      type="text"
                      required
                      value={editingSalaryInst.reason}
                      onChange={e => setEditingSalaryInst(prev => prev ? { ...prev, reason: e.target.value, error: undefined } : null)}
                      placeholder="e.g. Duplicate payout entry / Wrong staff selected"
                      className={`w-full rounded-lg px-3 py-2 text-xs border ${
                        isDark ? 'bg-slate-950 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
                      }`}
                    />
                  </div>
                </>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingSalaryInst(null)}
                  className="px-3.5 py-2 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={`px-4 py-2 rounded-lg text-xs font-bold text-white cursor-pointer ${
                    editingSalaryInst.mode === 'edit'
                      ? 'bg-indigo-600 hover:bg-indigo-700'
                      : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  {editingSalaryInst.mode === 'edit' ? 'Save & Recalculate' : 'Confirm Void & Reverse'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
