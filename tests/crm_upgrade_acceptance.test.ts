import assert from 'node:assert/strict';
import type {
  CashFlowEntry,
  Customer,
  CustomerPaymentAllocation,
  Employee,
  Invoice,
  InvoicePaymentRecord,
  JobCard,
  MoneyContact,
  MoneyLentRecord,
  MoneyLentRepayment,
  Vendor,
  VendorBill,
  VendorPaymentAllocation,
  VendorPaymentRecord,
} from '../src/types';
import {
  allocateCustomerAdvancesToMultipleInvoicesTx,
  allocateVendorAdvanceToBillsTx,
  computeActiveJobStatusSummary,
  getAvailableVendorAdvances,
  getCustomerLedgerSummary,
  getVendorLedgerSummary,
  LedgerState,
  recordCustomerMultiPaymentTx,
  recordInvoicePaymentTx,
  recordVendorMultiBillPaymentTx,
} from '../src/utils/accounting';
import {
  isOperatingExpenseEntry,
  isOperatingIncomeEntry,
} from '../src/utils/moneyFlow';
import {
  buildDailyCollectionWhatsAppMessage,
  buildUnifiedContacts,
  recordLoanGivenTx,
  recordLoanReturnTx,
} from '../src/utils/moneyLending';
import {
  buildInvoiceWhatsAppMessage,
  buildQuotationWhatsAppMessage,
  buildWhatsAppWebUrl,
  formatWhatsAppPhone,
  sanitizePdfFileName,
} from '../src/utils/pdfShare';

let passed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    throw err;
  }
}

console.log('Running SGS CRM Upgrade Acceptance Tests (PDF Share, Multi-Bill & Advance Allocations, Daily Loan Collection, Command Center)...');

const emptyLedger = (): LedgerState => ({
  invoices: [],
  vendorBills: [],
  inventory: [],
  stockTx: [],
  cashFlow: [],
});

const makeVendorBill = (id: string, invoiceNumber: string, totalAmount: number, vendorId = 'v-1', vendorName = 'Pandiyan Computers'): VendorBill => ({
  id,
  vendorId,
  vendorName,
  invoiceNumber,
  invoiceDate: '2026-04-01',
  items: [],
  subtotal: totalAmount,
  taxAmount: 0,
  totalAmount,
  paidAmount: 0,
  paymentStatus: 'pending',
  createdAt: '2026-04-01T10:00:00.000Z',
});

const makeInvoice = (
  id: string,
  invoiceNumber: string,
  grandTotal: number,
  customerId = 'c-1',
  customerName = 'Arun Kumar',
  customerPhone = '9876543210',
  jobCardId?: string
): Invoice => ({
  id,
  invoiceNumber,
  type: 'invoice',
  billingFirm: 'sgs',
  customerId,
  customerName,
  customerPhone,
  jobCardId,
  date: '2026-04-02',
  items: [{ description: 'Laptop Repair', quantity: 1, rate: grandTotal, amount: grandTotal }],
  subtotal: grandTotal,
  gstPercent: 0,
  taxAmount: 0,
  grandTotal,
  paidAmount: 0,
  paymentMode: 'cash',
  paymentStatus: 'unpaid',
  status: 'active',
});

// ============================================================================
// 1. PDF WHATSAPP SHARE HELPERS & MESSAGE TEMPLATES
// ============================================================================

test('1. Quotation & Invoice WhatsApp message formatting, phone normalization & PDF filename sanitization', () => {
  assert.equal(formatWhatsAppPhone('98765 43210'), '919876543210');
  assert.equal(formatWhatsAppPhone('09876543210'), '919876543210');
  assert.equal(formatWhatsAppPhone('+91 98765-43210'), '919876543210');
  assert.equal(sanitizePdfFileName('SGS/QT-2026/001'), 'SGS_QT-2026_001.pdf');
  assert.equal(sanitizePdfFileName('Invoice_101.pdf'), 'Invoice_101.pdf');

  const qtMsg = buildQuotationWhatsAppMessage();
  assert.ok(qtMsg.includes('Greetings from Spider Grid Solutions!'));
  assert.ok(qtMsg.includes('Please find attached your quotation.'));
  assert.ok(qtMsg.includes('SGS – Spider Grid Solutions'));
  assert.ok(qtMsg.includes('9176795665'));

  const invMsg = buildInvoiceWhatsAppMessage({
    invoiceNumber: 'SGS/26-27/042',
    billAmount: 12500,
    paidAmount: 5000,
    pendingAmount: 7500,
  });
  assert.ok(invMsg.includes('Invoice No: SGS/26-27/042'));
  assert.ok(invMsg.includes('Bill Amount: ₹12,500'));
  assert.ok(invMsg.includes('Paid Amount: ₹5,000'));
  assert.ok(invMsg.includes('Balance: ₹7,500'));

  const url = buildWhatsAppWebUrl('9876543210', invMsg);
  assert.ok(url.startsWith('https://wa.me/919876543210?text='));
});

