import assert from 'node:assert/strict';
import {
  AttendanceRecord,
  CashFlowEntry,
  Employee,
  MoneyContact,
  MoneyLentRecord,
  MoneyLentRepayment,
  SalaryPayment,
  VendorBill,
} from '../src/types';
import {
  calculateEmployeeMonthlySalary,
  getMonthlyStaffSalarySummary,
} from '../src/utils/advancedFinance';
import {
  isOperatingExpenseEntry,
  isOperatingIncomeEntry,
} from '../src/utils/moneyFlow';
import {
  buildPersonWiseLedger,
  buildUnifiedContacts,
  classifyMoneyOutEntry,
  filterMoneyOutEntries,
  recordLoanGivenTx,
  recordLoanReturnTx,
} from '../src/utils/moneyLending';
import { recordVendorPaymentTx } from '../src/utils/accounting';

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

console.log('Running Employee Salary Calculation & Money Lending / Personal Ledger Tests...');

const dailyEmp: Employee = {
  id: 'emp-1',
  name: 'Ramesh Tech',
  phone: '9876543210',
  role: 'Technician',
  salaryType: 'daily',
  dailySalary: 1000,
  monthlySalary: 26000,
  joiningDate: '2025-01-01',
  status: 'active',
};

const sixFullDaysApril: AttendanceRecord[] = [
  { id: 'att-1', employeeId: 'emp-1', date: '2026-04-01', status: 'present' },
  { id: 'att-2', employeeId: 'emp-1', date: '2026-04-02', status: 'present' },
  { id: 'att-3', employeeId: 'emp-1', date: '2026-04-03', status: 'present' },
  { id: 'att-4', employeeId: 'emp-1', date: '2026-04-04', status: 'present' },
  { id: 'att-5', employeeId: 'emp-1', date: '2026-04-05', status: 'present' },
  { id: 'att-6', employeeId: 'emp-1', date: '2026-04-06', status: 'present' },
  // Another month record — must NOT bleed into 2026-04
  { id: 'att-prev', employeeId: 'emp-1', date: '2026-03-31', status: 'present' },
];

test('1. Daily wage screenshot bug fix: 6 Full Days × ₹1,000 = ₹6,000 Gross even when legacy doc has stale calculatedSalary ₹3,000', () => {
  const staleSalaryRecord: SalaryPayment[] = [
    {
      id: 'sal-apr-1',
      employeeId: 'emp-1',
      month: '2026-04',
      baseSalary: 1000,
      daysPresent: 3, // stale snapshot from earlier in month
      halfDays: 0,
      absentDays: 0,
      calculatedSalary: 3000, // stale frozen amount!
      advanceDeduction: 0,
      bonus: 0,
      netPaid: 3500,
      paymentDate: '2026-04-06',
      paymentMode: 'upi',
      status: 'paid',
      payments: [
        { id: 'p-1', amount: 500, paymentDate: '2026-04-02', paymentMode: 'cash' },
        { id: 'p-2', amount: 500, paymentDate: '2026-04-04', paymentMode: 'upi' },
        { id: 'p-3', amount: 2500, paymentDate: '2026-04-06', paymentMode: 'upi' },
      ],
    },
    // Different month payment must NEVER mix into April
    {
      id: 'sal-mar-1',
      employeeId: 'emp-1',
      month: '2026-03',
      baseSalary: 1000,
      daysPresent: 20,
      halfDays: 0,
      absentDays: 0,
      calculatedSalary: 20000,
      advanceDeduction: 0,
      bonus: 0,
      netPaid: 20000,
      paymentDate: '2026-03-31',
      paymentMode: 'upi',
      status: 'paid',
      payments: [{ id: 'p-mar', amount: 20000, paymentDate: '2026-03-31', paymentMode: 'upi' }],
    },
  ];

  const calc = calculateEmployeeMonthlySalary(dailyEmp, sixFullDaysApril, staleSalaryRecord, [], '2026-04');
  assert.equal(calc.fullDays, 6);
  assert.equal(calc.halfDays, 0);
  assert.equal(calc.grossEarnings, 6000);
  assert.equal(calc.totalDeductions, 0);
  assert.equal(calc.netPayable, 6000);
  assert.equal(calc.totalPaid, 3500);
  assert.equal(calc.balanceDue, 2500);
  assert.equal(calc.excessPaid, 0);
  assert.equal(calc.status, 'partial');
  assert.equal(calc.paymentLedger.length, 3);
});

