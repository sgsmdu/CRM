import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  Ban,
  Building2,
  Clock,
  Edit2,
  Eye,
  History,
  IndianRupee,
  Layers,
  Receipt,
  Save,
  ShieldCheck,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { useSgs } from '../context/SgsContext';
import type {
  CashFlowEntry,
  PaymentAccountType,
  PaymentMode,
  PaymentModeChoice,
} from '../types';
import { round2 } from '../utils/accounting';
import { formatAccountLabel } from '../utils/moneyFlow';

export type TransactionModalMode = 'view' | 'edit' | 'void';

interface TransactionEditVoidModalProps {
  entry: CashFlowEntry;
  initialMode: TransactionModalMode;
  onClose: () => void;
  onSuccess?: (message: string) => void;
}

const fmtInr = (n: number) =>
  round2(Number(n) || 0).toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(round2(Number(n) || 0)) ? 0 : 2,
    maximumFractionDigits: 2,
  });

const PAYMENT_REASONS = [
  'Vendor Payment',
  'Purchase Bill',
  'Spare Parts Purchase',
  'Vendor Advance',
  'Office Expense',
  'Rent',
  'Electricity & Utilities',
  'Salary',
  'Staff Advance',
  'Fuel / Transport',
  'Loan Given',
  'Loan / EMI Payment',
  'Customer Payment',
  'Customer Advance',
  'Loan Return Received',
  'Internal Transfer',
  'Other',
];

function paymentModeToChoiceSafe(mode: PaymentMode, accType: PaymentAccountType): PaymentModeChoice {
  if (accType === 'cash' || mode === 'cash') return 'cash';
  if (mode === 'upi') return 'upi';
  if (mode === 'bank_transfer' || mode === 'card' || mode === 'cheque') return 'bank';
  return 'other';
}

