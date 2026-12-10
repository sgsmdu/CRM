import assert from 'node:assert/strict';
import type {
  BankAccount,
  CashFlowEntry,
  MoneyContact,
  MoneyLentRecord,
  MoneyLentRepayment,
  Vendor,
  VendorBill,
  VendorPaymentAllocation,
  VendorPaymentRecord,
} from '../src/types';
import {
  buildPersonWiseLedger,
  editLoanGivenTx,
  editLoanRepaymentTx,
  recordLoanGivenTx,
  recordLoanReturnTx,
  updateMoneyContactDetailsTx,
} from '../src/utils/moneyLending';
import {
  allocateVendorAdvanceToBillsTx,
  LedgerState,
  recordVendorMultiBillPaymentTx,
  round2,
} from '../src/utils/accounting';
import {
  buildVendorCompleteLedger,
  exportVendorLedgerToCsv,
  filterVendorLedger,
  matchesVendorRecord,
} from '../src/utils/vendorLedger';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`✓ ${name}`);
}

const bankAccounts: BankAccount[] = [
  {
    id: 'bank-hdfc',
    bankName: 'HDFC Bank',
    accountHolder: 'Spider Grid Solutions',
    accountNumber: '1234567890',
    accountType: 'current',
    openingBalance: 100000,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'bank-sbi',
    bankName: 'SBI Bank',
    accountHolder: 'Spider Grid Solutions',
    accountNumber: '9876543210',
    accountType: 'savings',
    openingBalance: 50000,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

function computeTestBalances(accounts: BankAccount[], entries: CashFlowEntry[], cashOpening = 0) {
  let cashBalance = cashOpening;
  const bankMap = new Map<string, number>();
  accounts.forEach(a => bankMap.set(a.id, a.openingBalance || 0));

  for (const cf of entries) {
    if (cf.isReversed) continue;
    const amt = round2(Number(cf.amount) || 0);
    if (cf.type === 'transfer') continue;
    const delta = cf.type === 'income' ? amt : -amt;
    const accType = cf.accountType || (cf.paymentMode === 'cash' ? 'cash' : 'bank');
    if (accType === 'cash') {
      cashBalance = round2(cashBalance + delta);
    } else if (cf.bankAccountId && bankMap.has(cf.bankAccountId)) {
      bankMap.set(cf.bankAccountId, round2((bankMap.get(cf.bankAccountId) || 0) + delta));
    }
  }
  return { cashBalance, bankMap };
}

// ============================================================================
// 1. CONTACT DETAILS EDIT — preserves ID & historical amounts/refs
// ============================================================================
test('Contact edit updates contact details & linked display info without mutating historical amounts or refs', () => {
  const contact: MoneyContact = {
    id: 'mc-1',
    name: 'Karthik Raja',
    phone: '9876500001',
    contactType: 'friend',
    address: 'Anna Nagar, Madurai',
    notes: 'Old note',
    createdAt: '2026-03-01T00:00:00.000Z',
    updatedAt: '2026-03-01T00:00:00.000Z',
  };

  let loans: MoneyLentRecord[] = [];
  let repayments: MoneyLentRepayment[] = [];
  let cashFlow: CashFlowEntry[] = [];

  const givenRes = recordLoanGivenTx(loans, cashFlow, {
    contactId: contact.id,
    personName: contact.name,
    mobileNumber: contact.phone,
    contactType: contact.contactType,
    amountGiven: 10000,
    dateGiven: '2026-03-02',
    paymentMode: 'upi',
    accountType: 'bank',
    bankAccountId: 'bank-hdfc',
    bankAccountName: 'HDFC Bank',
    transactionRef: 'UTR-LOAN-01',
    collectionFrequency: 'daily',
    dailyCollectionAmount: 500,
    interestType: 'none',
    reason: 'Short term support',
    createdBy: 'Admin',
  });
  loans = givenRes.moneyLentRecords;
  cashFlow = givenRes.cashFlow;

  const repRes = recordLoanReturnTx(loans, repayments, cashFlow, {
    moneyLentId: givenRes.record.id,
    date: '2026-03-03',
    principalReturned: 500,
    interestReceived: 0,
    paymentMode: 'cash',
    accountType: 'cash',
    transactionRef: 'RCPT-01',
    notes: 'Day 1 collection',
    createdBy: 'Admin',
  });
  loans = repRes.moneyLentRecords;
  repayments = repRes.moneyLentRepayments;
  cashFlow = repRes.cashFlow;

  const editContactRes = updateMoneyContactDetailsTx({
    contactId: 'mc-1',
    updates: {
      name: 'Karthik R. Madurai',
      phone: '9876599999',
      contactType: 'relative',
      address: 'KK Nagar, Madurai',
      notes: 'Updated contact info',
    },
    moneyContacts: [contact],
    moneyLentRecords: loans,
    moneyLentRepayments: repayments,
    cashFlow,
  });

  assert.equal(editContactRes.updatedContact?.id, 'mc-1');
  assert.equal(editContactRes.updatedContact?.name, 'Karthik R. Madurai');
  assert.equal(editContactRes.updatedContact?.phone, '9876599999');
  assert.equal(editContactRes.updatedContact?.address, 'KK Nagar, Madurai');
  assert.equal(editContactRes.updatedContact?.contactType, 'relative');

  // Linked loan, repayment, cashFlow display info refreshed; financial fields untouched
  assert.equal(editContactRes.moneyLentRecords[0].personName, 'Karthik R. Madurai');
  assert.equal(editContactRes.moneyLentRecords[0].amountGiven, 10000);
  assert.equal(editContactRes.moneyLentRecords[0].transactionRef, 'UTR-LOAN-01');
  assert.equal(editContactRes.moneyLentRepayments[0].personName, 'Karthik R. Madurai');
  assert.equal(editContactRes.moneyLentRepayments[0].principalReturned, 500);
  assert.equal(editContactRes.moneyLentRepayments[0].transactionRef, 'RCPT-01');
  assert.equal(editContactRes.cashFlow.length, 2);

  // Person ledger reflects edited address/notes/name cleanly
  const ledger = buildPersonWiseLedger({
    moneyContacts: editContactRes.moneyContacts,
    customers: [],
    vendors: [],
    employees: [],
    moneyLentRecords: editContactRes.moneyLentRecords,
    moneyLentRepayments: editContactRes.moneyLentRepayments,
    cashFlow: editContactRes.cashFlow,
  });
  assert.equal(ledger.length, 1);
  assert.equal(ledger[0].name, 'Karthik R. Madurai');
  assert.equal(ledger[0].address, 'KK Nagar, Madurai');
  assert.equal(ledger[0].outstandingLoanBalance, 9500);
});

// ============================================================================
// 2. LOAN DETAILS EDIT — preserves collections, zero duplicate Money Out, audit log
// ============================================================================
test('Loan edit recalculates balance, preserves collections, updates original CashFlow in-place, and records audit history', () => {
  let loans: MoneyLentRecord[] = [];
  let repayments: MoneyLentRepayment[] = [];
  let cashFlow: CashFlowEntry[] = [];

  const givenRes = recordLoanGivenTx(loans, cashFlow, {
    contactId: 'mc-2',
    personName: 'Senthil Kumar',
    mobileNumber: '9000011111',
    contactType: 'friend',
    amountGiven: 10000,
    dateGiven: '2026-03-01',
    paymentMode: 'cash',
    accountType: 'cash',
    collectionFrequency: 'daily',
    dailyCollectionAmount: 500,
    interestType: 'none',
    reason: 'Daily finance',
    createdBy: 'Admin',
  });
  loans = givenRes.moneyLentRecords;
  cashFlow = givenRes.cashFlow;

  // Record 2 collections totaling ₹1,500
  const r1 = recordLoanReturnTx(loans, repayments, cashFlow, {
    moneyLentId: givenRes.record.id,
    date: '2026-03-02',
    principalReturned: 500,
    interestReceived: 0,
    paymentMode: 'cash',
    accountType: 'cash',
    createdBy: 'Admin',
  });
  loans = r1.moneyLentRecords;
  repayments = r1.moneyLentRepayments;
  cashFlow = r1.cashFlow;

  const r2 = recordLoanReturnTx(loans, repayments, cashFlow, {
    moneyLentId: givenRes.record.id,
    date: '2026-03-03',
    principalReturned: 1000,
    interestReceived: 0,
    paymentMode: 'cash',
    accountType: 'cash',
    createdBy: 'Admin',
  });
  loans = r2.moneyLentRecords;
  repayments = r2.moneyLentRepayments;
  cashFlow = r2.cashFlow;

  const cfCountBefore = cashFlow.length;

  // Reject reducing loan below already collected ₹1,500
  assert.throws(
    () =>
      editLoanGivenTx(loans, repayments, cashFlow, {
        loanId: givenRes.record.id,
        amountGiven: 1200,
        editedBy: 'Admin',
      }),
    /cannot be less than already collected principal/
  );

  // Edit loan amount from ₹10,000 -> ₹12,000, switch source account to HDFC Bank, daily target -> ₹600
  const editRes = editLoanGivenTx(loans, repayments, cashFlow, {
    loanId: givenRes.record.id,
    amountGiven: 12000,
    dateGiven: '2026-03-01',
    paymentMode: 'upi',
    accountType: 'bank',
    bankAccountId: 'bank-hdfc',
    bankAccountName: 'HDFC Bank',
    dailyCollectionAmount: 600,
    notes: 'Increased loan by ₹2,000',
    editedBy: 'Admin',
  });

  // Same ID, same CashFlow count (zero duplicates!)
  assert.equal(editRes.record.id, givenRes.record.id);
  assert.equal(editRes.cashFlow.length, cfCountBefore);
  assert.equal(editRes.moneyLentRepayments.length, 2);

  // Remaining balance = 12000 - 1500 = 10500
  assert.equal(editRes.record.amountGiven, 12000);
  assert.equal(editRes.record.totalPrincipalReturned, 1500);
  assert.equal(editRes.record.outstandingBalance, 10500);
  assert.equal(editRes.record.dailyCollectionAmount, 600);
  assert.equal(editRes.record.status, 'active');

  // Linked loan CashFlow updated in-place
  const linkedLoanCf = editRes.cashFlow.find(cf => cf.id === givenRes.record.cashFlowEntryId);
  assert.ok(linkedLoanCf);
  assert.equal(linkedLoanCf.amount, 12000);
  assert.equal(linkedLoanCf.accountType, 'bank');
  assert.equal(linkedLoanCf.bankAccountId, 'bank-hdfc');

  // Audit history recorded changes
  assert.ok((editRes.record.auditHistory?.length || 0) >= 1);
  assert.ok(editRes.record.auditHistory![0].changes.some(c => c.field === 'Loan Amount'));
});

// ============================================================================
// 3. OLD DAILY COLLECTION EDIT — updates CashFlow in-place, balances & Cash/Bank accurate
// ============================================================================
test('Editing an older daily collection updates Money In in-place (zero duplicates) and recalculates loan & Cash/Bank balances', () => {
  let loans: MoneyLentRecord[] = [];
  let repayments: MoneyLentRepayment[] = [];
  let cashFlow: CashFlowEntry[] = [];

  const givenRes = recordLoanGivenTx(loans, cashFlow, {
    contactId: 'mc-3',
    personName: 'Murugan',
    contactType: 'friend',
    amountGiven: 5000,
    dateGiven: '2026-03-01',
    paymentMode: 'cash',
    accountType: 'cash',
    collectionFrequency: 'daily',
    dailyCollectionAmount: 500,
    interestType: 'none',
    reason: 'Daily collection test',
    createdBy: 'Admin',
  });
  loans = givenRes.moneyLentRecords;
  cashFlow = givenRes.cashFlow;

  const rep1 = recordLoanReturnTx(loans, repayments, cashFlow, {
    moneyLentId: givenRes.record.id,
    date: '2026-03-02',
    principalReturned: 500,
    interestReceived: 0,
    paymentMode: 'cash',
    accountType: 'cash',
    notes: 'Day 1',
    createdBy: 'Admin',
  });
  loans = rep1.moneyLentRecords;
  repayments = rep1.moneyLentRepayments;
  cashFlow = rep1.cashFlow;

  const rep2 = recordLoanReturnTx(loans, repayments, cashFlow, {
    moneyLentId: givenRes.record.id,
    date: '2026-03-03',
    principalReturned: 500,
    interestReceived: 0,
    paymentMode: 'cash',
    accountType: 'cash',
    notes: 'Day 2',
    createdBy: 'Admin',
  });
  loans = rep2.moneyLentRecords;
  repayments = rep2.moneyLentRepayments;
  cashFlow = rep2.cashFlow;

  const cfCountBefore = cashFlow.length; // 1 outflow + 2 inflows = 3

  // Edit Day 1 collection from ₹500 Cash -> ₹1,200 UPI (HDFC Bank) + ₹100 interest
  const editRep = editLoanRepaymentTx(loans, repayments, cashFlow, {
    repaymentId: rep1.repayment.id,
    date: '2026-03-02',
    principalReturned: 1200,
    interestReceived: 100,
    paymentMode: 'upi',
    accountType: 'bank',
    bankAccountId: 'bank-hdfc',
    bankAccountName: 'HDFC Bank',
    transactionRef: 'UPI-DAY1-FIX',
    notes: 'Corrected Day 1 entry',
    editedBy: 'Admin',
  });

  // Principal CashFlow updated in-place + 1 new Interest CashFlow added (zero duplicate principal entries)
  const principalCfs = editRep.cashFlow.filter(
    cf => cf.moneyLentRepaymentId === rep1.repayment.id && cf.accountingNature === 'loan_return_principal'
  );
  const interestCfs = editRep.cashFlow.filter(
    cf => cf.moneyLentRepaymentId === rep1.repayment.id && cf.accountingNature === 'loan_return_interest'
  );
  assert.equal(principalCfs.length, 1);
  assert.equal(interestCfs.length, 1);
  assert.equal(editRep.cashFlow.length, cfCountBefore + 1); // only the new interest leg was added

  // Loan totals recalculated: Principal = 1200 + 500 = 1700, Interest = 100, Remaining = 3300
  assert.equal(editRep.loan.totalPrincipalReturned, 1700);
  assert.equal(editRep.loan.totalInterestReceived, 100);
  assert.equal(editRep.loan.outstandingBalance, 3300);
  assert.equal(editRep.repayment.totalReceived, 1300);
  assert.ok((editRep.repayment.auditHistory?.length || 0) >= 1);

  // Cash & Bank balances reflect the edited payment mode/account accurately!
  // Cash: opening 0 - 5000 (loan given) + 500 (Day 2 cash) = -4500
  // HDFC Bank: opening 100000 + 1200 (principal) + 100 (interest) = 101300
  const balances = computeTestBalances(bankAccounts, editRep.cashFlow, 0);
  assert.equal(balances.cashBalance, -4500);
  assert.equal(balances.bankMap.get('bank-hdfc'), 101300);
});

// ============================================================================
// 4. VENDOR DETAILS LEDGER — Money Out sync, Multi-Bill Allocation, Vendor Advance, Zero Duplicates, Strict ID Match, Filters & CSV
// ============================================================================
const vendorA: Vendor = {
  id: 'vendor-pc',
  name: 'Pandiyan Computers',
  phone: '9443012345',
  gstin: '33AAACP1234A1Z5',
  category: 'IT Hardware',
  createdAt: '2026-01-01T00:00:00.000Z',
};

const vendorB: Vendor = {
  id: 'vendor-other',
  name: 'Pandiyan Computers Traders',
  phone: '9443099999',
  category: 'Cables',
  createdAt: '2026-01-01T00:00:00.000Z',
};

function makeEmptyLedgerState(bills: VendorBill[]): LedgerState {
  return {
    inventory: [],
    stockTx: [],
    cashFlow: [],
    invoices: [],
    vendorBills: bills,
  };
}

test('Vendor Ledger syncs ₹10,000 multi-bill Money Out payment accurately across PC/001, PC/002, PC/003', () => {
  const bills: VendorBill[] = [
    {
      id: 'bill-1',
      vendorId: vendorA.id,
      vendorName: vendorA.name,
      invoiceNumber: 'PC/001',
      invoiceDate: '2026-03-01',
      items: [],
      subtotal: 10000,
      taxAmount: 0,
      totalAmount: 10000,
      paidAmount: 0,
      paymentStatus: 'pending',
      createdAt: '2026-03-01T10:00:00.000Z',
    },
    {
      id: 'bill-2',
      vendorId: vendorA.id,
      vendorName: vendorA.name,
      invoiceNumber: 'PC/002',
      invoiceDate: '2026-03-02',
      items: [],
      subtotal: 20000,
      taxAmount: 0,
      totalAmount: 20000,
      paidAmount: 0,
      paymentStatus: 'pending',
      createdAt: '2026-03-02T10:00:00.000Z',
    },
    {
      id: 'bill-3',
      vendorId: vendorA.id,
      vendorName: vendorA.name,
      invoiceNumber: 'PC/003',
      invoiceDate: '2026-03-03',
      items: [],
      subtotal: 20000,
      taxAmount: 0,
      totalAmount: 20000,
      paidAmount: 0,
      paymentStatus: 'pending',
      createdAt: '2026-03-03T10:00:00.000Z',
    },
    // Different vendor bill to verify strict isolation
    {
      id: 'bill-other',
      vendorId: vendorB.id,
      vendorName: vendorB.name,
      invoiceNumber: 'OT/001',
      invoiceDate: '2026-03-02',
      items: [],
      subtotal: 7000,
      taxAmount: 0,
      totalAmount: 7000,
      paidAmount: 0,
      paymentStatus: 'pending',
      createdAt: '2026-03-02T11:00:00.000Z',
    },
  ];

  let state = makeEmptyLedgerState(bills);
  let vendorPayments: VendorPaymentRecord[] = [];
  let allocations: VendorPaymentAllocation[] = [];

  // Record ONE ₹10,000 Money Out payment split: ₹4,000 on PC/001, ₹3,500 on PC/002, ₹2,500 on PC/003
  const payRes = recordVendorMultiBillPaymentTx(state, vendorPayments, allocations, {
    vendorId: vendorA.id,
    vendorName: vendorA.name,
    date: '2026-03-05',
    totalAmount: 10000,
    paymentMode: 'upi',
    accountType: 'bank',
    bankAccountId: 'bank-hdfc',
    transactionRef: 'UTR-PC-10K',
    notes: 'Multi-bill settlement',
    allocations: [
      { vendorBillId: 'bill-1', amount: 4000 },
      { vendorBillId: 'bill-2', amount: 3500 },
      { vendorBillId: 'bill-3', amount: 2500 },
    ],
    createdBy: 'Admin',
  });
  state = payRes.state;
  vendorPayments = payRes.vendorPayments;
  allocations = payRes.vendorAllocations;

  // Verify ONLY ONE Money Out CashFlow entry exists for ₹10,000
  assert.equal(state.cashFlow.length, 1);
  assert.equal(state.cashFlow[0].amount, 10000);

  const ledgerA = buildVendorCompleteLedger({
    vendor: vendorA,
    vendorBills: state.vendorBills,
    vendorPayments,
    vendorPaymentAllocations: allocations,
    cashFlow: state.cashFlow,
    bankAccounts,
  });

  // Vendor A summary matches Money Flow exactly
  assert.equal(ledgerA.summary.totalBillCount, 3);
  assert.equal(ledgerA.summary.totalPurchaseAmount, 50000);
  assert.equal(ledgerA.summary.totalPaidOut, 10000);
  assert.equal(ledgerA.summary.totalPaidOnBills, 10000);
  assert.equal(ledgerA.summary.totalOutstandingBalance, 40000);
  assert.equal(ledgerA.summary.unallocatedVendorAdvance, 0);

  // Payment History shows 1 deduplicated Money Out row linking all 3 bills
  assert.equal(ledgerA.paymentHistory.length, 1);
  assert.equal(ledgerA.paymentHistory[0].amount, 10000);
  assert.equal(ledgerA.paymentHistory[0].linkedBills.length, 3);
  assert.equal(ledgerA.paymentHistory[0].referenceNumber, 'UTR-PC-10K');

  // Bill-wise balances: PC/001 = 6000, PC/002 = 16500, PC/003 = 17500
  const b1 = ledgerA.billBreakdown.find(b => b.bill.id === 'bill-1')!;
  const b2 = ledgerA.billBreakdown.find(b => b.bill.id === 'bill-2')!;
  const b3 = ledgerA.billBreakdown.find(b => b.bill.id === 'bill-3')!;
  assert.equal(b1.balance, 6000);
  assert.equal(b2.balance, 16500);
  assert.equal(b3.balance, 17500);
  assert.equal(b1.allocations[0].amount, 4000);
  assert.equal(b2.allocations[0].amount, 3500);
  assert.equal(b3.allocations[0].amount, 2500);

  // Vendor B is completely isolated
  const ledgerB = buildVendorCompleteLedger({
    vendor: vendorB,
    vendorBills: state.vendorBills,
    vendorPayments,
    vendorPaymentAllocations: allocations,
    cashFlow: state.cashFlow,
    bankAccounts,
  });
  assert.equal(ledgerB.summary.totalBillCount, 1);
  assert.equal(ledgerB.summary.totalPaidOut, 0);
  assert.equal(ledgerB.paymentHistory.length, 0);
});

test('Vendor Advance ₹5,000 paid before bill shows as Advance and allocates to later bill with ZERO duplicate Money Out', () => {
  let state = makeEmptyLedgerState([]);
  let vendorPayments: VendorPaymentRecord[] = [];
  let allocations: VendorPaymentAllocation[] = [];

  // Step 1: Pay ₹5,000 to vendor BEFORE entering any purchase bill
  const advRes = recordVendorMultiBillPaymentTx(state, vendorPayments, allocations, {
    vendorId: vendorA.id,
    vendorName: vendorA.name,
    date: '2026-03-10',
    totalAmount: 5000,
    paymentMode: 'bank_transfer',
    accountType: 'bank',
    bankAccountId: 'bank-sbi',
    transactionRef: 'NEFT-ADV-5K',
    notes: 'Advance for upcoming stock',
    allocations: [],
    createdBy: 'Admin',
  });
  state = advRes.state;
  vendorPayments = advRes.vendorPayments;
  allocations = advRes.vendorAllocations;

  assert.equal(state.cashFlow.length, 1);

  const ledgerBeforeBill = buildVendorCompleteLedger({
    vendor: vendorA,
    vendorBills: state.vendorBills,
    vendorPayments,
    vendorPaymentAllocations: allocations,
    cashFlow: state.cashFlow,
    bankAccounts,
  });

  assert.equal(ledgerBeforeBill.summary.totalPaidOut, 5000);
  assert.equal(ledgerBeforeBill.summary.totalAdvancePaid, 5000);
  assert.equal(ledgerBeforeBill.summary.unallocatedVendorAdvance, 5000);
  assert.equal(ledgerBeforeBill.paymentHistory.length, 1);
  assert.equal(ledgerBeforeBill.paymentHistory[0].isAdvanceOnly, true);
  assert.equal(ledgerBeforeBill.paymentHistory[0].status, 'Advance');

  // Step 2: Later enter a ₹8,000 purchase bill
  const laterBill: VendorBill = {
    id: 'bill-later-1',
    vendorId: vendorA.id,
    vendorName: vendorA.name,
    invoiceNumber: 'PC/100',
    invoiceDate: '2026-03-12',
    items: [],
    subtotal: 8000,
    taxAmount: 0,
    totalAmount: 8000,
    paidAmount: 0,
    paymentStatus: 'pending',
    createdAt: '2026-03-12T10:00:00.000Z',
  };
  state = { ...state, vendorBills: [laterBill] };

  // Step 3: Allocate ₹5,000 Vendor Advance to the new bill
  const cashFlowCountBeforeAlloc = state.cashFlow.length;
  const allocRes = allocateVendorAdvanceToBillsTx(state, vendorPayments, allocations, {
    vendorId: vendorA.id,
    vendorName: vendorA.name,
    sourceAllocationId: advRes.allocation.id,
    billAllocations: [{ vendorBillId: 'bill-later-1', amount: 5000 }],
    createdBy: 'Admin',
  });
  state = allocRes.state;
  vendorPayments = allocRes.vendorPayments;
  allocations = allocRes.vendorAllocations;

  // ZERO duplicate Money Out CashFlow entries!
  assert.equal(state.cashFlow.length, cashFlowCountBeforeAlloc);
  assert.equal(allocRes.totalAllocated, 5000);

  const ledgerAfterAlloc = buildVendorCompleteLedger({
    vendor: vendorA,
    vendorBills: state.vendorBills,
    vendorPayments,
    vendorPaymentAllocations: allocations,
    cashFlow: state.cashFlow,
    bankAccounts,
  });

  // Bill balance reduced by ₹5,000 (₹8,000 - ₹5,000 = ₹3,000), unallocated advance = ₹0, totalPaidOut still ₹5,000!
  assert.equal(ledgerAfterAlloc.summary.totalPurchaseAmount, 8000);
  assert.equal(ledgerAfterAlloc.summary.totalPaidOut, 5000);
  assert.equal(ledgerAfterAlloc.summary.totalPaidOnBills, 5000);
  assert.equal(ledgerAfterAlloc.summary.totalOutstandingBalance, 3000);
  assert.equal(ledgerAfterAlloc.summary.unallocatedVendorAdvance, 0);
  assert.equal(ledgerAfterAlloc.paymentHistory.length, 1);
  assert.equal(ledgerAfterAlloc.billBreakdown[0].balance, 3000);
  assert.equal(ledgerAfterAlloc.billBreakdown[0].allocations[0].isAdvanceAdjustment, true);
  assert.equal(ledgerAfterAlloc.billBreakdown[0].allocations[0].amount, 5000);

  // Filters & CSV Export
  const filteredOutstanding = filterVendorLedger(ledgerAfterAlloc, {
    dateFrom: '2026-03-01',
    dateTo: '2026-03-31',
    paymentMode: 'bank_transfer',
    outstandingOnly: true,
  });
  assert.equal(filteredOutstanding.paymentHistory.length, 1);
  assert.equal(filteredOutstanding.billBreakdown.length, 1);

  const csv = exportVendorLedgerToCsv(
    ledgerAfterAlloc,
    filteredOutstanding.paymentHistory,
    filteredOutstanding.billBreakdown
  );
  assert.ok(csv.includes('Pandiyan Computers'));
  assert.ok(csv.includes('PC/100'));
  assert.ok(csv.includes('NEFT-ADV-5K'));
});

test('matchesVendorRecord strictly prefers vendorId over name to prevent cross-vendor leakage', () => {
  assert.equal(
    matchesVendorRecord(
      { id: 'v-1', name: 'Renamed Vendor' },
      { vendorId: 'v-1', vendorName: 'Old Vendor Name' }
    ),
    true
  );
  assert.equal(
    matchesVendorRecord(
      { id: 'v-1', name: 'Same Name' },
      { vendorId: 'v-2', vendorName: 'Same Name' }
    ),
    false
  );
  // Fallback when legacy record lacks vendorId
  assert.equal(
    matchesVendorRecord(
      { id: 'v-1', name: 'Legacy Supplier' },
      { vendorName: 'legacy supplier' }
    ),
    true
  );
});

console.log(`\nALL ${passed} DASHBOARD, LENDING EDIT & VENDOR LEDGER TESTS PASSED.`);
