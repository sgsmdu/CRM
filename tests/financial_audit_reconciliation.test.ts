import assert from 'node:assert/strict';
import type {
  BankAccount,
  CashFlowEntry,
  Customer,
  CustomerPaymentAllocation,
  Employee,
  Invoice,
  MoneyLentRecord,
  MoneyLentRepayment,
  SalaryPayment,
  Vendor,
  VendorBill,
  VendorPaymentAllocation,
  VendorPaymentRecord,
} from '../src/types';
import {
  editCashFlowTransactionTx,
  editSalaryInstallmentTx,
  FinancialSnapshot,
  voidCashFlowTransactionTx,
  voidSalaryInstallmentTx,
} from '../src/utils/financialEngine';
import {
  applyReconciliationFixTx,
  runFinancialAudit,
} from '../src/utils/financialReconciliation';
import { buildVendorCompleteLedger } from '../src/utils/vendorLedger';
import { getCustomerFinancialSummary } from '../src/utils/moneyFlow';
import { calculateEmployeeMonthlySalary } from '../src/utils/advancedFinance';
import { round2 } from '../src/utils/accounting';

function computeBankBalance(bank: BankAccount, cashFlow: CashFlowEntry[]): number {
  let bal = Number(bank.openingBalance) || 0;
  for (const e of cashFlow) {
    if (e.isReversed) continue;
    if (e.isTransfer || e.type === 'transfer') {
      if (e.accountType === 'bank' && e.bankAccountId === bank.id) bal -= e.amount;
      if (e.toAccountType === 'bank' && e.toBankAccountId === bank.id) bal += e.amount;
      continue;
    }
    const isBank = e.accountType === 'bank' || (!e.accountType && e.paymentMode !== 'cash');
    if (!isBank || e.bankAccountId !== bank.id) continue;
    if (e.type === 'income') bal += e.amount;
    else if (e.type === 'expense') bal -= e.amount;
  }
  return round2(bal);
}

function computeCashBalance(openingCash: number, cashFlow: CashFlowEntry[]): number {
  let bal = openingCash;
  for (const e of cashFlow) {
    if (e.isReversed) continue;
    if (e.isTransfer || e.type === 'transfer') {
      if (e.accountType === 'cash') bal -= e.amount;
      if (e.toAccountType === 'cash') bal += e.amount;
      continue;
    }
    const isCash = e.accountType === 'cash' || (!e.accountType && e.paymentMode === 'cash');
    if (!isCash) continue;
    if (e.type === 'income') bal += e.amount;
    else if (e.type === 'expense') bal -= e.amount;
  }
  return round2(bal);
}

