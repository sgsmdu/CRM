/**
 * Pure accounting & reporting engine for:
 *  - Money Out to Any Contact (Customer, Vendor, Employee, Friend, Relative, Other, or One-Time Name)
 *  - Personal Transfers & Non-Repayable Help
 *  - Money Lending (Loans Given / Receivables) & Loan Return / Money Received Back
 *  - Person-Wise Contacts & Personal Ledger
 *  - Separated Money Out Reports
 *
 * Accounting invariants:
 *  1. Actual money paid ALWAYS reduces the selected Cash or Bank account.
 *  2. Loan Given creates a Loan Receivable (accountingNature: 'loan_given') and is NOT counted as an operating expense.
 *  3. Loan Return Principal (accountingNature: 'loan_return_principal') increases Cash/Bank, reduces Loan Receivable,
 *     and is NEVER counted as business income.
 *  4. Loan Return Interest (accountingNature: 'loan_return_interest') increases Cash/Bank AND IS counted as income.
 *  5. Personal transfers / non-repayable help (accountingNature: 'personal_transfer') reduce Cash/Bank,
 *     are NOT receivables, and are separated from regular operating expenses.
 *  6. Idempotency via uniqueSourceKey prevents duplicate transactions.
 */
import type {
  BankAccount,
  CashFlowEntry,
  ContactType,
  Customer,
  Employee,
  LendingCollectionFrequency,
  LendingInterestType,
  MoneyContact,
  MoneyLentRecord,
  MoneyLentRepayment,
  MoneyOutTxType,
  PaymentAccountType,
  PaymentMode,
  PaymentModeChoice,
  Vendor,
} from '../types';
import { round2, todayLocal, uid } from './accounting';

export const DEFAULT_MONEY_OUT_REASONS: string[] = [
  'Vendor Payment',
  'Customer Refund',
  'Friend Loan Given',
  'Relative Loan Given',
  'Personal Loan Given',
  'Employee Advance',
  'Salary',
  'Personal Transfer',
  'Family Expenses',
  'Purchase',
  'Service Payment',
  'Other',
];

export const LOAN_GIVEN_REASONS = new Set<string>([
  'Friend Loan Given',
  'Relative Loan Given',
  'Personal Loan Given',
]);

export const PERSONAL_TRANSFER_REASONS = new Set<string>([
  'Personal Transfer',
  'Family Expenses',
]);

export const CONTACT_TYPE_LABELS: Record<ContactType, string> = {
  customer: 'Customer',
  vendor: 'Vendor',
  employee: 'Employee',
  friend: 'Friend',
  relative: 'Relative',
  other: 'Other',
};

export const MONEY_OUT_TX_TYPE_LABELS: Record<MoneyOutTxType, string> = {
  vendor_payment: 'Vendor Payments',
  loan_given: 'Friend / Relative Loans Given',
  employee_advance: 'Employee Advances',
  personal_transfer: 'Personal Transfers',
  customer_refund: 'Customer Refunds',
  regular_expense: 'Regular Expenses',
  other_payment: 'Other Payments',
};

export function inferMoneyOutTxTypeFromReason(reason?: string): MoneyOutTxType {
  const r = (reason || '').trim().toLowerCase();
  if (!r) return 'regular_expense';
  if (r.includes('loan given') || r.includes('money lent')) return 'loan_given';
  if (r.includes('vendor')) return 'vendor_payment';
  if (r.includes('customer refund') || r.includes('refund')) return 'customer_refund';
  if (r.includes('employee advance') || r.includes('staff advance')) return 'employee_advance';
  if (r.includes('personal transfer') || r.includes('family expense') || r.includes('gift')) {
    return 'personal_transfer';
  }
  if (r === 'other') return 'other_payment';
  return 'regular_expense';
}

export function classifyMoneyOutEntry(entry: CashFlowEntry): MoneyOutTxType {
  if (entry.moneyOutTxType) return entry.moneyOutTxType;
  if (entry.accountingNature === 'loan_given' || entry.sourceModule === 'lending' || entry.moneyLentId) {
    return 'loan_given';
  }
  if (entry.accountingNature === 'personal_transfer') {
    return 'personal_transfer';
  }
  if (entry.vendorBillId || entry.vendorId || entry.sourceModule === 'vendor' || entry.category === 'Vendor Payment') {
    return 'vendor_payment';
  }
  if (entry.category === 'Customer Refund' || (entry.paymentReason || '').toLowerCase().includes('refund')) {
    return 'customer_refund';
  }
  if (
    entry.subcategory === 'Staff Advance' ||
    entry.subcategoryId === 'mfc-salary-advance' ||
    (entry.paymentReason || '').toLowerCase().includes('employee advance')
  ) {
    return 'employee_advance';
  }
  if (entry.paymentReason) {
    return inferMoneyOutTxTypeFromReason(entry.paymentReason);
  }
  if (entry.category === 'Other Expenses' || entry.categoryId === 'mfc-other-out') {
    return 'other_payment';
  }
  return 'regular_expense';
}

