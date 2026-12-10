import type {
  FinancialAuditEntry,
  VendorPaymentAllocation,
} from '../types';
import { round2, uid } from './accounting';
import {
  FinancialSnapshot,
  recalculateInvoiceFromRecords,
  recalculateVendorBillFromRecords,
} from './financialEngine';
import { calculateEmployeeMonthlySalary } from './advancedFinance';

export type ReconciliationCategory =
  | 'missing_vendor_payment'
  | 'orphaned_vendor_payment'
  | 'vendor_bill_paid_mismatch'
  | 'invoice_paid_mismatch'
  | 'bank_account_mismatch'
  | 'duplicate_reference'
  | 'unallocated_payments_info'
  | 'loan_receivable_mismatch'
  | 'salary_cashflow_mismatch';

export type ReconciliationSeverity = 'critical' | 'warning' | 'info';

export type ReconciliationFixKind =
  | 'sync_vendor_bill_paid'
  | 'sync_invoice_paid'
  | 'link_missing_vendor_allocation'
  | 'void_orphaned_vendor_payment'
  | 'sync_loan_receivable'
  | 'none';

export interface ReconciliationIssue {
  id: string;
  category: ReconciliationCategory;
  severity: ReconciliationSeverity;
  title: string;
  description: string;
  entityName?: string;
  recordId: string;
  expectedAmount?: number;
  recordedAmount?: number;
  difference?: number;
  fixKind: ReconciliationFixKind;
  fixLabel?: string;
}

export interface ReconciliationReport {
  generatedAt: string;
  issues: ReconciliationIssue[];
  counts: {
    critical: number;
    warning: number;
    info: number;
    total: number;
  };
  totalsSummary: {
    activeCashFlowCount: number;
    voidedCashFlowCount: number;
    totalVendorBilled: number;
    totalVendorPaid: number;
    totalVendorUnallocated: number;
    totalCustomerBilled: number;
    totalCustomerPaid: number;
    totalCustomerUnallocated: number;
    totalLoanReceivable: number;
  };
}

/**
 * Runs a full read-only Financial Data Audit & Reconciliation across ALL CRM collections.
 * NEVER mutates or overwrites data automatically.
 */
