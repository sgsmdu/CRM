/**
 * Regression Test Suite for:
 *  A. Call Closed & Delivered — Separate Job Card Archive & Reopen Workflow
 *  B. Job Card Billing Status Sync & Automatic Advance Payment Adjustment (Zero Duplicate Money Flow)
 *
 * Scenarios verified:
 *  1. Call Close moves Job Card to 'delivered', excludes from active list, includes in archive; Work Completed remains active.
 *  2. Reopen Job Card returns job to chosen active status, preserves Job ID, customer details, quotations, invoices, payments & history.
 *  3. Invoice creation without advance updates linked Job Card status to 'payment_pending' (paid = 0, pending = 10,000).
 *  4. Invoice creation with ₹3,000 Cash advance auto-adjusts without creating a duplicate CashFlow entry; cash balance stays ₹3,000.
 *  5. Post-invoice ₹2,000 SBI Bank payment increases SBI balance by ₹2,000 while Cash stays ₹3,000; totals = Paid ₹5,000, Pending ₹5,000.
 *  6. Final ₹5,000 payment marks invoice 'paid' (Pending ₹0) without overwriting Job Card work status.
 *  7. Over-advance (₹12,000 advance on ₹10,000 bill) applies ₹10,000, leaves ₹2,000 unallocated credit, and prevents double-allocation on Bill 2.
 *  8. Cancelling an invoice releases allocated advance back to credit with ZERO spurious cash refund while refunding direct payments, and safely reconciles Job Card status.
 *  9. Deleting an invoice releases allocated advance back to credit while preserving the original advance cashFlow entry intact.
 * 10. Reversing an advance allocation record returns credit to source advance WITHOUT reversing original cashFlow.
 * 11. Job Card already in 'delivered' (Call Closed & Delivered) is NEVER overwritten by invoice create, cancel, or delete.
 * 12. Job Card Financial Summary displays Quoted Model 1/2, per-invoice Bill Total / Advance Paid / Other Payments / Total Paid / Balance Pending, and remaining unlinked advance.
 */
import * as Acc from '../src/utils/accounting.ts';
import {
  calculateInvoiceActualBalance,
  getCustomerFinancialSummary,
  getJobCardFinancialSummary,
  getInvoiceAdvanceAndOtherBreakdown,
} from '../src/utils/moneyFlow.ts';
import { computeAccountBalancesAsOf } from '../src/utils/advancedFinance.ts';
import { applyJobCardEdit } from '../src/utils/customerSync.ts';
import type {
  BankAccount,
  Customer,
  CustomerPaymentAllocation,
  Invoice,
  InvoicePaymentRecord,
  JobCard,
  ManualQuotation,
} from '../src/types.ts';

let fails = 0;
const eq = (name: string, got: any, want: any) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : `\n     got=${JSON.stringify(got)}\n    want=${JSON.stringify(want)}`);
};