// ============================================================================
// 1. UNIFIED CONTACTS DIRECTORY
// ============================================================================

export interface UnifiedContactOption {
  id: string;
  source: 'customer' | 'vendor' | 'employee' | 'money_contact';
  name: string;
  phone?: string;
  contactType: ContactType;
  subtitle?: string;
}

export function buildUnifiedContacts(params: {
  customers: Customer[];
  vendors: Vendor[];
  employees: Employee[];
  moneyContacts: MoneyContact[];
}): UnifiedContactOption[] {
  const list: UnifiedContactOption[] = [];

  params.moneyContacts.forEach(c => {
    list.push({
      id: c.id,
      source: 'money_contact',
      name: c.name,
      phone: c.phone,
      contactType: c.contactType,
      subtitle: `${CONTACT_TYPE_LABELS[c.contactType]}${c.phone ? ` · ${c.phone}` : ''}`,
    });
  });

  params.customers.forEach(c => {
    list.push({
      id: c.id,
      source: 'customer',
      name: c.name,
      phone: c.phone,
      contactType: 'customer',
      subtitle: `Customer${c.phone ? ` · ${c.phone}` : ''}${c.area ? ` · ${c.area}` : ''}`,
    });
  });

  params.vendors.forEach(v => {
    list.push({
      id: v.id,
      source: 'vendor',
      name: v.name,
      phone: v.phone,
      contactType: 'vendor',
      subtitle: `Vendor${v.phone ? ` · ${v.phone}` : ''}`,
    });
  });

  params.employees.forEach(e => {
    list.push({
      id: e.id,
      source: 'employee',
      name: e.name,
      phone: e.phone,
      contactType: 'employee',
      subtitle: `Employee (${e.role})${e.phone ? ` · ${e.phone}` : ''}`,
    });
  });

  return list.sort((a, b) => a.name.localeCompare(b.name));
}

// ============================================================================
// 2. LOAN GIVEN (MONEY LENT) — RECEIVABLE TRANSACTION
// ============================================================================

export interface RecordLoanGivenInput {
  contactId?: string;
  personName: string;
  mobileNumber?: string;
  contactType: ContactType;
  amountGiven: number;
  dateGiven: string;
  paymentMode: PaymentMode;
  paymentModeChoice?: PaymentModeChoice;
  accountType: PaymentAccountType;
  bankAccountId?: string;
  bankAccountName?: string;
  transactionRef?: string;
  expectedReturnDate?: string;
  collectionMethod?: string;
  collectionFrequency?: LendingCollectionFrequency;
  dailyCollectionAmount?: number;
  expectedStartDate?: string;
  expectedEndDate?: string;
  interestType?: LendingInterestType;
  interestRateOrAmount?: number;
  reason: string;
  notes?: string;
  attachmentUrl?: string;
  uniqueSourceKey?: string;
  createdBy?: string;
}