export function runFinancialAudit(
  snapshot: FinancialSnapshot,
  attendanceRecords: any[] = [],
  salaryAdvances: any[] = []
): ReconciliationReport {
  const issues: ReconciliationIssue[] = [];
  const activeCashFlow = snapshot.cashFlow.filter(c => !c.isReversed);
  const activeCfById = new Map(activeCashFlow.map(c => [c.id, c]));
  const allCfById = new Map(snapshot.cashFlow.map(c => [c.id, c]));
  const bankIds = new Set(snapshot.bankAccounts.map(b => b.id));

  // 1. Money Out exists for a Vendor, but Vendor Payment / Allocation record is missing
  const coveredVendorCfIds = new Set<string>();
  snapshot.vendorPaymentAllocations
    .filter(a => !a.isReversed && a.cashFlowEntryId)
    .forEach(a => coveredVendorCfIds.add(a.cashFlowEntryId!));
  snapshot.vendorPayments
    .filter(vp => !vp.isReversed && vp.cashFlowEntryId)
    .forEach(vp => coveredVendorCfIds.add(vp.cashFlowEntryId!));

  for (const cf of activeCashFlow) {
    if (cf.type !== 'expense' || cf.isTransfer) continue;
    const isVendorTx =
      Boolean(cf.vendorId) ||
      cf.moneyOutTxType === 'vendor_payment' ||
      cf.category === 'Vendor Payment';
    if (!isVendorTx) continue;
    if (coveredVendorCfIds.has(cf.id)) continue;
    // Skip legacy direct single-bill cashFlow entries that explicitly point to a bill already matching paidAmount
    if (cf.vendorBillId && snapshot.vendorBills.some(b => b.id === cf.vendorBillId)) continue;

    issues.push({
      id: `iss-missing-vp-${cf.id}`,
      category: 'missing_vendor_payment',
      severity: 'warning',
      title: 'Money Out missing Vendor Payment / Advance link',
      description: `Money Out on ${cf.date} for ₹${round2(cf.amount).toLocaleString('en-IN')} (${cf.payeeOrCustomer || 'Vendor'}) has no linked Vendor Payment Allocation record.`,
      entityName: cf.payeeOrCustomer || 'Vendor',
      recordId: cf.id,
      expectedAmount: round2(cf.amount),
      recordedAmount: 0,
      difference: round2(cf.amount),
      fixKind: 'link_missing_vendor_allocation',
      fixLabel: 'Create Linked Vendor Advance Record (No CashFlow Duplicate)',
    });
  }

  // 2. Vendor Payment / Allocation exists, but linked Money Out CashFlow entry is missing or voided
  for (const alloc of snapshot.vendorPaymentAllocations) {
    if (alloc.isReversed) continue;
    if (alloc.cashFlowEntryId && !activeCfById.has(alloc.cashFlowEntryId)) {
      const cf = allCfById.get(alloc.cashFlowEntryId);
      issues.push({
        id: `iss-orphan-valloc-${alloc.id}`,
        category: 'orphaned_vendor_payment',
        severity: 'critical',
        title: cf?.isReversed
          ? 'Voided Money Out still active in Vendor Allocation'
          : 'Vendor Payment exists but Money Out entry is missing',
        description: `Vendor payment of ₹${round2(alloc.totalAmount).toLocaleString('en-IN')} to ${alloc.vendorName} (${alloc.date}) points to ${cf?.isReversed ? 'a voided' : 'a deleted/missing'} Money Out transaction (${alloc.cashFlowEntryId}).`,
        entityName: alloc.vendorName,
        recordId: alloc.id,
        expectedAmount: 0,
        recordedAmount: round2(alloc.totalAmount),
        difference: round2(alloc.totalAmount),
        fixKind: 'void_orphaned_vendor_payment',
        fixLabel: 'Void Orphaned Vendor Allocation & Restore Bill Balances',
      });
    }
  }

  for (const vp of snapshot.vendorPayments) {
    if (vp.isReversed || vp.isAdvanceAllocation || vp.allocationId) continue;
    if (vp.cashFlowEntryId && !activeCfById.has(vp.cashFlowEntryId)) {
      const cf = allCfById.get(vp.cashFlowEntryId);
      issues.push({
        id: `iss-orphan-vp-${vp.id}`,
        category: 'orphaned_vendor_payment',
        severity: 'critical',
        title: cf?.isReversed
          ? 'Voided Money Out still active in Vendor Payment'
          : 'Vendor Payment missing Money Out entry',
        description: `Vendor payment of ₹${round2(vp.amount).toLocaleString('en-IN')} for ${vp.vendorName} (${vp.vendorBillNumber || vp.vendorBillId}) references a missing or voided Money Out entry (${vp.cashFlowEntryId}).`,
        entityName: vp.vendorName,
        recordId: vp.id,
        expectedAmount: 0,
        recordedAmount: round2(vp.amount),
        difference: round2(vp.amount),
        fixKind: 'void_orphaned_vendor_payment',
        fixLabel: 'Void Orphaned Payment & Recalculate Bill',
      });
    }
  }

  // 3. Vendor Bill paidAmount mismatch vs active payment records (catches deleted payments leaving stale balances!)
  for (const bill of snapshot.vendorBills) {
    const recalculated = recalculateVendorBillFromRecords(bill, snapshot.vendorPayments, snapshot.cashFlow);
    const diff = round2((Number(bill.paidAmount) || 0) - recalculated.paidAmount);
    if (Math.abs(diff) > 0.05) {
      issues.push({
        id: `iss-vbill-${bill.id}`,
        category: 'vendor_bill_paid_mismatch',
        severity: 'critical',
        title: `Vendor Bill ${bill.invoiceNumber} Paid Amount Mismatch`,
        description: `Stored Paid is ₹${round2(bill.paidAmount || 0).toLocaleString('en-IN')}, but active payment records total ₹${recalculated.paidAmount.toLocaleString('en-IN')} (diff ₹${Math.abs(diff).toLocaleString('en-IN')}).`,
        entityName: `${bill.vendorName} · ${bill.invoiceNumber}`,
        recordId: bill.id,
        expectedAmount: recalculated.paidAmount,
        recordedAmount: round2(bill.paidAmount || 0),
        difference: diff,
        fixKind: 'sync_vendor_bill_paid',
        fixLabel: `Re-sync Bill Paid to ₹${recalculated.paidAmount.toLocaleString('en-IN')}`,
      });
    }
  }

  // 4. Invoice Paid Amount mismatch vs active payment allocations
  for (const inv of snapshot.invoices) {
    if (inv.type !== 'invoice' || inv.status === 'cancelled') continue;
    const recalculated = recalculateInvoiceFromRecords(inv, snapshot.invoicePayments, snapshot.cashFlow);
    const diff = round2((Number(inv.paidAmount) || 0) - recalculated.paidAmount);
    if (Math.abs(diff) > 0.05) {
      issues.push({
        id: `iss-inv-${inv.id}`,
        category: 'invoice_paid_mismatch',
        severity: 'critical',
        title: `Invoice ${inv.invoiceNumber} Paid Amount Mismatch`,
        description: `Stored Paid is ₹${round2(inv.paidAmount || 0).toLocaleString('en-IN')}, but active payment records total ₹${recalculated.paidAmount.toLocaleString('en-IN')} (diff ₹${Math.abs(diff).toLocaleString('en-IN')}).`,
        entityName: `${inv.customerName} · ${inv.invoiceNumber}`,
        recordId: inv.id,
        expectedAmount: recalculated.paidAmount,
        recordedAmount: round2(inv.paidAmount || 0),
        difference: diff,
        fixKind: 'sync_invoice_paid',
        fixLabel: `Re-sync Invoice Paid to ₹${recalculated.paidAmount.toLocaleString('en-IN')}`,
      });
    }
  }

  // 5. Cash / Bank Account integrity check (bank transactions referencing missing/deleted bank account)
  for (const cf of activeCashFlow) {
    if (cf.accountType === 'bank' && (!cf.bankAccountId || !bankIds.has(cf.bankAccountId))) {
      issues.push({
        id: `iss-bank-${cf.id}`,
        category: 'bank_account_mismatch',
        severity: 'warning',
        title: 'Bank Transaction Missing Valid Bank Account',
        description: `${cf.type.toUpperCase()} transaction on ${cf.date} for ₹${round2(cf.amount).toLocaleString('en-IN')} ("${cf.description}") has no valid linked Bank Account — edit it in Money Flow to assign a bank account.`,
        entityName: cf.payeeOrCustomer || cf.category,
        recordId: cf.id,
        recordedAmount: round2(cf.amount),
        fixKind: 'none',
      });
    }
  }

  // 6. Duplicate Payment References across active CashFlow entries (non-empty UTR/ref > 3 chars)
  const refMap = new Map<string, typeof activeCashFlow>();
  for (const cf of activeCashFlow) {
    const ref = (cf.referenceNumber || '').trim().toUpperCase();
    if (!ref || ref.length < 4 || ref.startsWith('VEND-') || ref.startsWith('PAY-')) continue;
    // Ignore paired principal + interest legs of the same loan repayment
    const key = `${cf.type}|${ref}`;
    const list = refMap.get(key) || [];
    const sameParentRepay =
      cf.moneyLentRepaymentId && list.some(x => x.moneyLentRepaymentId === cf.moneyLentRepaymentId);
    const sameLoanPay =
      cf.loanPaymentId && list.some(x => x.loanPaymentId === cf.loanPaymentId);
    if (!sameParentRepay && !sameLoanPay) {
      list.push(cf);
      refMap.set(key, list);
    }
  }
  for (const [key, list] of refMap.entries()) {
    if (list.length > 1) {
      const ref = key.split('|')[1];
      issues.push({
        id: `iss-dupref-${ref}-${list[0].id}`,
        category: 'duplicate_reference',
        severity: 'warning',
        title: `Duplicate Payment Reference: ${ref}`,
        description: `Reference "${ref}" appears on ${list.length} active ${list[0].type} transactions (${list.map(x => `${x.date}: ₹${x.amount}`).join(', ')}). Review in Money Flow to confirm no duplicate entry exists.`,
        entityName: list[0].payeeOrCustomer || list[0].category,
        recordId: list[0].id,
        recordedAmount: round2(list.reduce((s, x) => s + (Number(x.amount) || 0), 0)),
        fixKind: 'none',
      });
    }
  }

  // 7. Loan Receivable mismatch (MoneyLentRecord totals vs active MoneyLentRepayments)
  for (const loan of snapshot.moneyLentRecords) {
    const activeReps = snapshot.moneyLentRepayments.filter(r => !r.isReversed && r.moneyLentId === loan.id);
    const actualPrincipal = round2(activeReps.reduce((s, r) => s + (Number(r.principalReturned) || 0), 0));
    const expectedOutstanding = round2(Math.max(0, loan.amountGiven - actualPrincipal));
    const diff = round2((Number(loan.outstandingBalance) || 0) - expectedOutstanding);
    // Ignore voided loans that were explicitly marked [VOIDED ...]
    const isExplicitlyVoided = Boolean(loan.notes?.includes('[VOIDED'));
    if (!isExplicitlyVoided && Math.abs(diff) > 0.05) {
      issues.push({
        id: `iss-loan-${loan.id}`,
        category: 'loan_receivable_mismatch',
        severity: 'critical',
        title: `Loan Receivable Mismatch: ${loan.personName}`,
        description: `Stored outstanding is ₹${round2(loan.outstandingBalance).toLocaleString('en-IN')}, but Loan ₹${round2(loan.amountGiven).toLocaleString('en-IN')} minus active collections ₹${actualPrincipal.toLocaleString('en-IN')} equals ₹${expectedOutstanding.toLocaleString('en-IN')}.`,
        entityName: loan.personName,
        recordId: loan.id,
        expectedAmount: expectedOutstanding,
        recordedAmount: round2(loan.outstandingBalance),
        difference: diff,
        fixKind: 'sync_loan_receivable',
        fixLabel: `Re-sync Loan Balance to ₹${expectedOutstanding.toLocaleString('en-IN')}`,
      });
    }
  }

  // 8. Salary Paid Total vs Money Out Salary CashFlow
  const totalSalaryInstallmentsPaid = round2(
    snapshot.salaryPayments.reduce((sum, sal) => {
      if (sal.payments && sal.payments.length > 0) {
        return sum + sal.payments.filter(p => !p.isReversed).reduce((s2, p) => s2 + (Number(p.amount) || 0), 0);
      }
      return sum + (sal.status === 'paid' ? Number(sal.netPaid) || 0 : 0);
    }, 0)
  );
  const totalSalaryCashFlow = round2(
    activeCashFlow
      .filter(c => c.type === 'expense' && (c.sourceModule === 'salary' || c.category === 'Salary & Staff Wages'))
      .reduce((sum, c) => sum + (Number(c.amount) || 0), 0)
  );
  if (Math.abs(totalSalaryInstallmentsPaid - totalSalaryCashFlow) > 0.5) {
    issues.push({
      id: 'iss-salary-total-mismatch',
      category: 'salary_cashflow_mismatch',
      severity: 'warning',
      title: 'Employee Salary Paid Total vs Money Out Mismatch',
      description: `Employee Salary Ledger shows ₹${totalSalaryInstallmentsPaid.toLocaleString('en-IN')} paid across all months, while Money Flow Salary outflows total ₹${totalSalaryCashFlow.toLocaleString('en-IN')} (diff ₹${round2(Math.abs(totalSalaryInstallmentsPaid - totalSalaryCashFlow)).toLocaleString('en-IN')}).`,
      entityName: 'Staff Salaries',
      recordId: 'salary-ledger',
      expectedAmount: totalSalaryInstallmentsPaid,
      recordedAmount: totalSalaryCashFlow,
      difference: round2(totalSalaryCashFlow - totalSalaryInstallmentsPaid),
      fixKind: 'none',
    });
  }

  // 9. Unallocated Payments Informational Audit (surfaces all active unallocated Vendor & Customer advances)
  const totalVendorUnallocated = round2(
    snapshot.vendorPaymentAllocations
      .filter(a => !a.isReversed)
      .reduce((s, a) => s + Math.max(0, Number(a.unallocatedAmount) || 0), 0)
  );
  const totalCustomerUnallocated = round2(
    snapshot.customerPaymentAllocations
      .filter(a => !a.isReversed)
      .reduce((s, a) => s + Math.max(0, Number(a.unallocatedAmount) || 0), 0)
  );

  if (totalVendorUnallocated > 0.01) {
    issues.push({
      id: 'info-vendor-unallocated',
      category: 'unallocated_payments_info',
      severity: 'info',
      title: `Unallocated Vendor Payments / Advances: ₹${totalVendorUnallocated.toLocaleString('en-IN')}`,
      description: `Active unallocated Vendor Advance credits are reducing net vendor payables and can be allocated to purchase bills inside Vendor Details.`,
      entityName: 'Vendor Advances',
      recordId: 'vendor-advances',
      recordedAmount: totalVendorUnallocated,
      fixKind: 'none',
    });
  }

  if (totalCustomerUnallocated > 0.01) {
    issues.push({
      id: 'info-customer-unallocated',
      category: 'unallocated_payments_info',
      severity: 'info',
      title: `Unallocated Customer Advances: ₹${totalCustomerUnallocated.toLocaleString('en-IN')}`,
      description: `Active unallocated Customer Advance credits are reducing net customer receivables and can be allocated to invoices inside Money In or Customer Directory.`,
      entityName: 'Customer Advances',
      recordId: 'customer-advances',
      recordedAmount: totalCustomerUnallocated,
      fixKind: 'none',
    });
  }

  // Keep reference to calculateEmployeeMonthlySalary to ensure employee salary modules stay linked if needed
  void calculateEmployeeMonthlySalary;
  void attendanceRecords;
  void salaryAdvances;

  const totalVendorBilled = round2(snapshot.vendorBills.reduce((s, b) => s + (Number(b.totalAmount) || 0), 0));
  const totalVendorPaid = round2(
    snapshot.vendorBills.reduce((s, b) => s + (Number(b.paidAmount) || 0), 0) + totalVendorUnallocated
  );
  const totalCustomerBilled = round2(
    snapshot.invoices
      .filter(i => i.type === 'invoice' && i.status !== 'cancelled')
      .reduce((s, i) => s + (Number(i.grandTotal) || 0), 0)
  );
  const totalCustomerPaid = round2(
    snapshot.invoices
      .filter(i => i.type === 'invoice' && i.status !== 'cancelled')
      .reduce((s, i) => s + (Number(i.paidAmount) || 0), 0) + totalCustomerUnallocated
  );
  const totalLoanReceivable = round2(
    snapshot.moneyLentRecords
      .filter(l => l.status === 'active')
      .reduce((s, l) => s + Math.max(0, Number(l.outstandingBalance) || 0), 0)
  );

  const critical = issues.filter(i => i.severity === 'critical').length;
  const warning = issues.filter(i => i.severity === 'warning').length;
  const info = issues.filter(i => i.severity === 'info').length;

  return {
    generatedAt: new Date().toISOString(),
    issues,
    counts: {
      critical,
      warning,
      info,
      total: issues.length,
    },
    totalsSummary: {
      activeCashFlowCount: activeCashFlow.length,
      voidedCashFlowCount: snapshot.cashFlow.length - activeCashFlow.length,
      totalVendorBilled,
      totalVendorPaid,
      totalVendorUnallocated,
      totalCustomerBilled,
      totalCustomerPaid,
      totalCustomerUnallocated,
      totalLoanReceivable,
    },
  };
}

