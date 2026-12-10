import type {
  BankAccount,
  CashFlowEntry,
  ContactType,
  Customer,
  CustomerPaymentAllocation,
  CustomerPaymentAllocationItem,
  Employee,
  FinancialAuditChange,
  FinancialAuditEntry,
  InvestmentAccount,
  InvestmentTransaction,
  Invoice,
  InvoicePaymentRecord,
  LoanAccount,
  LoanPayment,
  MoneyLentRecord,
  MoneyLentRepayment,
  PaymentAccountType,
  PaymentMode,
  PaymentModeChoice,
  SalaryInstallment,
  SalaryPayment,
  SavingsAccount,
  SavingsTransaction,
  Vendor,
  VendorBill,
  VendorPaymentAllocation,
  VendorPaymentAllocationItem,
  VendorPaymentRecord,
} from '../types';
import { normalizePayment, round2, todayLocal, uid } from './accounting';
import { editLoanGivenTx, editLoanRepaymentTx, inferMoneyOutTxTypeFromReason } from './moneyLending';

export interface FinancialSnapshot {
  cashFlow: CashFlowEntry[];
  vendorBills: VendorBill[];
  vendorPayments: VendorPaymentRecord[];
  vendorPaymentAllocations: VendorPaymentAllocation[];
  invoices: Invoice[];
  invoicePayments: InvoicePaymentRecord[];
  customerPaymentAllocations: CustomerPaymentAllocation[];
  moneyLentRecords: MoneyLentRecord[];
  moneyLentRepayments: MoneyLentRepayment[];
  salaryPayments: SalaryPayment[];
  loans: LoanAccount[];
  loanPayments: LoanPayment[];
  savingsAccounts: SavingsAccount[];
  savingsTransactions: SavingsTransaction[];
  investments: InvestmentAccount[];
  investmentTransactions: InvestmentTransaction[];
  bankAccounts: BankAccount[];
  vendors: Vendor[];
  customers: Customer[];
  employees: Employee[];
}

export interface VoidTransactionInput {
  reason: string;
  performedBy?: string;
}

export interface EditCashFlowTransactionInput {
  date?: string;
  amount?: number;
  description?: string;
  category?: string;
  categoryId?: string;
  categoryName?: string;
  subcategory?: string;
  subcategoryId?: string;
  secondSubcategory?: string;
  secondSubcategoryId?: string;
  paymentReason?: string;
  paymentMode?: PaymentMode;
  paymentModeChoice?: PaymentModeChoice;
  accountType?: PaymentAccountType;
  bankAccountId?: string;
  bankAccountName?: string;
  toAccountType?: PaymentAccountType;
  toBankAccountId?: string;
  referenceNumber?: string;
  notes?: string;
  payeeOrCustomer?: string;
  contactId?: string;
  contactType?: ContactType;
  contactPhone?: string;
  vendorId?: string;
  customerId?: string;
  employeeId?: string;
  /** Optional explicit bill allocations when editing a Vendor Money Out payment (empty array = unallocated Vendor Advance) */
  vendorBillAllocations?: { vendorBillId: string; amount: number }[];
  /** Optional explicit invoice allocations when editing a Customer Money In payment (empty array = unallocated Customer Advance) */
  customerInvoiceAllocations?: { invoiceId: string; amount: number }[];
  editReason?: string;
  performedBy?: string;
}

export interface TransactionEngineResult {
  snapshot: FinancialSnapshot;
  auditEntry: FinancialAuditEntry;
  affectedInvoiceIds: string[];
  affectedVendorBillIds: string[];
  summaryMessage: string;
}

/**
 * Computes a Vendor Bill's exact active paidAmount & paymentStatus strictly from
 * valid non-reversed VendorPaymentRecords + any non-duplicated direct CashFlow outflows.
 */
export function recalculateVendorBillFromRecords(
  bill: VendorBill,
  vendorPayments: VendorPaymentRecord[],
  cashFlow: CashFlowEntry[]
): VendorBill {
  const activeVps = vendorPayments.filter(vp => !vp.isReversed && vp.vendorBillId === bill.id);
  const coveredCfIds = new Set<string>();
  let totalPaid = 0;

  for (const vp of activeVps) {
    totalPaid = round2(totalPaid + (Number(vp.amount) || 0));
    if (vp.cashFlowEntryId && !vp.isAdvanceAllocation) {
      coveredCfIds.add(vp.cashFlowEntryId);
    }
  }

  // Include legacy/direct CashFlow entries linked directly to this bill that don't have a VendorPaymentRecord
  for (const cf of cashFlow) {
    if (cf.isReversed || cf.isTransfer || cf.type !== 'expense') continue;
    if (coveredCfIds.has(cf.id)) continue;
    if (cf.vendorBillId === bill.id || cf.referenceId === bill.id) {
      totalPaid = round2(totalPaid + (Number(cf.amount) || 0));
    }
  }

  const normalized = normalizePayment(totalPaid, bill.totalAmount);
  const status: 'paid' | 'partial' | 'pending' =
    normalized.status === 'unpaid' ? 'pending' : normalized.status;

  return {
    ...bill,
    paidAmount: normalized.paid,
    paymentStatus: status,
  };
}

/**
 * Computes an Invoice's exact active paidAmount & status strictly from
 * valid non-reversed InvoicePaymentRecords + any non-duplicated direct CashFlow inflows.
 */
export function recalculateInvoiceFromRecords(
  invoice: Invoice,
  invoicePayments: InvoicePaymentRecord[],
  cashFlow: CashFlowEntry[]
): Invoice {
  if (invoice.status === 'cancelled') return invoice;

  const activeIps = invoicePayments.filter(p => !p.isReversed && p.invoiceId === invoice.id);
  const coveredCfIds = new Set<string>();
  let totalPaid = 0;

  for (const p of activeIps) {
    totalPaid = round2(totalPaid + (Number(p.amount) || 0));
    if (p.cashFlowEntryId && !p.isAdvanceAllocation) {
      coveredCfIds.add(p.cashFlowEntryId);
    }
  }

  for (const cf of cashFlow) {
    if (cf.isReversed || cf.isTransfer || cf.type !== 'income') continue;
    if (coveredCfIds.has(cf.id)) continue;
    if (cf.invoiceId === invoice.id || cf.referenceId === invoice.id) {
      totalPaid = round2(totalPaid + (Number(cf.amount) || 0));
    }
  }

  const normalized = normalizePayment(totalPaid, invoice.grandTotal);
  return {
    ...invoice,
    paidAmount: normalized.paid,
    paymentStatus: normalized.status,
  };
}

/**
 * Recalculates a LoanAccount's outstandingPrincipal, totalPrincipalRepaid, totalInterestPaid, and status
 * directly from active LoanPayment records.
 */