export function recordLoanGivenTx(
  moneyLentRecords: MoneyLentRecord[],
  cashFlow: CashFlowEntry[],
  input: RecordLoanGivenInput
): {
  moneyLentRecords: MoneyLentRecord[];
  cashFlow: CashFlowEntry[];
  record: MoneyLentRecord;
  cashFlowEntry?: CashFlowEntry;
  duplicate: boolean;
} {
  const amt = round2(Number(input.amountGiven) || 0);
  if (amt <= 0) {
    throw new Error('Loan amount must be greater than ₹0.');
  }
  const cleanName = (input.personName || '').trim();
  if (!cleanName) {
    throw new Error('Person name is required.');
  }
  if (input.accountType === 'bank' && !input.bankAccountId) {
    throw new Error('Please select the actual Bank Account for UPI / Bank Transfer.');
  }

  if (input.uniqueSourceKey) {
    const existing = moneyLentRecords.find(r => r.uniqueSourceKey === input.uniqueSourceKey);
    if (existing) {
      return { moneyLentRecords, cashFlow, record: existing, duplicate: true };
    }
  }

  const now = new Date().toISOString();
  const lentId = uid('lent');
  const cfId = uid('cf');
  const reasonLabel = (input.reason || 'Friend Loan Given').trim();
  const subCatId =
    input.contactType === 'relative'
      ? 'mfc-lending-relative'
      : input.contactType === 'friend'
        ? 'mfc-lending-friend'
        : 'mfc-lending-personal';
  const subCatName =
    input.contactType === 'relative'
      ? 'Relative Loan Given'
      : input.contactType === 'friend'
        ? 'Friend Loan Given'
        : 'Personal Loan Given';

  const cfEntry: CashFlowEntry = {
    id: cfId,
    date: input.dateGiven || todayLocal(),
    type: 'expense',
    accountingNature: 'loan_given',
    category: 'Loan Given / Money Lent',
    categoryId: 'mfc-lending',
    categoryName: 'Loan Given / Money Lent',
    subcategory: subCatName,
    subcategoryId: subCatId,
    description: `Loan Given to ${cleanName}${reasonLabel ? ` — ${reasonLabel}` : ''}`,
    amount: amt,
    paymentMode: input.paymentMode,
    paymentModeChoice: input.paymentModeChoice,
    accountType: input.accountType,
    bankAccountId: input.accountType === 'bank' ? input.bankAccountId : undefined,
    referenceId: lentId,
    referenceNumber: input.transactionRef?.trim() || undefined,
    payeeOrCustomer: cleanName,
    contactId: input.contactId,
    contactType: input.contactType,
    contactPhone: input.mobileNumber?.trim() || undefined,
    paymentReason: reasonLabel,
    moneyOutTxType: 'loan_given',
    moneyLentId: lentId,
    sourceModule: 'lending',
    sourceDocId: lentId,
    uniqueSourceKey: input.uniqueSourceKey,
    attachmentUrl: input.attachmentUrl || undefined,
    notes: input.notes?.trim() || undefined,
    createdBy: input.createdBy || 'CRM User',
    createdAt: now,
  };

  const record: MoneyLentRecord = {
    id: lentId,
    contactId: input.contactId,
    personName: cleanName,
    mobileNumber: input.mobileNumber?.trim() || undefined,
    contactType: input.contactType,
    amountGiven: amt,
    dateGiven: input.dateGiven || todayLocal(),
    paymentMode: input.paymentMode,
    paymentModeChoice: input.paymentModeChoice,
    accountType: input.accountType,
    bankAccountId: input.accountType === 'bank' ? input.bankAccountId : undefined,
    bankAccountName: input.bankAccountName,
    transactionRef: input.transactionRef?.trim() || undefined,
    expectedReturnDate: input.expectedReturnDate || input.expectedEndDate || undefined,
    collectionMethod: input.collectionMethod?.trim() || undefined,
    collectionFrequency: input.collectionFrequency || 'daily',
    dailyCollectionAmount:
      input.dailyCollectionAmount !== undefined && Number(input.dailyCollectionAmount) > 0
        ? round2(Number(input.dailyCollectionAmount))
        : undefined,
    expectedStartDate: input.expectedStartDate || input.dateGiven || todayLocal(),
    expectedEndDate: input.expectedEndDate || input.expectedReturnDate || undefined,
    interestType: input.interestType || 'none',
    interestRateOrAmount:
      input.interestType && input.interestType !== 'none'
        ? round2(Math.max(0, Number(input.interestRateOrAmount) || 0))
        : undefined,
    reason: reasonLabel,
    notes: input.notes?.trim() || undefined,
    attachmentUrl: input.attachmentUrl || undefined,
    totalPrincipalReturned: 0,
    totalInterestReceived: 0,
    outstandingBalance: amt,
    status: 'active',
    cashFlowEntryId: cfId,
    uniqueSourceKey: input.uniqueSourceKey,
    createdAt: now,
    updatedAt: now,
    createdBy: input.createdBy || 'CRM User',
  };

  return {
    moneyLentRecords: [record, ...moneyLentRecords],
    cashFlow: [cfEntry, ...cashFlow],
    record,
    cashFlowEntry: cfEntry,
    duplicate: false,
  };
}

// ============================================================================
// 3. LOAN RETURN / MONEY RECEIVED BACK
// ============================================================================

export interface RecordLoanReturnInput {
  moneyLentId: string;
  date: string;
  principalReturned: number;
  interestReceived?: number;
  paymentMode: PaymentMode;
  paymentModeChoice?: PaymentModeChoice;
  accountType: PaymentAccountType;
  bankAccountId?: string;
  bankAccountName?: string;
  transactionRef?: string;
  notes?: string;
  uniqueSourceKey?: string;
  createdBy?: string;
}