// ============================================================================
// 2. UNIFIED SEARCHABLE CONTACT SELECTOR PRESERVES ACTUAL IDS
// ============================================================================

test('2. Unified Contact directory combines Customers, Vendors, Employees, Friends/Relatives & preserves real IDs', () => {
  const customers: Customer[] = [
    {
      id: 'cust-101',
      slNo: 1,
      name: 'Meena Traders',
      area: 'Madurai',
      phone: '9000011111',
      about: 'Regular Client',
      reference: 'Direct',
      details: 'AMC Client',
      phoneBook: 'Yes',
      address: 'Madurai',
      createdAt: '2026-01-01',
    },
  ];
  const vendors: Vendor[] = [
    { id: 'vend-201', name: 'Pandiyan Computers', phone: '9000022222', createdAt: '2026-01-01' },
  ];
  const employees: Employee[] = [
    { id: 'emp-301', name: 'Karthik', phone: '9000033333', role: 'Tech', salaryType: 'daily', dailySalary: 1000, monthlySalary: 26000, joiningDate: '2025-01-01', status: 'active' },
  ];
  const moneyContacts: MoneyContact[] = [
    { id: 'mc-401', name: 'Suresh Friend', phone: '9000044444', contactType: 'friend', createdAt: '2026-01-01', updatedAt: '2026-01-01' },
  ];

  const unified = buildUnifiedContacts({ customers, vendors, employees, moneyContacts });
  assert.equal(unified.length, 4);
  assert.equal(unified.find(c => c.source === 'customer')?.id, 'cust-101');
  assert.equal(unified.find(c => c.source === 'vendor')?.id, 'vend-201');
  assert.equal(unified.find(c => c.source === 'employee')?.id, 'emp-301');
  assert.equal(unified.find(c => c.source === 'money_contact')?.id, 'mc-401');
});

// ============================================================================
// 3. VENDOR MULTI-BILL PAYMENT ALLOCATION (SINGLE CASHFLOW ENTRY + IDEMPOTENCY)
// ============================================================================

