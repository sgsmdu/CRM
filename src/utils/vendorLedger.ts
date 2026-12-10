import type {
  BankAccount,
  CashFlowEntry,
  PaymentAccountType,
  PaymentMode,
  Vendor,
  VendorBill,
  VendorPaymentAllocation,
  VendorPaymentAllocationItem,
  VendorPaymentRecord,
} from '../types';
import {
  AvailableVendorAdvanceOption,
  getAvailableVendorAdvances,
  round2,
} from './accounting';
import { formatAccountLabel } from './moneyFlow';

const normName = (v?: string) => (v || '').trim().toLowerCase();

/**
 * Matches a record to a specific Vendor strictly by unique `vendorId` whenever both exist,
 * falling back to case-insensitive `vendorName` ONLY when the record does not carry a `vendorId`.
 */
export function matchesVendorRecord(
  vendor: Pick<Vendor, 'id' | 'name'>,
  record: { vendorId?: string; vendorName?: string; payeeOrCustomer?: string }
): boolean {
  if (vendor.id && record.vendorId) {
    return record.vendorId === vendor.id;
  }
  const targetName = normName(vendor.name);
  if (!targetName) return false;
  return normName(record.vendorName || record.payeeOrCustomer) === targetName;
}

export interface VendorPaymentLedgerRow {
  id: string;
  paymentId: string;
  date: string;
  amount: number;
  paymentMode: PaymentMode;
  accountType: PaymentAccountType;
  bankAccountId?: string;
  accountLabel: string;
  referenceNumber?: string;
  linkedBills: VendorPaymentAllocationItem[];
  allocatedAmount: number;
  unallocatedAmount: number;
  isAdvanceOnly: boolean;
  remarks?: string;
  status: 'Allocated' | 'Partial Advance' | 'Advance' | 'Paid';
  sourceType: 'allocation' | 'vendor_payment' | 'cash_flow';
  cashFlowEntryId?: string;
  allocationId?: string;
  createdBy?: string;
  createdAt?: string;
}

export interface VendorBillAllocationDetail {
  id: string;
  date: string;
  amount: number;
  paymentMode: PaymentMode;
  accountLabel: string;
  referenceNumber?: string;
  isAdvanceAdjustment: boolean;
  notes?: string;
  sourceAllocationId?: string;
  cashFlowEntryId?: string;
}

export interface VendorBillBreakdownRow {
  bill: VendorBill;
  billAmount: number;
  paidAmount: number;
  balance: number;
  allocations: VendorBillAllocationDetail[];
}

export interface VendorAccountSummaryMetrics {
  totalBillCount: number;
  pendingBillCount: number;
  totalPurchaseAmount: number;
  totalAllocatedPayments: number;
  totalPaidOnBills: number;
  totalPaidOut: number;
  billWiseOutstanding: number;
  totalOutstandingBalance: number;
  excessCreditBalance: number;
  totalAdvancePaid: number;
  unallocatedVendorAdvance: number;
}

export interface VendorCompleteLedger {
  vendor: Vendor;
  summary: VendorAccountSummaryMetrics;
  paymentHistory: VendorPaymentLedgerRow[];
  billBreakdown: VendorBillBreakdownRow[];
  advances: AvailableVendorAdvanceOption[];
  allAdvanceAllocations: VendorPaymentAllocation[];
}