export function recordLoanReturnTx(
  moneyLentRecords: MoneyLentRecord[],
  moneyLentRepayments: MoneyLentRepayment[],
  cashFlow: CashFlowEntry[],
  input: RecordLoanReturnInput
): {
  moneyLentRecords: MoneyLentRecord[];
  moneyLentRepayments: MoneyLentRepayment[];
  cashFlow: CashFlowEntry[];
  repayment: MoneyLentRepayment;
  duplicate: boolean;
} {
  const loan = moneyLentRecords.find(r => r.id === input.moneyLentId);
  if (!loan) {
    throw new Error('Selected Loan Given record was not found.');
  }

  const principal = round2(Math.max(0, Number(input.principalReturned) || 0));
  const interest = round2(Math.max(0, Number(input.interestReceived) || 0));
  const totalReceived = round2(principal + interest);

  if (totalReceived <= 0) {
    throw new Error('Repayment amount must be greater than ₹0.');
  }
  if (principal > round2(loan.outstandingBalance) + 0.01) {
    throw new Error(
      `Principal return (₹${principal.toLocaleString('en-IN')}) exceeds outstanding loan balance (₹${loan.outstandingBalance.toLocaleString('en-IN')}). Enter any extra amount as Interest Received.`
    );
  }
  if (input.accountType === 'bank' && !input.bankAccountId) {
    throw new Error('Please select the receiving Bank Account for UPI / Bank Transfer.');
  }

  if (input.uniqueSourceKey) {
    const existing = moneyLentRepayments.find(
      r => !r.isReversed && r.uniqueSourceKey === input.uniqueSourceKey
    );
    if (existing) {
      return {
        moneyLentRecords,
        moneyLentRepayments,
        cashFlow,
        repayment: existing,
        duplicate: true,
      };
    }
  }

  const now = new Date().toISOString();
  const repayId = uid('lentrep');
  const dateStr = input.date || todayLocal();
  const newCashEntries: CashFlowEntry[] = [];
  let principalCfId: string | undefined;
  let interestCfId: string | undefined;

  // 1. Principal Returned -> increases Cash/Bank, reduces Loan Receivable, NOT counted as business income!
  if (principal > 0) {
    principalCfId = uid('cf');
    newCashEntries.push({
      id: principalCfId,
      date: dateStr,
      type: 'income',
      accountingNature: 'loan_return_principal',
      category: 'Loan Return Received',
      categoryId: 'mfc-lending-return',
      categoryName: 'Loan Return Received',
      subcategory: 'Loan Principal Returned',
      subcategoryId: 'mfc-lending-return-principal',
      description: `Loan Return (Principal) from ${loan.personName}${input.notes ? ` — ${input.notes}` : ''}`,
      amount: principal,
      paymentMode: input.paymentMode,
      paymentModeChoice: input.paymentModeChoice,
      accountType: input.accountType,
      bankAccountId: input.accountType === 'bank' ? input.bankAccountId : undefined,
      referenceId: loan.id,
      referenceNumber: input.transactionRef?.trim() || undefined,
      payeeOrCustomer: loan.personName,
      contactId: loan.contactId,
      contactType: loan.contactType,
      contactPhone: loan.mobileNumber,
      moneyLentId: loan.id,
      moneyLentRepaymentId: repayId,
      sourceModule: 'lending',
      sourceDocId: repayId,
      uniqueSourceKey: input.uniqueSourceKey ? `${input.uniqueSourceKey}:principal` : undefined,
      notes: input.notes?.trim() || undefined,
      createdBy: input.createdBy || 'CRM User',
      createdAt: now,
    });
  }

  // 2. Interest Received -> increases Cash/Bank AND IS counted as business/interest income!
  if (interest > 0) {
    interestCfId = uid('cf');
    newCashEntries.push({
      id: interestCfId,
      date: dateStr,
      type: 'income',
      accountingNature: 'loan_return_interest',
      category: 'Loan Return Received',
      categoryId: 'mfc-lending-return',
      categoryName: 'Loan Return Received',
      subcategory: 'Loan Interest Income',
      subcategoryId: 'mfc-lending-return-interest',
      description: `Loan Interest Received from ${loan.personName}${input.notes ? ` — ${input.notes}` : ''}`,
      amount: interest,
      paymentMode: input.paymentMode,
      paymentModeChoice: input.paymentModeChoice,
      accountType: input.accountType,
      bankAccountId: input.accountType === 'bank' ? input.bankAccountId : undefined,
      referenceId: loan.id,
      referenceNumber: input.transactionRef?.trim() || undefined,
      payeeOrCustomer: loan.personName,
      contactId: loan.contactId,
      contactType: loan.contactType,
      contactPhone: loan.mobileNumber,
      moneyLentId: loan.id,
      moneyLentRepaymentId: repayId,
      sourceModule: 'lending',
      sourceDocId: repayId,
      uniqueSourceKey: input.uniqueSourceKey ? `${input.uniqueSourceKey}:interest` : undefined,
      notes: input.notes?.trim() || undefined,
      createdBy: input.createdBy || 'CRM User',
      createdAt: now,
    });
  }

  const repayment: MoneyLentRepayment = {
    id: repayId,
    moneyLentId: loan.id,
    contactId: loan.contactId,
    personName: loan.personName,
    mobileNumber: loan.mobileNumber,
    date: dateStr,
    principalReturned: principal,
    interestReceived: interest,
    totalReceived,
    paymentMode: input.paymentMode,
    paymentModeChoice: input.paymentModeChoice,
    accountType: input.accountType,
    bankAccountId: input.accountType === 'bank' ? input.bankAccountId : undefined,
    bankAccountName: input.bankAccountName,
    transactionRef: input.transactionRef?.trim() || undefined,
    notes: input.notes?.trim() || undefined,
    principalCashFlowId: principalCfId,
    interestCashFlowId: interestCfId,
    uniqueSourceKey: input.uniqueSourceKey,
    createdAt: now,
    createdBy: input.createdBy || 'CRM User',
  };

  const nextPrincipalReturned = round2((loan.totalPrincipalReturned || 0) + principal);
  const nextInterestReceived = round2((loan.totalInterestReceived || 0) + interest);
  const nextOutstanding = round2(Math.max(0, loan.amountGiven - nextPrincipalReturned));
  const nextStatus: 'active' | 'settled' = nextOutstanding <= 0.01 ? 'settled' : 'active';

  const nextRecords = moneyLentRecords.map(r =>
    r.id === loan.id
      ? {
          ...r,
          totalPrincipalReturned: nextPrincipalReturned,
          totalInterestReceived: nextInterestReceived,
          outstandingBalance: nextOutstanding,
          status: nextStatus,
          updatedAt: now,
        }
      : r
  );

  return {
    moneyLentRecords: nextRecords,
    moneyLentRepayments: [repayment, ...moneyLentRepayments],
    cashFlow: [...newCashEntries, ...cashFlow],
    repayment,
    duplicate: false,
  };
}