test('3. Vendor Money Out multi-bill allocation: 3 bills (₹5k, ₹8k, ₹10k), pay ₹10k -> ₹5k + ₹5k leaves ₹0, ₹3k, ₹10k & 1 CashFlow entry', () => {
  let state: LedgerState = {
    ...emptyLedger(),
    vendorBills: [
      makeVendorBill('vb-1', 'PC/001', 5000),
      makeVendorBill('vb-2', 'PC/002', 8000),
      makeVendorBill('vb-3', 'PC/003', 10000),
    ],
  };
  let vPayments: VendorPaymentRecord[] = [];
  let vAllocs: VendorPaymentAllocation[] = [];

  const beforeSummary = getVendorLedgerSummary({ vendorId: 'v-1', vendorName: 'Pandiyan Computers' }, state.vendorBills, vAllocs);
  assert.equal(beforeSummary.totalPurchaseBills, 23000);
  assert.equal(beforeSummary.totalOutstanding, 23000);

  const res = recordVendorMultiBillPaymentTx(state, vPayments, vAllocs, {
    vendorId: 'v-1',
    vendorName: 'Pandiyan Computers',
    totalAmount: 10000,
    date: '2026-04-05',
    paymentMode: 'upi',
    accountType: 'bank',
    bankAccountId: 'bank-sbi',
    bankAccountName: 'SBI Business',
    allocations: [
      { vendorBillId: 'vb-1', amount: 5000 },
      { vendorBillId: 'vb-2', amount: 5000 },
    ],
    uniqueSourceKey: 'vend-multi-001',
  });

  assert.equal(res.duplicate, false);
  state = res.state;
  vPayments = res.vendorPayments;
  vAllocs = res.vendorAllocations;

  // Verify exact bill statuses and remaining balances
  const b1 = state.vendorBills.find(b => b.id === 'vb-1')!;
  const b2 = state.vendorBills.find(b => b.id === 'vb-2')!;
  const b3 = state.vendorBills.find(b => b.id === 'vb-3')!;
  assert.equal(b1.paidAmount, 5000);
  assert.equal(b1.paymentStatus, 'paid');
  assert.equal(b2.paidAmount, 5000);
  assert.equal(b2.paymentStatus, 'partial');
  assert.equal(b3.paidAmount, 0);
  assert.equal(b3.paymentStatus, 'pending');

  // Verify ONLY ONE CashFlow entry of ₹10,000 was created
  assert.equal(state.cashFlow.length, 1);
  assert.equal(state.cashFlow[0].amount, 10000);
  assert.equal(state.cashFlow[0].bankAccountId, 'bank-sbi');

  const afterSummary = getVendorLedgerSummary({ vendorId: 'v-1', vendorName: 'Pandiyan Computers' }, state.vendorBills, vAllocs);
  assert.equal(afterSummary.totalPaid, 10000);
  assert.equal(afterSummary.totalOutstanding, 13000);
  assert.equal(afterSummary.availableAdvance, 0);

  // Verify idempotency on duplicate key
  const dupRes = recordVendorMultiBillPaymentTx(state, vPayments, vAllocs, {
    vendorId: 'v-1',
    vendorName: 'Pandiyan Computers',
    totalAmount: 10000,
    date: '2026-04-05',
    paymentMode: 'upi',
    accountType: 'bank',
    bankAccountId: 'bank-sbi',
    allocations: [{ vendorBillId: 'vb-1', amount: 5000 }],
    uniqueSourceKey: 'vend-multi-001',
  });
  assert.equal(dupRes.duplicate, true);
  assert.equal(dupRes.state.cashFlow.length, 1);
});

// ============================================================================
// 4. VENDOR ADVANCE PAYMENT & ZERO-DUPLICATE FUTURE BILL ALLOCATION
// ============================================================================

test('4. Vendor Advance: Pay ₹10k SBI with no bills -> later allocate across ₹6k + ₹7k bills with ZERO duplicate CashFlow entry', () => {
  let state = emptyLedger();
  let vPayments: VendorPaymentRecord[] = [];
  let vAllocs: VendorPaymentAllocation[] = [];

  // Step 1: Pay ₹10,000 advance with NO bills selected
  const advRes = recordVendorMultiBillPaymentTx(state, vPayments, vAllocs, {
    vendorId: 'v-1',
    vendorName: 'Pandiyan Computers',
    totalAmount: 10000,
    date: '2026-04-01',
    paymentMode: 'bank_transfer',
    accountType: 'bank',
    bankAccountId: 'bank-sbi',
    bankAccountName: 'SBI Business',
    allocations: [],
    notes: 'Advance for upcoming spare stock',
  });

  state = advRes.state;
  vPayments = advRes.vendorPayments;
  vAllocs = advRes.vendorAllocations;

  assert.equal(state.cashFlow.length, 1);
  assert.equal(state.cashFlow[0].amount, 10000);
  assert.equal(getAvailableVendorAdvances(vAllocs, { vendorId: 'v-1' })[0].availableAmount, 10000);

  // Step 2: Later enter 2 purchase bills (₹6,000 and ₹7,000)
  state = {
    ...state,
    vendorBills: [
      makeVendorBill('vb-new-1', 'PC/101', 6000),
      makeVendorBill('vb-new-2', 'PC/102', 7000),
    ],
  };

  // Step 3: Allocate ₹10,000 Vendor Advance across both bills (₹6,000 + ₹4,000)
  const applyRes = allocateVendorAdvanceToBillsTx(state, vPayments, vAllocs, {
    vendorId: 'v-1',
    vendorName: 'Pandiyan Computers',
    billAllocations: [
      { vendorBillId: 'vb-new-1', amount: 6000 },
      { vendorBillId: 'vb-new-2', amount: 4000 },
    ],
  });

  state = applyRes.state;
  vPayments = applyRes.vendorPayments;
  vAllocs = applyRes.vendorAllocations;

  assert.equal(applyRes.totalAllocated, 10000);
  // CRITICAL: CashFlow count MUST remain 1 (SBI NOT deducted a second time!)
  assert.equal(state.cashFlow.length, 1);
  assert.equal(state.cashFlow[0].amount, 10000);

  const b1 = state.vendorBills.find(b => b.id === 'vb-new-1')!;
  const b2 = state.vendorBills.find(b => b.id === 'vb-new-2')!;
  assert.equal(b1.paidAmount, 6000);
  assert.equal(b1.paymentStatus, 'paid');
  assert.equal(b2.paidAmount, 4000);
  assert.equal(b2.paymentStatus, 'partial');

  const summary = getVendorLedgerSummary({ vendorId: 'v-1', vendorName: 'Pandiyan Computers' }, state.vendorBills, vAllocs);
  assert.equal(summary.availableAdvance, 0);
  assert.equal(summary.totalOutstanding, 3000);
});