test('2. Approved deduction of ₹3,000 reduces Net Payable to ₹3,000 and exposes ₹500 Excess Paid / Employee Advance', () => {
  const salWithApprovedDeduction: SalaryPayment[] = [
    {
      id: 'sal-apr-2',
      employeeId: 'emp-1',
      month: '2026-04',
      baseSalary: 1000,
      daysPresent: 6,
      halfDays: 0,
      absentDays: 0,
      calculatedSalary: 6000,
      advanceDeduction: 3000,
      deductions: [{ id: 'ded-1', reason: 'Advance Recovery', amount: 3000 }],
      bonus: 0,
      netPaid: 3500,
      paymentDate: '2026-04-06',
      paymentMode: 'upi',
      status: 'paid',
      payments: [
        { id: 'p-1', amount: 500, paymentDate: '2026-04-02', paymentMode: 'cash' },
        { id: 'p-2', amount: 500, paymentDate: '2026-04-04', paymentMode: 'upi' },
        { id: 'p-3', amount: 2500, paymentDate: '2026-04-06', paymentMode: 'upi' },
      ],
    },
  ];

  const calc = calculateEmployeeMonthlySalary(dailyEmp, sixFullDaysApril, salWithApprovedDeduction, [], '2026-04');
  assert.equal(calc.grossEarnings, 6000);
  assert.equal(calc.totalDeductions, 3000);
  assert.equal(calc.deductionItems.length, 1);
  assert.equal(calc.deductionItems[0].reason, 'Advance Recovery');
  assert.equal(calc.netPayable, 3000);
  assert.equal(calc.totalPaid, 3500);
  assert.equal(calc.balanceDue, 0);
  assert.equal(calc.excessPaid, 500);
  assert.equal(calc.status, 'excess_paid');

  const summary = getMonthlyStaffSalarySummary([dailyEmp], salWithApprovedDeduction, sixFullDaysApril, [], '2026-04');
  assert.equal(summary.totalMonthlySalaryCommitment, 3000);
  assert.equal(summary.paidThisMonth, 3500);
  assert.equal(summary.pendingThisMonth, 0);
  assert.equal(summary.totalExcessPaid, 500);
});

test('3. Half days + approved additional earnings + deduplication of identical payment IDs', () => {
  const att: AttendanceRecord[] = [
    { id: 'a1', employeeId: 'emp-1', date: '2026-05-01', status: 'present' },
    { id: 'a2', employeeId: 'emp-1', date: '2026-05-02', status: 'present' },
    { id: 'a3', employeeId: 'emp-1', date: '2026-05-03', status: 'half_day' },
    { id: 'a4', employeeId: 'emp-1', date: '2026-05-04', status: 'half_day' },
  ];
  const sals: SalaryPayment[] = [
    {
      id: 'sal-may-1',
      employeeId: 'emp-1',
      month: '2026-05',
      baseSalary: 1000,
      daysPresent: 2,
      halfDays: 2,
      absentDays: 0,
      calculatedSalary: 3000,
      advanceDeduction: 0,
      bonus: 400,
      additionalEarnings: [{ id: 'add-1', reason: 'Night Site Overtime', amount: 400 }],
      netPaid: 1000,
      paymentDate: '2026-05-04',
      paymentMode: 'upi',
      status: 'partial',
      payments: [
        { id: 'dup-pay', amount: 1000, paymentDate: '2026-05-04', paymentMode: 'upi' },
        { id: 'dup-pay', amount: 1000, paymentDate: '2026-05-04', paymentMode: 'upi' }, // duplicate ID must not double-count
      ],
    },
  ];

  const calc = calculateEmployeeMonthlySalary(dailyEmp, att, sals, [], '2026-05');
  assert.equal(calc.fullDays, 2);
  assert.equal(calc.halfDays, 2);
  assert.equal(calc.grossEarnings, 3000); // 2*1000 + 2*500
  assert.equal(calc.totalAdditionalEarnings, 400);
  assert.equal(calc.netPayable, 3400);
  assert.equal(calc.totalPaid, 1000);
  assert.equal(calc.balanceDue, 2400);
});