function makeBaseSnapshot(): FinancialSnapshot {
  const sbi: BankAccount = {
    id: 'bank-sbi',
    bankName: 'State Bank of India',
    accountHolder: 'Spider Grid Solutions',
    accountNumber: '123456789012',
    accountType: 'current',
    openingBalance: 50000,
    isActive: true,
    createdAt: '2026-01-01',
  };
  const indianBank: BankAccount = {
    id: 'bank-ib',
    bankName: 'Indian Bank',
    accountHolder: 'Spider Grid Solutions',
    accountNumber: '987654321098',
    accountType: 'savings',
    openingBalance: 30000,
    isActive: true,
    createdAt: '2026-01-01',
  };

  const vendorA: Vendor = {
    id: 'ven-a',
    name: 'Vendor A Electronics',
    phone: '9876500001',
    category: 'Spares',
    createdAt: '2026-01-01',
  };
  const vendorB: Vendor = {
    id: 'ven-b',
    name: 'Vendor B Distributors',
    phone: '9876500002',
    category: 'Spares',
    createdAt: '2026-01-01',
  };
  const customerC: Customer = {
    id: 'cust-c',
    slNo: 1,
    name: 'Customer C Corp',
    phone: '9876500003',
    area: 'Madurai',
    about: 'CCTV',
    reference: 'Direct',
    details: '',
    phoneBook: 'Yes',
    createdAt: '2026-04-01',
  };
  const emp1: Employee = {
    id: 'emp-1',
    name: 'Karthik Tech',
    role: 'Technician',
    phone: '9876500009',
    salaryType: 'daily',
    dailySalary: 1000,
    monthlySalary: 0,
    joiningDate: '2026-01-01',
    status: 'active',
  };

  return {
    cashFlow: [],
    vendorBills: [],
    vendorPayments: [],
    vendorPaymentAllocations: [],
    invoices: [],
    invoicePayments: [],
    customerPaymentAllocations: [],
    moneyLentRecords: [],
    moneyLentRepayments: [],
    salaryPayments: [],
    loans: [],
    loanPayments: [],
    savingsAccounts: [],
    savingsTransactions: [],
    investments: [],
    investmentTransactions: [],
    bankAccounts: [sbi, indianBank],
    vendors: [vendorA, vendorB],
    customers: [customerC],
    employees: [emp1],
  };
}

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  PASS: ${name}`);
}

console.log('Running SGS CRM Financial Audit, Edit/Void & Reconciliation Tests...');

// ============================================================================
// TEST 1: Money Out Edit (₹10,000 SBI -> ₹8,000 Indian Bank)
// ============================================================================
test('Test 1: Money Out Edit reverses SBI (+10k), deducts Indian Bank (-8k), updates Vendor & Bill with zero duplicates', () => {
  const snap = makeBaseSnapshot();
  const sbi = snap.bankAccounts[0];
  const ib = snap.bankAccounts[1];
  const vendorA = snap.vendors[0];

  const bill1: VendorBill = {
    id: 'vb-a1',
    vendorId: vendorA.id,
    vendorName: vendorA.name,
    invoiceNumber: 'VB-A001',
    invoiceDate: '2026-04-01',
    items: [],
    subtotal: 15000,
    taxAmount: 0,
    totalAmount: 15000,
    paidAmount: 10000,
    paymentStatus: 'partial',
    createdAt: '2026-04-01',
  };
  const cf1: CashFlowEntry = {
    id: 'cf-out-1',
    date: '2026-04-02',
    type: 'expense',
    category: 'Vendor Payment',
    description: 'Paid Vendor A',
    amount: 10000,
    paymentMode: 'upi',
    accountType: 'bank',
    bankAccountId: sbi.id,
    payeeOrCustomer: vendorA.name,
    vendorId: vendorA.id,
    vendorBillId: bill1.id,
    moneyOutTxType: 'vendor_payment',
    paymentReason: 'Vendor Payment',
  };
  const vAlloc1: VendorPaymentAllocation = {
    id: 'valloc-1',
    vendorId: vendorA.id,
    vendorName: vendorA.name,
    date: '2026-04-02',
    totalAmount: 10000,
    allocatedTotal: 10000,
    unallocatedAmount: 0,
    paymentMode: 'upi',
    accountType: 'bank',
    bankAccountId: sbi.id,
    cashFlowEntryId: cf1.id,
    allocations: [{ vendorBillId: bill1.id, vendorBillNumber: bill1.invoiceNumber, amount: 10000 }],
    createdAt: '2026-04-02T10:00:00Z',
  };
  const vp1: VendorPaymentRecord = {
    id: 'vp-1',
    vendorId: vendorA.id,
    vendorName: vendorA.name,
    vendorBillId: bill1.id,
    vendorBillNumber: bill1.invoiceNumber,
    date: '2026-04-02',
    amount: 10000,
    paymentMode: 'upi',
    accountType: 'bank',
    bankAccountId: sbi.id,
    cashFlowEntryId: cf1.id,
    allocationId: vAlloc1.id,
    createdAt: '2026-04-02T10:00:00Z',
  };

  snap.vendorBills = [bill1];
  snap.cashFlow = [cf1];
  snap.vendorPaymentAllocations = [vAlloc1];
  snap.vendorPayments = [vp1];

  assert.equal(computeBankBalance(sbi, snap.cashFlow), 40000);
  assert.equal(computeBankBalance(ib, snap.cashFlow), 30000);

  // Edit: ₹10,000 SBI -> ₹8,000 Indian Bank
  const res = editCashFlowTransactionTx(snap, cf1.id, {
    amount: 8000,
    accountType: 'bank',
    bankAccountId: ib.id,
    paymentMode: 'bank_transfer',
    editReason: 'Actually paid ₹8,000 from Indian Bank',
    performedBy: 'admin@sgs.in',
  });

  const next = res.snapshot;
  assert.equal(computeBankBalance(sbi, next.cashFlow), 50000);
  assert.equal(computeBankBalance(ib, next.cashFlow), 22000);

  assert.equal(next.cashFlow.filter(c => !c.isReversed).length, 1);
  assert.equal(next.cashFlow[0].amount, 8000);
  assert.equal(next.cashFlow[0].previousAmount, 10000);
  assert.equal(next.cashFlow[0].bankAccountId, ib.id);
  assert.equal((next.cashFlow[0].auditHistory || []).length, 1);

  assert.equal(next.vendorBills[0].paidAmount, 8000);
  assert.equal(next.vendorBills[0].paymentStatus, 'partial');
  const ledger = buildVendorCompleteLedger({
    vendor: vendorA,
    vendorBills: next.vendorBills,
    vendorPayments: next.vendorPayments,
    vendorPaymentAllocations: next.vendorPaymentAllocations,
    cashFlow: next.cashFlow,
    bankAccounts: next.bankAccounts,
  });
  assert.equal(ledger.summary.totalPurchaseAmount, 15000);
  assert.equal(ledger.summary.totalPaidOut, 8000);
  assert.equal(ledger.summary.totalOutstandingBalance, 7000);
});

// ============================================================================
// TEST 2: Money Out Delete / Void (₹5,000 reversed across Vendor, Bills & Bank)
// ============================================================================
test('Test 2: Money Out Void reverses Bank balance (+5k), Vendor Total Paid (-5k), restores Bill & retains audit trail', () => {
  const snap = makeBaseSnapshot();
  const sbi = snap.bankAccounts[0];
  const vendorA = snap.vendors[0];

  const bill: VendorBill = {
    id: 'vb-a2',
    vendorId: vendorA.id,
    vendorName: vendorA.name,
    invoiceNumber: 'VB-A002',
    invoiceDate: '2026-04-03',
    items: [],
    subtotal: 12000,
    taxAmount: 0,
    totalAmount: 12000,
    paidAmount: 5000,
    paymentStatus: 'partial',
    createdAt: '2026-04-03',
  };
  const cf: CashFlowEntry = {
    id: 'cf-out-5k',
    date: '2026-04-04',
    type: 'expense',
    category: 'Vendor Payment',
    description: 'Vendor A partial payment',
    amount: 5000,
    paymentMode: 'upi',
    accountType: 'bank',
    bankAccountId: sbi.id,
    payeeOrCustomer: vendorA.name,
    vendorId: vendorA.id,
    vendorBillId: bill.id,
    moneyOutTxType: 'vendor_payment',
  };
  const vAlloc: VendorPaymentAllocation = {
    id: 'valloc-5k',
    vendorId: vendorA.id,
    vendorName: vendorA.name,
    date: '2026-04-04',
    totalAmount: 5000,
    allocatedTotal: 5000,
    unallocatedAmount: 0,
    paymentMode: 'upi',
    accountType: 'bank',
    bankAccountId: sbi.id,
    cashFlowEntryId: cf.id,
    allocations: [{ vendorBillId: bill.id, vendorBillNumber: bill.invoiceNumber, amount: 5000 }],
    createdAt: '2026-04-04T09:00:00Z',
  };
  const vp: VendorPaymentRecord = {
    id: 'vp-5k',
    vendorId: vendorA.id,
    vendorName: vendorA.name,
    vendorBillId: bill.id,
    vendorBillNumber: bill.invoiceNumber,
    date: '2026-04-04',
    amount: 5000,
    paymentMode: 'upi',
    accountType: 'bank',
    bankAccountId: sbi.id,
    cashFlowEntryId: cf.id,
    allocationId: vAlloc.id,
    createdAt: '2026-04-04T09:00:00Z',
  };

  snap.vendorBills = [bill];
  snap.cashFlow = [cf];
  snap.vendorPaymentAllocations = [vAlloc];
  snap.vendorPayments = [vp];

  const voidRes = voidCashFlowTransactionTx(snap, cf.id, {
    reason: 'Duplicate entry posted in error',
    performedBy: 'admin@sgs.in',
  });
  const next = voidRes.snapshot;

  assert.equal(next.cashFlow.length, 1);
  assert.equal(next.cashFlow[0].isReversed, true);
  assert.ok(next.cashFlow[0].reversedTransactionId);
  assert.equal(next.cashFlow[0].reversalReason, 'Duplicate entry posted in error');
  assert.equal(computeBankBalance(sbi, next.cashFlow), 50000);

  assert.equal(next.vendorBills[0].paidAmount, 0);
  assert.equal(next.vendorBills[0].paymentStatus, 'pending');
  assert.equal(next.vendorPayments[0].isReversed, true);
  assert.equal(next.vendorPaymentAllocations[0].isReversed, true);

  const ledger = buildVendorCompleteLedger({
    vendor: vendorA,
    vendorBills: next.vendorBills,
    vendorPayments: next.vendorPayments,
    vendorPaymentAllocations: next.vendorPaymentAllocations,
    cashFlow: next.cashFlow,
    bankAccounts: next.bankAccounts,
  });
  assert.equal(ledger.summary.totalPaidOut, 0);
  assert.equal(ledger.summary.totalOutstandingBalance, 12000);
  assert.equal(ledger.paymentHistory.length, 0);
});

// ============================================================================
// TEST 3 & TEST 4: Vendor Payment Without Bill Selection + Later Advance Allocation
// ============================================================================
test('Test 3 & 4: Vendor unallocated payment reduces overall Net Outstanding & later allocates to 2 bills with zero duplicate Money Out', () => {
  const snap = makeBaseSnapshot();
  const sbi = snap.bankAccounts[0];
  const vendorB = snap.vendors[1];

  const b1: VendorBill = {
    id: 'vb-b1', vendorId: vendorB.id, vendorName: vendorB.name, invoiceNumber: 'B-001',
    invoiceDate: '2026-04-01', items: [], subtotal: 10000, taxAmount: 0, totalAmount: 10000,
    paidAmount: 7000, paymentStatus: 'partial', createdAt: '2026-04-01',
  };
  const b2: VendorBill = {
    id: 'vb-b2', vendorId: vendorB.id, vendorName: vendorB.name, invoiceNumber: 'B-002',
    invoiceDate: '2026-04-02', items: [], subtotal: 8000, taxAmount: 0, totalAmount: 8000,
    paidAmount: 0, paymentStatus: 'pending', createdAt: '2026-04-02',
  };
  const b3: VendorBill = {
    id: 'vb-b3', vendorId: vendorB.id, vendorName: vendorB.name, invoiceNumber: 'B-003',
    invoiceDate: '2026-04-03', items: [], subtotal: 7000, taxAmount: 0, totalAmount: 7000,
    paidAmount: 0, paymentStatus: 'pending', createdAt: '2026-04-03',
  };

  const cf7k: CashFlowEntry = {
    id: 'cf-b-7k', date: '2026-04-02', type: 'expense', category: 'Vendor Payment',
    description: 'Paid B-001', amount: 7000, paymentMode: 'upi', accountType: 'bank',
    bankAccountId: sbi.id, payeeOrCustomer: vendorB.name, vendorId: vendorB.id,
    vendorBillId: b1.id, moneyOutTxType: 'vendor_payment',
  };
  const va7k: VendorPaymentAllocation = {
    id: 'va-b-7k', vendorId: vendorB.id, vendorName: vendorB.name, date: '2026-04-02',
    totalAmount: 7000, allocatedTotal: 7000, unallocatedAmount: 0, paymentMode: 'upi',
    accountType: 'bank', bankAccountId: sbi.id, cashFlowEntryId: cf7k.id,
    allocations: [{ vendorBillId: b1.id, vendorBillNumber: b1.invoiceNumber, amount: 7000 }],
    createdAt: '2026-04-02',
  };
  const vp7k: VendorPaymentRecord = {
    id: 'vp-b-7k', vendorId: vendorB.id, vendorName: vendorB.name, vendorBillId: b1.id,
    vendorBillNumber: b1.invoiceNumber, date: '2026-04-02', amount: 7000, paymentMode: 'upi',
    accountType: 'bank', bankAccountId: sbi.id, cashFlowEntryId: cf7k.id, allocationId: va7k.id,
    createdAt: '2026-04-02',
  };

  // TEST 3: ₹5,000 Money Out WITHOUT selecting any purchase bill
  const cf5k: CashFlowEntry = {
    id: 'cf-b-5k', date: '2026-04-05', type: 'expense', category: 'Vendor Payment',
    description: 'On-account payment to Vendor B', amount: 5000, paymentMode: 'upi',
    accountType: 'bank', bankAccountId: sbi.id, payeeOrCustomer: vendorB.name,
    vendorId: vendorB.id, moneyOutTxType: 'vendor_payment',
  };
  const va5k: VendorPaymentAllocation = {
    id: 'va-b-5k', vendorId: vendorB.id, vendorName: vendorB.name, date: '2026-04-05',
    totalAmount: 5000, allocatedTotal: 0, unallocatedAmount: 5000, paymentMode: 'upi',
    accountType: 'bank', bankAccountId: sbi.id, cashFlowEntryId: cf5k.id,
    allocations: [], createdAt: '2026-04-05',
  };

  snap.vendorBills = [b1, b2, b3];
  snap.cashFlow = [cf7k, cf5k];
  snap.vendorPaymentAllocations = [va7k, va5k];
  snap.vendorPayments = [vp7k];

  const ledgerBeforeAlloc = buildVendorCompleteLedger({
    vendor: vendorB,
    vendorBills: snap.vendorBills,
    vendorPayments: snap.vendorPayments,
    vendorPaymentAllocations: snap.vendorPaymentAllocations,
    cashFlow: snap.cashFlow,
    bankAccounts: snap.bankAccounts,
  });

  assert.equal(ledgerBeforeAlloc.summary.totalPurchaseAmount, 25000);
  assert.equal(ledgerBeforeAlloc.summary.totalAllocatedPayments, 7000);
  assert.equal(ledgerBeforeAlloc.summary.unallocatedVendorAdvance, 5000);
  assert.equal(ledgerBeforeAlloc.summary.totalPaidOut, 12000);
  assert.equal(ledgerBeforeAlloc.summary.totalOutstandingBalance, 13000);
  assert.equal(ledgerBeforeAlloc.summary.billWiseOutstanding, 18000);
  assert.equal(ledgerBeforeAlloc.summary.excessCreditBalance, 0);

  // TEST 4: Allocate ₹5,000 advance across 2 bills (₹3,000 to B-001, ₹2,000 to B-002)
  const allocRes = editCashFlowTransactionTx(snap, cf5k.id, {
    vendorBillAllocations: [
      { vendorBillId: b1.id, amount: 3000 },
      { vendorBillId: b2.id, amount: 2000 },
    ],
    editReason: 'Allocated ₹5,000 vendor advance to B-001 and B-002',
    performedBy: 'admin@sgs.in',
  });
  const afterAlloc = allocRes.snapshot;

  assert.equal(afterAlloc.cashFlow.filter(c => !c.isReversed).length, 2);
  assert.equal(computeBankBalance(sbi, afterAlloc.cashFlow), 50000 - 7000 - 5000);

  const b1After = afterAlloc.vendorBills.find(b => b.id === b1.id)!;
  const b2After = afterAlloc.vendorBills.find(b => b.id === b2.id)!;
  assert.equal(b1After.paidAmount, 10000);
  assert.equal(b1After.paymentStatus, 'paid');
  assert.equal(b2After.paidAmount, 2000);
  assert.equal(b2After.paymentStatus, 'partial');

  const ledgerAfterAlloc = buildVendorCompleteLedger({
    vendor: vendorB,
    vendorBills: afterAlloc.vendorBills,
    vendorPayments: afterAlloc.vendorPayments,
    vendorPaymentAllocations: afterAlloc.vendorPaymentAllocations,
    cashFlow: afterAlloc.cashFlow,
    bankAccounts: afterAlloc.bankAccounts,
  });
  assert.equal(ledgerAfterAlloc.summary.totalAllocatedPayments, 12000);
  assert.equal(ledgerAfterAlloc.summary.unallocatedVendorAdvance, 0);
  assert.equal(ledgerAfterAlloc.summary.totalPaidOut, 12000);
  assert.equal(ledgerAfterAlloc.summary.totalOutstandingBalance, 13000);
  assert.equal(ledgerAfterAlloc.summary.billWiseOutstanding, 13000);

  // Overpayment -> Net Outstanding stays ₹0 (never negative) and Excess Vendor Credit tracked separately
  const excessCf: CashFlowEntry = {
    id: 'cf-b-20k', date: '2026-04-06', type: 'expense', category: 'Vendor Payment',
    description: 'Advance deposit', amount: 20000, paymentMode: 'upi', accountType: 'bank',
    bankAccountId: sbi.id, payeeOrCustomer: vendorB.name, vendorId: vendorB.id,
    moneyOutTxType: 'vendor_payment',
  };
  const excessVa: VendorPaymentAllocation = {
    id: 'va-b-20k', vendorId: vendorB.id, vendorName: vendorB.name, date: '2026-04-06',
    totalAmount: 20000, allocatedTotal: 0, unallocatedAmount: 20000, paymentMode: 'upi',
    accountType: 'bank', bankAccountId: sbi.id, cashFlowEntryId: excessCf.id,
    allocations: [], createdAt: '2026-04-06',
  };
  const ledgerExcess = buildVendorCompleteLedger({
    vendor: vendorB,
    vendorBills: afterAlloc.vendorBills,
    vendorPayments: afterAlloc.vendorPayments,
    vendorPaymentAllocations: [...afterAlloc.vendorPaymentAllocations, excessVa],
    cashFlow: [...afterAlloc.cashFlow, excessCf],
    bankAccounts: afterAlloc.bankAccounts,
  });
  assert.equal(ledgerExcess.summary.totalPurchaseAmount, 25000);
  assert.equal(ledgerExcess.summary.totalPaidOut, 32000);
  assert.equal(ledgerExcess.summary.totalOutstandingBalance, 0);
  assert.equal(ledgerExcess.summary.excessCreditBalance, 7000);
});

// ============================================================================
// TEST 5: Customer Payment Without Invoice Selection + Later Allocation + Void
// ============================================================================
test('Test 5: Customer unallocated Money In reduces Net Customer Outstanding, allocates later without duplicate Money In, and reverses cleanly on Void', () => {
  const snap = makeBaseSnapshot();
  const sbi = snap.bankAccounts[0];
  const custC = snap.customers[0];

  const inv1: Invoice = {
    id: 'inv-c1', invoiceNumber: 'SGS-101', type: 'invoice', date: '2026-04-01', customerId: custC.id,
    customerName: custC.name, customerPhone: custC.phone, items: [],
    subtotal: 10000, gstPercent: 0, taxAmount: 0, grandTotal: 10000, paidAmount: 0,
    paymentStatus: 'unpaid', paymentMode: 'upi', status: 'active',
  };
  const inv2: Invoice = {
    id: 'inv-c2', invoiceNumber: 'SGS-102', type: 'invoice', date: '2026-04-02', customerId: custC.id,
    customerName: custC.name, customerPhone: custC.phone, items: [],
    subtotal: 5000, gstPercent: 0, taxAmount: 0, grandTotal: 5000, paidAmount: 0,
    paymentStatus: 'unpaid', paymentMode: 'upi', status: 'active',
  };
  const cfIn: CashFlowEntry = {
    id: 'cf-in-6k', date: '2026-04-03', type: 'income', category: 'Customer Payment',
    description: 'Customer C advance', amount: 6000, paymentMode: 'upi', accountType: 'bank',
    bankAccountId: sbi.id, payeeOrCustomer: custC.name, customerId: custC.id,
  };
  const ca6k: CustomerPaymentAllocation = {
    id: 'ca-6k', customerId: custC.id, customerName: custC.name, date: '2026-04-03',
    totalAmount: 6000, allocatedTotal: 0, unallocatedAmount: 6000, paymentMode: 'upi',
    accountType: 'bank', bankAccountId: sbi.id, cashFlowEntryId: cfIn.id,
    allocations: [], createdAt: '2026-04-03',
  };

  snap.invoices = [inv1, inv2];
  snap.cashFlow = [cfIn];
  snap.customerPaymentAllocations = [ca6k];

  const sumBefore = getCustomerFinancialSummary(custC, snap.invoices, snap.invoicePayments, snap.customerPaymentAllocations);
  assert.equal(sumBefore.totalBilled, 15000);
  assert.equal(sumBefore.allocatedPaid, 0);
  assert.equal(sumBefore.unallocatedCredit, 6000);
  assert.equal(sumBefore.totalPaid, 6000);
  assert.equal(sumBefore.totalPending, 9000);
  assert.equal(sumBefore.billWisePending, 15000);

  // Allocate ₹6,000 across the 2 invoices (₹4,000 + ₹2,000) without creating a duplicate Money In
  const allocRes = editCashFlowTransactionTx(snap, cfIn.id, {
    customerInvoiceAllocations: [
      { invoiceId: inv1.id, amount: 4000 },
      { invoiceId: inv2.id, amount: 2000 },
    ],
    editReason: 'Allocated advance to SGS-101 & SGS-102',
    performedBy: 'admin@sgs.in',
  });
  const afterAlloc = allocRes.snapshot;
  assert.equal(afterAlloc.cashFlow.filter(c => !c.isReversed).length, 1);
  assert.equal(computeBankBalance(sbi, afterAlloc.cashFlow), 56000);

  const sumAfter = getCustomerFinancialSummary(custC, afterAlloc.invoices, afterAlloc.invoicePayments, afterAlloc.customerPaymentAllocations);
  assert.equal(sumAfter.allocatedPaid, 6000);
  assert.equal(sumAfter.unallocatedCredit, 0);
  assert.equal(sumAfter.totalPaid, 6000);
  assert.equal(sumAfter.totalPending, 9000);
  assert.equal(afterAlloc.invoices.find(i => i.id === inv1.id)!.paidAmount, 4000);
  assert.equal(afterAlloc.invoices.find(i => i.id === inv2.id)!.paidAmount, 2000);

  // Void the customer Money In -> restores invoices to ₹0 paid and SBI back to ₹50,000
  const voidRes = voidCashFlowTransactionTx(afterAlloc, cfIn.id, {
    reason: 'UPI failed / bounced',
    performedBy: 'admin@sgs.in',
  });
  const afterVoid = voidRes.snapshot;
  assert.equal(computeBankBalance(sbi, afterVoid.cashFlow), 50000);
  assert.equal(afterVoid.invoices.find(i => i.id === inv1.id)!.paidAmount, 0);
  assert.equal(afterVoid.invoices.find(i => i.id === inv2.id)!.paidAmount, 0);
  const sumVoid = getCustomerFinancialSummary(custC, afterVoid.invoices, afterVoid.invoicePayments, afterVoid.customerPaymentAllocations);
  assert.equal(sumVoid.totalPaid, 0);
  assert.equal(sumVoid.totalPending, 15000);
});

// ============================================================================
// TEST 6: Cross-Module Reconciliation & Admin Audit Fix Engine
// ============================================================================
test('Test 6: Financial Audit detects all discrepancy types and confirmation-gated fixes reconcile cleanly to zero drift', () => {
  const snap = makeBaseSnapshot();
  const sbi = snap.bankAccounts[0];
  const vendorA = snap.vendors[0];
  const custC = snap.customers[0];

  const driftedBill: VendorBill = {
    id: 'vb-drift', vendorId: vendorA.id, vendorName: vendorA.name, invoiceNumber: 'DRIFT-VB1',
    invoiceDate: '2026-04-01', items: [], subtotal: 10000, taxAmount: 0, totalAmount: 10000,
    paidAmount: 5000, paymentStatus: 'partial', createdAt: '2026-04-01',
  };
  const driftedInv: Invoice = {
    id: 'inv-drift', invoiceNumber: 'DRIFT-INV1', type: 'invoice', date: '2026-04-01', customerId: custC.id,
    customerName: custC.name, customerPhone: custC.phone, items: [],
    subtotal: 8000, gstPercent: 0, taxAmount: 0, grandTotal: 8000, paidAmount: 3000,
    paymentStatus: 'partial', paymentMode: 'upi', status: 'active',
  };
  const orphanVp: VendorPaymentRecord = {
    id: 'vp-orphan', vendorId: vendorA.id, vendorName: vendorA.name, vendorBillId: driftedBill.id,
    vendorBillNumber: driftedBill.invoiceNumber, date: '2026-04-02', amount: 2000,
    paymentMode: 'upi', accountType: 'bank', bankAccountId: sbi.id,
    cashFlowEntryId: 'cf-deleted-missing', createdAt: '2026-04-02',
  };
  const unlinkedOut: CashFlowEntry = {
    id: 'cf-unlinked-ven', date: '2026-04-03', type: 'expense', category: 'Vendor Payment',
    description: 'Manual unlinked vendor payout', amount: 4000, paymentMode: 'upi',
    accountType: 'bank', bankAccountId: sbi.id, payeeOrCustomer: vendorA.name,
    vendorId: vendorA.id, moneyOutTxType: 'vendor_payment',
  };
  const driftedLoan: MoneyLentRecord = {
    id: 'loan-drift', contactId: 'cnt-1', personName: 'Ramesh Friend', contactType: 'friend',
    dateGiven: '2026-04-01', amountGiven: 10000, interestType: 'none', totalPrincipalReturned: 0,
    totalInterestReceived: 0, outstandingBalance: 10000, paymentMode: 'upi', accountType: 'bank',
    bankAccountId: sbi.id, reason: 'Friend Loan', status: 'active', createdAt: '2026-04-01',
    updatedAt: '2026-04-01',
  };
  const repay: MoneyLentRepayment = {
    id: 'rep-1', moneyLentId: driftedLoan.id, contactId: 'cnt-1', personName: 'Ramesh Friend',
    date: '2026-04-04', principalReturned: 2000, interestReceived: 0, totalReceived: 2000,
    paymentMode: 'upi', accountType: 'bank', bankAccountId: sbi.id, createdAt: '2026-04-04',
  };

  snap.vendorBills = [driftedBill];
  snap.invoices = [driftedInv];
  snap.vendorPayments = [orphanVp];
  snap.cashFlow = [unlinkedOut];
  snap.moneyLentRecords = [driftedLoan];
  snap.moneyLentRepayments = [repay];

  const report1 = runFinancialAudit(snap);
  assert.ok(report1.issues.some(i => i.category === 'orphaned_vendor_payment'));
  assert.ok(report1.issues.some(i => i.category === 'vendor_bill_paid_mismatch'));
  assert.ok(report1.issues.some(i => i.category === 'invoice_paid_mismatch'));
  assert.ok(report1.issues.some(i => i.category === 'missing_vendor_payment'));
  assert.ok(report1.issues.some(i => i.category === 'loan_receivable_mismatch'));

  let current = snap;
  const auditLogs = [];
  for (let round = 0; round < 6; round++) {
    const rep = runFinancialAudit(current);
    const nextFixable = rep.issues.find(i => i.fixKind !== 'none');
    if (!nextFixable) break;
    const fixRes = applyReconciliationFixTx(
      current,
      nextFixable,
      'admin@sgs.in',
      `Verified and fixed ${nextFixable.category}`
    );
    current = fixRes.snapshot;
    auditLogs.push(fixRes.auditEntry);
  }

  const finalReport = runFinancialAudit(current);
  assert.equal(finalReport.counts.critical, 0);
  assert.equal(finalReport.counts.warning, 0);
  assert.ok(auditLogs.length >= 4);
  assert.equal(current.vendorBills[0].paidAmount, 0);
  assert.equal(current.invoices[0].paidAmount, 0);
  assert.equal(current.moneyLentRecords[0].outstandingBalance, 8000);
  assert.equal(current.vendorPaymentAllocations.length, 1);
  assert.equal(current.cashFlow.filter(c => !c.isReversed).length, 1);
});

// ============================================================================
// TEST 7: Transfer & Employee Salary Installment Edit/Void + Historical Preservation
// ============================================================================
test('Test 7: Transfer Edit/Void and Salary Installment Edit/Void preserve exact Cash, Bank & Salary balances', () => {
  const snap = makeBaseSnapshot();
  const sbi = snap.bankAccounts[0];
  const ib = snap.bankAccounts[1];
  const emp = snap.employees[0];
  const openingCash = 10000;

  // 7A. Transfer ₹4,000 Cash -> SBI
  const tr: CashFlowEntry = {
    id: 'cf-tr-1', date: '2026-04-05', type: 'transfer', isTransfer: true,
    transferType: 'cash_to_bank', category: 'Internal Transfer',
    description: 'Cash deposit to SBI', amount: 4000, paymentMode: 'cash',
    accountType: 'cash', toAccountType: 'bank', toBankAccountId: sbi.id,
  };
  snap.cashFlow = [tr];
  assert.equal(computeCashBalance(openingCash, snap.cashFlow), 6000);
  assert.equal(computeBankBalance(sbi, snap.cashFlow), 54000);

  // Edit Transfer -> ₹2,500 Cash -> Indian Bank
  const trEdit = editCashFlowTransactionTx(snap, tr.id, {
    amount: 2500,
    accountType: 'cash',
    toAccountType: 'bank',
    toBankAccountId: ib.id,
    editReason: 'Deposited into Indian Bank instead of SBI',
  });
  assert.equal(computeCashBalance(openingCash, trEdit.snapshot.cashFlow), 7500);
  assert.equal(computeBankBalance(sbi, trEdit.snapshot.cashFlow), 50000);
  assert.equal(computeBankBalance(ib, trEdit.snapshot.cashFlow), 32500);

  // Void Transfer -> restores Cash to ₹10,000 and Indian Bank to ₹30,000
  const trVoid = voidCashFlowTransactionTx(trEdit.snapshot, tr.id, { reason: 'Deposit cancelled' });
  assert.equal(computeCashBalance(openingCash, trVoid.snapshot.cashFlow), 10000);
  assert.equal(computeBankBalance(ib, trVoid.snapshot.cashFlow), 30000);

  // 7B. Employee Salary Installment Edit & Void
  const salCf: CashFlowEntry = {
    id: 'cf-sal-1', date: '2026-04-10', type: 'expense', category: 'Salary & Staff Wages',
    description: 'Salary payout Karthik', amount: 1500, paymentMode: 'cash',
    accountType: 'cash', payeeOrCustomer: emp.name, employeeId: emp.id,
    sourceModule: 'salary', sourceDocId: emp.id, paymentRecordId: 'pay-sal-1',
  };
  const salDoc: SalaryPayment = {
    id: 'sal-2026-04', employeeId: emp.id, month: '2026-04', baseSalary: 1000,
    daysPresent: 6, halfDays: 0, absentDays: 0, calculatedSalary: 6000,
    advanceDeduction: 0, bonus: 0, netPaid: 1500, paymentDate: '2026-04-10',
    paymentMode: 'cash', status: 'partial',
    payments: [{
      id: 'pay-sal-1', amount: 1500, paymentDate: '2026-04-10', paymentMode: 'cash',
      accountType: 'cash', cashFlowEntryId: salCf.id, notes: 'First installment',
    }],
  };

  // Edit Salary Installment: ₹1,500 Cash -> ₹2,500 SBI Bank
  const salEdit = editSalaryInstallmentTx([salDoc], [salCf], {
    salaryPaymentId: salDoc.id,
    installmentId: 'pay-sal-1',
    amount: 2500,
    paymentDate: '2026-04-10',
    paymentMode: 'upi',
    accountType: 'bank',
    bankAccountId: sbi.id,
    reason: 'Corrected amount and mode to SBI UPI',
  });
  assert.equal(computeCashBalance(openingCash, salEdit.cashFlow), 10000);
  assert.equal(computeBankBalance(sbi, salEdit.cashFlow), 47500);
  assert.equal(salEdit.salaryPayments[0].netPaid, 2500);

  const attendance6Days = ['01', '02', '03', '04', '05', '06'].map(d => ({
    id: `att-${d}`, employeeId: emp.id, date: `2026-04-${d}`, status: 'present' as const,
  }));
  const calcAfterEdit = calculateEmployeeMonthlySalary(
    emp, attendance6Days, salEdit.salaryPayments, [], '2026-04'
  );
  assert.equal(calcAfterEdit.grossEarnings, 6000);
  assert.equal(calcAfterEdit.totalPaid, 2500);
  assert.equal(calcAfterEdit.balanceDue, 3500);

  // Void Salary Installment -> restores SBI to ₹50,000 and Salary Paid to ₹0
  const salVoid = voidSalaryInstallmentTx(salEdit.salaryPayments, salEdit.cashFlow, {
    salaryPaymentId: salDoc.id,
    installmentId: 'pay-sal-1',
    reason: 'Wrong staff selected',
  });
  assert.equal(computeBankBalance(sbi, salVoid.cashFlow), 50000);
  assert.equal(salVoid.salaryPayments[0].netPaid, 0);
  const calcAfterVoid = calculateEmployeeMonthlySalary(
    emp, attendance6Days, salVoid.salaryPayments, [], '2026-04'
  );
  assert.equal(calcAfterVoid.totalPaid, 0);
  assert.equal(calcAfterVoid.balanceDue, 6000);
});

console.log(`\nALL ${passed} FINANCIAL AUDIT & RECONCILIATION TESTS PASSED!`);