// ============================================================================
// 5. CUSTOMER MULTI-INVOICE ALLOCATION & ZERO-DUPLICATE CUSTOMER ADVANCE
// ============================================================================

test('5. Customer Money In multi-invoice allocation: 2 invoices (₹5k, ₹8k), receive ₹10k -> ₹5k + ₹5k leaves ₹0 & ₹3k with 1 CashFlow entry', () => {
  let state: LedgerState = {
    ...emptyLedger(),
    invoices: [
      makeInvoice('inv-1', 'SGS/001', 5000),
      makeInvoice('inv-2', 'SGS/002', 8000),
    ],
  };
  let invPays: InvoicePaymentRecord[] = [];
  let custAllocs: CustomerPaymentAllocation[] = [];

  const res = recordCustomerMultiPaymentTx(state, invPays, custAllocs, {
    customerId: 'c-1',
    customerName: 'Arun Kumar',
    customerPhone: '9876543210',
    totalAmount: 10000,
    date: '2026-04-06',
    paymentMode: 'upi',
    accountType: 'bank',
    bankAccountId: 'bank-sbi',
    allocations: [
      { invoiceId: 'inv-1', amount: 5000 },
      { invoiceId: 'inv-2', amount: 5000 },
    ],
  });

  state = res.state;
  invPays = res.invoicePayments;
  custAllocs = res.customerAllocations;

  assert.equal(state.cashFlow.length, 1);
  assert.equal(state.cashFlow[0].amount, 10000);
  assert.equal(state.invoices.find(i => i.id === 'inv-1')?.paidAmount, 5000);
  assert.equal(state.invoices.find(i => i.id === 'inv-1')?.paymentStatus, 'paid');
  assert.equal(state.invoices.find(i => i.id === 'inv-2')?.paidAmount, 5000);
  assert.equal(state.invoices.find(i => i.id === 'inv-2')?.paymentStatus, 'partial');
});

test('6. Customer Advance linked to Job Card before invoice -> later allocated to Invoice with ZERO duplicate CashFlow credit', () => {
  let state = emptyLedger();
  let invPays: InvoicePaymentRecord[] = [];
  let custAllocs: CustomerPaymentAllocation[] = [];

  // Step 1: Receive ₹5,000 Cash Advance linked to JC/001 before any invoice exists
  const advRes = recordInvoicePaymentTx(state, invPays, {
    customerId: 'c-1',
    customerName: 'Arun Kumar',
    customerPhone: '9876543210',
    jobCardId: 'JC-001',
    amount: 5000,
    date: '2026-04-01',
    paymentMode: 'cash',
    accountType: 'cash',
    isAdvance: true,
    notes: 'Advance before service invoice',
  });

  state = advRes.state;
  invPays = advRes.invoicePayments;
  assert.equal(state.cashFlow.length, 1);
  assert.equal(state.cashFlow[0].amount, 5000);

  // Step 2: Create Invoice of ₹8,000 for JC-001
  state = {
    ...state,
    invoices: [makeInvoice('inv-jc-1', 'SGS/099', 8000, 'c-1', 'Arun Kumar', '9876543210', 'JC-001')],
  };

  const beforeSummary = getCustomerLedgerSummary(
    { customerId: 'c-1', customerPhone: '9876543210' },
    state.invoices,
    invPays,
    custAllocs
  );
  assert.equal(beforeSummary.availableAdvance, 5000);
  assert.equal(beforeSummary.totalPending, 8000);

  // Step 3: Allocate ₹5,000 advance onto the invoice
  const applyRes = allocateCustomerAdvancesToMultipleInvoicesTx(state, invPays, custAllocs, {
    customerId: 'c-1',
    customerPhone: '9876543210',
    invoiceAllocations: [{ invoiceId: 'inv-jc-1', amount: 5000 }],
  });

  state = applyRes.state;
  invPays = applyRes.invoicePayments;
  custAllocs = applyRes.customerAllocations;

  assert.equal(applyRes.totalAllocated, 5000);
  // CRITICAL: CashFlow count MUST remain 1 (Cash NOT credited twice!)
  assert.equal(state.cashFlow.length, 1);
  assert.equal(state.invoices[0].paidAmount, 5000);
  assert.equal(state.invoices[0].paymentStatus, 'partial');

  const afterSummary = getCustomerLedgerSummary(
    { customerId: 'c-1', customerPhone: '9876543210' },
    state.invoices,
    invPays,
    custAllocs
  );
  assert.equal(afterSummary.availableAdvance, 0);
  assert.equal(afterSummary.totalPending, 3000);
});