// ==========================================
// MONEY OUT, PERSONAL TRANSFERS & MONEY LENDING TESTS
// ==========================================

test('4. Money Out: Pay ₹2,000 personal transfer to Friend in Cash reduces Cash & is excluded from operating expenses', () => {
  const cashEntry: CashFlowEntry = {
    id: 'cf-friend-1',
    date: '2026-04-10',
    type: 'expense',
    category: 'Personal & Family Transfers',
    categoryId: 'mfc-personal-transfer',
    description: 'Personal Transfer — Karthik',
    amount: 2000,
    paymentMode: 'cash',
    accountType: 'cash',
    contactId: 'mcon-1',
    contactType: 'friend',
    payeeOrCustomer: 'Karthik',
    paymentReason: 'Personal Transfer',
    moneyOutTxType: 'personal_transfer',
    accountingNature: 'personal_transfer',
  };

  assert.equal(isOperatingExpenseEntry(cashEntry), false);
  assert.equal(classifyMoneyOutEntry(cashEntry), 'personal_transfer');
});

test('5. Money Lending: Give ₹10,000 Friend Loan via SBI reduces SBI, increases Loan Receivable, and is excluded from operating expenses', () => {
  const initialCashFlow: CashFlowEntry[] = [];
  const initialLoans: MoneyLentRecord[] = [];

  const res = recordLoanGivenTx(initialLoans, initialCashFlow, {
    contactId: 'mcon-friend-1',
    personName: 'Arun Friend',
    mobileNumber: '9988776655',
    contactType: 'friend',
    amountGiven: 10000,
    dateGiven: '2026-04-12',
    expectedReturnDate: '2026-05-12',
    interestType: 'none',
    paymentMode: 'upi',
    paymentModeChoice: 'upi',
    accountType: 'bank',
    bankAccountId: 'bank-sbi',
    bankAccountName: 'SBI',
    transactionRef: 'UPI-LOAN-101',
    reason: 'Friend Loan Given',
    uniqueSourceKey: 'loan-given-test-1',
  });

  assert.equal(res.duplicate, false);
  assert.equal(res.moneyLentRecords.length, 1);
  assert.equal(res.moneyLentRecords[0].outstandingBalance, 10000);
  assert.equal(res.cashFlow.length, 1);
  assert.equal(res.cashFlow[0].type, 'expense');
  assert.equal(res.cashFlow[0].bankAccountId, 'bank-sbi');
  assert.equal(res.cashFlow[0].amount, 10000);
  assert.equal(res.cashFlow[0].accountingNature, 'loan_given');
  assert.equal(isOperatingExpenseEntry(res.cashFlow[0]), false);

  // Duplicate guard check
  const dup = recordLoanGivenTx(res.moneyLentRecords, res.cashFlow, {
    contactId: 'mcon-friend-1',
    personName: 'Arun Friend',
    contactType: 'friend',
    amountGiven: 10000,
    dateGiven: '2026-04-12',
    interestType: 'none',
    paymentMode: 'upi',
    accountType: 'bank',
    bankAccountId: 'bank-sbi',
    reason: 'Friend Loan Given',
    uniqueSourceKey: 'loan-given-test-1',
  });
  assert.equal(dup.duplicate, true);
  assert.equal(dup.moneyLentRecords.length, 1);
  assert.equal(dup.cashFlow.length, 1);
});