export const TransactionEditVoidModal: React.FC<TransactionEditVoidModalProps> = ({
  entry,
  initialMode,
  onClose,
  onSuccess,
}) => {
  const {
    theme,
    bankAccounts,
    vendors,
    customers,
    vendorBills,
    vendorPayments,
    vendorPaymentAllocations,
    invoices,
    invoicePayments,
    customerPaymentAllocations,
    moneyFlowCategories,
    editCashFlowTransaction,
    voidCashFlowTransaction,
  } = useSgs();

  const isDark = theme === 'dark';
  const [mode, setMode] = useState<TransactionModalMode>(initialMode);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isTransfer = Boolean(entry.isTransfer || entry.type === 'transfer');
  const isMoneyIn = entry.type === 'income' && !isTransfer;
  const isMoneyOut = entry.type === 'expense' && !isTransfer;
  const isVoided = Boolean(entry.isReversed);

  const [date, setDate] = useState(entry.date || '');
  const [amountStr, setAmountStr] = useState(String(round2(Number(entry.amount) || 0)));
  const [payeeOrCustomer, setPayeeOrCustomer] = useState(entry.payeeOrCustomer || '');
  const [vendorId, setVendorId] = useState(entry.vendorId || '');
  const [customerId, setCustomerId] = useState(entry.customerId || '');
  const [employeeId] = useState(entry.employeeId || '');
  const [paymentReason, setPaymentReason] = useState(entry.paymentReason || '');
  const [description, setDescription] = useState(entry.description || '');
  const [referenceNumber, setReferenceNumber] = useState(entry.referenceNumber || '');
  const [notes, setNotes] = useState(entry.notes || '');
  const [editReason, setEditReason] = useState('');
  const [voidReason, setVoidReason] = useState('');

  // 3-level Category state
  const [categoryId, setCategoryId] = useState(entry.categoryId || '');
  const [categoryName, setCategoryName] = useState(entry.categoryName || entry.category || '');
  const [subcategoryId, setSubcategoryId] = useState(entry.subcategoryId || '');
  const [subcategory, setSubcategory] = useState(entry.subcategory || '');
  const [secondSubcategoryId, setSecondSubcategoryId] = useState(entry.secondSubcategoryId || '');
  const [secondSubcategory, setSecondSubcategory] = useState(entry.secondSubcategory || '');

  // Payment mode & Cash/Bank Account
  const initialAccType: PaymentAccountType =
    entry.accountType || (entry.paymentMode === 'cash' ? 'cash' : 'bank');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>(entry.paymentMode || 'upi');
  const [paymentModeChoice, setPaymentModeChoice] = useState<PaymentModeChoice>(
    entry.paymentModeChoice || paymentModeToChoiceSafe(entry.paymentMode || 'upi', initialAccType)
  );
  const [accountType, setAccountType] = useState<PaymentAccountType>(initialAccType);
  const [bankAccountId, setBankAccountId] = useState(entry.bankAccountId || '');
  const [toAccountType, setToAccountType] = useState<PaymentAccountType>(
    entry.toAccountType || 'bank'
  );
  const [toBankAccountId, setToBankAccountId] = useState(entry.toBankAccountId || '');

  // Linked Vendor/Customer Allocations
  const existingVendorAlloc = useMemo(
    () => vendorPaymentAllocations.find(a => !a.isReversed && a.cashFlowEntryId === entry.id),
    [vendorPaymentAllocations, entry.id]
  );

  const existingCustomerAlloc = useMemo(
    () => customerPaymentAllocations.find(a => !a.isReversed && a.cashFlowEntryId === entry.id),
    [customerPaymentAllocations, entry.id]
  );

  const [vendorBillDrafts, setVendorBillDrafts] = useState<Record<string, string>>({});
  const [customerInvDrafts, setCustomerInvDrafts] = useState<Record<string, string>>({});
  const [modifyBillAllocations, setModifyBillAllocations] = useState(false);

  useEffect(() => {
    const vMap: Record<string, string> = {};
    if (existingVendorAlloc && existingVendorAlloc.allocations.length > 0) {
      for (const a of existingVendorAlloc.allocations) {
        if (a.amount > 0) vMap[a.vendorBillId] = String(round2(a.amount));
      }
    } else if (entry.vendorBillId && isMoneyOut) {
      const linkedVps = vendorPayments.filter(
        vp => !vp.isReversed && vp.cashFlowEntryId === entry.id
      );
      if (linkedVps.length > 0) {
        for (const vp of linkedVps) {
          vMap[vp.vendorBillId] = String(
            round2((parseFloat(vMap[vp.vendorBillId] || '0') || 0) + vp.amount)
          );
        }
      } else {
        vMap[entry.vendorBillId] = String(round2(entry.amount));
      }
    }
    setVendorBillDrafts(vMap);

    const cMap: Record<string, string> = {};
    if (existingCustomerAlloc && existingCustomerAlloc.allocations.length > 0) {
      for (const a of existingCustomerAlloc.allocations) {
        if (a.amount > 0) cMap[a.invoiceId] = String(round2(a.amount));
      }
    } else if (entry.invoiceId && isMoneyIn) {
      const linkedIps = invoicePayments.filter(
        ip => !ip.isReversed && ip.cashFlowEntryId === entry.id && ip.invoiceId
      );
      if (linkedIps.length > 0) {
        for (const ip of linkedIps) {
          const invKey = ip.invoiceId;
          if (!invKey) continue;
          cMap[invKey] = String(round2((parseFloat(cMap[invKey] || '0') || 0) + ip.amount));
        }
      } else {
        cMap[entry.invoiceId] = String(round2(entry.amount));
      }
    }
    setCustomerInvDrafts(cMap);
  }, [entry, existingVendorAlloc, existingCustomerAlloc, vendorPayments, invoicePayments, isMoneyOut, isMoneyIn]);

  // Flat 3-level MoneyFlowCategory hierarchy (level 1 -> level 2 -> level 3)
  const level1Categories = useMemo(() => {
    const dir = isMoneyIn ? 'income' : 'expense';
    return moneyFlowCategories.filter(
      c => c.isActive !== false && c.level === 1 && (c.type === dir || c.type === 'both')
    );
  }, [moneyFlowCategories, isMoneyIn]);

  const selectedLevel1 = useMemo(
    () =>
      level1Categories.find(c => c.id === categoryId) ||
      level1Categories.find(c => c.name === categoryName),
    [level1Categories, categoryId, categoryName]
  );

  const level2Categories = useMemo(() => {
    if (!selectedLevel1) return [];
    return moneyFlowCategories.filter(
      c => c.isActive !== false && c.level === 2 && c.parentId === selectedLevel1.id
    );
  }, [moneyFlowCategories, selectedLevel1]);

  const selectedLevel2 = useMemo(
    () =>
      level2Categories.find(s => s.id === subcategoryId) ||
      level2Categories.find(s => s.name === subcategory),
    [level2Categories, subcategoryId, subcategory]
  );

  const level3Categories = useMemo(() => {
    if (!selectedLevel2) return [];
    return moneyFlowCategories.filter(
      c => c.isActive !== false && c.level === 3 && c.parentId === selectedLevel2.id
    );
  }, [moneyFlowCategories, selectedLevel2]);

  const isVendorPaymentTx = Boolean(
    isMoneyOut &&
      (vendorId ||
        entry.vendorId ||
        entry.moneyOutTxType === 'vendor_payment' ||
        entry.category === 'Vendor Payment')
  );

  const isCustomerPaymentTx = Boolean(
    isMoneyIn && (customerId || entry.customerId || entry.invoiceId || existingCustomerAlloc)
  );

  // Eligible Vendor Bills (open room excluding THIS transaction's current allocation)
  const eligibleVendorBills = useMemo(() => {
    if (!isVendorPaymentTx || !vendorId) return [];
    const currentByBill = new Map<string, number>();
    vendorPayments
      .filter(
        vp =>
          !vp.isReversed &&
          (vp.cashFlowEntryId === entry.id ||
            (existingVendorAlloc && vp.allocationId === existingVendorAlloc.id))
      )
      .forEach(vp => {
        currentByBill.set(
          vp.vendorBillId,
          round2((currentByBill.get(vp.vendorBillId) || 0) + vp.amount)
        );
      });
    if (currentByBill.size === 0 && entry.vendorBillId) {
      currentByBill.set(entry.vendorBillId, round2(entry.amount));
    }

    return vendorBills
      .filter(b => b.vendorId === vendorId)
      .map(b => {
        const total = round2(Number(b.totalAmount) || 0);
        const currentFromThisTx = currentByBill.get(b.id) || 0;
        const paidByOthers = round2(Math.max(0, (Number(b.paidAmount) || 0) - currentFromThisTx));
        const maxAllocatable = round2(Math.max(0, total - paidByOthers));
        return {
          bill: b,
          total,
          paidByOthers,
          currentFromThisTx,
          maxAllocatable,
        };
      })
      .filter(x => x.maxAllocatable > 0.01 || x.currentFromThisTx > 0.01)
      .sort((a, b) => (a.bill.invoiceDate || '').localeCompare(b.bill.invoiceDate || ''));
  }, [isVendorPaymentTx, vendorId, vendorBills, vendorPayments, entry, existingVendorAlloc]);

  // Eligible Customer Invoices
  const eligibleCustomerInvoices = useMemo(() => {
    if (!isCustomerPaymentTx || !customerId) return [];
    const currentByInv = new Map<string, number>();
    invoicePayments
      .filter(
        ip =>
          !ip.isReversed &&
          ip.invoiceId &&
          (ip.cashFlowEntryId === entry.id ||
            (existingCustomerAlloc && ip.allocationId === existingCustomerAlloc.id))
      )
      .forEach(ip => {
        if (!ip.invoiceId) return;
        currentByInv.set(
          ip.invoiceId,
          round2((currentByInv.get(ip.invoiceId) || 0) + ip.amount)
        );
      });
    if (currentByInv.size === 0 && entry.invoiceId) {
      currentByInv.set(entry.invoiceId, round2(entry.amount));
    }

    return invoices
      .filter(inv => inv.customerId === customerId && inv.status !== 'cancelled')
      .map(inv => {
        const total = round2(Number(inv.grandTotal) || 0);
        const currentFromThisTx = currentByInv.get(inv.id) || 0;
        const paidByOthers = round2(Math.max(0, (Number(inv.paidAmount) || 0) - currentFromThisTx));
        const maxAllocatable = round2(Math.max(0, total - paidByOthers));
        return {
          invoice: inv,
          total,
          paidByOthers,
          currentFromThisTx,
          maxAllocatable,
        };
      })
      .filter(x => x.maxAllocatable > 0.01 || x.currentFromThisTx > 0.01)
      .sort((a, b) => (a.invoice.date || '').localeCompare(b.invoice.date || ''));
  }, [isCustomerPaymentTx, customerId, invoices, invoicePayments, entry, existingCustomerAlloc]);

  const parsedAmount = round2(parseFloat(amountStr) || 0);

  const totalVendorDraftAllocated = useMemo(
    () =>
      round2(
        Object.values(vendorBillDrafts).reduce((s, raw) => {
          const n = parseFloat(raw);
          return s + (Number.isFinite(n) && n > 0 ? n : 0);
        }, 0)
      ),
    [vendorBillDrafts]
  );

  const totalCustomerDraftAllocated = useMemo(
    () =>
      round2(
        Object.values(customerInvDrafts).reduce((s, raw) => {
          const n = parseFloat(raw);
          return s + (Number.isFinite(n) && n > 0 ? n : 0);
        }, 0)
      ),
    [customerInvDrafts]
  );

  const handlePaymentModeChange = (nextMode: PaymentMode) => {
    setPaymentMode(nextMode);
    if (nextMode === 'cash') {
      setAccountType('cash');
      setPaymentModeChoice('cash');
      setBankAccountId('');
    } else {
      setAccountType('bank');
      setPaymentModeChoice(paymentModeToChoiceSafe(nextMode, 'bank'));
      if (!bankAccountId && bankAccounts.length > 0) {
        const def = bankAccounts.find(b => b.isActive) || bankAccounts[0];
        if (def) setBankAccountId(def.id);
      }
    }
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!date) {
      setErrorMsg('Please select a valid transaction date.');
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setErrorMsg('Transaction amount must be greater than ₹0.');
      return;
    }
    if (accountType === 'bank' && bankAccounts.length > 0 && !bankAccountId) {
      setErrorMsg('Please select a Bank Account for this non-cash transaction.');
      return;
    }
    if (isTransfer) {
      if (toAccountType === 'bank' && bankAccounts.length > 0 && !toBankAccountId) {
        setErrorMsg('Please select a destination Bank Account.');
        return;
      }
      if (
        accountType === toAccountType &&
        (accountType === 'cash' || bankAccountId === toBankAccountId)
      ) {
        setErrorMsg('Source and destination accounts cannot be the same.');
        return;
      }
    }

    let vendorBillAllocationsPayload: { vendorBillId: string; amount: number }[] | undefined;
    if (isVendorPaymentTx && (modifyBillAllocations || vendorId !== (entry.vendorId || ''))) {
      if (totalVendorDraftAllocated > round2(parsedAmount + 0.01)) {
        setErrorMsg(
          `Allocated bill total (₹${fmtInr(totalVendorDraftAllocated)}) exceeds payment amount (₹${fmtInr(parsedAmount)}).`
        );
        return;
      }
      vendorBillAllocationsPayload = [];
      for (const row of eligibleVendorBills) {
        const v = round2(parseFloat(vendorBillDrafts[row.bill.id] || '0') || 0);
        if (v <= 0) continue;
        if (v > round2(row.maxAllocatable + 0.01)) {
          setErrorMsg(
            `Allocation for ${row.bill.invoiceNumber} (₹${fmtInr(v)}) exceeds its open balance (₹${fmtInr(row.maxAllocatable)}).`
          );
          return;
        }
        vendorBillAllocationsPayload.push({ vendorBillId: row.bill.id, amount: v });
      }
    }

    let customerInvoiceAllocationsPayload: { invoiceId: string; amount: number }[] | undefined;
    if (isCustomerPaymentTx && (modifyBillAllocations || customerId !== (entry.customerId || ''))) {
      if (totalCustomerDraftAllocated > round2(parsedAmount + 0.01)) {
        setErrorMsg(
          `Allocated invoice total (₹${fmtInr(totalCustomerDraftAllocated)}) exceeds received amount (₹${fmtInr(parsedAmount)}).`
        );
        return;
      }
      customerInvoiceAllocationsPayload = [];
      for (const row of eligibleCustomerInvoices) {
        const v = round2(parseFloat(customerInvDrafts[row.invoice.id] || '0') || 0);
        if (v <= 0) continue;
        if (v > round2(row.maxAllocatable + 0.01)) {
          setErrorMsg(
            `Allocation for ${row.invoice.invoiceNumber} (₹${fmtInr(v)}) exceeds its open balance (₹${fmtInr(row.maxAllocatable)}).`
          );
          return;
        }
        customerInvoiceAllocationsPayload.push({ invoiceId: row.invoice.id, amount: v });
      }
    }

    const selectedBank = bankAccounts.find(b => b.id === bankAccountId);
    const res = editCashFlowTransaction(entry.id, {
      date,
      amount: parsedAmount,
      description: description.trim() || entry.description,
      category: categoryName || entry.category,
      categoryId: categoryId || undefined,
      categoryName: categoryName || undefined,
      subcategory: subcategory || undefined,
      subcategoryId: subcategoryId || undefined,
      secondSubcategory: secondSubcategory || undefined,
      secondSubcategoryId: secondSubcategoryId || undefined,
      paymentReason: paymentReason || undefined,
      paymentMode,
      paymentModeChoice,
      accountType,
      bankAccountId: accountType === 'bank' ? bankAccountId || undefined : undefined,
      bankAccountName: accountType === 'bank' ? selectedBank?.bankName : undefined,
      toAccountType: isTransfer ? toAccountType : undefined,
      toBankAccountId:
        isTransfer && toAccountType === 'bank' ? toBankAccountId || undefined : undefined,
      referenceNumber: referenceNumber.trim(),
      notes: notes.trim(),
      payeeOrCustomer: payeeOrCustomer.trim() || entry.payeeOrCustomer,
      vendorId: vendorId || undefined,
      customerId: customerId || undefined,
      employeeId: employeeId || undefined,
      vendorBillAllocations: vendorBillAllocationsPayload,
      customerInvoiceAllocations: customerInvoiceAllocationsPayload,
      editReason: editReason.trim() || 'Transaction edited by user',
    });

    if (!res.success) {
      setErrorMsg(res.error || 'Could not save transaction changes.');
      return;
    }

    onSuccess?.(res.message || 'Transaction updated and all linked balances recalculated.');
    onClose();
  };

  const handleConfirmVoid = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!voidReason.trim()) {
      setErrorMsg('Please enter a brief reason for voiding/reversing this transaction.');
      return;
    }
    const res = voidCashFlowTransaction(entry.id, voidReason.trim());
    if (!res.success) {
      setErrorMsg(res.error || 'Could not void this transaction.');
      return;
    }
    onSuccess?.(res.message || 'Transaction voided and all linked balances reversed.');
    onClose();
  };

  const accountLabel = formatAccountLabel(
    entry.accountType,
    entry.bankAccountId,
    bankAccounts,
    entry.paymentMode
  );
  const toAccountLabel = isTransfer
    ? formatAccountLabel(entry.toAccountType, entry.toBankAccountId, bankAccounts)
    : '';

  const linkedSummaryBadges: string[] = [];
  if (entry.vendorId || existingVendorAlloc) linkedSummaryBadges.push('Vendor Ledger & Purchase Bills');
  if (entry.customerId || entry.invoiceId || existingCustomerAlloc) linkedSummaryBadges.push('Customer Ledger & Invoices');
  if (entry.moneyLentId || entry.moneyLentRepaymentId) linkedSummaryBadges.push('Money Lending Receivable');
  if (entry.sourceModule === 'salary' || entry.employeeId) linkedSummaryBadges.push('Employee Salary Ledger');
  if (entry.sourceModule === 'loan' || entry.loanId) linkedSummaryBadges.push('Loan / EMI Schedule');
  if (entry.sourceModule === 'savings' || entry.savingsAccountId) linkedSummaryBadges.push('Savings Account');
  if (entry.sourceModule === 'investment' || entry.investmentId) linkedSummaryBadges.push('Investment Portfolio');
  if (isTransfer) linkedSummaryBadges.push('Source & Destination Accounts');

  return (
    <div
      className="fixed inset-0 z-70 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        onClick={e => e.stopPropagation()}
        className={`w-full max-w-2xl max-h-[92vh] flex flex-col rounded-2xl border shadow-2xl overflow-hidden ${
          isDark
            ? 'bg-slate-900 border-slate-700 text-slate-100'
            : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        {/* Header */}
        <div
          className={`px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0 ${
            mode === 'void'
              ? isDark
                ? 'bg-rose-950/50 border-rose-900'
                : 'bg-rose-50 border-rose-200'
              : isDark
                ? 'bg-slate-950 border-slate-800'
                : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {mode === 'view' && <Eye className="w-4 h-4 text-blue-500 shrink-0" />}
              {mode === 'edit' && <Edit2 className="w-4 h-4 text-indigo-500 shrink-0" />}
              {mode === 'void' && <Ban className="w-4 h-4 text-rose-500 shrink-0" />}
              <h3 className="text-sm sm:text-base font-bold truncate">
                {mode === 'view'
                  ? 'Transaction Details & Audit Trail'
                  : mode === 'edit'
                    ? `Edit ${isTransfer ? 'Transfer' : isMoneyIn ? 'Money In' : 'Money Out / Expense'}`
                    : 'Void / Reverse Financial Transaction'}
              </h3>
              {isVoided && (
                <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-rose-600 text-white">
                  VOIDED
                </span>
              )}
            </div>
            <p className="text-[11px] font-mono text-slate-500 mt-0.5 truncate">
              Tx ID: {entry.id} · {entry.date} · ₹{fmtInr(entry.amount)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher Bar */}
        {!isVoided && (
          <div
            className={`px-5 py-2 border-b flex items-center gap-1.5 shrink-0 ${
              isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50/70 border-slate-200'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                setMode('view');
                setErrorMsg(null);
              }}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
                mode === 'view'
                  ? 'bg-slate-900 text-white dark:bg-blue-600'
                  : 'text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Details &amp; History</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('edit');
                setErrorMsg(null);
              }}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
                mode === 'edit'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              <Edit2 className="w-3.5 h-3.5" />
              <span>Edit Transaction</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('void');
                setErrorMsg(null);
              }}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
                mode === 'void'
                  ? 'bg-rose-600 text-white'
                  : 'text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50'
              }`}
            >
              <Ban className="w-3.5 h-3.5" />
              <span>Void / Reverse</span>
            </button>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {errorMsg && (
            <div
              className={`p-3 rounded-xl border flex items-start gap-2 text-xs font-medium ${
                isDark
                  ? 'bg-rose-950/40 border-rose-800 text-rose-300'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* MODE 1: VIEW DETAILS & AUDIT TRAIL */}
          {mode === 'view' && (
            <div className="space-y-4">
              {isVoided && (
                <div
                  className={`p-3 rounded-xl border space-y-1 ${
                    isDark
                      ? 'bg-rose-950/30 border-rose-900 text-rose-300'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  <div className="font-bold flex items-center gap-1.5">
                    <Ban className="w-4 h-4" />
                    <span>This transaction has been VOIDED &amp; REVERSED</span>
                  </div>
                  <div className="text-[11px] space-y-0.5 opacity-90">
                    <div>
                      <strong>Reason:</strong> {entry.reversalReason || 'Voided by user'}
                    </div>
                    {entry.reversedTransactionId && (
                      <div className="font-mono">
                        <strong>Reversal Ref ID:</strong> {entry.reversedTransactionId}
                      </div>
                    )}
                    <div>
                      <strong>Reversed By:</strong> {entry.reversedBy || 'Admin'} ·{' '}
                      {entry.reversedAt ? new Date(entry.reversedAt).toLocaleString('en-IN') : ''}
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div
                  className={`p-3 rounded-xl border ${
                    isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="text-[10px] uppercase font-bold text-slate-500">Amount</div>
                  <div
                    className={`mt-1 text-lg font-extrabold font-mono ${
                      isVoided
                        ? 'line-through text-slate-400'
                        : isMoneyIn
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : isTransfer
                            ? 'text-blue-600 dark:text-blue-400'
                            : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {isMoneyIn ? '+' : isMoneyOut ? '-' : ''}₹{fmtInr(entry.amount)}
                  </div>
                  {entry.previousAmount !== undefined &&
                    Math.abs(entry.previousAmount - entry.amount) > 0.01 && (
                      <div className="text-[10px] text-amber-600 dark:text-amber-400 font-mono">
                        Prev: ₹{fmtInr(entry.previousAmount)}
                      </div>
                    )}
                </div>

                <div
                  className={`p-3 rounded-xl border ${
                    isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="text-[10px] uppercase font-bold text-slate-500">Account</div>
                  <div className="mt-1 font-bold flex items-center gap-1">
                    <Wallet className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                    <span className="truncate">{accountLabel}</span>
                  </div>
                  {isTransfer && (
                    <div className="text-[10px] text-slate-500 flex items-center gap-1 mt-0.5">
                      <ArrowLeftRight className="w-3 h-3" />
                      <span>To: {toAccountLabel}</span>
                    </div>
                  )}
                </div>

                <div
                  className={`p-3 rounded-xl border ${
                    isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="text-[10px] uppercase font-bold text-slate-500">Mode &amp; Date</div>
                  <div className="mt-1 font-bold uppercase">{entry.paymentMode || 'cash'}</div>
                  <div className="text-[10px] font-mono text-slate-500 mt-0.5">{entry.date}</div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
                <div>
                  <span className="block text-[10px] uppercase font-bold text-slate-500">
                    Payee / Party
                  </span>
                  <span className="font-semibold">{entry.payeeOrCustomer || '—'}</span>
                </div>
                <div>
                  <span className="block text-[10px] uppercase font-bold text-slate-500">
                    Category Path
                  </span>
                  <span className="font-semibold">
                    {[entry.categoryName || entry.category, entry.subcategory, entry.secondSubcategory]
                      .filter(Boolean)
                      .join(' › ') || '—'}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] uppercase font-bold text-slate-500">
                    Payment Reason
                  </span>
                  <span className="font-semibold">{entry.paymentReason || '—'}</span>
                </div>
                <div>
                  <span className="block text-[10px] uppercase font-bold text-slate-500">
                    Reference / UTR
                  </span>
                  <span className="font-mono">{entry.referenceNumber || '—'}</span>
                </div>
                <div className="sm:col-span-2">
                  <span className="block text-[10px] uppercase font-bold text-slate-500">
                    Description
                  </span>
                  <span>{entry.description || '—'}</span>
                </div>
                {entry.notes && (
                  <div className="sm:col-span-2">
                    <span className="block text-[10px] uppercase font-bold text-slate-500">
                      Remarks
                    </span>
                    <span className="text-slate-600 dark:text-slate-300">{entry.notes}</span>
                  </div>
                )}
              </div>

              {linkedSummaryBadges.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[10px] uppercase font-bold text-slate-500">
                    Synchronized CRM Modules
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {linkedSummaryBadges.map(lbl => (
                      <span
                        key={lbl}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                          isDark
                            ? 'bg-blue-950/40 border-blue-800/70 text-blue-300'
                            : 'bg-blue-50 border-blue-200 text-blue-700'
                        }`}
                      >
                        {lbl}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Audit Trail History */}
              <div className="space-y-2">
                <div className="text-[10px] uppercase font-bold text-slate-500 flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5" />
                  <span>Audit Trail ({entry.auditHistory?.length || 0})</span>
                </div>
                {!entry.auditHistory || entry.auditHistory.length === 0 ? (
                  <div
                    className={`p-3 rounded-xl border text-[11px] text-slate-500 ${
                      isDark ? 'bg-slate-950/40 border-slate-800' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    Original entry — no edits or reversals recorded yet.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {entry.auditHistory.map(aud => (
                      <div
                        key={aud.id}
                        className={`p-3 rounded-xl border space-y-1.5 ${
                          isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                              aud.action === 'void'
                                ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                                : 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300'
                            }`}
                          >
                            {aud.action}
                          </span>
                          <span className="text-[10px] font-mono text-slate-500 flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {new Date(aud.timestamp).toLocaleString('en-IN')} · {aud.performedBy}
                          </span>
                        </div>
                        <div className="font-semibold">{aud.reason}</div>
                        {(aud.previousAmount !== undefined || aud.correctedAmount !== undefined) && (
                          <div className="text-[11px] font-mono text-slate-500">
                            Amount: ₹{fmtInr(aud.previousAmount || 0)} → ₹
                            {fmtInr(aud.correctedAmount || 0)}
                          </div>
                        )}
                        {aud.changes && aud.changes.length > 0 && (
                          <div className="pt-1 border-t border-slate-200/70 dark:border-slate-800 space-y-0.5 text-[11px]">
                            {aud.changes.map((c, idx) => (
                              <div key={idx} className="font-mono text-slate-600 dark:text-slate-400">
                                <strong>{c.field}:</strong> {c.before || '—'} → {c.after || '—'}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* MODE 2: EDIT TRANSACTION */}
          {mode === 'edit' && !isVoided && (
            <form id="tx-edit-form" onSubmit={handleSaveEdit} className="space-y-4">
              <div
                className={`p-3 rounded-xl border flex items-start gap-2 text-[11px] ${
                  isDark
                    ? 'bg-indigo-950/30 border-indigo-900 text-indigo-300'
                    : 'bg-indigo-50 border-indigo-200 text-indigo-800'
                }`}
              >
                <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Editing updates this transaction in-place with zero duplicates, reverses the old
                  account/vendor/customer/bill effects, and recalculates all linked balances
                  automatically.
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Transaction Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={e => setDate(e.target.value)}
                    className={`w-full rounded-lg px-3 py-2 text-xs border ${
                      isDark
                        ? 'bg-slate-950 border-slate-700 text-white'
                        : 'bg-white border-slate-300 text-slate-900'
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Amount (₹) *
                  </label>
                  <div className="relative">
                    <IndianRupee className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      value={amountStr}
                      onChange={e => setAmountStr(e.target.value)}
                      className={`w-full rounded-lg pl-8 pr-3 py-2 text-xs font-mono font-bold border ${
                        isDark
                          ? 'bg-slate-950 border-slate-700 text-white'
                          : 'bg-white border-slate-300 text-slate-900'
                      }`}
                    />
                  </div>
                </div>
              </div>

              {!isTransfer && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {isMoneyOut && (
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1 flex items-center gap-1">
                        <Building2 className="w-3 h-3" />
                        <span>Linked Vendor (Optional)</span>
                      </label>
                      <select
                        value={vendorId}
                        onChange={e => {
                          const vId = e.target.value;
                          setVendorId(vId);
                          const found = vendors.find(v => v.id === vId);
                          if (found) setPayeeOrCustomer(found.name);
                          setVendorBillDrafts({});
                          setModifyBillAllocations(true);
                        }}
                        className={`w-full rounded-lg px-3 py-2 text-xs border ${
                          isDark
                            ? 'bg-slate-950 border-slate-700 text-white'
                            : 'bg-white border-slate-300 text-slate-900'
                        }`}
                      >
                        <option value="">— Not a Vendor / Other Payee —</option>
                        {vendors.map(v => (
                          <option key={v.id} value={v.id}>
                            {v.name} {v.phone ? `(${v.phone})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {isMoneyIn && (
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1 flex items-center gap-1">
                        <User className="w-3 h-3" />
                        <span>Linked Customer (Optional)</span>
                      </label>
                      <select
                        value={customerId}
                        onChange={e => {
                          const cId = e.target.value;
                          setCustomerId(cId);
                          const found = customers.find(c => c.id === cId);
                          if (found) setPayeeOrCustomer(found.name);
                          setCustomerInvDrafts({});
                          setModifyBillAllocations(true);
                        }}
                        className={`w-full rounded-lg px-3 py-2 text-xs border ${
                          isDark
                            ? 'bg-slate-950 border-slate-700 text-white'
                            : 'bg-white border-slate-300 text-slate-900'
                        }`}
                      >
                        <option value="">— Walk-in / Other Payer —</option>
                        {customers.map(c => (
                          <option key={c.id} value={c.id}>
                            {c.name} {c.phone ? `(${c.phone})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      {isMoneyIn ? 'Money Received From' : 'Money Paid To'}
                    </label>
                    <input
                      type="text"
                      value={payeeOrCustomer}
                      onChange={e => setPayeeOrCustomer(e.target.value)}
                      placeholder="Vendor / Customer / Contact Name"
                      className={`w-full rounded-lg px-3 py-2 text-xs border ${
                        isDark
                          ? 'bg-slate-950 border-slate-700 text-white'
                          : 'bg-white border-slate-300 text-slate-900'
                      }`}
                    />
                  </div>
                </div>
              )}

              {/* Payment Mode & Cash / Bank Account */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {!isTransfer && (
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Payment Mode
                    </label>
                    <select
                      value={paymentMode}
                      onChange={e => handlePaymentModeChange(e.target.value as PaymentMode)}
                      className={`w-full rounded-lg px-3 py-2 text-xs border ${
                        isDark
                          ? 'bg-slate-950 border-slate-700 text-white'
                          : 'bg-white border-slate-300 text-slate-900'
                      }`}
                    >
                      <option value="cash">Cash</option>
                      <option value="upi">UPI</option>
                      <option value="bank_transfer">Bank Transfer (IMPS/NEFT)</option>
                      <option value="card">Card</option>
                      <option value="cheque">Cheque</option>
                      <option value="other">Other (Bank)</option>
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    {isTransfer ? 'From Account (Source)' : 'Cash / Bank Account'}
                  </label>
                  <select
                    value={accountType === 'cash' ? 'CASH' : bankAccountId}
                    onChange={e => {
                      const val = e.target.value;
                      if (val === 'CASH') {
                        setAccountType('cash');
                        setBankAccountId('');
                        if (!isTransfer) {
                          setPaymentMode('cash');
                          setPaymentModeChoice('cash');
                        }
                      } else {
                        setAccountType('bank');
                        setBankAccountId(val);
                        if (!isTransfer && paymentMode === 'cash') {
                          setPaymentMode('upi');
                          setPaymentModeChoice('upi');
                        }
                      }
                    }}
                    className={`w-full rounded-lg px-3 py-2 text-xs border ${
                      isDark
                        ? 'bg-slate-950 border-slate-700 text-white'
                        : 'bg-white border-slate-300 text-slate-900'
                    }`}
                  >
                    <option value="CASH">Cash in Hand (Cash Account)</option>
                    {bankAccounts.map(b => (
                      <option key={b.id} value={b.id}>
                        {b.bankName} {b.accountNumber ? `(••${b.accountNumber.slice(-4)})` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                {isTransfer && (
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      To Account (Destination)
                    </label>
                    <select
                      value={toAccountType === 'cash' ? 'CASH' : toBankAccountId}
                      onChange={e => {
                        const val = e.target.value;
                        if (val === 'CASH') {
                          setToAccountType('cash');
                          setToBankAccountId('');
                        } else {
                          setToAccountType('bank');
                          setToBankAccountId(val);
                        }
                      }}
                      className={`w-full rounded-lg px-3 py-2 text-xs border ${
                        isDark
                          ? 'bg-slate-950 border-slate-700 text-white'
                          : 'bg-white border-slate-300 text-slate-900'
                      }`}
                    >
                      <option value="CASH">Cash in Hand (Cash Account)</option>
                      {bankAccounts.map(b => (
                        <option key={b.id} value={b.id}>
                          {b.bankName} {b.accountNumber ? `(••${b.accountNumber.slice(-4)})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* 3-Level Category & Payment Reason */}
              {!isTransfer && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Category (Level 1)
                    </label>
                    <select
                      value={selectedLevel1?.id || ''}
                      onChange={e => {
                        const cat = level1Categories.find(c => c.id === e.target.value);
                        setCategoryId(cat?.id || '');
                        setCategoryName(cat?.name || '');
                        setSubcategoryId('');
                        setSubcategory('');
                        setSecondSubcategoryId('');
                        setSecondSubcategory('');
                      }}
                      className={`w-full rounded-lg px-2.5 py-2 text-xs border ${
                        isDark
                          ? 'bg-slate-950 border-slate-700 text-white'
                          : 'bg-white border-slate-300 text-slate-900'
                      }`}
                    >
                      <option value="">{categoryName || 'Select Category'}</option>
                      {level1Categories.map(c => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Subcategory (Level 2)
                    </label>
                    <select
                      value={selectedLevel2?.id || ''}
                      disabled={level2Categories.length === 0}
                      onChange={e => {
                        const sub = level2Categories.find(s => s.id === e.target.value);
                        setSubcategoryId(sub?.id || '');
                        setSubcategory(sub?.name || '');
                        setSecondSubcategoryId('');
                        setSecondSubcategory('');
                      }}
                      className={`w-full rounded-lg px-2.5 py-2 text-xs border disabled:opacity-50 ${
                        isDark
                          ? 'bg-slate-950 border-slate-700 text-white'
                          : 'bg-white border-slate-300 text-slate-900'
                      }`}
                    >
                      <option value="">{subcategory || 'Optional Subcategory'}</option>
                      {level2Categories.map(s => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Sub-Subcategory (Level 3)
                    </label>
                    <select
                      value={secondSubcategoryId}
                      disabled={level3Categories.length === 0}
                      onChange={e => {
                        const leaf = level3Categories.find(l => l.id === e.target.value);
                        setSecondSubcategoryId(leaf?.id || '');
                        setSecondSubcategory(leaf?.name || '');
                      }}
                      className={`w-full rounded-lg px-2.5 py-2 text-xs border disabled:opacity-50 ${
                        isDark
                          ? 'bg-slate-950 border-slate-700 text-white'
                          : 'bg-white border-slate-300 text-slate-900'
                      }`}
                    >
                      <option value="">{secondSubcategory || 'Optional Level 3'}</option>
                      {level3Categories.map(l => (
                        <option key={l.id} value={l.id}>
                          {l.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Payment Reason
                  </label>
                  <select
                    value={PAYMENT_REASONS.includes(paymentReason) ? paymentReason : ''}
                    onChange={e => setPaymentReason(e.target.value)}
                    className={`w-full rounded-lg px-3 py-2 text-xs border ${
                      isDark
                        ? 'bg-slate-950 border-slate-700 text-white'
                        : 'bg-white border-slate-300 text-slate-900'
                    }`}
                  >
                    <option value="">{paymentReason || 'Select Reason'}</option>
                    {PAYMENT_REASONS.map(r => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Reference / UTR / Cheque No
                  </label>
                  <input
                    type="text"
                    value={referenceNumber}
                    onChange={e => setReferenceNumber(e.target.value)}
                    placeholder="Optional UTR / Ref #"
                    className={`w-full rounded-lg px-3 py-2 text-xs font-mono border ${
                      isDark
                        ? 'bg-slate-950 border-slate-700 text-white'
                        : 'bg-white border-slate-300 text-slate-900'
                    }`}
                  />
                </div>
              </div>

              {/* Linked Purchase Bills Allocation Editor */}
              {isVendorPaymentTx && vendorId && (
                <div
                  className={`p-3.5 rounded-xl border space-y-2.5 ${
                    isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-bold text-xs">
                      <Layers className="w-3.5 h-3.5 text-indigo-500" />
                      <span>Linked Purchase Bill Allocation (Optional)</span>
                    </div>
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={modifyBillAllocations}
                        onChange={e => setModifyBillAllocations(e.target.checked)}
                        className="rounded border-slate-400 text-indigo-600"
                      />
                      <span>Update Bill Allocations</span>
                    </label>
                  </div>

                  {modifyBillAllocations ? (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span>
                          Allocated:{' '}
                          <strong className="font-mono text-emerald-600 dark:text-emerald-400">
                            ₹{fmtInr(totalVendorDraftAllocated)}
                          </strong>{' '}
                          · Unallocated Vendor Advance:{' '}
                          <strong className="font-mono text-indigo-600 dark:text-indigo-400">
                            ₹{fmtInr(Math.max(0, parsedAmount - totalVendorDraftAllocated))}
                          </strong>
                        </span>
                        <button
                          type="button"
                          onClick={() => setVendorBillDrafts({})}
                          className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                        >
                          Clear All (Vendor-Level Advance)
                        </button>
                      </div>
                      {eligibleVendorBills.length === 0 ? (
                        <p className="text-[11px] text-slate-500">
                          No open purchase bills for this vendor. Full ₹{fmtInr(parsedAmount)} will
                          be stored as Unallocated Vendor Advance and reduce overall Vendor Net
                          Outstanding.
                        </p>
                      ) : (
                        <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                          {eligibleVendorBills.map(row => (
                            <div
                              key={row.bill.id}
                              className={`p-2 rounded-lg border flex items-center justify-between gap-2 ${
                                isDark
                                  ? 'bg-slate-900 border-slate-800'
                                  : 'bg-white border-slate-200'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="font-mono font-bold flex items-center gap-1.5">
                                  <Receipt className="w-3 h-3 text-blue-500 shrink-0" />
                                  <span>{row.bill.invoiceNumber}</span>
                                </div>
                                <div className="text-[10px] text-slate-500">
                                  {row.bill.invoiceDate} · Bill ₹{fmtInr(row.total)} · Open Room ₹
                                  {fmtInr(row.maxAllocatable)}
                                </div>
                              </div>
                              <input
                                type="number"
                                min="0"
                                max={row.maxAllocatable}
                                step="0.01"
                                placeholder="0"
                                value={vendorBillDrafts[row.bill.id] || ''}
                                onChange={e =>
                                  setVendorBillDrafts(prev => ({
                                    ...prev,
                                    [row.bill.id]: e.target.value,
                                  }))
                                }
                                className={`w-28 rounded-lg px-2 py-1 text-xs font-mono font-bold text-right border ${
                                  isDark
                                    ? 'bg-slate-950 border-slate-700 text-white'
                                    : 'bg-slate-50 border-slate-300 text-slate-900'
                                }`}
                              />
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="text-[11px] text-slate-500">
                      Existing bill linkage will auto-adjust cleanly if the amount changes. Check{' '}
                      <strong>Update Bill Allocations</strong> to manually re-assign or clear bills.
                    </p>
                  )}
                </div>
              )}

              {/* Linked Customer Invoices Allocation Editor */}
              {isCustomerPaymentTx && customerId && (
                <div
                  className={`p-3.5 rounded-xl border space-y-2.5 ${
                    isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-bold text-xs">
                      <Layers className="w-3.5 h-3.5 text-emerald-500" />
                      <span>Linked Customer Invoice Allocation (Optional)</span>
                    </div>
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={modifyBillAllocations}
                        onChange={e => setModifyBillAllocations(e.target.checked)}
                        className="rounded border-slate-400 text-emerald-600"
                      />
                      <span>Update Invoice Allocations</span>
                    </label>
                  </div>

                  {modifyBillAllocations ? (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span>
                          Allocated:{' '}
                          <strong className="font-mono text-emerald-600 dark:text-emerald-400">
                            ₹{fmtInr(totalCustomerDraftAllocated)}
                          </strong>{' '}
                          · Unallocated Customer Advance:{' '}
                          <strong className="font-mono text-indigo-600 dark:text-indigo-400">
                            ₹{fmtInr(Math.max(0, parsedAmount - totalCustomerDraftAllocated))}
                          </strong>
                        </span>
                        <button
                          type="button"
                          onClick={() => setCustomerInvDrafts({})}
                          className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                        >
                          Clear All (Customer Advance)
                        </button>
                      </div>
                      {eligibleCustomerInvoices.length === 0 ? (
                        <p className="text-[11px] text-slate-500">
                          No open invoices for this customer. Full ₹{fmtInr(parsedAmount)} will be
                          stored as Customer Advance Credit.
                        </p>
                      ) : (
                        <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                          {eligibleCustomerInvoices.map(row => (
                            <div
                              key={row.invoice.id}
                              className={`p-2 rounded-lg border flex items-center justify-between gap-2 ${
                                isDark
                                  ? 'bg-slate-900 border-slate-800'
                                  : 'bg-white border-slate-200'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="font-mono font-bold">
                                  {row.invoice.invoiceNumber}
                                </div>
                                <div className="text-[10px] text-slate-500">
                                  {row.invoice.date} · Total ₹{fmtInr(row.total)} · Open Room ₹
                                  {fmtInr(row.maxAllocatable)}
                                </div>
                              </div>
                              <input
                                type="number"
                                min="0"
                                max={row.maxAllocatable}
                                step="0.01"
                                placeholder="0"
                                value={customerInvDrafts[row.invoice.id] || ''}
                                onChange={e =>
                                  setCustomerInvDrafts(prev => ({
                                    ...prev,
                                    [row.invoice.id]: e.target.value,
                                  }))
                                }
                                className={`w-28 rounded-lg px-2 py-1 text-xs font-mono font-bold text-right border ${
                                  isDark
                                    ? 'bg-slate-950 border-slate-700 text-white'
                                    : 'bg-slate-50 border-slate-300 text-slate-900'
                                }`}
                              />
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="text-[11px] text-slate-500">
                      Existing invoice linkage will auto-adjust cleanly if the amount changes. Check{' '}
                      <strong>Update Invoice Allocations</strong> to manually re-assign or clear
                      invoices.
                    </p>
                  )}
                </div>
              )}

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Description
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  className={`w-full rounded-lg px-3 py-2 text-xs border ${
                    isDark
                      ? 'bg-slate-950 border-slate-700 text-white'
                      : 'bg-white border-slate-300 text-slate-900'
                  }`}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Remarks / Notes
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={e => setNotes(e.target.value)}
                    placeholder="Optional notes"
                    className={`w-full rounded-lg px-3 py-2 text-xs border ${
                      isDark
                        ? 'bg-slate-950 border-slate-700 text-white'
                        : 'bg-white border-slate-300 text-slate-900'
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Reason for Edit (Audit Trail)
                  </label>
                  <input
                    type="text"
                    value={editReason}
                    onChange={e => setEditReason(e.target.value)}
                    placeholder="e.g. Corrected bank account / wrong amount"
                    className={`w-full rounded-lg px-3 py-2 text-xs border ${
                      isDark
                        ? 'bg-slate-950 border-slate-700 text-white'
                        : 'bg-white border-slate-300 text-slate-900'
                    }`}
                  />
                </div>
              </div>
            </form>
          )}

          {/* MODE 3: VOID / REVERSE TRANSACTION */}
          {mode === 'void' && !isVoided && (
            <form id="tx-void-form" onSubmit={handleConfirmVoid} className="space-y-4">
              <div
                className={`p-4 rounded-xl border space-y-2 ${
                  isDark
                    ? 'bg-rose-950/30 border-rose-800 text-rose-200'
                    : 'bg-rose-50 border-rose-200 text-rose-900'
                }`}
              >
                <div className="font-bold text-sm flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
                  <span>Confirm Transaction Reversal / Void</span>
                </div>
                <p className="text-xs leading-relaxed">
                  To protect your financial audit trail, this transaction will be marked as{' '}
                  <strong>VOIDED</strong> rather than permanently erased. All linked balances will
                  be reversed immediately:
                </p>
                <ul className="list-disc pl-5 text-xs space-y-1">
                  <li>
                    <strong>{accountLabel}</strong> balance will be restored by{' '}
                    <strong className="font-mono">₹{fmtInr(entry.amount)}</strong>
                  </li>
                  {isTransfer && (
                    <li>
                      Destination account <strong>{toAccountLabel}</strong> will be reversed by{' '}
                      <strong className="font-mono">₹{fmtInr(entry.amount)}</strong>
                    </li>
                  )}
                  {linkedSummaryBadges.map(b => (
                    <li key={b}>
                      <strong>{b}</strong> paid amounts, advances, and outstanding balances will be
                      recalculated automatically.
                    </li>
                  ))}
                  <li>Excluded from all active Cash Flow, P&amp;L, and Ledger totals.</li>
                </ul>
              </div>

              <div
                className={`p-3 rounded-xl border grid grid-cols-2 gap-2 ${
                  isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div>
                  <span className="block text-[10px] uppercase text-slate-500 font-bold">Date</span>
                  <span className="font-mono font-bold">{entry.date}</span>
                </div>
                <div>
                  <span className="block text-[10px] uppercase text-slate-500 font-bold">Amount</span>
                  <span className="font-mono font-bold text-rose-600 dark:text-rose-400">
                    ₹{fmtInr(entry.amount)}
                  </span>
                </div>
                <div className="col-span-2">
                  <span className="block text-[10px] uppercase text-slate-500 font-bold">
                    Description / Payee
                  </span>
                  <span className="font-semibold">
                    {entry.payeeOrCustomer ? `${entry.payeeOrCustomer} — ` : ''}
                    {entry.description}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Reason for Void / Reversal *
                </label>
                <input
                  type="text"
                  required
                  value={voidReason}
                  onChange={e => setVoidReason(e.target.value)}
                  placeholder="e.g. Duplicate entry / Wrong vendor / Payment bounced"
                  className={`w-full rounded-lg px-3 py-2 text-xs border ${
                    isDark
                      ? 'bg-slate-950 border-slate-700 text-white'
                      : 'bg-white border-slate-300 text-slate-900'
                  }`}
                />
              </div>
            </form>
          )}
        </div>

        {/* Footer Actions */}
        <div
          className={`px-5 py-3 border-t flex items-center justify-end gap-2 shrink-0 ${
            isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <button
            type="button"
            onClick={onClose}
            className={`px-4 py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
              isDark
                ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                : 'border-slate-300 text-slate-700 hover:bg-white'
            }`}
          >
            {mode === 'view' ? 'Close' : 'Cancel'}
          </button>

          {mode === 'edit' && !isVoided && (
            <button
              type="submit"
              form="tx-edit-form"
              className="px-4 py-2 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save &amp; Recalculate Balances</span>
            </button>
          )}

          {mode === 'void' && !isVoided && (
            <button
              type="submit"
              form="tx-void-form"
              className="px-4 py-2 rounded-lg text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Ban className="w-3.5 h-3.5" />
              <span>Confirm Void &amp; Reverse</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