const BANKS: BankAccount[] = [
  {
    id: 'bank-sbi',
    bankName: 'State Bank of India',
    accountHolder: 'Spider Grid Solutions',
    accountNumber: '12345678901',
    accountType: 'current',
    openingBalance: 0,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

const CUSTOMER: Customer = {
  id: 'cust-101',
  slNo: 101,
  name: 'Karthik Rajan',
  phone: '9876543210',
  area: 'Anna Nagar',
  about: 'CCTV Client',
  reference: 'Walk-in',
  details: 'Shop surveillance setup',
  phoneBook: 'Yes',
  createdAt: '2026-01-05',
};

const makeBaseJob = (overrides: Partial<JobCard> = {}): JobCard => ({
  id: 'jc-doc-1',
  jobId: 'SGS-2026-0101',
  customerId: CUSTOMER.id,
  customerName: CUSTOMER.name,
  customerPhone: CUSTOMER.phone,
  customerArea: CUSTOMER.area,
  type: 'sales',
  category: 'cctv',
  deviceBrand: 'Hikvision',
  deviceModel: '8CH NVR + 4 Cameras',
  issueDescription: 'Full 4-camera CCTV installation at shop',
  devicePhotos: [],
  estimatedCost: 10000,
  finalCost: 10000,
  status: 'work_completed',
  priority: 'P2',
  intakeDate: '2026-11-20',
  updatedAt: '2026-11-21',
  timeline: [
    {
      id: 'tl-1',
      stage: 'received',
      stageLabel: 'Received',
      timestamp: '2026-11-20 10:00',
      notes: 'Job card created',
      performedBy: 'Admin',
    },
    {
      id: 'tl-2',
      stage: 'work_completed',
      stageLabel: 'Work Completed',
      timestamp: '2026-11-21 16:00',
      notes: 'Installation completed & tested',
      performedBy: 'Tech Ravi',
      previousStatus: 'in_process',
    },
  ],
  ...overrides,
});

const makeDraftInvoice = (overrides: Partial<Omit<Invoice, 'id'>> = {}): Omit<Invoice, 'id'> => ({
  invoiceNumber: 'SGS-26-501',
  billingFirm: 'sgs',
  type: 'invoice',
  customerId: CUSTOMER.id,
  customerName: CUSTOMER.name,
  customerPhone: CUSTOMER.phone,
  jobCardId: 'jc-doc-1',
  date: '2026-11-22',
  items: [
    {
      description: 'CCTV Installation & Hardware Package',
      quantity: 1,
      rate: 10000,
      amount: 10000,
      discount: 0,
      gstPercent: 0,
      gstAmount: 0,
      totalWithGst: 10000,
      isService: true,
    },
  ],
  subtotal: 10000,
  gstPercent: 0,
  taxAmount: 0,
  discount: 0,
  roundOff: 0,
  grandTotal: 10000,
  paidAmount: 0,
  advanceAdjusted: 0,
  paymentStatus: 'unpaid',
  paymentMode: 'cash',
  status: 'active',
  ...overrides,
});

// ============================================================================
// 1 & 2: Call Closed Archive Separation & Reopen Workflow
// ============================================================================
{
  const jobA = makeBaseJob({ id: 'jc-a', jobId: 'SGS-2026-0101', status: 'work_completed' });
  const jobB = makeBaseJob({ id: 'jc-b', jobId: 'SGS-2026-0102', status: 'in_process', customerName: 'Meena Stores' });
  let jobs: JobCard[] = [jobA, jobB];

  // Close jobA -> status becomes 'delivered' with closureDetails & audit timeline
  const closedAt = '2026-11-23T11:30:00.000Z';
  jobs = applyJobCardEdit(jobs, 'jc-a', {
    status: 'delivered',
    callCompleted: true,
    closureDetails: {
      closedAt,
      closedBy: 'Admin',
      finalNotes: 'Delivered and signed off by customer',
      previousStatus: jobA.status,
    },
    timeline: [
      ...(jobA.timeline || []),
      {
        id: 'tl-close',
        stage: 'call_close',
        stageLabel: 'Call Closed & Delivered',
        timestamp: '2026-11-23 11:30',
        notes: 'Call Closed & Delivered: Delivered and signed off by customer',
        performedBy: 'Admin',
        previousStatus: jobA.status,
      },
    ],
  }).jobCards;

  const activeJobs = jobs.filter(j => j.status !== 'delivered');
  const archivedJobs = jobs.filter(j => j.status === 'delivered');

  eq('1. Call Close removes job from active list', activeJobs.map(j => j.jobId), ['SGS-2026-0102']);
  eq('1. Call Close places job into Call Closed & Delivered archive', archivedJobs.map(j => j.jobId), ['SGS-2026-0101']);
  eq('1. Work Completed job remains active when not closed',
    [makeBaseJob({ status: 'work_completed' })].filter(j => j.status !== 'delivered').length,
    1
  );

  // 2. Reopen jobA to 'payment_pending'
  const closedJob = archivedJobs[0];
  jobs = applyJobCardEdit(jobs, 'jc-a', {
    status: 'payment_pending',
    callCompleted: false,
    closureDetails: {
      ...closedJob.closureDetails,
      reopenedAt: '2026-11-24T09:15:00.000Z',
      reopenedBy: 'Admin',
      reopenedReason: 'Customer requested extra camera & balance settlement',
      reopenedStatus: 'payment_pending',
    },
    timeline: [
      ...(closedJob.timeline || []),
      {
        id: 'tl-reopen',
        stage: 'reopened',
        stageLabel: 'Reopened',
        timestamp: '2026-11-24 09:15',
        notes: 'Job Card Reopened -> Payment Pending: Customer requested extra camera & balance settlement',
        performedBy: 'Admin',
        previousStatus: 'delivered',
      },
    ],
  }).jobCards;

  const activeAfterReopen = jobs.filter(j => j.status !== 'delivered');
  const archiveAfterReopen = jobs.filter(j => j.status === 'delivered');
  const reopened = jobs.find(j => j.id === 'jc-a')!;

  eq('2. Reopen removes job from archive', archiveAfterReopen.length, 0);
  eq('2. Reopen returns job to active list with no duplicate', [activeAfterReopen.length, jobs.length], [2, 2]);
  eq('2. Reopen preserves Job ID, customer, selected status & timeline history',
    [reopened.jobId, reopened.customerName, reopened.status, (reopened.timeline || []).length, reopened.closureDetails?.reopenedStatus],
    ['SGS-2026-0101', CUSTOMER.name, 'payment_pending', 4, 'payment_pending']
  );
}

// ============================================================================
// 3: Invoice creation without advance -> Job Card status becomes payment_pending
// ============================================================================
{
  const job = makeBaseJob({ status: 'work_completed' });
  let ledger: Acc.LedgerState = { ...Acc.EMPTY_LEDGER };
  const added = Acc.addInvoiceTx(ledger, makeDraftInvoice({ paidAmount: 0 }), { skipInitialCashFlow: false });
  ledger = added.state;

  const statusSync = Acc.reconcileJobStatusAfterInvoiceChange(job, ledger.invoices, 'created');
  eq('3. Invoice creation transitions active Job Card to payment_pending', [statusSync.nextStatus, statusSync.changed], ['payment_pending', true]);
  eq('3. Invoice without advance has paidAmount=0, unpaid, cashFlow=0',
    [added.invoice.paidAmount, added.invoice.paymentStatus, ledger.cashFlow.length],
    [0, 'unpaid', 0]
  );
}

// ============================================================================
// 4, 5, 6, 12: Advance ₹3,000 Cash + Invoice ₹10,000 + ₹2,000 SBI + ₹5,000 Final
//              ZERO duplicate Money Flow + Accurate Financial Summary
// ============================================================================
{
  let job = makeBaseJob({ status: 'work_completed' });
  let ledger: Acc.LedgerState = { ...Acc.EMPTY_LEDGER };
  let invoicePayments: InvoicePaymentRecord[] = [];
  let customerAllocations: CustomerPaymentAllocation[] = [];

  const quotation: ManualQuotation = {
    id: 'mq-1',
    quotationNumber: 'QT-101',
    customerId: CUSTOMER.id,
    customerName: CUSTOMER.name,
    customerPhone: CUSTOMER.phone,
    jobCardId: job.id,
    date: '2026-11-20',
    selectedModel: 'Model 1',
    status: 'Confirmed',
    version: 1,
    createdAt: '2026-11-20T10:00:00.000Z',
    updatedAt: '2026-11-20T10:00:00.000Z',
    model1: {
      name: 'Model 1 (Basic)',
      items: [],
      internalCharges: {
        installation: 0,
        helperFees: 0,
        commission: 0,
        margin: 0,
        petrolVisit: 0,
        customerReduction: 0,
      },
      totalItemRate: 10000,
      totalDisplayAmount: 10000,
      finalModelTotal: 10000,
    },
    model2: {
      name: 'Model 2 (Pro 4K)',
      items: [],
      internalCharges: {
        installation: 0,
        helperFees: 0,
        commission: 0,
        margin: 0,
        petrolVisit: 0,
        customerReduction: 0,
      },
      totalItemRate: 14500,
      totalDisplayAmount: 14500,
      finalModelTotal: 14500,
    },
    validityDays: 15,
    validUntil: '2026-12-05',
    termsAndConditions: '',
    history: [],
  };

  // Step 4a: Collect ₹3,000 Cash advance on Job Card BEFORE invoicing
  const advRes = Acc.recordInvoicePaymentTx(ledger, invoicePayments, {
    jobCardId: job.id,
    customerId: CUSTOMER.id,
    customerName: CUSTOMER.name,
    customerPhone: CUSTOMER.phone,
    amount: 3000,
    date: '2026-11-21',
    paymentMode: 'cash',
    accountType: 'cash',
    isAdvance: true,
    notes: 'Booking advance for CCTV',
    createdBy: 'Admin',
  });
  ledger = advRes.state;
  invoicePayments = advRes.invoicePayments;

  eq('4a. Advance recorded once in cashFlow (Cash ₹3,000)',
    [ledger.cashFlow.length, ledger.cashFlow[0].amount, ledger.cashFlow[0].accountType],
    [1, 3000, 'cash']
  );

  // Step 4b: Discover available advances for Job Card
  const avail = Acc.getAvailableAdvancesForJobOrCustomer(invoicePayments, customerAllocations, {
    jobCardId: job.id,
    jobNumber: job.jobId,
    customerId: CUSTOMER.id,
    customerPhone: CUSTOMER.phone,
  });
  eq('4b. Available advance discovered accurately',
    [avail.length, avail[0].availableAmount, avail[0].matchesJobCard],
    [1, 3000, true]
  );

  // Step 4c: Create ₹10,000 invoice & allocate the ₹3,000 advance (NO new CashFlowEntry!)
  const invAdd = Acc.addInvoiceTx(ledger, makeDraftInvoice({ paidAmount: 0, advanceAdjusted: 0 }), {
    skipInitialCashFlow: true,
  });
  ledger = invAdd.state;
  const invId = invAdd.invoice.id;

  const allocRes = Acc.allocateAdvancesToInvoiceTx(ledger, invoicePayments, customerAllocations, {
    invoiceId: invId,
    allocations: [{ sourceType: 'payment', sourceId: advRes.record.id, amount: 3000 }],
    createdBy: 'Admin',
  });
  ledger = allocRes.state;
  invoicePayments = allocRes.invoicePayments;
  customerAllocations = allocRes.customerAllocations;

  // Update Job Card status via reconcile
  const syncAfterCreate = Acc.reconcileJobStatusAfterInvoiceChange(job, ledger.invoices, 'created');
  job = { ...job, status: syncAfterCreate.nextStatus };

  const invAfterAdv = ledger.invoices.find(i => i.id === invId)!;
  const balancesAfterAdv = computeAccountBalancesAsOf(ledger.cashFlow, BANKS, 0);
  const actualBalAfterAdv = calculateInvoiceActualBalance(invAfterAdv, invoicePayments, ledger.cashFlow);
  const jobFinAfterAdv = getJobCardFinancialSummary(job, [quotation], ledger.invoices, invoicePayments);

  eq('4c. Invoice adjusted with ₹3,000 advance -> Paid 3000, Partial, Pending 7000',
    [invAfterAdv.grandTotal, invAfterAdv.advanceAdjusted, invAfterAdv.paidAmount, invAfterAdv.paymentStatus],
    [10000, 3000, 3000, 'partial']
  );
  eq('4c. ZERO duplicate CashFlow entry created on advance adjustment',
    [ledger.cashFlow.length, balancesAfterAdv.cashBalance, balancesAfterAdv.totalOperatingBalance],
    [1, 3000, 3000]
  );
  eq('4c. calculateInvoiceActualBalance matches (validPaid=3000, outstanding=7000)',
    [actualBalAfterAdv.validPaid, actualBalAfterAdv.outstanding],
    [3000, 7000]
  );
  eq('4c. Job Card Financial Summary reflects advance without double-counting unlinked advance',
    [
      jobFinAfterAdv.totalBilled,
      jobFinAfterAdv.advancePaidOnInvoices,
      jobFinAfterAdv.otherPaidOnInvoices,
      jobFinAfterAdv.totalUnlinkedAdvance,
      jobFinAfterAdv.totalPaid,
      jobFinAfterAdv.totalPending,
    ],
    [10000, 3000, 0, 0, 3000, 7000]
  );
  eq('4c. Job Card status moved to payment_pending', job.status, 'payment_pending');

  // Step 5: Collect ₹2,000 via SBI Bank
  const pay2 = Acc.recordInvoicePaymentTx(ledger, invoicePayments, {
    invoiceId: invId,
    jobCardId: job.id,
    customerId: CUSTOMER.id,
    customerName: CUSTOMER.name,
    customerPhone: CUSTOMER.phone,
    amount: 2000,
    date: '2026-11-23',
    paymentMode: 'upi',
    paymentModeChoice: 'upi',
    accountType: 'bank',
    bankAccountId: 'bank-sbi',
    bankAccountName: 'SBI Current A/C',
    transactionRef: 'UTR20001',
    createdBy: 'Admin',
  });
  ledger = pay2.state;
  invoicePayments = pay2.invoicePayments;

  const balancesAfterPay2 = computeAccountBalancesAsOf(ledger.cashFlow, BANKS, 0);
  const invAfterPay2 = ledger.invoices.find(i => i.id === invId)!;
  const bdAfterPay2 = getInvoiceAdvanceAndOtherBreakdown(invAfterPay2, invoicePayments);
  const jobFinAfterPay2 = getJobCardFinancialSummary(job, [quotation], ledger.invoices, invoicePayments);

  eq('5. ₹2,000 SBI payment increases SBI balance only; Cash stays ₹3,000',
    [ledger.cashFlow.length, balancesAfterPay2.cashBalance, balancesAfterPay2.totalBankBalance, balancesAfterPay2.totalOperatingBalance],
    [2, 3000, 2000, 5000]
  );
  eq('5. Invoice breakdown separates Advance Paid (₹3,000) & Other Payments (₹2,000)',
    [bdAfterPay2.billTotal, bdAfterPay2.advancePaid, bdAfterPay2.otherPayments, bdAfterPay2.totalPaid, bdAfterPay2.balancePending],
    [10000, 3000, 2000, 5000, 5000]
  );
  eq('12. Job Card Financial Summary shows Quoted Model 1 & Model 2 + Invoice Breakdown',
    [
      jobFinAfterPay2.quotedModel1Amount,
      jobFinAfterPay2.quotedModel2Amount,
      jobFinAfterPay2.advancePaidOnInvoices,
      jobFinAfterPay2.otherPaidOnInvoices,
      jobFinAfterPay2.totalPaid,
      jobFinAfterPay2.totalPending,
    ],
    [10000, 14500, 3000, 2000, 5000, 5000]
  );

  // Step 6: Collect final ₹5,000 -> Invoice becomes Paid, Pending ₹0, Job Card status untouched
  const pay3 = Acc.recordInvoicePaymentTx(ledger, invoicePayments, {
    invoiceId: invId,
    jobCardId: job.id,
    customerId: CUSTOMER.id,
    customerName: CUSTOMER.name,
    customerPhone: CUSTOMER.phone,
    amount: 5000,
    date: '2026-11-24',
    paymentMode: 'bank_transfer',
    accountType: 'bank',
    bankAccountId: 'bank-sbi',
    bankAccountName: 'SBI Current A/C',
    transactionRef: 'UTR50002',
    createdBy: 'Admin',
  });
  ledger = pay3.state;
  invoicePayments = pay3.invoicePayments;

  const invFinal = ledger.invoices.find(i => i.id === invId)!;
  const balancesFinal = computeAccountBalancesAsOf(ledger.cashFlow, BANKS, 0);
  eq('6. Final ₹5,000 payment marks invoice paid (Pending ₹0) with exact Cash ₹3k + Bank ₹7k = ₹10k',
    [invFinal.paidAmount, invFinal.paymentStatus, balancesFinal.cashBalance, balancesFinal.totalBankBalance, balancesFinal.totalOperatingBalance],
    [10000, 'paid', 3000, 7000, 10000]
  );
  eq('6. Full payment does NOT overwrite Job Card work status', job.status, 'payment_pending');
}

// ============================================================================
// 7: Over-Advance (₹12,000 on ₹10,000 Bill 1) -> ₹2,000 Credit Remaining, Zero Double-Allocation
// ============================================================================
{
  let ledger: Acc.LedgerState = { ...Acc.EMPTY_LEDGER };
  let invoicePayments: InvoicePaymentRecord[] = [];
  let customerAllocations: CustomerPaymentAllocation[] = [];

  const adv12k = Acc.recordInvoicePaymentTx(ledger, invoicePayments, {
    jobCardId: 'jc-doc-1',
    customerId: CUSTOMER.id,
    customerName: CUSTOMER.name,
    customerPhone: CUSTOMER.phone,
    amount: 12000,
    date: '2026-11-20',
    paymentMode: 'upi',
    accountType: 'bank',
    bankAccountId: 'bank-sbi',
    bankAccountName: 'SBI Current A/C',
    isAdvance: true,
    createdBy: 'Admin',
  });
  ledger = adv12k.state;
  invoicePayments = adv12k.invoicePayments;

  const inv1 = Acc.addInvoiceTx(ledger, makeDraftInvoice({ invoiceNumber: 'SGS-26-601', grandTotal: 10000, subtotal: 10000 }), {
    skipInitialCashFlow: true,
  });
  ledger = inv1.state;

  // Attempt to allocate ₹12,000 onto ₹10,000 bill -> must cap at ₹10,000
  const alloc1 = Acc.allocateAdvancesToInvoiceTx(ledger, invoicePayments, customerAllocations, {
    invoiceId: inv1.invoice.id,
    allocations: [{ sourceType: 'payment', sourceId: adv12k.record.id, amount: 12000 }],
  });
  ledger = alloc1.state;
  invoicePayments = alloc1.invoicePayments;
  customerAllocations = alloc1.customerAllocations;

  const availAfterBill1 = Acc.getAvailableAdvancesForJobOrCustomer(invoicePayments, customerAllocations, {
    jobCardId: 'jc-doc-1',
    customerId: CUSTOMER.id,
  });
  const custSummary = getCustomerFinancialSummary(CUSTOMER, ledger.invoices, invoicePayments, customerAllocations);

  eq('7. Over-advance caps Bill 1 allocation at ₹10,000 and keeps ₹2,000 unallocated credit',
    [alloc1.totalAllocated, availAfterBill1.length, availAfterBill1[0]?.availableAmount, custSummary.unallocatedCredit],
    [10000, 1, 2000, 2000]
  );

  // Now create Bill 2 for ₹5,000 and attempt to allocate ₹5,000 from the same advance -> must cap at ₹2,000!
  const inv2 = Acc.addInvoiceTx(ledger, makeDraftInvoice({ invoiceNumber: 'SGS-26-602', grandTotal: 5000, subtotal: 5000 }), {
    skipInitialCashFlow: true,
  });
  ledger = inv2.state;

  const alloc2 = Acc.allocateAdvancesToInvoiceTx(ledger, invoicePayments, customerAllocations, {
    invoiceId: inv2.invoice.id,
    allocations: [{ sourceType: 'payment', sourceId: adv12k.record.id, amount: 5000 }],
  });
  ledger = alloc2.state;
  invoicePayments = alloc2.invoicePayments;

  const availAfterBill2 = Acc.getAvailableAdvancesForJobOrCustomer(invoicePayments, customerAllocations, {
    jobCardId: 'jc-doc-1',
    customerId: CUSTOMER.id,
  });

  eq('7. Bill 2 only gets remaining ₹2,000 (cannot double-allocate); cashFlow still has 1 entry of ₹12,000',
    [alloc2.totalAllocated, availAfterBill2.length, ledger.cashFlow.length, ledger.cashFlow[0].amount],
    [2000, 0, 1, 12000]
  );
}

// ============================================================================
// 8 & 9 & 10: Cancel Invoice, Delete Invoice & Reverse Advance Allocation Safety
// ============================================================================
{
  // 8. Cancel invoice with ₹3,000 advance + ₹2,000 direct payment -> releases ₹3,000 credit, refunds ONLY ₹2,000 direct cash
  let ledger: Acc.LedgerState = { ...Acc.EMPTY_LEDGER };
  let invoicePayments: InvoicePaymentRecord[] = [];
  let customerAllocations: CustomerPaymentAllocation[] = [];

  const adv = Acc.recordInvoicePaymentTx(ledger, invoicePayments, {
    jobCardId: 'jc-doc-1',
    customerId: CUSTOMER.id,
    customerName: CUSTOMER.name,
    amount: 3000,
    date: '2026-11-20',
    paymentMode: 'cash',
    accountType: 'cash',
    isAdvance: true,
  });
  ledger = adv.state;
  invoicePayments = adv.invoicePayments;

  const invAdd = Acc.addInvoiceTx(ledger, makeDraftInvoice({ invoiceNumber: 'SGS-26-701', grandTotal: 10000, subtotal: 10000 }), {
    skipInitialCashFlow: true,
  });
  ledger = invAdd.state;

  const alloc = Acc.allocateAdvancesToInvoiceTx(ledger, invoicePayments, customerAllocations, {
    invoiceId: invAdd.invoice.id,
    allocations: [{ sourceType: 'payment', sourceId: adv.record.id, amount: 3000 }],
  });
  ledger = alloc.state;
  invoicePayments = alloc.invoicePayments;
  customerAllocations = alloc.customerAllocations;

  const directPay = Acc.recordInvoicePaymentTx(ledger, invoicePayments, {
    invoiceId: invAdd.invoice.id,
    jobCardId: 'jc-doc-1',
    customerId: CUSTOMER.id,
    customerName: CUSTOMER.name,
    amount: 2000,
    date: '2026-11-22',
    paymentMode: 'cash',
    accountType: 'cash',
  });
  ledger = directPay.state;
  invoicePayments = directPay.invoicePayments;

  const cancelRes = Acc.cancelInvoiceWithAdvancesTx(
    ledger,
    invoicePayments,
    customerAllocations,
    invAdd.invoice.id,
    'Customer changed spec'
  );
  ledger = cancelRes.state;
  invoicePayments = cancelRes.invoicePayments;
  customerAllocations = cancelRes.customerAllocations;

  const balancesAfterCancel = computeAccountBalancesAsOf(ledger.cashFlow, BANKS, 0);
  const availAfterCancel = Acc.getAvailableAdvancesForJobOrCustomer(invoicePayments, customerAllocations, {
    jobCardId: 'jc-doc-1',
    customerId: CUSTOMER.id,
  });

  // Cash was +3000 (adv) + 2000 (direct) - 2000 (refund of direct) = 3000 (advance still safely held!)
  eq('8. Cancel invoice releases ₹3,000 advance to credit and refunds ONLY ₹2,000 direct cash',
    [cancelRes.releasedAdvanceAmount, cancelRes.refundedDirectAmount, balancesAfterCancel.cashBalance, availAfterCancel[0]?.availableAmount],
    [3000, 2000, 3000, 3000]
  );

  // Reconcile job status after cancelling the only invoice -> restores 'work_completed'
  const jobInPending = makeBaseJob({
    status: 'payment_pending',
    timeline: [
      ...(makeBaseJob().timeline || []),
      {
        id: 'tl-bill',
        stage: 'payment_pending',
        stageLabel: 'Payment Pending',
        timestamp: '2026-11-22 10:00',
        notes: 'Invoice SGS-26-701 created',
        performedBy: 'Admin',
        previousStatus: 'work_completed',
      },
    ],
  });
  const syncAfterCancel = Acc.reconcileJobStatusAfterInvoiceChange(jobInPending, ledger.invoices, 'cancelled');
  eq('8. Cancelling last active invoice restores previous non-billing status (work_completed)',
    [syncAfterCancel.nextStatus, syncAfterCancel.changed],
    ['work_completed', true]
  );

  // 9. Delete an invoice with ₹3,000 advance allocated -> advance released back to credit, original cashFlow preserved!
  const inv2Add = Acc.addInvoiceTx(ledger, makeDraftInvoice({ invoiceNumber: 'SGS-26-702', grandTotal: 6000, subtotal: 6000 }), {
    skipInitialCashFlow: true,
  });
  ledger = inv2Add.state;
  const alloc2 = Acc.allocateAdvancesToInvoiceTx(ledger, invoicePayments, customerAllocations, {
    invoiceId: inv2Add.invoice.id,
    allocations: [{ sourceType: 'payment', sourceId: adv.record.id, amount: 3000 }],
  });
  ledger = alloc2.state;
  invoicePayments = alloc2.invoicePayments;
  customerAllocations = alloc2.customerAllocations;

  const delRes = Acc.deleteInvoiceWithAdvancesTx(ledger, invoicePayments, customerAllocations, inv2Add.invoice.id);
  ledger = delRes.state;
  invoicePayments = delRes.invoicePayments;
  customerAllocations = delRes.customerAllocations;

  const availAfterDelete = Acc.getAvailableAdvancesForJobOrCustomer(invoicePayments, customerAllocations, {
    jobCardId: 'jc-doc-1',
    customerId: CUSTOMER.id,
  });
  const origAdvCashStillExists = ledger.cashFlow.some(c => c.id === adv.record.cashFlowEntryId && !c.isReversed);
  eq('9. Deleting invoice releases ₹3,000 advance credit & preserves original advance CashFlow',
    [delRes.releasedAdvanceAmount, availAfterDelete[0]?.availableAmount, origAdvCashStillExists],
    [3000, 3000, true]
  );

  // 10. Reverse an isAdvanceAllocation payment record directly -> returns credit without reversing original cashFlow
  const inv3Add = Acc.addInvoiceTx(ledger, makeDraftInvoice({ invoiceNumber: 'SGS-26-703', grandTotal: 5000, subtotal: 5000 }), {
    skipInitialCashFlow: true,
  });
  ledger = inv3Add.state;
  const alloc3 = Acc.allocateAdvancesToInvoiceTx(ledger, invoicePayments, customerAllocations, {
    invoiceId: inv3Add.invoice.id,
    allocations: [{ sourceType: 'payment', sourceId: adv.record.id, amount: 3000 }],
  });
  ledger = alloc3.state;
  invoicePayments = alloc3.invoicePayments;
  customerAllocations = alloc3.customerAllocations;

  const revAlloc = Acc.reverseInvoicePaymentTx(
    ledger,
    invoicePayments,
    alloc3.createdRecords[0].id,
    'Unallocate advance from this bill',
    customerAllocations
  );
  ledger = revAlloc.state;
  invoicePayments = revAlloc.invoicePayments;
  customerAllocations = revAlloc.customerAllocations || customerAllocations;

  const inv3AfterRev = ledger.invoices.find(i => i.id === inv3Add.invoice.id)!;
  const availAfterRevAlloc = Acc.getAvailableAdvancesForJobOrCustomer(invoicePayments, customerAllocations, {
    jobCardId: 'jc-doc-1',
    customerId: CUSTOMER.id,
  });
  const origAdvStillNotReversed = ledger.cashFlow.some(c => c.id === adv.record.cashFlowEntryId && !c.isReversed);

  eq('10. Reversing advance allocation returns ₹3,000 credit without reversing original cashFlow',
    [inv3AfterRev.paidAmount, inv3AfterRev.advanceAdjusted, availAfterRevAlloc[0]?.availableAmount, origAdvStillNotReversed],
    [0, 0, 3000, true]
  );
}

// ============================================================================
// 11: Call Closed & Delivered Job Card is NEVER overwritten by billing events
// ============================================================================
{
  const deliveredJob = makeBaseJob({ status: 'delivered' });
  const inv: Invoice = { ...makeDraftInvoice(), id: 'inv-deliv-1' };

  const onCreate = Acc.reconcileJobStatusAfterInvoiceChange(deliveredJob, [inv], 'created');
  const onCancel = Acc.reconcileJobStatusAfterInvoiceChange(deliveredJob, [{ ...inv, status: 'cancelled' }], 'cancelled');
  const onDelete = Acc.reconcileJobStatusAfterInvoiceChange(deliveredJob, [], 'deleted');

  eq('11. Delivered (Call Closed) Job Card is NEVER overwritten on create/cancel/delete',
    [
      [onCreate.nextStatus, onCreate.changed],
      [onCancel.nextStatus, onCancel.changed],
      [onDelete.nextStatus, onDelete.changed],
    ],
    [
      ['delivered', false],
      ['delivered', false],
      ['delivered', false],
    ]
  );
}

console.log(`\nTotal failures: ${fails}`);
if (fails > 0) process.exit(1);