// ============================================================================
// 4. PERSON-WISE CONTACTS & PERSONAL LEDGER
// ============================================================================

export interface PersonLedgerHistoryItem {
  id: string;
  date: string;
  direction: 'out' | 'in';
  kind: 'loan_given' | 'loan_return' | 'money_out' | 'money_in';
  title: string;
  reason?: string;
  amount: number;
  principalPart?: number;
  interestPart?: number;
  paymentMode: PaymentMode;
  accountType?: PaymentAccountType;
  bankAccountId?: string;
  referenceNumber?: string;
  notes?: string;
}

export interface PersonLedgerSummary {
  key: string;
  contactId?: string;
  name: string;
  phone?: string;
  contactType: ContactType;
  totalMoneyGiven: number;
  totalMoneyReceivedBack: number;
  totalLoanGiven: number;
  totalLoanPrincipalReturned: number;
  totalLoanInterestReceived: number;
  outstandingLoanBalance: number;
  activeLoans: MoneyLentRecord[];
  allLoans: MoneyLentRecord[];
  lastTransactionDate: string;
  history: PersonLedgerHistoryItem[];
}

const normalizeKeyName = (name?: string) => (name || '').trim().toLowerCase();
const normalizePhone10 = (phone?: string) => {
  const d = (phone || '').replace(/\D/g, '');
  return d.length > 10 ? d.slice(-10) : d;
};