// ============================================================================
// 7. DAILY MONEY LENDING COLLECTION LEDGER & ACCOUNTING INVARIANTS
// ============================================================================

test('7. Daily Money Lending: ₹30,000 loan with ₹500 daily target, flexible + same-day collections (₹500 + ₹500 + ₹1,000 + ₹100 + ₹100 = ₹2,200)', () => {
  let loans: MoneyLentRecord[] = [];
  let repayments: MoneyLentRepayment[] = [];
  let cashFlow: CashFlowEntry[] = [];

  const given = recordLoanGivenTx(loans, cashFlow, {
    personName: 'Suresh Kumar',
    mobileNumber: '9876500001',
    contactType: 'friend',
    amountGiven: 30000,
    dateGiven: '2026-04-01',
    paymentMode: 'cash',
    accountType: 'cash',
    collectionFrequency: 'daily',
    dailyCollectionAmount: 500,
    collectionMethod: 'Cash',
    expectedStartDate: '2026-04-02',
    expectedEndDate: '2026-06-01',
    reason: 'Friend Loan Given',
  });

  loans = given.moneyLentRecords;
  cashFlow = given.cashFlow;
  const loanId = given.record.id;

  assert.equal(given.record.dailyCollectionAmount, 500);
  assert.equal(given.record.collectionFrequency, 'daily');
  // Loan Given must NOT be counted as an operating business expense
  assert.equal(isOperatingExpenseEntry(given.cashFlowEntry!), false);

  // Day 1: ₹500
  let r = recordLoanReturnTx(loans, repayments, cashFlow, {
    moneyLentId: loanId,
    date: '2026-04-02',
    principalReturned: 500,
    paymentMode: 'cash',
    accountType: 'cash',
  });
  loans = r.moneyLentRecords; repayments = r.moneyLentRepayments; cashFlow = r.cashFlow;

  // Day 2: ₹500
  r = recordLoanReturnTx(loans, repayments, cashFlow, {
    moneyLentId: loanId,
    date: '2026-04-03',
    principalReturned: 500,
    paymentMode: 'upi',
    accountType: 'bank',
    bankAccountId: 'bank-sbi',
  });
  loans = r.moneyLentRecords; repayments = r.moneyLentRepayments; cashFlow = r.cashFlow;

  // Day 3: ₹1,000 (above daily target)
  r = recordLoanReturnTx(loans, repayments, cashFlow, {
    moneyLentId: loanId,
    date: '2026-04-04',
    principalReturned: 1000,
    paymentMode: 'cash',
    accountType: 'cash',
  });
  loans = r.moneyLentRecords; repayments = r.moneyLentRepayments; cashFlow = r.cashFlow;

  // Day 4: ₹100 + ₹100 (multiple entries same day) + ₹50 optional interest
  r = recordLoanReturnTx(loans, repayments, cashFlow, {
    moneyLentId: loanId,
    date: '2026-04-05',
    principalReturned: 100,
    paymentMode: 'cash',
    accountType: 'cash',
    notes: 'Morning collection',
  });
  loans = r.moneyLentRecords; repayments = r.moneyLentRepayments; cashFlow = r.cashFlow;

  r = recordLoanReturnTx(loans, repayments, cashFlow, {
    moneyLentId: loanId,
    date: '2026-04-05',
    principalReturned: 100,
    interestReceived: 50,
    paymentMode: 'cash',
    accountType: 'cash',
    notes: 'Evening collection',
  });
  loans = r.moneyLentRecords; repayments = r.moneyLentRepayments; cashFlow = r.cashFlow;

  const updatedLoan = loans.find(l => l.id === loanId)!;
  assert.equal(updatedLoan.totalPrincipalReturned, 2200);
  assert.equal(updatedLoan.totalInterestReceived, 50);
  assert.equal(updatedLoan.outstandingBalance, 27800);
  assert.equal(updatedLoan.status, 'active');
  assert.equal(repayments.length, 5);

  // Verify accounting invariants: Principal return is NOT income, Interest IS income
  const principalEntries = cashFlow.filter(c => c.accountingNature === 'loan_return_principal');
  const interestEntries = cashFlow.filter(c => c.accountingNature === 'loan_return_interest');
  assert.equal(principalEntries.length, 5);
  assert.equal(interestEntries.length, 1);
  principalEntries.forEach(e => assert.equal(isOperatingIncomeEntry(e), false));
  assert.equal(isOperatingIncomeEntry(interestEntries[0]), true);

  // Verify WhatsApp Daily Collection Message formatting
  const waMsg = buildDailyCollectionWhatsAppMessage(updatedLoan, 200);
  assert.ok(waMsg.includes('Hello Suresh Kumar,'));
  assert.ok(waMsg.includes('Original Loan: ₹30,000'));
  assert.ok(waMsg.includes('Amount Collected: ₹2,200'));
  assert.ok(waMsg.includes('Remaining Balance: ₹27,800'));
  assert.ok(waMsg.includes("Today's Collection: ₹200"));
});