export function buildVendorCompleteLedger(params: {
  vendor: Vendor;
  vendorBills: VendorBill[];
  vendorPayments: VendorPaymentRecord[];
  vendorPaymentAllocations: VendorPaymentAllocation[];
  cashFlow: CashFlowEntry[];
  bankAccounts: BankAccount[];
}): VendorCompleteLedger {
  const { vendor, vendorBills, vendorPayments, vendorPaymentAllocations, cashFlow, bankAccounts } = params;

  // 1. Filter bills for this vendor (strict vendorId match first)
  const matchingBills = vendorBills
    .filter(b => matchesVendorRecord(vendor, { vendorId: b.vendorId, vendorName: b.vendorName }))
    .sort((a, b) => (b.invoiceDate || '').localeCompare(a.invoiceDate || ''));

  const matchingBillIds = new Set(matchingBills.map(b => b.id));
  const billById = new Map(matchingBills.map(b => [b.id, b]));

  // 2. Deduplicated Money Out Payment History for this vendor
  const paymentRows: VendorPaymentLedgerRow[] = [];
  const coveredCashFlowIds = new Set<string>();
  const coveredAllocationIds = new Set<string>();

  // 2a. Multi-bill allocations & vendor advances (each represents ONE actual Money Out)
  const vendorAllocs = vendorPaymentAllocations.filter(
    a => !a.isReversed && matchesVendorRecord(vendor, { vendorId: a.vendorId, vendorName: a.vendorName })
  );

  for (const alloc of vendorAllocs) {
    coveredAllocationIds.add(alloc.id);
    if (alloc.cashFlowEntryId) coveredCashFlowIds.add(alloc.cashFlowEntryId);

    const linkedBills = (alloc.allocations || []).map(item => ({
      vendorBillId: item.vendorBillId,
      vendorBillNumber: item.vendorBillNumber || billById.get(item.vendorBillId)?.invoiceNumber || item.vendorBillId,
      amount: round2(Number(item.amount) || 0),
    }));
    const allocatedAmt = round2(Number(alloc.allocatedTotal) || 0);
    const unallocatedAmt = round2(Math.max(0, Number(alloc.unallocatedAmount) || 0));
    const isAdvanceOnly = linkedBills.length === 0 && unallocatedAmt > 0;

    const status: VendorPaymentLedgerRow['status'] =
      isAdvanceOnly
        ? 'Advance'
        : unallocatedAmt > 0.01
          ? 'Partial Advance'
          : 'Allocated';

    paymentRows.push({
      id: alloc.id,
      paymentId: alloc.transactionRef || alloc.id.slice(-8).toUpperCase(),
      date: alloc.date,
      amount: round2(Number(alloc.totalAmount) || 0),
      paymentMode: alloc.paymentMode,
      accountType: alloc.accountType,
      bankAccountId: alloc.bankAccountId,
      accountLabel: formatAccountLabel(alloc.accountType, alloc.bankAccountId, bankAccounts, alloc.paymentMode),
      referenceNumber: alloc.transactionRef,
      linkedBills,
      allocatedAmount: allocatedAmt,
      unallocatedAmount: unallocatedAmt,
      isAdvanceOnly,
      remarks: alloc.notes,
      status,
      sourceType: 'allocation',
      cashFlowEntryId: alloc.cashFlowEntryId,
      allocationId: alloc.id,
      createdBy: alloc.createdBy,
      createdAt: alloc.createdAt,
    });
  }

  // 2b. Individual VendorPaymentRecords that are NOT child records of an allocation and NOT advance adjustments
  const standaloneVendorPayments = vendorPayments.filter(vp => {
    if (vp.isReversed) return false;
    if (vp.isAdvanceAllocation) return false; // Never show zero-cash advance adjustments as a second Money Out!
    if (vp.allocationId && coveredAllocationIds.has(vp.allocationId)) return false;
    if (vp.cashFlowEntryId && coveredCashFlowIds.has(vp.cashFlowEntryId)) return false;
    const byVendor = matchesVendorRecord(vendor, { vendorId: vp.vendorId, vendorName: vp.vendorName });
    const byBill = Boolean(vp.vendorBillId && matchingBillIds.has(vp.vendorBillId));
    return byVendor || byBill;
  });

  for (const vp of standaloneVendorPayments) {
    if (vp.cashFlowEntryId) coveredCashFlowIds.add(vp.cashFlowEntryId);
    const linkedBill = vp.vendorBillId ? billById.get(vp.vendorBillId) : undefined;
    const linkedBills: VendorPaymentAllocationItem[] = vp.vendorBillId
      ? [{
          vendorBillId: vp.vendorBillId,
          vendorBillNumber: vp.vendorBillNumber || linkedBill?.invoiceNumber || vp.vendorBillId,
          amount: round2(Number(vp.amount) || 0),
        }]
      : [];

    paymentRows.push({
      id: vp.id,
      paymentId: vp.transactionRef || vp.id.slice(-8).toUpperCase(),
      date: vp.date,
      amount: round2(Number(vp.amount) || 0),
      paymentMode: vp.paymentMode,
      accountType: vp.accountType,
      bankAccountId: vp.bankAccountId,
      accountLabel: formatAccountLabel(vp.accountType, vp.bankAccountId, bankAccounts, vp.paymentMode),
      referenceNumber: vp.transactionRef,
      linkedBills,
      allocatedAmount: linkedBills.length > 0 ? round2(Number(vp.amount) || 0) : 0,
      unallocatedAmount: linkedBills.length > 0 ? 0 : round2(Number(vp.amount) || 0),
      isAdvanceOnly: Boolean(vp.isAdvance && linkedBills.length === 0),
      remarks: vp.notes,
      status: vp.isAdvance && linkedBills.length === 0 ? 'Advance' : 'Paid',
      sourceType: 'vendor_payment',
      cashFlowEntryId: vp.cashFlowEntryId,
      createdBy: vp.createdBy,
      createdAt: vp.createdAt,
    });
  }

  // 2c. Direct CashFlow Money Out entries for this vendor not yet covered above
  // (e.g., initial paidAmount recorded during Vendor Bill scan/creation or legacy direct Money Out)
  const matchingCashFlow = cashFlow.filter(cf => {
    if (cf.isReversed || cf.isTransfer || cf.type !== 'expense') return false;
    if (coveredCashFlowIds.has(cf.id)) return false;
    // Exclude non-vendor-payment loans/personal transfers unless explicitly vendor payment
    if (cf.accountingNature === 'loan_given' || cf.accountingNature === 'personal_transfer') return false;
    const byBill = Boolean(
      (cf.vendorBillId && matchingBillIds.has(cf.vendorBillId)) ||
      (cf.referenceId && matchingBillIds.has(cf.referenceId))
    );
    const byVendor =
      (cf.vendorId || cf.sourceModule === 'vendor' || cf.category === 'Vendor Payment' || cf.category === 'Vendor Spares' || cf.moneyOutTxType === 'vendor_payment') &&
      matchesVendorRecord(vendor, { vendorId: cf.vendorId, payeeOrCustomer: cf.payeeOrCustomer });
    return byBill || byVendor;
  });

  for (const cf of matchingCashFlow) {
    coveredCashFlowIds.add(cf.id);
    const billId = cf.vendorBillId || (cf.referenceId && matchingBillIds.has(cf.referenceId) ? cf.referenceId : undefined);
    const linkedBill = billId ? billById.get(billId) : undefined;
    const amt = round2(Number(cf.amount) || 0);
    const linkedBills: VendorPaymentAllocationItem[] = billId
      ? [{
          vendorBillId: billId,
          vendorBillNumber: cf.invoiceNumber || linkedBill?.invoiceNumber || billId,
          amount: amt,
        }]
      : [];
    const accType: PaymentAccountType = cf.accountType || (cf.paymentMode === 'cash' ? 'cash' : 'bank');
    const isAdv = linkedBills.length === 0 && (cf.subcategory === 'Vendor Advance' || cf.paymentReason === 'Vendor Advance');

    paymentRows.push({
      id: cf.id,
      paymentId: cf.referenceNumber || cf.id.slice(-8).toUpperCase(),
      date: cf.date,
      amount: amt,
      paymentMode: cf.paymentMode,
      accountType: accType,
      bankAccountId: cf.bankAccountId,
      accountLabel: formatAccountLabel(accType, cf.bankAccountId, bankAccounts, cf.paymentMode),
      referenceNumber: cf.referenceNumber,
      linkedBills,
      allocatedAmount: linkedBills.length > 0 ? amt : 0,
      unallocatedAmount: isAdv ? amt : 0,
      isAdvanceOnly: isAdv,
      remarks: cf.notes || cf.description,
      status: isAdv ? 'Advance' : 'Paid',
      sourceType: 'cash_flow',
      cashFlowEntryId: cf.id,
      createdBy: cf.createdBy,
      createdAt: cf.createdAt,
    });
  }

  paymentRows.sort((a, b) => (b.date + (b.createdAt || '')).localeCompare(a.date + (a.createdAt || '')));

  // 3. Build Bill-wise Outstanding Details with per-bill allocation history
  const billBreakdown: VendorBillBreakdownRow[] = matchingBills.map(bill => {
    const billAmount = round2(Number(bill.totalAmount) || 0);
    const paidAmount = round2(Number(bill.paidAmount) || 0);
    const balance = round2(Math.max(0, billAmount - paidAmount));

    const allocDetails: VendorBillAllocationDetail[] = [];
    const seenRecKeys = new Set<string>();

    // Collect from VendorPaymentRecords for this bill (includes both multi-bill child records & advance adjustments)
    vendorPayments
      .filter(vp => !vp.isReversed && vp.vendorBillId === bill.id)
      .forEach(vp => {
        const key = vp.id;
        seenRecKeys.add(key);
        if (vp.cashFlowEntryId && !vp.isAdvanceAllocation) seenRecKeys.add(`cf:${vp.cashFlowEntryId}`);
        allocDetails.push({
          id: vp.id,
          date: vp.date,
          amount: round2(Number(vp.amount) || 0),
          paymentMode: vp.paymentMode,
          accountLabel: formatAccountLabel(vp.accountType, vp.bankAccountId, bankAccounts, vp.paymentMode),
          referenceNumber: vp.transactionRef,
          isAdvanceAdjustment: Boolean(vp.isAdvanceAllocation),
          notes: vp.notes,
          sourceAllocationId: vp.allocationId || vp.sourceAdvanceId,
          cashFlowEntryId: vp.cashFlowEntryId,
        });
      });

    // Also include direct CashFlow entries for this bill not already listed via VendorPaymentRecord
    cashFlow
      .filter(
        cf =>
          !cf.isReversed &&
          cf.type === 'expense' &&
          !cf.isTransfer &&
          (cf.vendorBillId === bill.id || cf.referenceId === bill.id) &&
          !seenRecKeys.has(`cf:${cf.id}`)
      )
      .forEach(cf => {
        const accType: PaymentAccountType = cf.accountType || (cf.paymentMode === 'cash' ? 'cash' : 'bank');
        allocDetails.push({
          id: cf.id,
          date: cf.date,
          amount: round2(Number(cf.amount) || 0),
          paymentMode: cf.paymentMode,
          accountLabel: formatAccountLabel(accType, cf.bankAccountId, bankAccounts, cf.paymentMode),
          referenceNumber: cf.referenceNumber,
          isAdvanceAdjustment: false,
          notes: cf.notes || cf.description,
          cashFlowEntryId: cf.id,
        });
      });

    allocDetails.sort((a, b) => (b.date || '').localeCompare(a.date || ''));

    return {
      bill,
      billAmount,
      paidAmount,
      balance,
      allocations: allocDetails,
    };
  });

  // 4. Compute Vendor Advances & Summary Totals
  const advances = getAvailableVendorAdvances(vendorPaymentAllocations, {
    vendorId: vendor.id,
    vendorName: vendor.name,
  });

  const allAdvanceAllocations = vendorAllocs.filter(
    a =>
      round2(Number(a.unallocatedAmount) || 0) > 0.01 ||
      (a.allocations || []).length === 0 ||
      vendorPayments.some(vp => !vp.isReversed && vp.isAdvanceAllocation && vp.sourceAdvanceId === a.id)
  );

  const totalPurchaseAmount = round2(billBreakdown.reduce((s, r) => s + r.billAmount, 0));
  const totalAllocatedPayments = round2(billBreakdown.reduce((s, r) => s + r.paidAmount, 0));
  const totalPaidOnBills = totalAllocatedPayments;
  const billWiseOutstanding = round2(billBreakdown.reduce((s, r) => s + r.balance, 0));
  const unallocatedVendorAdvance = round2(advances.reduce((s, a) => s + a.availableAmount, 0));
  const totalPaidFromRows = round2(paymentRows.reduce((s, r) => s + r.amount, 0));
  // Total Paid = Allocated Payments + Unallocated Payments (reconciled with payment rows so legacy direct-bill paidAmounts are never undercounted)
  const totalPaidOut = round2(Math.max(totalPaidFromRows, round2(totalAllocatedPayments + unallocatedVendorAdvance)));
  // Net Vendor Outstanding = MAX(0, Total Purchase Amount - Total Paid)
  const totalOutstandingBalance = round2(Math.max(0, totalPurchaseAmount - totalPaidOut));
  // Excess credit when Total Paid exceeds Total Purchase Amount (never show negative payable!)
  const excessCreditBalance = round2(Math.max(0, totalPaidOut - totalPurchaseAmount));

  const totalAdvancePaid = round2(
    allAdvanceAllocations.reduce((s, a) => {
      const advAllocated = vendorPayments
        .filter(vp => !vp.isReversed && vp.isAdvanceAllocation && vp.sourceAdvanceId === a.id)
        .reduce((sum, vp) => sum + (Number(vp.amount) || 0), 0);
      return s + round2((Number(a.unallocatedAmount) || 0) + advAllocated);
    }, 0)
  );

  return {
    vendor,
    summary: {
      totalBillCount: matchingBills.length,
      pendingBillCount: billBreakdown.filter(b => b.balance > 0.01).length,
      totalPurchaseAmount,
      totalAllocatedPayments,
      totalPaidOnBills,
      totalPaidOut,
      billWiseOutstanding,
      totalOutstandingBalance,
      excessCreditBalance,
      totalAdvancePaid,
      unallocatedVendorAdvance,
    },
    paymentHistory: paymentRows,
    billBreakdown,
    advances,
    allAdvanceAllocations,
  };
}