export function buildPersonWiseLedger(params: {
  moneyContacts: MoneyContact[];
  customers: Customer[];
  vendors: Vendor[];
  employees: Employee[];
  moneyLentRecords: MoneyLentRecord[];
  moneyLentRepayments: MoneyLentRepayment[];
  cashFlow: CashFlowEntry[];
}): PersonLedgerSummary[] {
  const map = new Map<string, PersonLedgerSummary>();
  const idToKey = new Map<string, string>();
  const phoneToKey = new Map<string, string>();
  const nameToKey = new Map<string, string>();

  const registerPerson = (p: {
    id?: string;
    name: string;
    phone?: string;
    contactType: ContactType;
  }): PersonLedgerSummary => {
    const cleanName = (p.name || '').trim();
    const normName = normalizeKeyName(cleanName);
    const normPhone = normalizePhone10(p.phone);

    let existingKey: string | undefined;
    if (p.id && idToKey.has(p.id)) existingKey = idToKey.get(p.id);
    if (!existingKey && normPhone && phoneToKey.has(normPhone)) existingKey = phoneToKey.get(normPhone);
    if (!existingKey && normName && nameToKey.has(normName)) existingKey = nameToKey.get(normName);

    if (existingKey && map.has(existingKey)) {
      const rec = map.get(existingKey)!;
      if (p.id && !rec.contactId) rec.contactId = p.id;
      if (p.phone && !rec.phone) rec.phone = p.phone;
      if (p.id) idToKey.set(p.id, existingKey);
      if (normPhone) phoneToKey.set(normPhone, existingKey);
      return rec;
    }

    const key = p.id || (normPhone ? `ph:${normPhone}` : `nm:${normName || uid('person')}`);
    const entry: PersonLedgerSummary = {
      key,
      contactId: p.id,
      name: cleanName || 'Unnamed Contact',
      phone: p.phone,
      contactType: p.contactType,
      totalMoneyGiven: 0,
      totalMoneyReceivedBack: 0,
      totalLoanGiven: 0,
      totalLoanPrincipalReturned: 0,
      totalLoanInterestReceived: 0,
      outstandingLoanBalance: 0,
      activeLoans: [],
      allLoans: [],
      lastTransactionDate: '',
      history: [],
    };
    map.set(key, entry);
    if (p.id) idToKey.set(p.id, key);
    if (normPhone) phoneToKey.set(normPhone, key);
    if (normName) nameToKey.set(normName, key);
    return entry;
  };

  // Seed saved contacts (explicitly saved contacts always appear even with ₹0 transactions)
  params.moneyContacts.forEach(c =>
    registerPerson({ id: c.id, name: c.name, phone: c.phone, contactType: c.contactType })
  );

  // Index existing CRM directories lazily so we only show people who either are in moneyContacts OR have transactions
  const resolveExistingMeta = (id?: string, name?: string, phone?: string): { id?: string; name: string; phone?: string; contactType: ContactType } => {
    if (id) {
      const mc = params.moneyContacts.find(c => c.id === id);
      if (mc) return { id: mc.id, name: mc.name, phone: mc.phone, contactType: mc.contactType };
      const cu = params.customers.find(c => c.id === id);
      if (cu) return { id: cu.id, name: cu.name, phone: cu.phone, contactType: 'customer' };
      const ve = params.vendors.find(v => v.id === id);
      if (ve) return { id: ve.id, name: ve.name, phone: ve.phone, contactType: 'vendor' };
      const em = params.employees.find(e => e.id === id);
      if (em) return { id: em.id, name: em.name, phone: em.phone, contactType: 'employee' };
    }
    return { id, name: name || 'Unknown', phone, contactType: 'other' };
  };

  // 1. Add all Loans Given records
  const loanCfIds = new Set<string>();
  params.moneyLentRecords.forEach(loan => {
    if (loan.cashFlowEntryId) loanCfIds.add(loan.cashFlowEntryId);
    const meta = resolveExistingMeta(loan.contactId, loan.personName, loan.mobileNumber);
    const person = registerPerson({
      id: loan.contactId || meta.id,
      name: loan.personName || meta.name,
      phone: loan.mobileNumber || meta.phone,
      contactType: loan.contactType || meta.contactType,
    });
    person.allLoans.push(loan);
    if (loan.status === 'active' && loan.outstandingBalance > 0.01) {
      person.activeLoans.push(loan);
    }
    person.totalLoanGiven = round2(person.totalLoanGiven + loan.amountGiven);
    person.totalMoneyGiven = round2(person.totalMoneyGiven + loan.amountGiven);
    person.outstandingLoanBalance = round2(person.outstandingLoanBalance + Math.max(0, loan.outstandingBalance));
    if (loan.dateGiven > person.lastTransactionDate) person.lastTransactionDate = loan.dateGiven;

    person.history.push({
      id: loan.id,
      date: loan.dateGiven,
      direction: 'out',
      kind: 'loan_given',
      title: `Loan Given — ${loan.reason}`,
      reason: loan.reason,
      amount: loan.amountGiven,
      paymentMode: loan.paymentMode,
      accountType: loan.accountType,
      bankAccountId: loan.bankAccountId,
      referenceNumber: loan.transactionRef,
      notes: loan.notes,
    });
  });

  // 2. Add all Loan Repayments
  const repayCfIds = new Set<string>();
  params.moneyLentRepayments.forEach(rep => {
    if (rep.isReversed) return;
    if (rep.principalCashFlowId) repayCfIds.add(rep.principalCashFlowId);
    if (rep.interestCashFlowId) repayCfIds.add(rep.interestCashFlowId);
    const loan = params.moneyLentRecords.find(l => l.id === rep.moneyLentId);
    const person = registerPerson({
      id: rep.contactId || loan?.contactId,
      name: rep.personName || loan?.personName || 'Unknown',
      phone: rep.mobileNumber || loan?.mobileNumber,
      contactType: loan?.contactType || 'friend',
    });
    person.totalLoanPrincipalReturned = round2(person.totalLoanPrincipalReturned + rep.principalReturned);
    person.totalLoanInterestReceived = round2(person.totalLoanInterestReceived + rep.interestReceived);
    person.totalMoneyReceivedBack = round2(person.totalMoneyReceivedBack + rep.totalReceived);
    if (rep.date > person.lastTransactionDate) person.lastTransactionDate = rep.date;

    person.history.push({
      id: rep.id,
      date: rep.date,
      direction: 'in',
      kind: 'loan_return',
      title:
        rep.interestReceived > 0
          ? `Loan Return (Principal ₹${rep.principalReturned.toLocaleString('en-IN')} + Interest ₹${rep.interestReceived.toLocaleString('en-IN')})`
          : 'Loan Return Received',
      amount: rep.totalReceived,
      principalPart: rep.principalReturned,
      interestPart: rep.interestReceived,
      paymentMode: rep.paymentMode,
      accountType: rep.accountType,
      bankAccountId: rep.bankAccountId,
      referenceNumber: rep.transactionRef,
      notes: rep.notes,
    });
  });

  // 3. Add non-lending CashFlow entries that have a contact / payee / vendor / customer / employee
  params.cashFlow.forEach(cf => {
    if (cf.isReversed || cf.isTransfer || cf.type === 'transfer') return;
    if (loanCfIds.has(cf.id) || repayCfIds.has(cf.id)) return;
    if (cf.moneyLentId || cf.moneyLentRepaymentId) return;

    const linkedId = cf.contactId || cf.vendorId || cf.customerId || cf.employeeId;
    const rawName = (cf.payeeOrCustomer || '').trim();
    if (!linkedId && !rawName) return;

    const meta = resolveExistingMeta(linkedId, rawName, cf.contactPhone);
    const inferredType: ContactType =
      cf.contactType ||
      (cf.vendorId ? 'vendor' : cf.customerId ? 'customer' : cf.employeeId ? 'employee' : meta.contactType);

    const person = registerPerson({
      id: linkedId || meta.id,
      name: rawName || meta.name,
      phone: cf.contactPhone || meta.phone,
      contactType: inferredType,
    });

    const amt = round2(Number(cf.amount) || 0);
    if (amt <= 0) return;

    if (cf.type === 'expense') {
      person.totalMoneyGiven = round2(person.totalMoneyGiven + amt);
      person.history.push({
        id: cf.id,
        date: cf.date,
        direction: 'out',
        kind: 'money_out',
        title: cf.description,
        reason: cf.paymentReason || cf.category,
        amount: amt,
        paymentMode: cf.paymentMode,
        accountType: cf.accountType,
        bankAccountId: cf.bankAccountId,
        referenceNumber: cf.referenceNumber,
        notes: cf.notes,
      });
    } else if (cf.type === 'income') {
      person.totalMoneyReceivedBack = round2(person.totalMoneyReceivedBack + amt);
      person.history.push({
        id: cf.id,
        date: cf.date,
        direction: 'in',
        kind: 'money_in',
        title: cf.description,
        reason: cf.category,
        amount: amt,
        paymentMode: cf.paymentMode,
        accountType: cf.accountType,
        bankAccountId: cf.bankAccountId,
        referenceNumber: cf.referenceNumber,
        notes: cf.notes,
      });
    }

    if (cf.date > person.lastTransactionDate) person.lastTransactionDate = cf.date;
  });

  return Array.from(map.values())
    .map(p => ({
      ...p,
      history: [...p.history].sort((a, b) => (b.date || '').localeCompare(a.date || '')),
    }))
    .sort((a, b) => {
      if (b.outstandingLoanBalance !== a.outstandingLoanBalance) {
        return b.outstandingLoanBalance - a.outstandingLoanBalance;
      }
      return (b.lastTransactionDate || '').localeCompare(a.lastTransactionDate || '');
    });
}