export function recalculateLoanAccountFromPayments(
  loan: LoanAccount,
  loanPayments: LoanPayment[]
): LoanAccount {
  const active = loanPayments.filter(p => !p.isReversed && p.loanId === loan.id);
  const totalPrincipalRepaid = round2(active.reduce((s, p) => s + (Number(p.principalComponent) || 0), 0));
  const totalInterestPaid = round2(active.reduce((s, p) => s + (Number(p.interestComponent) || 0), 0));
  const totalChargesPaid = round2(active.reduce((s, p) => s + (Number(p.chargesComponent) || 0), 0));
  const outstandingPrincipal = round2(Math.max(0, (Number(loan.originalAmount) || 0) - totalPrincipalRepaid));
  const status: LoanAccount['status'] =
    outstandingPrincipal <= 0.01 ? 'completed' : loan.status === 'closed' ? 'closed' : 'active';

  return {
    ...loan,
    totalPrincipalRepaid,
    totalInterestPaid,
    totalChargesPaid,
    outstandingPrincipal,
    status,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Recalculates a SavingsAccount's currentBalance from openingBalance + active SavingsTransactions.
 */
export function recalculateSavingsAccountFromTransactions(
  acc: SavingsAccount,
  transactions: SavingsTransaction[]
): SavingsAccount {
  const active = transactions.filter(t => !t.isReversed && t.savingsAccountId === acc.id);
  let bal = round2(Number(acc.openingBalance) || 0);
  for (const tx of active) {
    const amt = round2(Number(tx.amount) || 0);
    if (tx.type === 'deposit' || tx.type === 'transfer_in') bal = round2(bal + amt);
    else bal = round2(Math.max(0, bal - amt));
  }
  return { ...acc, currentBalance: bal, updatedAt: new Date().toISOString() };
}

/**
 * Recalculates a SalaryPayment record's netPaid and status from its active (non-reversed) installments.
 */
export function recalculateSalaryPaymentFromInstallments(sal: SalaryPayment): SalaryPayment {
  const list = sal.payments || [];
  const activeList = list.filter(p => !p.isReversed);
  const netPaid = round2(activeList.reduce((s, p) => s + (Number(p.amount) || 0), 0));
  const netPayable = round2(
    Math.max(
      0,
      (Number(sal.calculatedSalary) || 0) +
        (Number(sal.bonus) || 0) -
        (Number(sal.advanceDeduction) || 0)
    )
  );
  const status: 'paid' | 'partial' | 'pending' =
    netPaid <= 0.01 ? 'pending' : netPayable > 0 && netPaid >= netPayable - 0.01 ? 'paid' : 'partial';

  return {
    ...sal,
    netPaid,
    status,
  };
}

function findLinkedVendorAllocation(
  cf: CashFlowEntry,
  allocations: VendorPaymentAllocation[]
): VendorPaymentAllocation | undefined {
  return allocations.find(
    a =>
      !a.isReversed &&
      (a.cashFlowEntryId === cf.id ||
        (cf.sourceModule === 'vendor' && cf.sourceDocId && a.id === cf.sourceDocId))
  );
}

function findLinkedCustomerAllocation(
  cf: CashFlowEntry,
  allocations: CustomerPaymentAllocation[]
): CustomerPaymentAllocation | undefined {
  return allocations.find(
    a =>
      !a.isReversed &&
      (a.cashFlowEntryId === cf.id ||
        ((cf.sourceModule === 'customer' || cf.sourceModule === 'billing') &&
          cf.sourceDocId &&
          a.id === cf.sourceDocId))
  );
}

/**
 * CENTRAL VOID / REVERSE ENGINE
 *
 * Voids a CashFlowEntry (`isReversed: true`) and atomically reverses ALL linked records across:
 * - Vendor Payments & Allocations & Purchase Bills & Vendor Advances
 * - Customer Payments & Allocations & Invoices & Customer Advances
 * - Money Lending (Loan Given & Loan Repayments)
 * - Employee Salary Installments / Payments
 * - Loans & EMI Payments
 * - Savings & Investment Transactions
 * - Internal Transfers
 *
 * Preserves full financial audit history (Original Tx ID, Reversed Tx ID, Reason, Previous Amount, User, Timestamp).
 */
export function voidCashFlowTransactionTx(
  snapshot: FinancialSnapshot,
  cashFlowId: string,
  input: VoidTransactionInput
): TransactionEngineResult {
  const cf = snapshot.cashFlow.find(e => e.id === cashFlowId);
  if (!cf) {
    throw new Error('Transaction not found.');
  }
  if (cf.isReversed) {
    throw new Error('This transaction has already been voided.');
  }

  const reason = (input.reason || '').trim() || 'Voided by user';
  const performedBy = input.performedBy || 'CRM User';
  const now = new Date().toISOString();
  const revId = uid('rev');

  const auditEntry: FinancialAuditEntry = {
    id: uid('aud'),
    originalTransactionId: cf.id,
    reversedTransactionId: revId,
    action: 'void',
    reason,
    previousAmount: round2(Number(cf.amount) || 0),
    correctedAmount: 0,
    timestamp: now,
    performedBy,
    changes: [
      { field: 'Status', before: 'Active', after: 'Voided / Reversed' },
      { field: 'Amount', before: `₹${round2(cf.amount)}`, after: '₹0 (Reversed)' },
    ],
  };

  let nextCashFlow = [...snapshot.cashFlow];
  let nextVendorBills = [...snapshot.vendorBills];
  let nextVendorPayments = [...snapshot.vendorPayments];
  let nextVendorAllocations = [...snapshot.vendorPaymentAllocations];
  let nextInvoices = [...snapshot.invoices];
  let nextInvoicePayments = [...snapshot.invoicePayments];
  let nextCustomerAllocations = [...snapshot.customerPaymentAllocations];
  let nextMoneyLent = [...snapshot.moneyLentRecords];
  let nextMoneyLentRepayments = [...snapshot.moneyLentRepayments];
  let nextSalaryPayments = [...snapshot.salaryPayments];
  let nextLoans = [...snapshot.loans];
  let nextLoanPayments = [...snapshot.loanPayments];
  let nextSavingsAccounts = [...snapshot.savingsAccounts];
  let nextSavingsTx = [...snapshot.savingsTransactions];
  let nextInvestments = [...snapshot.investments];
  let nextInvestmentTx = [...snapshot.investmentTransactions];

  const affectedVendorBillIds = new Set<string>();
  const affectedInvoiceIds = new Set<string>();
  const cfIdsToVoid = new Set<string>([cf.id]);

  // 1. Check Money Lending — Loan Given guard
  if (cf.accountingNature === 'loan_given' || (cf.sourceModule === 'lending' && cf.type === 'expense')) {
    const loan = nextMoneyLent.find(
      l => l.cashFlowEntryId === cf.id || (cf.moneyLentId && l.id === cf.moneyLentId)
    );
    if (loan) {
      const activeRepays = nextMoneyLentRepayments.filter(r => !r.isReversed && r.moneyLentId === loan.id);
      if (activeRepays.length > 0) {
        throw new Error(
          `Cannot void this Loan Given because ${activeRepays.length} active collection(s) exist. Void the collections first.`
        );
      }
      nextMoneyLent = nextMoneyLent.map(l =>
        l.id === loan.id
          ? {
              ...l,
              outstandingBalance: 0,
              status: 'settled' as const,
              notes: `${l.notes ? `${l.notes} | ` : ''}[VOIDED ${todayLocal()}: ${reason}]`,
              updatedAt: now,
            }
          : l
      );
    }
  }

  // 2. Check Money Lending — Loan Return Repayment (voids both principal & interest legs cleanly)
  const linkedRepayment = nextMoneyLentRepayments.find(
    r =>
      !r.isReversed &&
      (r.principalCashFlowId === cf.id ||
        r.interestCashFlowId === cf.id ||
        (cf.moneyLentRepaymentId && r.id === cf.moneyLentRepaymentId))
  );
  if (linkedRepayment) {
    if (linkedRepayment.principalCashFlowId) cfIdsToVoid.add(linkedRepayment.principalCashFlowId);
    if (linkedRepayment.interestCashFlowId) cfIdsToVoid.add(linkedRepayment.interestCashFlowId);

    nextMoneyLentRepayments = nextMoneyLentRepayments.map(r =>
      r.id === linkedRepayment.id
        ? { ...r, isReversed: true, reversedAt: now, reversalReason: reason, updatedAt: now }
        : r
    );

    const parentLoan = nextMoneyLent.find(l => l.id === linkedRepayment.moneyLentId);
    if (parentLoan) {
      const remainingReps = nextMoneyLentRepayments.filter(
        r => !r.isReversed && r.moneyLentId === parentLoan.id
      );
      const nextPrincipalReturned = round2(remainingReps.reduce((s, r) => s + (Number(r.principalReturned) || 0), 0));
      const nextInterestReceived = round2(remainingReps.reduce((s, r) => s + (Number(r.interestReceived) || 0), 0));
      const nextOutstanding = round2(Math.max(0, parentLoan.amountGiven - nextPrincipalReturned));
      nextMoneyLent = nextMoneyLent.map(l =>
        l.id === parentLoan.id
          ? {
              ...l,
              totalPrincipalReturned: nextPrincipalReturned,
              totalInterestReceived: nextInterestReceived,
              outstandingBalance: nextOutstanding,
              status: nextOutstanding <= 0.01 ? ('settled' as const) : ('active' as const),
              updatedAt: now,
            }
          : l
      );
    }
  }

  // 3. Vendor Multi-Bill Allocation & Vendor Advance
  const linkedVendorAlloc = findLinkedVendorAllocation(cf, nextVendorAllocations);
  if (linkedVendorAlloc) {
    linkedVendorAlloc.allocations.forEach(a => affectedVendorBillIds.add(a.vendorBillId));
    nextVendorAllocations = nextVendorAllocations.map(a =>
      a.id === linkedVendorAlloc.id
        ? {
            ...a,
            isReversed: true,
            reversedAt: now,
            reversalReason: reason,
            unallocatedAmount: 0,
            auditHistory: [auditEntry, ...(a.auditHistory || [])],
            updatedAt: now,
          }
        : a
    );
    // Reverse ALL child VendorPaymentRecords (direct allocations AND later advance-adjustment allocations from this advance!)
    nextVendorPayments = nextVendorPayments.map(vp => {
      if (
        !vp.isReversed &&
        (vp.allocationId === linkedVendorAlloc.id ||
          vp.sourceAdvanceId === linkedVendorAlloc.id ||
          vp.cashFlowEntryId === cf.id)
      ) {
        if (vp.vendorBillId) affectedVendorBillIds.add(vp.vendorBillId);
        return { ...vp, isReversed: true, reversedAt: now, reversalReason: reason };
      }
      return vp;
    });
  } else {
    // 3b. Standalone VendorPaymentRecord(s) tied to this CashFlowEntry
    nextVendorPayments = nextVendorPayments.map(vp => {
      if (
        !vp.isReversed &&
        (vp.cashFlowEntryId === cf.id ||
          (cf.paymentRecordId && vp.id === cf.paymentRecordId) ||
          (cf.sourceModule === 'vendor' && cf.sourceDocId && vp.id === cf.sourceDocId))
      ) {
        if (vp.vendorBillId) affectedVendorBillIds.add(vp.vendorBillId);
        return { ...vp, isReversed: true, reversedAt: now, reversalReason: reason };
      }
      return vp;
    });
  }

  // Also detect direct vendorBillId / referenceId link on CashFlow
  if (cf.type === 'expense') {
    const directBillId = cf.vendorBillId || cf.referenceId;
    if (directBillId && nextVendorBills.some(b => b.id === directBillId)) {
      affectedVendorBillIds.add(directBillId);
    }
  }

  // 4. Customer Multi-Invoice Allocation & Customer Advance
  const linkedCustomerAlloc = findLinkedCustomerAllocation(cf, nextCustomerAllocations);
  if (linkedCustomerAlloc) {
    linkedCustomerAlloc.allocations.forEach(a => affectedInvoiceIds.add(a.invoiceId));
    nextCustomerAllocations = nextCustomerAllocations.map(a =>
      a.id === linkedCustomerAlloc.id
        ? {
            ...a,
            isReversed: true,
            reversedAt: now,
            reversalReason: reason,
            unallocatedAmount: 0,
            auditHistory: [auditEntry, ...(a.auditHistory || [])],
            updatedAt: now,
          }
        : a
    );
    nextInvoicePayments = nextInvoicePayments.map(ip => {
      if (
        !ip.isReversed &&
        (ip.allocationId === linkedCustomerAlloc.id ||
          ip.sourceAllocationId === linkedCustomerAlloc.id ||
          ip.cashFlowEntryId === cf.id)
      ) {
        if (ip.invoiceId) affectedInvoiceIds.add(ip.invoiceId);
        return { ...ip, isReversed: true, reversedAt: now, reversalReason: reason };
      }
      return ip;
    });
  } else {
    // 4b. Standalone InvoicePaymentRecord(s) (and any advance allocations sourced from it)
    const directlyMatchedIpIds = new Set<string>();
    nextInvoicePayments.forEach(ip => {
      if (
        !ip.isReversed &&
        (ip.cashFlowEntryId === cf.id ||
          (cf.paymentRecordId && ip.id === cf.paymentRecordId) ||
          ((cf.sourceModule === 'billing' || cf.sourceModule === 'job_card' || cf.sourceModule === 'customer') &&
            cf.sourceDocId &&
            ip.id === cf.sourceDocId))
      ) {
        directlyMatchedIpIds.add(ip.id);
      }
    });

    if (directlyMatchedIpIds.size > 0) {
      nextInvoicePayments = nextInvoicePayments.map(ip => {
        if (
          !ip.isReversed &&
          (directlyMatchedIpIds.has(ip.id) || (ip.sourceAdvanceId && directlyMatchedIpIds.has(ip.sourceAdvanceId)))
        ) {
          if (ip.invoiceId) affectedInvoiceIds.add(ip.invoiceId);
          return { ...ip, isReversed: true, reversedAt: now, reversalReason: reason };
        }
        return ip;
      });
    }
  }

  if (cf.type === 'income') {
    const directInvId = cf.invoiceId || cf.referenceId;
    if (directInvId && nextInvoices.some(i => i.id === directInvId)) {
      affectedInvoiceIds.add(directInvId);
    }
  }

  // 5. Salary Payment / Installment reversal
  if (cf.sourceModule === 'salary' || cf.category === 'Salary & Staff Wages' || cf.paymentReason === 'Salary') {
    let matchedSalary = false;
    nextSalaryPayments = nextSalaryPayments.map(sal => {
      // Case A: Matches a specific installment by cashFlowEntryId or paymentRecordId
      if (sal.payments && sal.payments.length > 0) {
        let hitIdx = sal.payments.findIndex(
          p => !p.isReversed && (p.cashFlowEntryId === cf.id || (cf.paymentRecordId && p.id === cf.paymentRecordId))
        );
        // Fallback match for legacy installments without cashFlowEntryId: same employeeId + date + amount
        if (hitIdx === -1 && cf.employeeId && sal.employeeId === cf.employeeId && !matchedSalary) {
          hitIdx = sal.payments.findIndex(
            p =>
              !p.isReversed &&
              p.paymentDate === cf.date &&
              Math.abs(round2(p.amount) - round2(cf.amount)) < 0.01
          );
        }
        if (hitIdx !== -1) {
          matchedSalary = true;
          const updatedPayments = sal.payments.map((p, i) =>
            i === hitIdx
              ? {
                  ...p,
                  isReversed: true,
                  reversedAt: now,
                  reversalReason: reason,
                  auditHistory: [auditEntry, ...(p.auditHistory || [])],
                }
              : p
          );
          return recalculateSalaryPaymentFromInstallments({ ...sal, payments: updatedPayments });
        }
      }
      // Case B: Legacy flat SalaryPayment matched via referenceId / sourceDocId
      if (sal.id === cf.sourceDocId || sal.id === cf.referenceId) {
        matchedSalary = true;
        return {
          ...sal,
          netPaid: 0,
          status: 'pending' as const,
          notes: `${sal.notes ? `${sal.notes} | ` : ''}[VOIDED ${todayLocal()}: ${reason}]`,
        };
      }
      return sal;
    });
  }

  // 6. Loans & EMI Payment reversal
  const linkedLoanPay = nextLoanPayments.find(
    lp =>
      !lp.isReversed &&
      (lp.principalCashFlowId === cf.id ||
        lp.interestCashFlowId === cf.id ||
        (cf.loanPaymentId && lp.id === cf.loanPaymentId))
  );
  if (linkedLoanPay) {
    if (linkedLoanPay.principalCashFlowId) cfIdsToVoid.add(linkedLoanPay.principalCashFlowId);
    if (linkedLoanPay.interestCashFlowId) cfIdsToVoid.add(linkedLoanPay.interestCashFlowId);
    nextLoanPayments = nextLoanPayments.map(lp =>
      lp.id === linkedLoanPay.id ? { ...lp, isReversed: true } : lp
    );
    nextLoans = nextLoans.map(l =>
      l.id === linkedLoanPay.loanId ? recalculateLoanAccountFromPayments(l, nextLoanPayments) : l
    );
  }

  // 7. Savings Transaction reversal
  const linkedSavingsTx = nextSavingsTx.find(t => !t.isReversed && t.cashFlowEntryId === cf.id);
  if (linkedSavingsTx) {
    nextSavingsTx = nextSavingsTx.map(t =>
      t.id === linkedSavingsTx.id ? { ...t, isReversed: true } : t
    );
    nextSavingsAccounts = nextSavingsAccounts.map(acc =>
      acc.id === linkedSavingsTx.savingsAccountId
        ? recalculateSavingsAccountFromTransactions(acc, nextSavingsTx)
        : acc
    );
  }

  // 8. Investment Transaction reversal
  const linkedInvTx = nextInvestmentTx.find(t => !t.isReversed && t.cashFlowEntryId === cf.id);
  if (linkedInvTx) {
    nextInvestmentTx = nextInvestmentTx.map(t =>
      t.id === linkedInvTx.id ? { ...t, isReversed: true } : t
    );
    nextInvestments = nextInvestments.map(inv => {
      if (inv.id !== linkedInvTx.investmentId) return inv;
      const activeTxs = nextInvestmentTx.filter(t => !t.isReversed && t.investmentId === inv.id);
      const investedAmount = round2(
        activeTxs.reduce((sum, t) => {
          if (t.type === 'initial' || t.type === 'add_capital') return sum + (Number(t.amount) || 0);
          if (t.type === 'withdrawal') return Math.max(0, sum - (Number(t.amount) || 0));
          return sum;
        }, 0)
      );
      return { ...inv, investedAmount, updatedAt: now };
    });
  }

  // 9. Mark CashFlow entry (and paired sibling leg if any) as reversed BEFORE recalculating bills/invoices
  nextCashFlow = nextCashFlow.map(entry =>
    cfIdsToVoid.has(entry.id)
      ? {
          ...entry,
          isReversed: true,
          reversedAt: now,
          reversalReason: reason,
          reversedBy: performedBy,
          reversedTransactionId: revId,
          previousAmount: round2(Number(entry.amount) || 0),
          updatedAt: now,
          updatedBy: performedBy,
          auditHistory: [auditEntry, ...(entry.auditHistory || [])],
        }
      : entry
  );

  // 10. Recalculate EVERY affected Vendor Bill & Invoice directly from active transaction records!
  if (affectedVendorBillIds.size > 0) {
    nextVendorBills = nextVendorBills.map(b =>
      affectedVendorBillIds.has(b.id)
        ? recalculateVendorBillFromRecords(b, nextVendorPayments, nextCashFlow)
        : b
    );
  }

  if (affectedInvoiceIds.size > 0) {
    nextInvoices = nextInvoices.map(inv =>
      affectedInvoiceIds.has(inv.id)
        ? recalculateInvoiceFromRecords(inv, nextInvoicePayments, nextCashFlow)
        : inv
    );
  }

  return {
    snapshot: {
      ...snapshot,
      cashFlow: nextCashFlow,
      vendorBills: nextVendorBills,
      vendorPayments: nextVendorPayments,
      vendorPaymentAllocations: nextVendorAllocations,
      invoices: nextInvoices,
      invoicePayments: nextInvoicePayments,
      customerPaymentAllocations: nextCustomerAllocations,
      moneyLentRecords: nextMoneyLent,
      moneyLentRepayments: nextMoneyLentRepayments,
      salaryPayments: nextSalaryPayments,
      loans: nextLoans,
      loanPayments: nextLoanPayments,
      savingsAccounts: nextSavingsAccounts,
      savingsTransactions: nextSavingsTx,
      investments: nextInvestments,
      investmentTransactions: nextInvestmentTx,
    },
    auditEntry,
    affectedInvoiceIds: Array.from(affectedInvoiceIds),
    affectedVendorBillIds: Array.from(affectedVendorBillIds),
    summaryMessage: `Voided ₹${round2(cf.amount).toLocaleString('en-IN')} transaction and recalculated all linked balances.`,
  };
}

/**
 * CENTRAL EDIT ENGINE
 *
 * Edits an existing Money In, Money Out, Expense, or Transfer transaction IN-PLACE:
 *  - Preserves original document IDs (ZERO duplicate records).
 *  - Reverses old financial effects (old account, old vendor/customer, old bill/invoice allocations).
 *  - Applies corrected values cleanly.
 *  - Recalculates source/destination Cash & Bank balances, Vendor/Customer outstanding & advances,
 *    Purchase Bill & Invoice paid amounts, Salary totals, and Money Lending balances.
 *  - Appends a structured FinancialAuditEntry recording previous vs corrected values.
 */
export function editCashFlowTransactionTx(
  snapshot: FinancialSnapshot,
  cashFlowId: string,
  input: EditCashFlowTransactionInput
): TransactionEngineResult {
  const existing = snapshot.cashFlow.find(e => e.id === cashFlowId);
  if (!existing) {
    throw new Error('Transaction not found.');
  }
  if (existing.isReversed) {
    throw new Error('Voided transactions cannot be edited.');
  }

  const performedBy = input.performedBy || 'CRM User';
  const editReason = (input.editReason || '').trim() || 'Transaction details corrected';
  const now = new Date().toISOString();

  // Delegate Money Lending Loan Given edits to editLoanGivenTx
  if (existing.accountingNature === 'loan_given' || (existing.sourceModule === 'lending' && existing.type === 'expense')) {
    const loan = snapshot.moneyLentRecords.find(
      l => l.cashFlowEntryId === existing.id || (existing.moneyLentId && l.id === existing.moneyLentId)
    );
    if (loan) {
      const loanRes = editLoanGivenTx(
        snapshot.moneyLentRecords,
        snapshot.moneyLentRepayments,
        snapshot.cashFlow,
        {
          loanId: loan.id,
          contactId: input.contactId ?? loan.contactId,
          personName: input.payeeOrCustomer ?? loan.personName,
          mobileNumber: input.contactPhone ?? loan.mobileNumber,
          contactType: input.contactType ?? loan.contactType,
          amountGiven: input.amount ?? loan.amountGiven,
          dateGiven: input.date ?? loan.dateGiven,
          paymentMode: input.paymentMode ?? loan.paymentMode,
          paymentModeChoice: input.paymentModeChoice ?? loan.paymentModeChoice,
          accountType: input.accountType ?? loan.accountType,
          bankAccountId: input.bankAccountId ?? loan.bankAccountId,
          bankAccountName: input.bankAccountName ?? loan.bankAccountName,
          transactionRef: input.referenceNumber ?? loan.transactionRef,
          reason: input.paymentReason ?? loan.reason,
          notes: input.notes ?? loan.notes,
          editedBy: performedBy,
        }
      );
      const auditEntry: FinancialAuditEntry = {
        id: uid('aud'),
        originalTransactionId: existing.id,
        action: 'edit',
        reason: editReason,
        previousAmount: round2(existing.amount),
        correctedAmount: round2(loanRes.record.amountGiven),
        timestamp: now,
        performedBy,
      };
      return {
        snapshot: {
          ...snapshot,
          cashFlow: loanRes.cashFlow,
          moneyLentRecords: loanRes.moneyLentRecords,
          moneyLentRepayments: loanRes.moneyLentRepayments,
        },
        auditEntry,
        affectedInvoiceIds: [],
        affectedVendorBillIds: [],
        summaryMessage: `Updated Loan Given for ${loanRes.record.personName} to ₹${loanRes.record.amountGiven.toLocaleString('en-IN')}.`,
      };
    }
  }

  // Delegate Money Lending Return edits to editLoanRepaymentTx
  const linkedRepay = snapshot.moneyLentRepayments.find(
    r =>
      !r.isReversed &&
      (r.principalCashFlowId === existing.id ||
        r.interestCashFlowId === existing.id ||
        (existing.moneyLentRepaymentId && r.id === existing.moneyLentRepaymentId))
  );
  if (linkedRepay) {
    const isInterestLeg = linkedRepay.interestCashFlowId === existing.id && linkedRepay.principalCashFlowId !== existing.id;
    const repRes = editLoanRepaymentTx(
      snapshot.moneyLentRecords,
      snapshot.moneyLentRepayments,
      snapshot.cashFlow,
      {
        repaymentId: linkedRepay.id,
        date: input.date ?? linkedRepay.date,
        principalReturned: isInterestLeg ? linkedRepay.principalReturned : (input.amount ?? linkedRepay.principalReturned),
        interestReceived: isInterestLeg ? (input.amount ?? linkedRepay.interestReceived) : linkedRepay.interestReceived,
        paymentMode: input.paymentMode ?? linkedRepay.paymentMode,
        paymentModeChoice: input.paymentModeChoice ?? linkedRepay.paymentModeChoice,
        accountType: input.accountType ?? linkedRepay.accountType,
        bankAccountId: input.bankAccountId ?? linkedRepay.bankAccountId,
        bankAccountName: input.bankAccountName ?? linkedRepay.bankAccountName,
        transactionRef: input.referenceNumber ?? linkedRepay.transactionRef,
        notes: input.notes ?? linkedRepay.notes,
        editedBy: performedBy,
      }
    );
    const auditEntry: FinancialAuditEntry = {
      id: uid('aud'),
      originalTransactionId: existing.id,
      action: 'edit',
      reason: editReason,
      previousAmount: round2(existing.amount),
      correctedAmount: round2(input.amount ?? existing.amount),
      timestamp: now,
      performedBy,
    };
    return {
      snapshot: {
        ...snapshot,
        cashFlow: repRes.cashFlow,
        moneyLentRecords: repRes.moneyLentRecords,
        moneyLentRepayments: repRes.moneyLentRepayments,
      },
      auditEntry,
      affectedInvoiceIds: [],
      affectedVendorBillIds: [],
      summaryMessage: `Updated loan collection for ${repRes.loan.personName}.`,
    };
  }

  const nextAmount = input.amount !== undefined ? round2(Number(input.amount) || 0) : round2(existing.amount);
  if (nextAmount <= 0) {
    throw new Error('Transaction amount must be greater than ₹0.');
  }

  const nextDate = input.date || existing.date;
  const nextAccountType: PaymentAccountType =
    input.accountType ?? existing.accountType ?? (existing.paymentMode === 'cash' ? 'cash' : 'bank');
  const nextBankId = nextAccountType === 'bank' ? (input.bankAccountId ?? existing.bankAccountId) : undefined;
  if (nextAccountType === 'bank' && !nextBankId) {
    throw new Error('Please select a Bank Account for Bank / UPI transactions.');
  }

  const nextMode: PaymentMode = input.paymentMode ?? existing.paymentMode;
  const nextModeChoice: PaymentModeChoice | undefined = input.paymentModeChoice ?? existing.paymentModeChoice;
  const nextRef = input.referenceNumber !== undefined ? (input.referenceNumber.trim() || undefined) : existing.referenceNumber;
  const nextNotes = input.notes !== undefined ? (input.notes.trim() || undefined) : existing.notes;
  const nextReason = input.paymentReason !== undefined ? (input.paymentReason.trim() || existing.paymentReason) : existing.paymentReason;
  const nextCategory = input.category ?? input.categoryName ?? existing.category;
  const nextCategoryId = input.categoryId !== undefined ? input.categoryId : existing.categoryId;
  const nextSubcategory = input.subcategory !== undefined ? (input.subcategory || undefined) : existing.subcategory;
  const nextSubcategoryId = input.subcategoryId !== undefined ? (input.subcategoryId || undefined) : existing.subcategoryId;
  const nextSecondSub = input.secondSubcategory !== undefined ? (input.secondSubcategory || undefined) : existing.secondSubcategory;
  const nextSecondSubId = input.secondSubcategoryId !== undefined ? (input.secondSubcategoryId || undefined) : existing.secondSubcategoryId;

  const nextVendorId = input.vendorId !== undefined ? (input.vendorId || undefined) : existing.vendorId;
  const nextCustomerId = input.customerId !== undefined ? (input.customerId || undefined) : existing.customerId;
  const nextEmployeeId = input.employeeId !== undefined ? (input.employeeId || undefined) : existing.employeeId;
  const nextContactId = input.contactId !== undefined ? (input.contactId || undefined) : (nextVendorId || nextCustomerId || nextEmployeeId || existing.contactId);
  const nextContactType = input.contactType ?? existing.contactType;
  const nextContactPhone = input.contactPhone !== undefined ? (input.contactPhone.trim() || undefined) : existing.contactPhone;

  const resolvedVendor = nextVendorId ? snapshot.vendors.find(v => v.id === nextVendorId) : undefined;
  const resolvedCustomer = nextCustomerId ? snapshot.customers.find(c => c.id === nextCustomerId) : undefined;
  const nextPayee =
    input.payeeOrCustomer !== undefined
      ? (input.payeeOrCustomer.trim() || resolvedVendor?.name || resolvedCustomer?.name || undefined)
      : (resolvedVendor?.name || resolvedCustomer?.name || existing.payeeOrCustomer);

  // Transfer destination validation
  let nextToAccountType = existing.toAccountType;
  let nextToBankId = existing.toBankAccountId;
  let nextTransferType = existing.transferType;
  if (existing.type === 'transfer' || existing.isTransfer) {
    nextToAccountType = input.toAccountType ?? existing.toAccountType ?? 'bank';
    nextToBankId = nextToAccountType === 'bank' ? (input.toBankAccountId ?? existing.toBankAccountId) : undefined;
    if (nextToAccountType === 'bank' && !nextToBankId) {
      throw new Error('Please select a destination Bank Account for transfer.');
    }
    if (nextAccountType === 'cash' && nextToAccountType === 'cash') {
      throw new Error('Source and destination accounts cannot both be Cash.');
    }
    if (nextAccountType === 'bank' && nextToAccountType === 'bank' && nextBankId === nextToBankId) {
      throw new Error('Source and destination bank accounts cannot be the same.');
    }
    nextTransferType =
      nextAccountType === 'cash' && nextToAccountType === 'bank'
        ? 'cash_to_bank'
        : nextAccountType === 'bank' && nextToAccountType === 'cash'
          ? 'bank_to_cash'
          : 'bank_to_bank';
  }

  // Build structured audit diff
  const changes: FinancialAuditChange[] = [];
  const pushChange = (field: string, beforeVal: unknown, afterVal: unknown) => {
    const b = String(beforeVal ?? '—');
    const a = String(afterVal ?? '—');
    if (b !== a) changes.push({ field, before: b, after: a });
  };
  const bankNameOf = (accType?: string, bId?: string) => {
    if (accType === 'cash') return 'Cash Account';
    const b = snapshot.bankAccounts.find(x => x.id === bId);
    return b ? b.bankName : (bId || 'Bank');
  };

  pushChange('Date', existing.date, nextDate);
  pushChange('Amount', `₹${round2(existing.amount)}`, `₹${nextAmount}`);
  pushChange('Payee / Contact', existing.payeeOrCustomer || '—', nextPayee || '—');
  pushChange('Payment Mode', existing.paymentMode, nextMode);
  pushChange('Account', bankNameOf(existing.accountType, existing.bankAccountId), bankNameOf(nextAccountType, nextBankId));
  if (existing.type === 'transfer' || existing.isTransfer) {
    pushChange('To Account', bankNameOf(existing.toAccountType, existing.toBankAccountId), bankNameOf(nextToAccountType, nextToBankId));
  }
  pushChange('Category', existing.category, nextCategory);
  pushChange('Payment Reason', existing.paymentReason || '—', nextReason || '—');
  pushChange('Reference #', existing.referenceNumber || '—', nextRef || '—');
  pushChange('Remarks', existing.notes || '—', nextNotes || '—');

  const auditEntry: FinancialAuditEntry = {
    id: uid('aud'),
    originalTransactionId: existing.id,
    action: 'edit',
    reason: editReason,
    previousAmount: round2(existing.amount),
    correctedAmount: nextAmount,
    timestamp: now,
    performedBy,
    changes,
  };

  let nextCashFlow = [...snapshot.cashFlow];
  let nextVendorBills = [...snapshot.vendorBills];
  let nextVendorPayments = [...snapshot.vendorPayments];
  let nextVendorAllocations = [...snapshot.vendorPaymentAllocations];
  let nextInvoices = [...snapshot.invoices];
  let nextInvoicePayments = [...snapshot.invoicePayments];
  let nextCustomerAllocations = [...snapshot.customerPaymentAllocations];
  let nextSalaryPayments = [...snapshot.salaryPayments];
  let nextLoans = [...snapshot.loans];
  let nextLoanPayments = [...snapshot.loanPayments];
  let nextSavingsAccounts = [...snapshot.savingsAccounts];
  let nextSavingsTx = [...snapshot.savingsTransactions];

  const affectedVendorBillIds = new Set<string>();
  const affectedInvoiceIds = new Set<string>();

  const targetBankObj = nextBankId ? snapshot.bankAccounts.find(b => b.id === nextBankId) : undefined;
  const resolvedBankName = input.bankAccountName || targetBankObj?.bankName;

  // --------------------------------------------------------------------------
  // BRANCH 1: VENDOR MONEY OUT EDIT (Multi-bill, Single-bill, or Unallocated Vendor Advance)
  // --------------------------------------------------------------------------
  const existingVendorAlloc = findLinkedVendorAllocation(existing, nextVendorAllocations);
  const existingStandaloneVps = existingVendorAlloc
    ? []
    : nextVendorPayments.filter(
        vp =>
          !vp.isReversed &&
          (vp.cashFlowEntryId === existing.id ||
            (existing.paymentRecordId && vp.id === existing.paymentRecordId) ||
            (existing.sourceModule === 'vendor' && existing.sourceDocId && vp.id === existing.sourceDocId))
      );

  const isVendorOutflow =
    existing.type === 'expense' &&
    !existing.isTransfer &&
    (Boolean(existingVendorAlloc) ||
      existingStandaloneVps.length > 0 ||
      Boolean(nextVendorId) ||
      input.vendorBillAllocations !== undefined ||
      existing.moneyOutTxType === 'vendor_payment' ||
      existing.sourceModule === 'vendor');

  let updatedDesc = input.description !== undefined ? input.description.trim() : existing.description;
  let nextVendorBillIdField = existing.vendorBillId;
  let nextInvoiceNumberField = existing.invoiceNumber;
  let nextReferenceIdField = existing.referenceId;
  let nextSourceModule = existing.sourceModule;
  let nextSourceDocId = existing.sourceDocId;

  if (isVendorOutflow && (nextVendorId || existingVendorAlloc || existingStandaloneVps.length > 0)) {
    // Track all previously affected bills before modifying allocations
    if (existingVendorAlloc) {
      existingVendorAlloc.allocations.forEach(a => affectedVendorBillIds.add(a.vendorBillId));
    }
    existingStandaloneVps.forEach(vp => {
      if (vp.vendorBillId) affectedVendorBillIds.add(vp.vendorBillId);
    });
    if (existing.vendorBillId) affectedVendorBillIds.add(existing.vendorBillId);

    // Check if any later advance-adjustment records sourced from this allocation exist
    const existingAdvAdjustments = existingVendorAlloc
      ? nextVendorPayments.filter(
          vp => !vp.isReversed && vp.isAdvanceAllocation && vp.sourceAdvanceId === existingVendorAlloc.id
        )
      : [];
    const alreadyAdvanceAdjustedTotal = round2(
      existingAdvAdjustments.reduce((s, vp) => s + (Number(vp.amount) || 0), 0)
    );

    // Determine desired bill allocations:
    //  - If caller explicitly passed `vendorBillAllocations`, use them (can be [] for Vendor Advance).
    //  - Otherwise preserve existing bill allocations scaled/capped safely to `nextAmount`.
    let targetAllocItems: { vendorBillId: string; amount: number }[] = [];
    if (input.vendorBillAllocations !== undefined) {
      targetAllocItems = input.vendorBillAllocations
        .map(a => ({ vendorBillId: a.vendorBillId, amount: round2(Number(a.amount) || 0) }))
        .filter(a => a.amount > 0.009);
    } else if (existingVendorAlloc) {
      let remainingBudget = round2(Math.max(0, nextAmount - alreadyAdvanceAdjustedTotal));
      for (const item of existingVendorAlloc.allocations) {
        if (remainingBudget <= 0.009) break;
        const amt = round2(Math.min(item.amount, remainingBudget));
        if (amt > 0.009) {
          targetAllocItems.push({ vendorBillId: item.vendorBillId, amount: amt });
          remainingBudget = round2(remainingBudget - amt);
        }
      }
    } else if (existingStandaloneVps.length > 0) {
      let remainingBudget = nextAmount;
      for (const vp of existingStandaloneVps) {
        if (!vp.vendorBillId || remainingBudget <= 0.009) continue;
        const amt = round2(Math.min(vp.amount, remainingBudget));
        if (amt > 0.009) {
          targetAllocItems.push({ vendorBillId: vp.vendorBillId, amount: amt });
          remainingBudget = round2(remainingBudget - amt);
        }
      }
    }

    const directAllocatedSum = round2(targetAllocItems.reduce((s, a) => s + a.amount, 0));
    if (directAllocatedSum + alreadyAdvanceAdjustedTotal > nextAmount + 0.01) {
      throw new Error(
        `Allocated purchase bill total (₹${round2(directAllocatedSum + alreadyAdvanceAdjustedTotal).toLocaleString('en-IN')}) cannot exceed corrected payment amount (₹${nextAmount.toLocaleString('en-IN')}).`
      );
    }

    // Remove/replace old direct child VendorPaymentRecords for this transaction (keep any advance-adjustments intact!)
    const targetAllocId = existingVendorAlloc?.id || uid('valloc');
    nextVendorPayments = nextVendorPayments.filter(vp => {
      if (vp.isAdvanceAllocation && vp.sourceAdvanceId === targetAllocId) return true;
      if (existingVendorAlloc && vp.allocationId === existingVendorAlloc.id && !vp.isAdvanceAllocation) return false;
      if (existingStandaloneVps.some(s => s.id === vp.id)) return false;
      return true;
    });

    // Validate against each bill's remaining capacity (after stripping old payments from THIS transaction)
    const cleanAllocItems: VendorPaymentAllocationItem[] = [];
    for (const item of targetAllocItems) {
      const bill = nextVendorBills.find(b => b.id === item.vendorBillId);
      if (!bill) throw new Error('Selected purchase bill was not found.');
      const tempCashFlowWithoutThis = nextCashFlow.filter(c => c.id !== existing.id);
      const baseBill = recalculateVendorBillFromRecords(bill, nextVendorPayments, tempCashFlowWithoutThis);
      const dueWithoutThis = round2(Math.max(0, baseBill.totalAmount - baseBill.paidAmount));
      if (item.amount > dueWithoutThis + 0.01) {
        throw new Error(
          `Allocation ₹${item.amount.toLocaleString('en-IN')} exceeds available balance ₹${dueWithoutThis.toLocaleString('en-IN')} on bill ${bill.invoiceNumber}.`
        );
      }
      affectedVendorBillIds.add(bill.id);
      cleanAllocItems.push({
        vendorBillId: bill.id,
        vendorBillNumber: bill.invoiceNumber,
        amount: item.amount,
      });
    }

    const totalAllocatedAll = round2(directAllocatedSum + alreadyAdvanceAdjustedTotal);
    const nextUnallocated = round2(Math.max(0, nextAmount - totalAllocatedAll));
    const finalVendorName = resolvedVendor?.name || nextPayee || existingVendorAlloc?.vendorName || 'Vendor';

    const newChildRecords: VendorPaymentRecord[] = cleanAllocItems.map((a, idx) => ({
      id: uid(`vpay${idx}`),
      vendorBillId: a.vendorBillId,
      vendorBillNumber: a.vendorBillNumber,
      vendorId: nextVendorId,
      vendorName: finalVendorName,
      amount: a.amount,
      date: nextDate,
      paymentMode: nextMode,
      paymentModeChoice: nextModeChoice,
      accountType: nextAccountType,
      bankAccountId: nextBankId,
      bankAccountName: resolvedBankName,
      transactionRef: nextRef,
      notes: nextNotes,
      isAdvance: false,
      allocationId: targetAllocId,
      cashFlowEntryId: existing.id,
      createdBy: existing.createdBy || performedBy,
      createdAt: existing.createdAt || now,
    }));

    nextVendorPayments = [...newChildRecords, ...nextVendorPayments];

    const updatedAlloc: VendorPaymentAllocation = {
      id: targetAllocId,
      uniqueSourceKey: existingVendorAlloc?.uniqueSourceKey || existing.uniqueSourceKey,
      vendorId: nextVendorId,
      vendorName: finalVendorName,
      vendorPhone: resolvedVendor?.phone || nextContactPhone || existingVendorAlloc?.vendorPhone,
      totalAmount: nextAmount,
      allocatedTotal: totalAllocatedAll,
      unallocatedAmount: nextUnallocated,
      date: nextDate,
      paymentMode: nextMode,
      paymentModeChoice: nextModeChoice,
      accountType: nextAccountType,
      bankAccountId: nextBankId,
      bankAccountName: resolvedBankName,
      transactionRef: nextRef,
      notes: nextNotes,
      allocations: [
        ...cleanAllocItems,
        ...existingAdvAdjustments.map(vp => ({
          vendorBillId: vp.vendorBillId,
          vendorBillNumber: vp.vendorBillNumber || vp.vendorBillId,
          amount: round2(vp.amount),
        })),
      ],
      cashFlowEntryId: existing.id,
      isReversed: false,
      auditHistory: [auditEntry, ...(existingVendorAlloc?.auditHistory || [])],
      createdBy: existingVendorAlloc?.createdBy || existing.createdBy || performedBy,
      createdAt: existingVendorAlloc?.createdAt || existing.createdAt || now,
      updatedAt: now,
    };

    if (existingVendorAlloc) {
      nextVendorAllocations = nextVendorAllocations.map(a =>
        a.id === existingVendorAlloc.id ? updatedAlloc : a
      );
    } else {
      nextVendorAllocations = [updatedAlloc, ...nextVendorAllocations];
    }

    nextVendorBillIdField = cleanAllocItems.length === 1 ? cleanAllocItems[0].vendorBillId : undefined;
    nextInvoiceNumberField = cleanAllocItems.length === 1 ? cleanAllocItems[0].vendorBillNumber : undefined;
    nextReferenceIdField = cleanAllocItems.length === 1 ? cleanAllocItems[0].vendorBillId : (nextVendorId || targetAllocId);
    nextSourceModule = 'vendor';
    nextSourceDocId = targetAllocId;

    if (input.description === undefined || !input.description.trim()) {
      const billSummaryText =
        cleanAllocItems.length > 0
          ? cleanAllocItems.map(a => `${a.vendorBillNumber} (₹${a.amount})`).join(', ')
          : 'Vendor Advance';
      updatedDesc = `Vendor Payment: ${finalVendorName} [${billSummaryText}]${nextUnallocated > 0 && cleanAllocItems.length > 0 ? ` + Vendor Advance ₹${nextUnallocated}` : ''}`;
    }
  }

  // --------------------------------------------------------------------------
  // BRANCH 2: CUSTOMER MONEY IN EDIT (Multi-invoice, Single-invoice, or Customer Advance)
  // --------------------------------------------------------------------------
  const existingCustomerAlloc = findLinkedCustomerAllocation(existing, nextCustomerAllocations);
  const existingStandaloneIps = existingCustomerAlloc
    ? []
    : nextInvoicePayments.filter(
        ip =>
          !ip.isReversed &&
          (ip.cashFlowEntryId === existing.id ||
            (existing.paymentRecordId && ip.id === existing.paymentRecordId))
      );

  const isCustomerInflow =
    existing.type === 'income' &&
    !existing.isTransfer &&
    (Boolean(existingCustomerAlloc) ||
      existingStandaloneIps.length > 0 ||
      Boolean(nextCustomerId) ||
      input.customerInvoiceAllocations !== undefined);

  let nextInvoiceIdField = existing.invoiceId;
  if (isCustomerInflow && (nextCustomerId || existingCustomerAlloc || existingStandaloneIps.length > 0)) {
    if (existingCustomerAlloc) {
      existingCustomerAlloc.allocations.forEach(a => affectedInvoiceIds.add(a.invoiceId));
    }
    existingStandaloneIps.forEach(ip => {
      if (ip.invoiceId) affectedInvoiceIds.add(ip.invoiceId);
    });
    if (existing.invoiceId) affectedInvoiceIds.add(existing.invoiceId);

    const existingAdvAppliedIps = existingCustomerAlloc
      ? nextInvoicePayments.filter(
          ip => !ip.isReversed && ip.isAdvanceAllocation && ip.sourceAllocationId === existingCustomerAlloc.id
        )
      : existingStandaloneIps.length === 1
        ? nextInvoicePayments.filter(
            ip => !ip.isReversed && ip.isAdvanceAllocation && ip.sourceAdvanceId === existingStandaloneIps[0].id
          )
        : [];
    const alreadyAdvAppliedTotal = round2(existingAdvAppliedIps.reduce((s, ip) => s + (Number(ip.amount) || 0), 0));

    let targetInvItems: { invoiceId: string; amount: number }[] = [];
    if (input.customerInvoiceAllocations !== undefined) {
      targetInvItems = input.customerInvoiceAllocations
        .map(a => ({ invoiceId: a.invoiceId, amount: round2(Number(a.amount) || 0) }))
        .filter(a => a.amount > 0.009);
    } else if (existingCustomerAlloc) {
      let rem = round2(Math.max(0, nextAmount - alreadyAdvAppliedTotal));
      for (const a of existingCustomerAlloc.allocations) {
        if (rem <= 0.009) break;
        const amt = round2(Math.min(a.amount, rem));
        if (amt > 0.009) {
          targetInvItems.push({ invoiceId: a.invoiceId, amount: amt });
          rem = round2(rem - amt);
        }
      }
    } else if (existingStandaloneIps.length > 0) {
      let rem = round2(Math.max(0, nextAmount - alreadyAdvAppliedTotal));
      for (const ip of existingStandaloneIps) {
        if (!ip.invoiceId || rem <= 0.009) continue;
        const amt = round2(Math.min(ip.amount, rem));
        if (amt > 0.009) {
          targetInvItems.push({ invoiceId: ip.invoiceId, amount: amt });
          rem = round2(rem - amt);
        }
      }
    }

    const directInvSum = round2(targetInvItems.reduce((s, a) => s + a.amount, 0));
    if (directInvSum + alreadyAdvAppliedTotal > nextAmount + 0.01) {
      throw new Error(
        `Allocated invoice total (₹${round2(directInvSum + alreadyAdvAppliedTotal).toLocaleString('en-IN')}) cannot exceed received amount (₹${nextAmount.toLocaleString('en-IN')}).`
      );
    }

    const targetAllocId = existingCustomerAlloc?.id || uid('calloc');
    nextInvoicePayments = nextInvoicePayments.filter(ip => {
      if (ip.isAdvanceAllocation && existingCustomerAlloc && ip.sourceAllocationId === existingCustomerAlloc.id) return true;
      if (existingCustomerAlloc && ip.allocationId === existingCustomerAlloc.id && !ip.isAdvanceAllocation) return false;
      if (existingStandaloneIps.some(s => s.id === ip.id)) return false;
      return true;
    });

    const cleanInvAllocItems: CustomerPaymentAllocationItem[] = [];
    for (const item of targetInvItems) {
      const inv = nextInvoices.find(i => i.id === item.invoiceId);
      if (!inv) throw new Error('Selected invoice was not found.');
      const tempCashFlowWithoutThis = nextCashFlow.filter(c => c.id !== existing.id);
      const baseInv = recalculateInvoiceFromRecords(inv, nextInvoicePayments, tempCashFlowWithoutThis);
      const dueWithoutThis = round2(Math.max(0, baseInv.grandTotal - baseInv.paidAmount));
      if (item.amount > dueWithoutThis + 0.01) {
        throw new Error(
          `Allocation ₹${item.amount.toLocaleString('en-IN')} exceeds balance ₹${dueWithoutThis.toLocaleString('en-IN')} on invoice ${inv.invoiceNumber}.`
        );
      }
      affectedInvoiceIds.add(inv.id);
      cleanInvAllocItems.push({
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        amount: item.amount,
      });
    }

    const totalAllocatedAll = round2(directInvSum + alreadyAdvAppliedTotal);
    const nextUnallocated = round2(Math.max(0, nextAmount - totalAllocatedAll));
    const finalCustomerName = resolvedCustomer?.name || nextPayee || existingCustomerAlloc?.customerName || 'Customer';
    const finalCustomerId = nextCustomerId || existingCustomerAlloc?.customerId || existingStandaloneIps[0]?.customerId || '';
    const finalCustomerPhone = resolvedCustomer?.phone || nextContactPhone || existingCustomerAlloc?.customerPhone;

    const newChildIps: InvoicePaymentRecord[] = cleanInvAllocItems.map((a, idx) => ({
      id: uid(`ipay${idx}`),
      paymentReference: nextRef || `PAY-${Date.now().toString().slice(-6)}`,
      invoiceId: a.invoiceId,
      invoiceNumber: a.invoiceNumber,
      jobCardId: existing.jobCardId,
      customerId: finalCustomerId,
      customerName: finalCustomerName,
      customerPhone: finalCustomerPhone,
      amount: a.amount,
      date: nextDate,
      paymentMode: nextMode,
      paymentModeChoice: nextModeChoice,
      accountType: nextAccountType,
      bankAccountId: nextBankId,
      bankAccountName: resolvedBankName,
      transactionRef: nextRef,
      notes: nextNotes,
      isAdvance: false,
      allocationId: targetAllocId,
      cashFlowEntryId: existing.id,
      createdBy: existing.createdBy || performedBy,
      createdAt: existing.createdAt || now,
    }));

    nextInvoicePayments = [...newChildIps, ...nextInvoicePayments];

    const updatedCAlloc: CustomerPaymentAllocation = {
      id: targetAllocId,
      uniqueSourceKey: existingCustomerAlloc?.uniqueSourceKey || existing.uniqueSourceKey,
      customerId: finalCustomerId,
      customerName: finalCustomerName,
      customerPhone: finalCustomerPhone,
      jobCardId: existing.jobCardId,
      totalAmount: nextAmount,
      allocatedTotal: totalAllocatedAll,
      unallocatedAmount: nextUnallocated,
      date: nextDate,
      paymentMode: nextMode,
      accountType: nextAccountType,
      bankAccountId: nextBankId,
      bankAccountName: resolvedBankName,
      transactionRef: nextRef,
      notes: nextNotes,
      allocations: [
        ...cleanInvAllocItems,
        ...existingAdvAppliedIps
          .filter(ip => ip.invoiceId)
          .map(ip => ({
            invoiceId: ip.invoiceId!,
            invoiceNumber: ip.invoiceNumber || ip.invoiceId!,
            amount: round2(ip.amount),
          })),
      ],
      cashFlowEntryId: existing.id,
      isReversed: false,
      auditHistory: [auditEntry, ...(existingCustomerAlloc?.auditHistory || [])],
      createdBy: existingCustomerAlloc?.createdBy || existing.createdBy || performedBy,
      createdAt: existingCustomerAlloc?.createdAt || existing.createdAt || now,
      updatedAt: now,
    };

    if (existingCustomerAlloc) {
      nextCustomerAllocations = nextCustomerAllocations.map(a =>
        a.id === existingCustomerAlloc.id ? updatedCAlloc : a
      );
    } else {
      nextCustomerAllocations = [updatedCAlloc, ...nextCustomerAllocations];
    }

    nextInvoiceIdField = cleanInvAllocItems.length === 1 ? cleanInvAllocItems[0].invoiceId : undefined;
    nextInvoiceNumberField = cleanInvAllocItems.length === 1 ? cleanInvAllocItems[0].invoiceNumber : undefined;
    nextReferenceIdField = cleanInvAllocItems.length === 1 ? cleanInvAllocItems[0].invoiceId : (finalCustomerId || targetAllocId);
    nextSourceModule = 'customer';
    nextSourceDocId = targetAllocId;

    if (input.description === undefined || !input.description.trim()) {
      const invSummary =
        cleanInvAllocItems.length > 0
          ? cleanInvAllocItems.map(a => `${a.invoiceNumber} (₹${a.amount})`).join(', ')
          : 'Customer Advance';
      updatedDesc = `Customer Payment: ${finalCustomerName} [${invSummary}]${nextUnallocated > 0 && cleanInvAllocItems.length > 0 ? ` + Advance ₹${nextUnallocated}` : ''}`;
    }
  }

  // --------------------------------------------------------------------------
  // BRANCH 3: SALARY INSTALLMENT SYNC ON EDIT
  // --------------------------------------------------------------------------
  if (existing.sourceModule === 'salary' || existing.category === 'Salary & Staff Wages') {
    let matchedSal = false;
    nextSalaryPayments = nextSalaryPayments.map(sal => {
      if (sal.payments && sal.payments.length > 0) {
        let hitIdx = sal.payments.findIndex(
          p => !p.isReversed && (p.cashFlowEntryId === existing.id || (existing.paymentRecordId && p.id === existing.paymentRecordId))
        );
        if (hitIdx === -1 && existing.employeeId && sal.employeeId === existing.employeeId && !matchedSal) {
          hitIdx = sal.payments.findIndex(
            p => !p.isReversed && p.paymentDate === existing.date && Math.abs(round2(p.amount) - round2(existing.amount)) < 0.01
          );
        }
        if (hitIdx !== -1) {
          matchedSal = true;
          const updatedPayments = sal.payments.map((p, i) =>
            i === hitIdx
              ? {
                  ...p,
                  amount: nextAmount,
                  paymentDate: nextDate,
                  paymentMode: nextMode,
                  accountType: nextAccountType,
                  bankAccountId: nextBankId,
                  referenceNumber: nextRef,
                  notes: nextNotes,
                  cashFlowEntryId: existing.id,
                  auditHistory: [auditEntry, ...(p.auditHistory || [])],
                }
              : p
          );
          return recalculateSalaryPaymentFromInstallments({ ...sal, payments: updatedPayments });
        }
      }
      if (sal.id === existing.sourceDocId || sal.id === existing.referenceId) {
        matchedSal = true;
        return {
          ...sal,
          netPaid: nextAmount,
          paymentDate: nextDate,
          paymentMode: nextMode,
          referenceNumber: nextRef,
          notes: nextNotes,
        };
      }
      return sal;
    });
  }

  // --------------------------------------------------------------------------
  // BRANCH 4: LOAN PAYMENT / SAVINGS TX SYNC ON EDIT
  // --------------------------------------------------------------------------
  const linkedLoanPay = nextLoanPayments.find(
    lp => !lp.isReversed && (lp.principalCashFlowId === existing.id || lp.interestCashFlowId === existing.id)
  );
  if (linkedLoanPay) {
    const isInterest = linkedLoanPay.interestCashFlowId === existing.id && linkedLoanPay.principalCashFlowId !== existing.id;
    nextLoanPayments = nextLoanPayments.map(lp => {
      if (lp.id !== linkedLoanPay.id) return lp;
      const principalComponent = isInterest ? lp.principalComponent : nextAmount;
      const interestComponent = isInterest ? nextAmount : lp.interestComponent;
      return {
        ...lp,
        paymentDate: nextDate,
        principalComponent,
        interestComponent,
        totalPaid: round2(principalComponent + interestComponent + (Number(lp.chargesComponent) || 0)),
        paymentMode: nextMode,
        accountType: nextAccountType,
        bankAccountId: nextBankId,
        bankAccountName: resolvedBankName,
        transactionRef: nextRef,
        notes: nextNotes,
      };
    });
    nextLoans = nextLoans.map(l =>
      l.id === linkedLoanPay.loanId ? recalculateLoanAccountFromPayments(l, nextLoanPayments) : l
    );
  }

  const linkedSavTx = nextSavingsTx.find(t => !t.isReversed && t.cashFlowEntryId === existing.id);
  if (linkedSavTx) {
    nextSavingsTx = nextSavingsTx.map(t =>
      t.id === linkedSavTx.id
        ? {
            ...t,
            amount: nextAmount,
            date: nextDate,
            paymentMode: nextMode,
            accountType: nextAccountType,
            bankAccountId: nextBankId,
            transactionRef: nextRef,
            notes: nextNotes,
          }
        : t
    );
    nextSavingsAccounts = nextSavingsAccounts.map(acc =>
      acc.id === linkedSavTx.savingsAccountId
        ? recalculateSavingsAccountFromTransactions(acc, nextSavingsTx)
        : acc
    );
  }

  // --------------------------------------------------------------------------
  // UPDATE ORIGINAL CASHFLOW ENTRY IN-PLACE (ZERO DUPLICATES)
  // --------------------------------------------------------------------------
  const nextMoneyOutType =
    existing.type === 'expense' && !existing.isTransfer
      ? isVendorOutflow
        ? 'vendor_payment'
        : nextReason
          ? inferMoneyOutTxTypeFromReason(nextReason)
          : existing.moneyOutTxType
      : existing.moneyOutTxType;

  const updatedCashFlowEntry: CashFlowEntry = {
    ...existing,
    date: nextDate,
    amount: nextAmount,
    description: updatedDesc || existing.description,
    category: nextCategory,
    categoryId: nextCategoryId,
    categoryName: nextCategory,
    subcategory: nextSubcategory,
    subcategoryId: nextSubcategoryId,
    secondSubcategory: nextSecondSub,
    secondSubcategoryId: nextSecondSubId,
    paymentMode: nextMode,
    paymentModeChoice: nextModeChoice,
    accountType: nextAccountType,
    bankAccountId: nextBankId,
    toAccountType: nextToAccountType,
    toBankAccountId: nextToBankId,
    transferType: nextTransferType,
    referenceNumber: nextRef,
    referenceId: nextReferenceIdField,
    vendorId: nextVendorId,
    vendorBillId: nextVendorBillIdField,
    customerId: nextCustomerId,
    invoiceId: nextInvoiceIdField,
    invoiceNumber: nextInvoiceNumberField,
    employeeId: nextEmployeeId,
    contactId: nextContactId,
    contactType: nextContactType,
    contactPhone: nextContactPhone,
    payeeOrCustomer: nextPayee,
    paymentReason: nextReason,
    moneyOutTxType: nextMoneyOutType,
    sourceModule: nextSourceModule,
    sourceDocId: nextSourceDocId,
    notes: nextNotes,
    previousAmount: round2(existing.amount),
    updatedAt: now,
    updatedBy: performedBy,
    auditHistory: [auditEntry, ...(existing.auditHistory || [])],
  };

  nextCashFlow = nextCashFlow.map(e => (e.id === existing.id ? updatedCashFlowEntry : e));

  // Recalculate ALL affected Vendor Bills & Invoices from source-of-truth records!
  if (affectedVendorBillIds.size > 0) {
    nextVendorBills = nextVendorBills.map(b =>
      affectedVendorBillIds.has(b.id)
        ? recalculateVendorBillFromRecords(b, nextVendorPayments, nextCashFlow)
        : b
    );
  }
  if (affectedInvoiceIds.size > 0) {
    nextInvoices = nextInvoices.map(inv =>
      affectedInvoiceIds.has(inv.id)
        ? recalculateInvoiceFromRecords(inv, nextInvoicePayments, nextCashFlow)
        : inv
    );
  }

  return {
    snapshot: {
      ...snapshot,
      cashFlow: nextCashFlow,
      vendorBills: nextVendorBills,
      vendorPayments: nextVendorPayments,
      vendorPaymentAllocations: nextVendorAllocations,
      invoices: nextInvoices,
      invoicePayments: nextInvoicePayments,
      customerPaymentAllocations: nextCustomerAllocations,
      salaryPayments: nextSalaryPayments,
      loans: nextLoans,
      loanPayments: nextLoanPayments,
      savingsAccounts: nextSavingsAccounts,
      savingsTransactions: nextSavingsTx,
    },
    auditEntry,
    affectedInvoiceIds: Array.from(affectedInvoiceIds),
    affectedVendorBillIds: Array.from(affectedVendorBillIds),
    summaryMessage: `Updated transaction to ₹${nextAmount.toLocaleString('en-IN')} and reconciled all linked balances.`,
  };
}

/**
 * Edits a specific Salary Installment AND its linked CashFlow Money Out entry in-place.
 */
export function editSalaryInstallmentTx(
  salaryPayments: SalaryPayment[],
  cashFlow: CashFlowEntry[],
  input: {
    salaryPaymentId: string;
    installmentId: string;
    amount: number;
    paymentDate: string;
    paymentMode: PaymentMode;
    accountType: PaymentAccountType;
    bankAccountId?: string;
    referenceNumber?: string;
    notes?: string;
    reason?: string;
    performedBy?: string;
  }
): { salaryPayments: SalaryPayment[]; cashFlow: CashFlowEntry[]; auditEntry: FinancialAuditEntry } {
  const sal = salaryPayments.find(s => s.id === input.salaryPaymentId);
  if (!sal) throw new Error('Salary record not found.');
  const inst = (sal.payments || []).find(p => p.id === input.installmentId && !p.isReversed);
  if (!inst) throw new Error('Salary payment installment not found.');
  const nextAmount = round2(Number(input.amount) || 0);
  if (nextAmount <= 0) throw new Error('Salary payment amount must be greater than ₹0.');

  const now = new Date().toISOString();
  const performedBy = input.performedBy || 'Admin';
  const auditEntry: FinancialAuditEntry = {
    id: uid('aud'),
    originalTransactionId: inst.cashFlowEntryId || inst.id,
    action: 'edit',
    reason: input.reason?.trim() || 'Salary payment edited',
    previousAmount: round2(inst.amount),
    correctedAmount: nextAmount,
    timestamp: now,
    performedBy,
    changes: [
      { field: 'Amount', before: `₹${round2(inst.amount)}`, after: `₹${nextAmount}` },
      { field: 'Date', before: inst.paymentDate, after: input.paymentDate },
      { field: 'Mode', before: inst.paymentMode, after: input.paymentMode },
    ],
  };

  // Find linked CashFlow entry (explicit ID first, fallback employeeId + date + old amount)
  let matchedCfId = inst.cashFlowEntryId;
  if (!matchedCfId) {
    const cfMatch = cashFlow.find(
      c =>
        !c.isReversed &&
        c.type === 'expense' &&
        (c.paymentRecordId === inst.id ||
          ((c.sourceModule === 'salary' || c.category === 'Salary & Staff Wages') &&
            c.employeeId === sal.employeeId &&
            c.date === inst.paymentDate &&
            Math.abs(round2(c.amount) - round2(inst.amount)) < 0.01))
    );
    matchedCfId = cfMatch?.id;
  }

  const nextSalaryPayments = salaryPayments.map(s => {
    if (s.id !== sal.id) return s;
    const updatedList: SalaryInstallment[] = (s.payments || []).map(p =>
      p.id === inst.id
        ? {
            ...p,
            amount: nextAmount,
            paymentDate: input.paymentDate,
            paymentMode: input.paymentMode,
            accountType: input.accountType,
            bankAccountId: input.accountType === 'bank' ? input.bankAccountId : undefined,
            referenceNumber: input.referenceNumber?.trim() || undefined,
            notes: input.notes?.trim() || undefined,
            cashFlowEntryId: matchedCfId,
            auditHistory: [auditEntry, ...(p.auditHistory || [])],
          }
        : p
    );
    return recalculateSalaryPaymentFromInstallments({ ...s, payments: updatedList });
  });

  const nextCashFlow = matchedCfId
    ? cashFlow.map(c =>
        c.id === matchedCfId
          ? {
              ...c,
              date: input.paymentDate,
              amount: nextAmount,
              paymentMode: input.paymentMode,
              accountType: input.accountType,
              bankAccountId: input.accountType === 'bank' ? input.bankAccountId : undefined,
              referenceNumber: input.referenceNumber?.trim() || undefined,
              notes: input.notes?.trim() || undefined,
              previousAmount: round2(c.amount),
              updatedAt: now,
              updatedBy: performedBy,
              auditHistory: [auditEntry, ...(c.auditHistory || [])],
            }
          : c
      )
    : cashFlow;

  return { salaryPayments: nextSalaryPayments, cashFlow: nextCashFlow, auditEntry };
}

/**
 * Voids a specific Salary Installment AND its linked CashFlow Money Out entry.
 */
export function voidSalaryInstallmentTx(
  salaryPayments: SalaryPayment[],
  cashFlow: CashFlowEntry[],
  input: {
    salaryPaymentId: string;
    installmentId: string;
    reason?: string;
    performedBy?: string;
  }
): { salaryPayments: SalaryPayment[]; cashFlow: CashFlowEntry[]; auditEntry: FinancialAuditEntry } {
  const sal = salaryPayments.find(s => s.id === input.salaryPaymentId);
  if (!sal) throw new Error('Salary record not found.');
  const inst = (sal.payments || []).find(p => p.id === input.installmentId && !p.isReversed);
  if (!inst) throw new Error('Salary payment installment not found or already voided.');

  const now = new Date().toISOString();
  const revId = uid('rev');
  const reason = input.reason?.trim() || 'Salary payment voided';
  const performedBy = input.performedBy || 'Admin';

  const auditEntry: FinancialAuditEntry = {
    id: uid('aud'),
    originalTransactionId: inst.cashFlowEntryId || inst.id,
    reversedTransactionId: revId,
    action: 'void',
    reason,
    previousAmount: round2(inst.amount),
    correctedAmount: 0,
    timestamp: now,
    performedBy,
  };

  let matchedCfId = inst.cashFlowEntryId;
  if (!matchedCfId) {
    const cfMatch = cashFlow.find(
      c =>
        !c.isReversed &&
        c.type === 'expense' &&
        (c.paymentRecordId === inst.id ||
          ((c.sourceModule === 'salary' || c.category === 'Salary & Staff Wages') &&
            c.employeeId === sal.employeeId &&
            c.date === inst.paymentDate &&
            Math.abs(round2(c.amount) - round2(inst.amount)) < 0.01))
    );
    matchedCfId = cfMatch?.id;
  }

  const nextSalaryPayments = salaryPayments.map(s => {
    if (s.id !== sal.id) return s;
    const updatedList = (s.payments || []).map(p =>
      p.id === inst.id
        ? { ...p, isReversed: true, reversedAt: now, reversalReason: reason, auditHistory: [auditEntry, ...(p.auditHistory || [])] }
        : p
    );
    return recalculateSalaryPaymentFromInstallments({ ...s, payments: updatedList });
  });

  const nextCashFlow = matchedCfId
    ? cashFlow.map(c =>
        c.id === matchedCfId
          ? {
              ...c,
              isReversed: true,
              reversedAt: now,
              reversalReason: reason,
              reversedBy: performedBy,
              reversedTransactionId: revId,
              previousAmount: round2(c.amount),
              updatedAt: now,
              updatedBy: performedBy,
              auditHistory: [auditEntry, ...(c.auditHistory || [])],
            }
          : c
      )
    : cashFlow;

  return { salaryPayments: nextSalaryPayments, cashFlow: nextCashFlow, auditEntry };
}