export interface VendorLedgerFilter {
  dateFrom?: string;
  dateTo?: string;
  billId?: string; // 'all' | 'advance_only' | specific bill ID
  paymentMode?: string; // 'all' | PaymentMode
  outstandingOnly?: boolean;
}

export function filterVendorLedger(
  ledger: VendorCompleteLedger,
  filter: VendorLedgerFilter
): {
  paymentHistory: VendorPaymentLedgerRow[];
  billBreakdown: VendorBillBreakdownRow[];
} {
  const paymentHistory = ledger.paymentHistory.filter(p => {
    if (filter.dateFrom && p.date < filter.dateFrom) return false;
    if (filter.dateTo && p.date > filter.dateTo) return false;
    if (filter.paymentMode && filter.paymentMode !== 'all' && p.paymentMode !== filter.paymentMode) return false;
    if (filter.billId && filter.billId !== 'all') {
      if (filter.billId === 'advance_only') {
        if (!p.isAdvanceOnly && p.unallocatedAmount <= 0.01) return false;
      } else {
        const hasBill = p.linkedBills.some(lb => lb.vendorBillId === filter.billId);
        if (!hasBill) return false;
      }
    }
    return true;
  });

  const billBreakdown = ledger.billBreakdown.filter(b => {
    if (filter.dateFrom && b.bill.invoiceDate < filter.dateFrom) return false;
    if (filter.dateTo && b.bill.invoiceDate > filter.dateTo) return false;
    if (filter.billId && filter.billId !== 'all' && filter.billId !== 'advance_only' && b.bill.id !== filter.billId) {
      return false;
    }
    if (filter.outstandingOnly && b.balance <= 0.01) return false;
    return true;
  });

  return { paymentHistory, billBreakdown };
}