// ============================================================================
// 5. MONEY OUT FILTERING & SEPARATED REPORTS
// ============================================================================

export interface MoneyOutReportFilter {
  search?: string;
  contactType?: 'all' | ContactType;
  paymentReason?: string; // 'all' or exact reason
  paymentMode?: string; // 'all' | PaymentMode | 'bank'
  accountFilter?: string; // 'all' | 'cash' | bankAccountId
  txType?: 'all' | MoneyOutTxType;
  dateFrom?: string;
  dateTo?: string;
}

export interface MoneyOutSeparatedSummary {
  vendorPayments: number;
  loansGiven: number;
  employeeAdvances: number;
  personalTransfers: number;
  customerRefunds: number;
  regularExpenses: number;
  otherPayments: number;
  totalAllOutflows: number;
  totalOperatingOutflows: number;
}

export function filterMoneyOutEntries(
  cashFlow: CashFlowEntry[],
  filter: MoneyOutReportFilter,
  bankAccounts: BankAccount[] = []
): {
  entries: CashFlowEntry[];
  summary: MoneyOutSeparatedSummary;
} {
  const q = (filter.search || '').trim().toLowerCase();

  const allOut = cashFlow.filter(e => !e.isReversed && e.type === 'expense' && !e.isTransfer);

  const entries = allOut.filter(e => {
    if (filter.dateFrom && e.date < filter.dateFrom) return false;
    if (filter.dateTo && e.date > filter.dateTo) return false;

    const txType = classifyMoneyOutEntry(e);
    if (filter.txType && filter.txType !== 'all' && txType !== filter.txType) {
      return false;
    }

    if (filter.contactType && filter.contactType !== 'all') {
      const effectiveContactType: ContactType =
        e.contactType || (e.vendorId ? 'vendor' : e.customerId ? 'customer' : e.employeeId ? 'employee' : 'other');
      if (effectiveContactType !== filter.contactType) return false;
    }

    if (filter.paymentReason && filter.paymentReason !== 'all') {
      const reason = (e.paymentReason || e.category || '').trim().toLowerCase();
      if (reason !== filter.paymentReason.trim().toLowerCase()) return false;
    }

    if (filter.paymentMode && filter.paymentMode !== 'all') {
      if (filter.paymentMode === 'bank') {
        if (!['bank_transfer', 'card', 'cheque'].includes(e.paymentMode)) return false;
      } else if (e.paymentMode !== filter.paymentMode) {
        return false;
      }
    }

    if (filter.accountFilter && filter.accountFilter !== 'all') {
      const accType: PaymentAccountType = e.accountType || (e.paymentMode === 'cash' ? 'cash' : 'bank');
      if (filter.accountFilter === 'cash') {
        if (accType !== 'cash') return false;
      } else {
        const effBankId = e.bankAccountId || (accType === 'bank' ? bankAccounts[0]?.id : undefined);
        if (accType !== 'bank' || effBankId !== filter.accountFilter) return false;
      }
    }

    if (q) {
      const haystack = [
        e.payeeOrCustomer,
        e.contactPhone,
        e.description,
        e.paymentReason,
        e.category,
        e.subcategory,
        e.secondSubcategory,
        e.referenceNumber,
        e.notes,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });

  const summary: MoneyOutSeparatedSummary = {
    vendorPayments: 0,
    loansGiven: 0,
    employeeAdvances: 0,
    personalTransfers: 0,
    customerRefunds: 0,
    regularExpenses: 0,
    otherPayments: 0,
    totalAllOutflows: 0,
    totalOperatingOutflows: 0,
  };

  entries.forEach(e => {
    const amt = round2(Number(e.amount) || 0);
    const txType = classifyMoneyOutEntry(e);
    summary.totalAllOutflows = round2(summary.totalAllOutflows + amt);
    switch (txType) {
      case 'vendor_payment':
        summary.vendorPayments = round2(summary.vendorPayments + amt);
        summary.totalOperatingOutflows = round2(summary.totalOperatingOutflows + amt);
        break;
      case 'loan_given':
        summary.loansGiven = round2(summary.loansGiven + amt);
        break;
      case 'employee_advance':
        summary.employeeAdvances = round2(summary.employeeAdvances + amt);
        break;
      case 'personal_transfer':
        summary.personalTransfers = round2(summary.personalTransfers + amt);
        break;
      case 'customer_refund':
        summary.customerRefunds = round2(summary.customerRefunds + amt);
        summary.totalOperatingOutflows = round2(summary.totalOperatingOutflows + amt);
        break;
      case 'other_payment':
        summary.otherPayments = round2(summary.otherPayments + amt);
        summary.totalOperatingOutflows = round2(summary.totalOperatingOutflows + amt);
        break;
      case 'regular_expense':
      default:
        summary.regularExpenses = round2(summary.regularExpenses + amt);
        summary.totalOperatingOutflows = round2(summary.totalOperatingOutflows + amt);
        break;
    }
  });

  return {
    entries: [...entries].sort((a, b) => (b.date + (b.createdAt || '')).localeCompare(a.date + (a.createdAt || ''))),
    summary,
  };
}

// ============================================================================
// 6. DAILY COLLECTION WHATSAPP MESSAGE BUILDER
// ============================================================================

const formatInrWhole = (value: number): string => {
  const n = round2(Number(value) || 0);
  return n.toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
    maximumFractionDigits: 2,
  });
};

export function buildDailyCollectionWhatsAppMessage(
  loan: Pick<MoneyLentRecord, 'personName' | 'amountGiven' | 'totalPrincipalReturned' | 'outstandingBalance' | 'dailyCollectionAmount'>,
  todaysCollection?: number
): string {
  const name = (loan.personName || 'Sir/Madam').trim();
  const originalLoan = round2(Number(loan.amountGiven) || 0);
  const collected = round2(Number(loan.totalPrincipalReturned) || 0);
  const remaining = round2(Math.max(0, Number(loan.outstandingBalance) ?? (originalLoan - collected)));
  const todayAmt =
    todaysCollection !== undefined
      ? round2(Math.max(0, Number(todaysCollection) || 0))
      : round2(Math.max(0, Number(loan.dailyCollectionAmount) || 0));

  return [
    `Hello ${name},`,
    '',
    'Your loan collection details:',
    '',
    `Original Loan: ₹${formatInrWhole(originalLoan)}`,
    `Amount Collected: ₹${formatInrWhole(collected)}`,
    `Remaining Balance: ₹${formatInrWhole(remaining)}`,
    `Today's Collection: ₹${formatInrWhole(todayAmt)}`,
    '',
    'Thank you.',
  ].join('\n');
}

