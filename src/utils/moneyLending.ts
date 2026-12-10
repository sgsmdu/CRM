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
  MoneyLendingAuditChange,
  MoneyLendingAuditEntry,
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
  contactSource?: 'money_contact' | 'customer' | 'vendor' | 'employee' | 'unlinked';
  name: string;
  phone?: string;
  address?: string;
  notes?: string;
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
    source?: 'money_contact' | 'customer' | 'vendor' | 'employee' | 'unlinked';
    name: string;
    phone?: string;
    address?: string;
    notes?: string;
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
      if (p.source && (!rec.contactSource || rec.contactSource === 'unlinked')) rec.contactSource = p.source;
      if (p.phone && !rec.phone) rec.phone = p.phone;
      if (p.address && !rec.address) rec.address = p.address;
      if (p.notes && !rec.notes) rec.notes = p.notes;
      if (p.id) idToKey.set(p.id, existingKey);
      if (normPhone) phoneToKey.set(normPhone, existingKey);
      return rec;
    }

    const key = p.id || (normPhone ? `ph:${normPhone}` : `nm:${normName || uid('person')}`);
    const entry: PersonLedgerSummary = {
      key,
      contactId: p.id,
      contactSource: p.source || 'unlinked',
      name: cleanName || 'Unnamed Contact',
      phone: p.phone,
      address: p.address,
      notes: p.notes,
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
    registerPerson({
      id: c.id,
      source: 'money_contact',
      name: c.name,
      phone: c.phone,
      address: c.address,
      notes: c.notes,
      contactType: c.contactType,
    })
  );

  // Index existing CRM directories lazily so we only show people who either are in moneyContacts OR have transactions
  const resolveExistingMeta = (
    id?: string,
    name?: string,
    phone?: string
  ): {
    id?: string;
    source: 'money_contact' | 'customer' | 'vendor' | 'employee' | 'unlinked';
    name: string;
    phone?: string;
    address?: string;
    notes?: string;
    contactType: ContactType;
  } => {
    if (id) {
      const mc = params.moneyContacts.find(c => c.id === id);
      if (mc) return { id: mc.id, source: 'money_contact', name: mc.name, phone: mc.phone, address: mc.address, notes: mc.notes, contactType: mc.contactType };
      const cu = params.customers.find(c => c.id === id);
      if (cu) return { id: cu.id, source: 'customer', name: cu.name, phone: cu.phone, address: cu.address || cu.area, notes: cu.details, contactType: 'customer' };
      const ve = params.vendors.find(v => v.id === id);
      if (ve) return { id: ve.id, source: 'vendor', name: ve.name, phone: ve.phone, address: ve.address, notes: ve.notes, contactType: 'vendor' };
      const em = params.employees.find(e => e.id === id);
      if (em) return { id: em.id, source: 'employee', name: em.name, phone: em.phone, contactType: 'employee' };
    }
    return { id, source: 'unlinked', name: name || 'Unknown', phone, contactType: 'other' };
  };

  // 1. Add all Loans Given records
  const loanCfIds = new Set<string>();
  params.moneyLentRecords.forEach(loan => {
    if (loan.cashFlowEntryId) loanCfIds.add(loan.cashFlowEntryId);
    const meta = resolveExistingMeta(loan.contactId, loan.personName, loan.mobileNumber);
    const person = registerPerson({
      id: loan.contactId || meta.id,
      source: meta.source,
      name: meta.source !== 'unlinked' ? meta.name : (loan.personName || meta.name),
      phone: meta.phone || loan.mobileNumber,
      address: meta.address,
      notes: meta.notes,
      contactType: meta.source !== 'unlinked' ? meta.contactType : (loan.contactType || meta.contactType),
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
      source: meta.source,
      name: meta.source !== 'unlinked' ? meta.name : (rawName || meta.name),
      phone: meta.phone || cf.contactPhone,
      address: meta.address,
      notes: meta.notes,
      contactType: meta.source !== 'unlinked' ? meta.contactType : inferredType,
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

// ============================================================================
// 7. SAFE EDIT TRANSACTIONS WITH AUDIT TRAIL (CONTACTS, LOANS, COLLECTIONS)
// ============================================================================

export interface UpdateMoneyContactInput {
  name?: string;
  phone?: string;
  address?: string;
  contactType?: ContactType;
  notes?: string;
}

/**
 * Updates an existing MoneyContact (preserving document ID) and refreshes displayed
 * contact metadata across linked lending/cashflow records without changing any
 * historical payment amounts, dates, accounts, or transaction references.
 */
export function updateMoneyContactDetailsTx(params: {
  contactId: string;
  updates: UpdateMoneyContactInput;
  moneyContacts: MoneyContact[];
  moneyLentRecords: MoneyLentRecord[];
  moneyLentRepayments: MoneyLentRepayment[];
  cashFlow: CashFlowEntry[];
}): {
  moneyContacts: MoneyContact[];
  moneyLentRecords: MoneyLentRecord[];
  moneyLentRepayments: MoneyLentRepayment[];
  cashFlow: CashFlowEntry[];
  updatedContact?: MoneyContact;
} {
  const existing = params.moneyContacts.find(c => c.id === params.contactId);
  if (!existing) {
    return {
      moneyContacts: params.moneyContacts,
      moneyLentRecords: params.moneyLentRecords,
      moneyLentRepayments: params.moneyLentRepayments,
      cashFlow: params.cashFlow,
    };
  }

  const now = new Date().toISOString();
  const nextName = params.updates.name !== undefined ? params.updates.name.trim() : existing.name;
  if (!nextName) {
    throw new Error('Contact name cannot be empty.');
  }
  const nextPhone = params.updates.phone !== undefined ? (params.updates.phone.trim() || undefined) : existing.phone;
  const nextAddress = params.updates.address !== undefined ? (params.updates.address.trim() || undefined) : existing.address;
  const nextType = params.updates.contactType || existing.contactType;
  const nextNotes = params.updates.notes !== undefined ? (params.updates.notes.trim() || undefined) : existing.notes;

  const updatedContact: MoneyContact = {
    ...existing,
    name: nextName,
    phone: nextPhone,
    address: nextAddress,
    contactType: nextType,
    notes: nextNotes,
    updatedAt: now,
  };

  const nextContacts = params.moneyContacts.map(c => (c.id === existing.id ? updatedContact : c));

  // Refresh display fields on linked lending/repayment/cashflow records (NEVER mutate amounts or refs)
  const nextLoans = params.moneyLentRecords.map(l =>
    l.contactId === existing.id
      ? { ...l, personName: nextName, mobileNumber: nextPhone, contactType: nextType, updatedAt: now }
      : l
  );
  const nextRepayments = params.moneyLentRepayments.map(r =>
    r.contactId === existing.id
      ? { ...r, personName: nextName, mobileNumber: nextPhone }
      : r
  );
  const nextCashFlow = params.cashFlow.map(cf =>
    cf.contactId === existing.id
      ? { ...cf, payeeOrCustomer: nextName, contactPhone: nextPhone, contactType: nextType }
      : cf
  );

  return {
    moneyContacts: nextContacts,
    moneyLentRecords: nextLoans,
    moneyLentRepayments: nextRepayments,
    cashFlow: nextCashFlow,
    updatedContact,
  };
}

export interface EditLoanGivenInput {
  loanId: string;
  contactId?: string;
  personName?: string;
  mobileNumber?: string;
  contactType?: ContactType;
  amountGiven?: number;
  dateGiven?: string;
  paymentMode?: PaymentMode;
  paymentModeChoice?: PaymentModeChoice;
  accountType?: PaymentAccountType;
  bankAccountId?: string;
  bankAccountName?: string;
  transactionRef?: string;
  collectionFrequency?: LendingCollectionFrequency;
  dailyCollectionAmount?: number | null;
  collectionMethod?: string;
  expectedStartDate?: string;
  expectedEndDate?: string;
  expectedReturnDate?: string;
  interestType?: LendingInterestType;
  interestRateOrAmount?: number | null;
  reason?: string;
  notes?: string;
  editedBy?: string;
}

/**
 * Safely edits an existing MoneyLentRecord in-place:
 *  - Preserves existing document ID and ALL historical collections.
 *  - Recalculates totalPrincipalReturned, totalInterestReceived, outstandingBalance, and status from actual active collections.
 *  - Updates the original linked Loan Given CashFlowEntry in-place (zero duplicate outflows).
 *  - Appends a structured auditHistory entry logging every changed field.
 */
export function editLoanGivenTx(
  moneyLentRecords: MoneyLentRecord[],
  moneyLentRepayments: MoneyLentRepayment[],
  cashFlow: CashFlowEntry[],
  input: EditLoanGivenInput
): {
  moneyLentRecords: MoneyLentRecord[];
  moneyLentRepayments: MoneyLentRepayment[];
  cashFlow: CashFlowEntry[];
  record: MoneyLentRecord;
} {
  const existing = moneyLentRecords.find(l => l.id === input.loanId);
  if (!existing) {
    throw new Error('Loan record not found.');
  }

  const activeRepayments = moneyLentRepayments.filter(r => !r.isReversed && r.moneyLentId === existing.id);
  const actualPrincipalCollected = round2(
    activeRepayments.reduce((sum, r) => sum + (Number(r.principalReturned) || 0), 0)
  );
  const actualInterestCollected = round2(
    activeRepayments.reduce((sum, r) => sum + (Number(r.interestReceived) || 0), 0)
  );

  const nextAmount = input.amountGiven !== undefined ? round2(Number(input.amountGiven) || 0) : existing.amountGiven;
  if (nextAmount <= 0) {
    throw new Error('Loan amount must be greater than ₹0.');
  }
  if (nextAmount + 0.01 < actualPrincipalCollected) {
    throw new Error(
      `Loan amount (₹${nextAmount.toLocaleString('en-IN')}) cannot be less than already collected principal (₹${actualPrincipalCollected.toLocaleString('en-IN')}).`
    );
  }

  const nextName = input.personName !== undefined ? input.personName.trim() : existing.personName;
  if (!nextName) {
    throw new Error('Borrower / Person name is required.');
  }

  const nextAccountType = input.accountType ?? existing.accountType;
  const nextBankId = nextAccountType === 'bank' ? (input.bankAccountId ?? existing.bankAccountId) : undefined;
  if (nextAccountType === 'bank' && !nextBankId) {
    throw new Error('Please select a Bank Account for UPI / Bank Transfer.');
  }

  const nextMode = input.paymentMode ?? existing.paymentMode;
  const nextModeChoice = input.paymentModeChoice ?? existing.paymentModeChoice;
  const nextDate = input.dateGiven || existing.dateGiven;
  const nextContactId = input.contactId !== undefined ? (input.contactId || undefined) : existing.contactId;
  const nextPhone = input.mobileNumber !== undefined ? (input.mobileNumber.trim() || undefined) : existing.mobileNumber;
  const nextContactType = input.contactType ?? existing.contactType;
  const nextFreq = input.collectionFrequency ?? existing.collectionFrequency;
  const nextDailyAmt =
    input.dailyCollectionAmount === null
      ? undefined
      : input.dailyCollectionAmount !== undefined
        ? (Number(input.dailyCollectionAmount) > 0 ? round2(Number(input.dailyCollectionAmount)) : undefined)
        : existing.dailyCollectionAmount;
  const nextMethod = input.collectionMethod !== undefined ? (input.collectionMethod.trim() || undefined) : existing.collectionMethod;
  const nextStart = input.expectedStartDate !== undefined ? (input.expectedStartDate || undefined) : existing.expectedStartDate;
  const nextEnd = input.expectedEndDate !== undefined
    ? (input.expectedEndDate || undefined)
    : input.expectedReturnDate !== undefined
      ? (input.expectedReturnDate || undefined)
      : existing.expectedEndDate || existing.expectedReturnDate;
  const nextInterestType = input.interestType ?? existing.interestType;
  const nextInterestRate =
    nextInterestType === 'none'
      ? undefined
      : input.interestRateOrAmount === null
        ? undefined
        : input.interestRateOrAmount !== undefined
          ? round2(Math.max(0, Number(input.interestRateOrAmount) || 0))
          : existing.interestRateOrAmount;
  const nextReason = input.reason !== undefined ? (input.reason.trim() || existing.reason) : existing.reason;
  const nextNotes = input.notes !== undefined ? (input.notes.trim() || undefined) : existing.notes;
  const nextRef = input.transactionRef !== undefined ? (input.transactionRef.trim() || undefined) : existing.transactionRef;

  const nextOutstanding = round2(Math.max(0, nextAmount - actualPrincipalCollected));
  const nextStatus: 'active' | 'settled' = nextOutstanding <= 0.01 ? 'settled' : 'active';

  // Compute human-readable audit diff
  const changes: MoneyLendingAuditChange[] = [];
  const pushDiff = (field: string, beforeVal: unknown, afterVal: unknown) => {
    const b = String(beforeVal ?? '—');
    const a = String(afterVal ?? '—');
    if (b !== a) changes.push({ field, before: b, after: a });
  };
  pushDiff('Person Name', existing.personName, nextName);
  pushDiff('Loan Amount', `₹${existing.amountGiven}`, `₹${nextAmount}`);
  pushDiff('Date Given', existing.dateGiven, nextDate);
  pushDiff('Payment Mode', existing.paymentMode, nextMode);
  pushDiff('Source Account', existing.accountType === 'cash' ? 'Cash' : (existing.bankAccountName || existing.bankAccountId || 'Bank'), nextAccountType === 'cash' ? 'Cash' : (input.bankAccountName || nextBankId || 'Bank'));
  pushDiff('Collection Frequency', existing.collectionFrequency || 'daily', nextFreq || 'daily');
  pushDiff('Daily Target', existing.dailyCollectionAmount ? `₹${existing.dailyCollectionAmount}` : '—', nextDailyAmt ? `₹${nextDailyAmt}` : '—');
  pushDiff('Start Date', existing.expectedStartDate || '—', nextStart || '—');
  pushDiff('End Date', existing.expectedEndDate || existing.expectedReturnDate || '—', nextEnd || '—');
  pushDiff('Interest Type', existing.interestType, nextInterestType);
  pushDiff('Interest Rate/Amt', existing.interestRateOrAmount ?? '—', nextInterestRate ?? '—');
  pushDiff('Notes', existing.notes || '—', nextNotes || '—');

  const now = new Date().toISOString();
  const auditEntry: MoneyLendingAuditEntry = {
    id: uid('aud'),
    timestamp: now,
    editedBy: input.editedBy || 'CRM User',
    summary: changes.length > 0 ? `Updated ${changes.map(c => c.field).join(', ')}` : 'Loan details saved',
    changes,
  };

  const updatedLoan: MoneyLentRecord = {
    ...existing,
    contactId: nextContactId,
    personName: nextName,
    mobileNumber: nextPhone,
    contactType: nextContactType,
    amountGiven: nextAmount,
    dateGiven: nextDate,
    paymentMode: nextMode,
    paymentModeChoice: nextModeChoice,
    accountType: nextAccountType,
    bankAccountId: nextBankId,
    bankAccountName: nextAccountType === 'bank' ? (input.bankAccountName ?? existing.bankAccountName) : undefined,
    transactionRef: nextRef,
    collectionFrequency: nextFreq,
    dailyCollectionAmount: nextDailyAmt,
    collectionMethod: nextMethod,
    expectedStartDate: nextStart,
    expectedEndDate: nextEnd,
    expectedReturnDate: nextEnd,
    interestType: nextInterestType,
    interestRateOrAmount: nextInterestRate,
    reason: nextReason,
    notes: nextNotes,
    totalPrincipalReturned: actualPrincipalCollected,
    totalInterestReceived: actualInterestCollected,
    outstandingBalance: nextOutstanding,
    status: nextStatus,
    auditHistory: [auditEntry, ...(existing.auditHistory || [])],
    updatedAt: now,
  };

  const nextRecords = moneyLentRecords.map(l => (l.id === existing.id ? updatedLoan : l));

  // Keep display name/phone synced on child repayments without changing any historical payment amounts
  const nextRepayments = moneyLentRepayments.map(r =>
    r.moneyLentId === existing.id
      ? { ...r, contactId: nextContactId, personName: nextName, mobileNumber: nextPhone }
      : r
  );

  // Update the existing Loan Given CashFlowEntry in-place (never duplicate!)
  const nextCashFlow = cashFlow.map(cf => {
    const isThisLoanEntry =
      (existing.cashFlowEntryId && cf.id === existing.cashFlowEntryId) ||
      (!existing.cashFlowEntryId && cf.moneyLentId === existing.id && cf.accountingNature === 'loan_given');
    if (!isThisLoanEntry) return cf;
    return {
      ...cf,
      date: nextDate,
      amount: nextAmount,
      paymentMode: nextMode,
      paymentModeChoice: nextModeChoice,
      accountType: nextAccountType,
      bankAccountId: nextBankId,
      referenceNumber: nextRef,
      payeeOrCustomer: nextName,
      contactId: nextContactId,
      contactType: nextContactType,
      contactPhone: nextPhone,
      paymentReason: nextReason,
      description: `Loan Given to ${nextName}${nextReason ? ` — ${nextReason}` : ''}`,
      notes: nextNotes,
    };
  });

  return {
    moneyLentRecords: nextRecords,
    moneyLentRepayments: nextRepayments,
    cashFlow: nextCashFlow,
    record: updatedLoan,
  };
}

export interface EditLoanRepaymentInput {
  repaymentId: string;
  date?: string;
  principalReturned?: number;
  interestReceived?: number;
  paymentMode?: PaymentMode;
  paymentModeChoice?: PaymentModeChoice;
  accountType?: PaymentAccountType;
  bankAccountId?: string;
  bankAccountName?: string;
  transactionRef?: string;
  notes?: string;
  editedBy?: string;
}

/**
 * Safely edits an existing daily collection / loan repayment entry in-place:
 *  - Updates linked principal/interest CashFlowEntry records in-place (ZERO duplicate Money In records).
 *  - Recalculates parent loan's totalPrincipalReturned, totalInterestReceived, outstandingBalance, and status.
 *  - Updates Cash/Bank balances cleanly when amount or account changes.
 *  - Appends auditHistory to both the repayment and parent loan.
 */
export function editLoanRepaymentTx(
  moneyLentRecords: MoneyLentRecord[],
  moneyLentRepayments: MoneyLentRepayment[],
  cashFlow: CashFlowEntry[],
  input: EditLoanRepaymentInput
): {
  moneyLentRecords: MoneyLentRecord[];
  moneyLentRepayments: MoneyLentRepayment[];
  cashFlow: CashFlowEntry[];
  repayment: MoneyLentRepayment;
  loan: MoneyLentRecord;
} {
  const existingRep = moneyLentRepayments.find(r => r.id === input.repaymentId && !r.isReversed);
  if (!existingRep) {
    throw new Error('Collection entry not found or already reversed.');
  }

  const loan = moneyLentRecords.find(l => l.id === existingRep.moneyLentId);
  if (!loan) {
    throw new Error('Parent loan record not found.');
  }

  const nextPrincipal =
    input.principalReturned !== undefined
      ? round2(Math.max(0, Number(input.principalReturned) || 0))
      : existingRep.principalReturned;
  const nextInterest =
    input.interestReceived !== undefined
      ? round2(Math.max(0, Number(input.interestReceived) || 0))
      : existingRep.interestReceived;
  const nextTotal = round2(nextPrincipal + nextInterest);

  if (nextTotal <= 0) {
    throw new Error('Collection amount must be greater than ₹0.');
  }

  const otherPrincipal = round2(
    moneyLentRepayments
      .filter(r => !r.isReversed && r.moneyLentId === loan.id && r.id !== existingRep.id)
      .reduce((sum, r) => sum + (Number(r.principalReturned) || 0), 0)
  );
  const maxAllowedPrincipal = round2(Math.max(0, loan.amountGiven - otherPrincipal));
  if (nextPrincipal > maxAllowedPrincipal + 0.01) {
    throw new Error(
      `Principal collection (₹${nextPrincipal.toLocaleString('en-IN')}) exceeds remaining loan principal capacity (₹${maxAllowedPrincipal.toLocaleString('en-IN')}). Enter extra amount as Interest.`
    );
  }

  const nextAccountType = input.accountType ?? existingRep.accountType;
  const nextBankId = nextAccountType === 'bank' ? (input.bankAccountId ?? existingRep.bankAccountId) : undefined;
  if (nextAccountType === 'bank' && !nextBankId) {
    throw new Error('Please select a receiving Bank Account for UPI / Bank Transfer.');
  }

  const nextDate = input.date || existingRep.date;
  const nextMode = input.paymentMode ?? existingRep.paymentMode;
  const nextModeChoice = input.paymentModeChoice ?? existingRep.paymentModeChoice;
  const nextRef = input.transactionRef !== undefined ? (input.transactionRef.trim() || undefined) : existingRep.transactionRef;
  const nextNotes = input.notes !== undefined ? (input.notes.trim() || undefined) : existingRep.notes;
  const nextBankName = nextAccountType === 'bank' ? (input.bankAccountName ?? existingRep.bankAccountName) : undefined;

  const changes: MoneyLendingAuditChange[] = [];
  const pushDiff = (field: string, beforeVal: unknown, afterVal: unknown) => {
    const b = String(beforeVal ?? '—');
    const a = String(afterVal ?? '—');
    if (b !== a) changes.push({ field, before: b, after: a });
  };
  pushDiff('Collection Date', existingRep.date, nextDate);
  pushDiff('Principal Collected', `₹${existingRep.principalReturned}`, `₹${nextPrincipal}`);
  pushDiff('Interest Received', `₹${existingRep.interestReceived}`, `₹${nextInterest}`);
  pushDiff('Payment Mode', existingRep.paymentMode, nextMode);
  pushDiff('Receiving Account', existingRep.accountType === 'cash' ? 'Cash' : (existingRep.bankAccountName || existingRep.bankAccountId || 'Bank'), nextAccountType === 'cash' ? 'Cash' : (nextBankName || nextBankId || 'Bank'));
  pushDiff('Reference #', existingRep.transactionRef || '—', nextRef || '—');
  pushDiff('Remarks', existingRep.notes || '—', nextNotes || '—');

  const now = new Date().toISOString();
  const auditEntry: MoneyLendingAuditEntry = {
    id: uid('aud'),
    timestamp: now,
    editedBy: input.editedBy || 'CRM User',
    summary: changes.length > 0 ? `Edited collection (${existingRep.date}): ${changes.map(c => c.field).join(', ')}` : 'Collection updated',
    changes,
  };

  // Update CashFlow entries in-place without ever duplicating
  let nextCashFlow = [...cashFlow];
  let nextPrincipalCfId = existingRep.principalCashFlowId;
  let nextInterestCfId = existingRep.interestCashFlowId;

  // Principal CashFlow sync
  const principalCfIdx = nextCashFlow.findIndex(
    c =>
      (existingRep.principalCashFlowId && c.id === existingRep.principalCashFlowId) ||
      (!existingRep.principalCashFlowId && c.moneyLentRepaymentId === existingRep.id && c.accountingNature === 'loan_return_principal')
  );
  if (nextPrincipal > 0) {
    if (principalCfIdx !== -1) {
      nextPrincipalCfId = nextCashFlow[principalCfIdx].id;
      nextCashFlow[principalCfIdx] = {
        ...nextCashFlow[principalCfIdx],
        date: nextDate,
        amount: nextPrincipal,
        paymentMode: nextMode,
        paymentModeChoice: nextModeChoice,
        accountType: nextAccountType,
        bankAccountId: nextBankId,
        referenceNumber: nextRef,
        notes: nextNotes,
        description: `Loan Return (Principal) from ${loan.personName}${nextNotes ? ` — ${nextNotes}` : ''}`,
        isReversed: false,
      };
    } else {
      nextPrincipalCfId = uid('cf');
      nextCashFlow = [
        {
          id: nextPrincipalCfId,
          date: nextDate,
          type: 'income',
          accountingNature: 'loan_return_principal',
          category: 'Loan Return Received',
          categoryId: 'mfc-lending-return',
          categoryName: 'Loan Return Received',
          subcategory: 'Loan Principal Returned',
          subcategoryId: 'mfc-lending-return-principal',
          description: `Loan Return (Principal) from ${loan.personName}${nextNotes ? ` — ${nextNotes}` : ''}`,
          amount: nextPrincipal,
          paymentMode: nextMode,
          paymentModeChoice: nextModeChoice,
          accountType: nextAccountType,
          bankAccountId: nextBankId,
          referenceId: loan.id,
          referenceNumber: nextRef,
          payeeOrCustomer: loan.personName,
          contactId: loan.contactId,
          contactType: loan.contactType,
          contactPhone: loan.mobileNumber,
          moneyLentId: loan.id,
          moneyLentRepaymentId: existingRep.id,
          sourceModule: 'lending',
          sourceDocId: existingRep.id,
          notes: nextNotes,
          createdBy: existingRep.createdBy || input.editedBy || 'CRM User',
          createdAt: existingRep.createdAt || now,
        },
        ...nextCashFlow,
      ];
    }
  } else if (principalCfIdx !== -1) {
    // Principal edited down to ₹0: remove/reverse old principal CashFlow entry
    nextCashFlow.splice(principalCfIdx, 1);
    nextPrincipalCfId = undefined;
  }

  // Interest CashFlow sync
  const interestCfIdx = nextCashFlow.findIndex(
    c =>
      (existingRep.interestCashFlowId && c.id === existingRep.interestCashFlowId) ||
      (!existingRep.interestCashFlowId && c.moneyLentRepaymentId === existingRep.id && c.accountingNature === 'loan_return_interest')
  );
  if (nextInterest > 0) {
    if (interestCfIdx !== -1) {
      nextInterestCfId = nextCashFlow[interestCfIdx].id;
      nextCashFlow[interestCfIdx] = {
        ...nextCashFlow[interestCfIdx],
        date: nextDate,
        amount: nextInterest,
        paymentMode: nextMode,
        paymentModeChoice: nextModeChoice,
        accountType: nextAccountType,
        bankAccountId: nextBankId,
        referenceNumber: nextRef,
        notes: nextNotes,
        description: `Loan Interest Received from ${loan.personName}${nextNotes ? ` — ${nextNotes}` : ''}`,
        isReversed: false,
      };
    } else {
      nextInterestCfId = uid('cf');
      nextCashFlow = [
        {
          id: nextInterestCfId,
          date: nextDate,
          type: 'income',
          accountingNature: 'loan_return_interest',
          category: 'Loan Return Received',
          categoryId: 'mfc-lending-return',
          categoryName: 'Loan Return Received',
          subcategory: 'Loan Interest Income',
          subcategoryId: 'mfc-lending-return-interest',
          description: `Loan Interest Received from ${loan.personName}${nextNotes ? ` — ${nextNotes}` : ''}`,
          amount: nextInterest,
          paymentMode: nextMode,
          paymentModeChoice: nextModeChoice,
          accountType: nextAccountType,
          bankAccountId: nextBankId,
          referenceId: loan.id,
          referenceNumber: nextRef,
          payeeOrCustomer: loan.personName,
          contactId: loan.contactId,
          contactType: loan.contactType,
          contactPhone: loan.mobileNumber,
          moneyLentId: loan.id,
          moneyLentRepaymentId: existingRep.id,
          sourceModule: 'lending',
          sourceDocId: existingRep.id,
          notes: nextNotes,
          createdBy: existingRep.createdBy || input.editedBy || 'CRM User',
          createdAt: existingRep.createdAt || now,
        },
        ...nextCashFlow,
      ];
    }
  } else if (interestCfIdx !== -1) {
    nextCashFlow.splice(interestCfIdx, 1);
    nextInterestCfId = undefined;
  }

  const updatedRepayment: MoneyLentRepayment = {
    ...existingRep,
    date: nextDate,
    principalReturned: nextPrincipal,
    interestReceived: nextInterest,
    totalReceived: nextTotal,
    paymentMode: nextMode,
    paymentModeChoice: nextModeChoice,
    accountType: nextAccountType,
    bankAccountId: nextBankId,
    bankAccountName: nextBankName,
    transactionRef: nextRef,
    notes: nextNotes,
    principalCashFlowId: nextPrincipalCfId,
    interestCashFlowId: nextInterestCfId,
    auditHistory: [auditEntry, ...(existingRep.auditHistory || [])],
    updatedAt: now,
  };

  const nextRepayments = moneyLentRepayments.map(r => (r.id === existingRep.id ? updatedRepayment : r));

  // Recalculate parent loan totals from all active repayments
  const activeForLoan = nextRepayments.filter(r => !r.isReversed && r.moneyLentId === loan.id);
  const nextTotalPrincipal = round2(activeForLoan.reduce((s, r) => s + (Number(r.principalReturned) || 0), 0));
  const nextTotalInterest = round2(activeForLoan.reduce((s, r) => s + (Number(r.interestReceived) || 0), 0));
  const nextOutstanding = round2(Math.max(0, loan.amountGiven - nextTotalPrincipal));
  const nextStatus: 'active' | 'settled' = nextOutstanding <= 0.01 ? 'settled' : 'active';

  const updatedLoan: MoneyLentRecord = {
    ...loan,
    totalPrincipalReturned: nextTotalPrincipal,
    totalInterestReceived: nextTotalInterest,
    outstandingBalance: nextOutstanding,
    status: nextStatus,
    auditHistory: [auditEntry, ...(loan.auditHistory || [])],
    updatedAt: now,
  };

  const nextLoans = moneyLentRecords.map(l => (l.id === loan.id ? updatedLoan : l));

  return {
    moneyLentRecords: nextLoans,
    moneyLentRepayments: nextRepayments,
    cashFlow: nextCashFlow,
    repayment: updatedRepayment,
    loan: updatedLoan,
  };
}