/**
 * Applies ONE explicit, user-confirmed reconciliation fix safely with full audit logging.
 * NEVER deletes historical transactions or creates duplicate CashFlow entries.
 */
export function applyReconciliationFixTx(
  snapshot: FinancialSnapshot,
  issue: ReconciliationIssue,
  performedBy: string,
  reason: string
): {
  snapshot: FinancialSnapshot;
  auditEntry: FinancialAuditEntry;
  affectedInvoiceIds: string[];
  affectedVendorBillIds: string[];
} {
  const now = new Date().toISOString();
  const cleanReason = (reason || '').trim() || `Reconciliation correction: ${issue.title}`;
  const affectedInvoiceIds: string[] = [];
  const affectedVendorBillIds: string[] = [];

  if (issue.fixKind === 'sync_vendor_bill_paid') {
    const bill = snapshot.vendorBills.find(b => b.id === issue.recordId);
    if (!bill) throw new Error('Vendor bill not found.');
    const fixed = recalculateVendorBillFromRecords(bill, snapshot.vendorPayments, snapshot.cashFlow);
    affectedVendorBillIds.push(bill.id);
    const auditEntry: FinancialAuditEntry = {
      id: uid('aud'),
      originalTransactionId: bill.id,
      action: 'reconcile',
      reason: cleanReason,
      previousAmount: round2(bill.paidAmount || 0),
      correctedAmount: fixed.paidAmount,
      timestamp: now,
      performedBy,
      changes: [
        { field: `Vendor Bill ${bill.invoiceNumber} Paid`, before: `₹${round2(bill.paidAmount || 0)}`, after: `₹${fixed.paidAmount}` },
      ],
    };
    return {
      snapshot: {
        ...snapshot,
        vendorBills: snapshot.vendorBills.map(b => (b.id === bill.id ? fixed : b)),
      },
      auditEntry,
      affectedInvoiceIds,
      affectedVendorBillIds,
    };
  }

  if (issue.fixKind === 'sync_invoice_paid') {
    const inv = snapshot.invoices.find(i => i.id === issue.recordId);
    if (!inv) throw new Error('Invoice not found.');
    const fixed = recalculateInvoiceFromRecords(inv, snapshot.invoicePayments, snapshot.cashFlow);
    affectedInvoiceIds.push(inv.id);
    const auditEntry: FinancialAuditEntry = {
      id: uid('aud'),
      originalTransactionId: inv.id,
      action: 'reconcile',
      reason: cleanReason,
      previousAmount: round2(inv.paidAmount || 0),
      correctedAmount: fixed.paidAmount,
      timestamp: now,
      performedBy,
      changes: [
        { field: `Invoice ${inv.invoiceNumber} Paid`, before: `₹${round2(inv.paidAmount || 0)}`, after: `₹${fixed.paidAmount}` },
      ],
    };
    return {
      snapshot: {
        ...snapshot,
        invoices: snapshot.invoices.map(i => (i.id === inv.id ? fixed : i)),
      },
      auditEntry,
      affectedInvoiceIds,
      affectedVendorBillIds,
    };
  }

  if (issue.fixKind === 'link_missing_vendor_allocation') {
    const cf = snapshot.cashFlow.find(c => c.id === issue.recordId && !c.isReversed);
    if (!cf) throw new Error('Money Out transaction not found.');
    const matchedVendor =
      (cf.vendorId ? snapshot.vendors.find(v => v.id === cf.vendorId) : undefined) ||
      snapshot.vendors.find(v => v.name.trim().toLowerCase() === (cf.payeeOrCustomer || '').trim().toLowerCase());
    const allocId = uid('valloc');
    const newAlloc: VendorPaymentAllocation = {
      id: allocId,
      vendorId: matchedVendor?.id || cf.vendorId,
      vendorName: matchedVendor?.name || cf.payeeOrCustomer || 'Vendor',
      vendorPhone: matchedVendor?.phone || cf.contactPhone,
      totalAmount: round2(cf.amount),
      allocatedTotal: 0,
      unallocatedAmount: round2(cf.amount),
      date: cf.date,
      paymentMode: cf.paymentMode,
      paymentModeChoice: cf.paymentModeChoice,
      accountType: cf.accountType || (cf.paymentMode === 'cash' ? 'cash' : 'bank'),
      bankAccountId: cf.bankAccountId,
      transactionRef: cf.referenceNumber,
      notes: cf.notes || cf.description,
      allocations: [],
      cashFlowEntryId: cf.id,
      createdBy: cf.createdBy || performedBy,
      createdAt: cf.createdAt || now,
      updatedAt: now,
    };
    const auditEntry: FinancialAuditEntry = {
      id: uid('aud'),
      originalTransactionId: cf.id,
      action: 'reconcile',
      reason: cleanReason,
      previousAmount: 0,
      correctedAmount: round2(cf.amount),
      timestamp: now,
      performedBy,
      changes: [
        { field: 'Vendor Payment Link', before: 'Unlinked Money Out', after: `Linked Vendor Advance (${allocId})` },
      ],
    };
    return {
      snapshot: {
        ...snapshot,
        vendorPaymentAllocations: [newAlloc, ...snapshot.vendorPaymentAllocations],
        cashFlow: snapshot.cashFlow.map(c =>
          c.id === cf.id
            ? {
                ...c,
                vendorId: newAlloc.vendorId,
                sourceModule: 'vendor' as const,
                sourceDocId: allocId,
                auditHistory: [auditEntry, ...(c.auditHistory || [])],
              }
            : c
        ),
      },
      auditEntry,
      affectedInvoiceIds,
      affectedVendorBillIds,
    };
  }

  if (issue.fixKind === 'void_orphaned_vendor_payment') {
    const affectedBills = new Set<string>();
    const alloc = snapshot.vendorPaymentAllocations.find(a => a.id === issue.recordId);
    let nextAllocs = snapshot.vendorPaymentAllocations;
    let nextVps = snapshot.vendorPayments;

    if (alloc) {
      alloc.allocations.forEach(a => affectedBills.add(a.vendorBillId));
      nextAllocs = snapshot.vendorPaymentAllocations.map(a =>
        a.id === alloc.id
          ? { ...a, isReversed: true, reversedAt: now, reversalReason: cleanReason, unallocatedAmount: 0, updatedAt: now }
          : a
      );
      nextVps = snapshot.vendorPayments.map(vp => {
        if (!vp.isReversed && (vp.allocationId === alloc.id || vp.sourceAdvanceId === alloc.id)) {
          if (vp.vendorBillId) affectedBills.add(vp.vendorBillId);
          return { ...vp, isReversed: true, reversedAt: now, reversalReason: cleanReason };
        }
        return vp;
      });
    } else {
      const vp = snapshot.vendorPayments.find(p => p.id === issue.recordId);
      if (!vp) throw new Error('Orphaned vendor payment record not found.');
      if (vp.vendorBillId) affectedBills.add(vp.vendorBillId);
      nextVps = snapshot.vendorPayments.map(p =>
        p.id === vp.id ? { ...p, isReversed: true, reversedAt: now, reversalReason: cleanReason } : p
      );
    }

    const nextBills = snapshot.vendorBills.map(b => {
      if (!affectedBills.has(b.id)) return b;
      affectedVendorBillIds.push(b.id);
      return recalculateVendorBillFromRecords(b, nextVps, snapshot.cashFlow);
    });

    const auditEntry: FinancialAuditEntry = {
      id: uid('aud'),
      originalTransactionId: issue.recordId,
      action: 'reconcile',
      reason: cleanReason,
      previousAmount: issue.recordedAmount,
      correctedAmount: 0,
      timestamp: now,
      performedBy,
    };

    return {
      snapshot: {
        ...snapshot,
        vendorPaymentAllocations: nextAllocs,
        vendorPayments: nextVps,
        vendorBills: nextBills,
      },
      auditEntry,
      affectedInvoiceIds,
      affectedVendorBillIds,
    };
  }

  if (issue.fixKind === 'sync_loan_receivable') {
    const loan = snapshot.moneyLentRecords.find(l => l.id === issue.recordId);
    if (!loan) throw new Error('Loan record not found.');
    const activeReps = snapshot.moneyLentRepayments.filter(r => !r.isReversed && r.moneyLentId === loan.id);
    const totalPrincipalReturned = round2(activeReps.reduce((s, r) => s + (Number(r.principalReturned) || 0), 0));
    const totalInterestReceived = round2(activeReps.reduce((s, r) => s + (Number(r.interestReceived) || 0), 0));
    const outstandingBalance = round2(Math.max(0, loan.amountGiven - totalPrincipalReturned));
    const status: 'active' | 'settled' = outstandingBalance <= 0.01 ? 'settled' : 'active';

    const auditEntry: FinancialAuditEntry = {
      id: uid('aud'),
      originalTransactionId: loan.id,
      action: 'reconcile',
      reason: cleanReason,
      previousAmount: round2(loan.outstandingBalance),
      correctedAmount: outstandingBalance,
      timestamp: now,
      performedBy,
    };

    return {
      snapshot: {
        ...snapshot,
        moneyLentRecords: snapshot.moneyLentRecords.map(l =>
          l.id === loan.id
            ? { ...l, totalPrincipalReturned, totalInterestReceived, outstandingBalance, status, updatedAt: now }
            : l
        ),
      },
      auditEntry,
      affectedInvoiceIds,
      affectedVendorBillIds,
    };
  }

  throw new Error('This discrepancy requires manual review in Money Flow.');
}