const csvEsc = (val: unknown): string => {
  const str = String(val ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

export function exportVendorLedgerToCsv(
  ledger: VendorCompleteLedger,
  filteredPayments: VendorPaymentLedgerRow[],
  filteredBills: VendorBillBreakdownRow[]
): string {
  const lines: string[] = [];
  lines.push(['SGS CRM - Vendor Account Ledger', ledger.vendor.name].map(csvEsc).join(','));
  lines.push(['Vendor ID', ledger.vendor.id, 'Phone', ledger.vendor.phone || '', 'GSTIN', ledger.vendor.gstin || ''].map(csvEsc).join(','));
  lines.push('');
  lines.push(['VENDOR ACCOUNT SUMMARY', 'Amount (INR)'].map(csvEsc).join(','));
  lines.push(['Total Purchase Bills', ledger.summary.totalBillCount].map(csvEsc).join(','));
  lines.push(['Total Purchase Amount', ledger.summary.totalPurchaseAmount].map(csvEsc).join(','));
  lines.push(['Total Allocated Payments', ledger.summary.totalAllocatedPayments].map(csvEsc).join(','));
  lines.push(['Unallocated Payments / Vendor Advance', ledger.summary.unallocatedVendorAdvance].map(csvEsc).join(','));
  lines.push(['Total Paid Amount (Money Out)', ledger.summary.totalPaidOut].map(csvEsc).join(','));
  lines.push(['Net Outstanding Balance', ledger.summary.totalOutstandingBalance].map(csvEsc).join(','));
  lines.push(['Bill-wise Unpaid Total', ledger.summary.billWiseOutstanding].map(csvEsc).join(','));
  if (ledger.summary.excessCreditBalance > 0.01) {
    lines.push(['Excess Vendor Credit Balance', ledger.summary.excessCreditBalance].map(csvEsc).join(','));
  }
  lines.push('');
  lines.push(['BILL-WISE OUTSTANDING DETAILS'].map(csvEsc).join(','));
  lines.push(['Bill No', 'Bill Date', 'Type', 'Bill Amount', 'Paid Amount', 'Balance', 'Status'].map(csvEsc).join(','));
  filteredBills.forEach(b => {
    lines.push([
      b.bill.invoiceNumber,
      b.bill.invoiceDate,
      b.bill.isGstBill === false ? 'Without GST' : 'GST',
      b.billAmount,
      b.paidAmount,
      b.balance,
      b.bill.paymentStatus.toUpperCase(),
    ].map(csvEsc).join(','));
  });
  lines.push('');
  lines.push(['MONEY OUT - PAYMENT HISTORY'].map(csvEsc).join(','));
  lines.push(['Date', 'Payment ID', 'Amount', 'Mode', 'Cash / Bank Account', 'Reference No', 'Linked Purchase Bill(s)', 'Unallocated Advance', 'Status', 'Remarks'].map(csvEsc).join(','));
  filteredPayments.forEach(p => {
    const billsLabel = p.linkedBills.length > 0
      ? p.linkedBills.map(lb => `${lb.vendorBillNumber} (₹${lb.amount})`).join('; ')
      : 'Advance';
    lines.push([
      p.date,
      p.paymentId,
      p.amount,
      p.paymentMode.toUpperCase(),
      p.accountLabel,
      p.referenceNumber || '',
      billsLabel,
      p.unallocatedAmount,
      p.status,
      p.remarks || '',
    ].map(csvEsc).join(','));
  });
  return lines.join('\r\n');
}