// ============================================================================
// 8. COMMAND CENTER ACTIVE JOB CARD STATUS SUMMARY (EXCLUDES CALL CLOSED)
// ============================================================================

test('8. Command Center Job Card Status Summary strictly excludes delivered (Call Closed) and hides zero-count statuses', () => {
  const mkJob = (id: string, status: JobCard['status']): JobCard => ({
    id,
    jobId: `SGS-${id}`,
    customerId: 'c-1',
    customerName: 'Test Customer',
    customerPhone: '9876543210',
    customerArea: 'Madurai',
    type: 'service',
    category: 'laptop',
    deviceBrand: 'HP Pavilion',
    issueDescription: 'No display',
    status,
    intakeDate: '2026-04-01',
    devicePhotos: [],
    priority: 'P3',
    estimatedCost: 1500,
    finalCost: 1500,
    advancePaid: 0,
    updatedAt: '2026-04-01',
  });

  const jobs: JobCard[] = [
    mkJob('1', 'in_process'),
    mkJob('2', 'in_process'),
    mkJob('3', 'in_process'),
    mkJob('4', 'waiting_parts'),
    mkJob('5', 'waiting_parts'),
    mkJob('6', 'payment_pending'),
    mkJob('7', 'delivered'), // MUST be excluded
    mkJob('8', 'delivered'), // MUST be excluded
  ];

  const summary = computeActiveJobStatusSummary(jobs);
  assert.equal(summary.totalActive, 6);
  assert.equal(summary.items.length, 3); // zero-count statuses hidden
  assert.equal(summary.items.some(i => (i.status as string) === 'delivered'), false);
  assert.equal(summary.items[0].status, 'in_process');
  assert.equal(summary.items[0].count, 3);
  assert.equal(summary.items[1].status, 'waiting_parts');
  assert.equal(summary.items[1].count, 2);
  assert.equal(summary.items[2].status, 'payment_pending');
  assert.equal(summary.items[2].count, 1);

  // Dynamically updates when one job is closed
  const afterClose = computeActiveJobStatusSummary(
    jobs.map(j => (j.id === '6' ? { ...j, status: 'delivered' as const } : j))
  );
  assert.equal(afterClose.totalActive, 5);
  assert.equal(afterClose.items.length, 2);
  assert.equal(afterClose.items.some(i => i.status === 'payment_pending'), false);
});

console.log(`\nAll ${passed} SGS CRM upgrade acceptance tests passed!\n`);