test('6. Loan Return: ₹3,000 principal via UPI increases SBI, lowers Outstanding to ₹7,000, and adds ₹0 to operating business income', () => {
  const given = recordLoanGivenTx([], [], {
    contactId: 'mcon-friend-1',
    personName: 'Arun Friend',
    mobileNumber: '9988776655',
    contactType: 'friend',
    amountGiven: 10000,
    dateGiven: '2026-04-12',
    interestType: 'none',
    paymentMode: 'upi',
    accountType: 'bank',
    bankAccountId: 'bank-sbi',
    bankAccountName: 'SBI',
    reason: 'Friend Loan Given',
  });

  const ret1 = recordLoanReturnTx(given.moneyLentRecords, [], given.cashFlow, {
    moneyLentId: given.record.id,
    principalReturned: 3000,
    interestReceived: 0,
    date: '2026-04-20',
    paymentMode: 'upi',
    accountType: 'bank',
    bankAccountId: 'bank-sbi',
    bankAccountName: 'SBI',
    transactionRef: 'UPI-RET-1',
    uniqueSourceKey: 'loan-ret-1',
  });

  assert.equal(ret1.moneyLentRecords[0].outstandingBalance, 7000);
  assert.equal(ret1.moneyLentRecords[0].totalPrincipalReturned, 3000);
  assert.equal(ret1.moneyLentRecords[0].status, 'active');

  // Check SBI cashflow net impact: -10,000 + 3,000 = -7,000
  const sbiNet = ret1.cashFlow
    .filter(c => c.bankAccountId === 'bank-sbi')
    .reduce((sum, c) => sum + (c.type === 'income' ? c.amount : -c.amount), 0);
  assert.equal(sbiNet, -7000);

  // Business operating income from principal return MUST be ₹0
  const operatingIncome = ret1.cashFlow
    .filter(isOperatingIncomeEntry)
    .reduce((sum, c) => sum + c.amount, 0);
  assert.equal(operatingIncome, 0);

  // Now return ₹2,000 principal + ₹400 interest
  const ret2 = recordLoanReturnTx(
    ret1.moneyLentRecords,
    ret1.moneyLentRepayments,
    ret1.cashFlow,
    {
      moneyLentId: given.record.id,
      principalReturned: 2000,
      interestReceived: 400,
      date: '2026-04-25',
      paymentMode: 'upi',
      accountType: 'bank',
      bankAccountId: 'bank-sbi',
      bankAccountName: 'SBI',
      transactionRef: 'UPI-RET-2',
      uniqueSourceKey: 'loan-ret-2',
    }
  );

  assert.equal(ret2.moneyLentRecords[0].outstandingBalance, 5000);
  assert.equal(ret2.moneyLentRecords[0].totalPrincipalReturned, 5000);
  assert.equal(ret2.moneyLentRecords[0].totalInterestReceived, 400);

  // SBI balance increased by ₹2,400 (-7,000 + 2,400 = -4,600)
  const sbiNetAfter2 = ret2.cashFlow
    .filter(c => c.bankAccountId === 'bank-sbi')
    .reduce((sum, c) => sum + (c.type === 'income' ? c.amount : -c.amount), 0);
  assert.equal(sbiNetAfter2, -4600);

  // Business income counts ONLY ₹400 interest (NEVER the ₹5,000 principal!)
  const operatingIncomeAfter2 = ret2.cashFlow
    .filter(isOperatingIncomeEntry)
    .reduce((sum, c) => sum + c.amount, 0);
  assert.equal(operatingIncomeAfter2, 400);

  // Person-wise ledger verification
  const contacts: MoneyContact[] = [
    {
      id: 'mcon-friend-1',
      name: 'Arun Friend',
      phone: '9988776655',
      contactType: 'friend',
      createdAt: '2026-04-12T00:00:00Z',
      updatedAt: '2026-04-12T00:00:00Z',
    },
  ];
  const unified = buildUnifiedContacts({ customers: [], vendors: [], employees: [], moneyContacts: contacts });
  assert.equal(unified.length, 1);
  const ledgers = buildPersonWiseLedger({
    moneyContacts: contacts,
    customers: [],
    vendors: [],
    employees: [],
    moneyLentRecords: ret2.moneyLentRecords,
    moneyLentRepayments: ret2.moneyLentRepayments,
    cashFlow: ret2.cashFlow,
  });
  assert.equal(ledgers.length, 1);
  assert.equal(ledgers[0].totalMoneyGiven, 10000);
  assert.equal(ledgers[0].totalMoneyReceivedBack, 5400);
  assert.equal(ledgers[0].totalLoanPrincipalReturned, 5000);
  assert.equal(ledgers[0].totalLoanInterestReceived, 400);
  assert.equal(ledgers[0].outstandingLoanBalance, 5000);
  assert.equal(ledgers[0].lastTransactionDate, '2026-04-25');
});

test('7. Separated Money Out reports and filters keep Vendor Payments, Loans Given, Personal Transfers & Expenses distinct', () => {
  const entries: CashFlowEntry[] = [
    {
      id: 'e1',
      date: '2026-04-10',
      type: 'expense',
      category: 'Vendor Bill Payment',
      description: 'Vendor Bill #VB-1',
      amount: 5000,
      paymentMode: 'bank_transfer',
      accountType: 'bank',
      bankAccountId: 'bank-sbi',
      vendorId: 'v-1',
      contactType: 'vendor',
      payeeOrCustomer: 'Simmakkal Electronics',
      paymentReason: 'Vendor Payment',
      moneyOutTxType: 'vendor_payment',
    },
    {
      id: 'e2',
      date: '2026-04-11',
      type: 'expense',
      category: 'Loan Given / Money Lent',
      description: 'Friend Loan Given — Arun',
      amount: 10000,
      paymentMode: 'upi',
      accountType: 'bank',
      bankAccountId: 'bank-sbi',
      contactType: 'friend',
      payeeOrCustomer: 'Arun',
      paymentReason: 'Friend Loan Given',
      moneyOutTxType: 'loan_given',
      accountingNature: 'loan_given',
    },
    {
      id: 'e3',
      date: '2026-04-12',
      type: 'expense',
      category: 'Personal & Family Transfers',
      description: 'Family Expenses — Home',
      amount: 2500,
      paymentMode: 'cash',
      accountType: 'cash',
      contactType: 'relative',
      payeeOrCustomer: 'Amma',
      paymentReason: 'Family Expenses',
      moneyOutTxType: 'personal_transfer',
      accountingNature: 'personal_transfer',
    },
    {
      id: 'e4',
      date: '2026-04-13',
      type: 'expense',
      category: 'Office Expenses',
      description: 'Shop EB Bill',
      amount: 1800,
      paymentMode: 'upi',
      accountType: 'bank',
      bankAccountId: 'bank-sbi',
      contactType: 'other',
      payeeOrCustomer: 'TNEB',
      paymentReason: 'Service Payment',
      moneyOutTxType: 'regular_expense',
    },
  ];

  assert.equal(filterMoneyOutEntries(entries, { txType: 'vendor_payment' }).entries.length, 1);
  assert.equal(filterMoneyOutEntries(entries, { txType: 'loan_given' }).entries.length, 1);
  assert.equal(filterMoneyOutEntries(entries, { txType: 'personal_transfer' }).entries.length, 1);
  assert.equal(filterMoneyOutEntries(entries, { txType: 'regular_expense' }).entries.length, 1);
  assert.equal(filterMoneyOutEntries(entries, { contactType: 'friend' }).entries.length, 1);
  assert.equal(filterMoneyOutEntries(entries, { accountFilter: 'cash' }).entries.length, 1);

  // Operating expenses MUST include only Vendor Payment + Regular Expense (₹5,000 + ₹1,800 = ₹6,800)
  const operatingExpTotal = entries
    .filter(isOperatingExpenseEntry)
    .reduce((s, e) => s + e.amount, 0);
  assert.equal(operatingExpTotal, 6800);
});

test('8. Existing Vendor Bill payment sync remains intact', () => {
  const bills: VendorBill[] = [
    {
      id: 'vb-1',
      vendorName: 'Pandiyan Spares',
      invoiceNumber: 'INV-88',
      invoiceDate: '2026-04-01',
      items: [],
      subtotal: 4000,
      taxAmount: 0,
      totalAmount: 4000,
      paidAmount: 0,
      paymentStatus: 'pending',
      createdAt: '2026-04-01T00:00:00Z',
    },
  ];

  const res = recordVendorPaymentTx(
    {
      invoices: [],
      vendorBills: bills,
      inventory: [],
      cashFlow: [],
      stockTx: [],
    },
    [],
    {
      vendorBillId: 'vb-1',
      amount: 4000,
      date: '2026-04-15',
      paymentMode: 'upi',
      accountType: 'bank',
      bankAccountId: 'bank-sbi',
      bankAccountName: 'SBI',
      transactionRef: 'UPI-VB-88',
    }
  );

  assert.equal(res.duplicate, false);
  assert.equal(res.state.vendorBills[0].paidAmount, 4000);
  assert.equal(res.state.vendorBills[0].paymentStatus, 'paid');
  assert.equal(res.state.cashFlow.length, 1);
  assert.equal(res.state.cashFlow[0].amount, 4000);
  assert.equal(isOperatingExpenseEntry(res.state.cashFlow[0]), true);
});

console.log(`\nAll ${passed} Salary & Money Lending tests passed!`);
