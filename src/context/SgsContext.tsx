import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { 
  Customer, 
  JobCard, 
  VendorBill, 
  InventoryItem, 
  StockTransaction, 
  Invoice, 
  CashFlowEntry, 
  JobStatus,
  PaymentMode,
  AdminSettings,
  LeadSource,
  Vendor,
  Employee,
  AttendanceRecord,
  AttendanceStatus,
  SalaryPayment,
  SalaryInstallment,
  WorkAllocation,
  SalaryAdvance,
  QuotationCategory,
  QuotationSubcategory,
  QuotationProduct,
  QuotationItem,
  QuotationProposalModel,
  QuotationStatus,
  CustomerModelSelection,
  QuotationVersionSnapshot,
  ManualQuotation,
  DigitChar,
  PriceCodeMapping,
  PriceCodeMappingVersion,
  AllowedUser,
  UserRole,
  BankAccount,
  MoneyFlowCategory,
  MoneyFlowCategoryType,
  InvoicePaymentRecord,
  CustomerPaymentAllocation,
  VendorPaymentRecord,
  VendorPaymentAllocation,
  PaymentAccountType,
  PaymentModeChoice,
  LoanAccount,
  LoanPayment,
  RecurringExpense,
  RecurringDueEntry,
  SavingsAccount,
  SavingsTransaction,
  InvestmentAccount,
  InvestmentTransaction,
  SalaryAdjustmentItem,
  MoneyContact,
  MoneyLentRecord,
  MoneyLentRepayment,
} from '../types';
import {
  ensureDefaultCategories,
  createMoneyFlowCategoryNode,
  renameMoneyFlowCategoryNode,
  toggleMoneyFlowCategoryNodeActive,
  getCustomerPendingSummaryForJob,
} from '../utils/moneyFlow';
import {
  FinancialSnapshot,
  EditCashFlowTransactionInput,
  editCashFlowTransactionTx,
  voidCashFlowTransactionTx,
  editSalaryInstallmentTx,
  voidSalaryInstallmentTx,
} from '../utils/financialEngine';
import {
  ReconciliationIssue,
  ReconciliationReport,
  runFinancialAudit,
  applyReconciliationFixTx,
} from '../utils/financialReconciliation';
import {
  syncCustomerDetailsAcrossRecords,
  applyJobCardEdit,
} from '../utils/customerSync';
import * as AdvFin from '../utils/advancedFinance';
import * as MoneyLending from '../utils/moneyLending';
import { 
  fetchUserRoleFromFirestore, 
  subscribeToAllowedUsers, 
  saveAllowedUserToFirestore, 
  deleteAllowedUserFromFirestore,
  subscribeToJobCards,
  saveJobCardToFirestore,
  deleteJobCardFromFirestore,
  subscribeToInvoices,
  saveInvoiceToFirestore,
  deleteInvoiceFromFirestore,
  signOutUser,
  checkGoogleRedirectResult,
  auth,
  DEFAULT_ADMIN_EMAIL 
} from '../services/firebase';
import { onAuthStateChanged } from 'firebase/auth';
import { useCollectionSync, useDocSync, useAdminSettingsSync } from '../services/firestoreSync';
import * as Acc from '../utils/accounting';
import { 
  DEFAULT_PRICE_CODE_MAPPING, 
  INITIAL_PRICE_CODE_VERSION, 
  validateMapping 
} from '../utils/priceCode';
import { 
  SEED_CUSTOMERS, 
  SEED_JOB_CARDS, 
  SEED_INVENTORY, 
  SEED_VENDOR_BILLS, 
  SEED_STOCK_TRANSACTIONS, 
  SEED_INVOICES, 
  SEED_CASH_FLOW,
  DEFAULT_ADMIN_SETTINGS,
  SEED_LEAD_SOURCES,
  SEED_VENDORS,
  SEED_EMPLOYEES,
  SEED_ATTENDANCE,
  SEED_SALARIES,
  SEED_WORK_ALLOCATIONS,
  SEED_SALARY_ADVANCES
} from '../data/seedData';
import {
  INITIAL_QUOTATION_BRANDS,
  INITIAL_QUOTATION_CATEGORIES,
  INITIAL_QUOTATION_SUBCATEGORIES,
  INITIAL_QUOTATION_PRODUCTS
} from '../utils/quotationSeedData';

interface SgsContextType {
  customers: Customer[];
  jobCards: JobCard[];
  vendorBills: VendorBill[];
  inventory: InventoryItem[];
  stockTransactions: StockTransaction[];
  invoices: Invoice[];
  cashFlow: CashFlowEntry[];
  adminSettings: AdminSettings;
  leadSources: LeadSource[];
  vendors: Vendor[];
  employees: Employee[];
  attendanceRecords: AttendanceRecord[];
  salaryPayments: SalaryPayment[];
  workAllocations: WorkAllocation[];
  
  // Customer methods
  addCustomer: (customer: Omit<Customer, 'id' | 'createdAt' | 'slNo'>) => Customer;
  updateCustomer: (id: string, updates: Partial<Customer>) => void;
  deleteCustomer: (id: string) => void;
  syncCustomerToContacts: (customerId: string) => void;
  updateCustomerCommission: (customerId: string, amount: number, status?: 'paid' | 'pending', notes?: string) => void;

  // Lead Source methods
  addLeadSource: (lead: Omit<LeadSource, 'id' | 'createdAt'>) => LeadSource;
  updateLeadSource: (id: string, updates: Partial<LeadSource>) => void;
  deleteLeadSource: (id: string) => void;
  toggleLeadSyncedContacts: (id: string, synced?: boolean) => void;

  // Vendor Directory methods
  addVendor: (vendor: Omit<Vendor, 'id' | 'createdAt'>) => Vendor;
  updateVendor: (id: string, updates: Partial<Vendor>) => void;
  deleteVendor: (id: string) => void;

  // Contact vCard Sync Utilities
  generateVCard: (contact: {
    name: string;
    phone?: string;
    area?: string;
    notes?: string;
    mapUrl?: string;
    category?: string;
    company?: string;
  }) => string;
  downloadVCard: (filename: string, vcardContent: string) => void;
  
  // Job Card methods
  addJobCard: (job: Omit<JobCard, 'id' | 'jobId' | 'updatedAt'>) => JobCard;
  updateJobCardStatus: (id: string, status: JobStatus, notes?: string) => void;
  closeJobCardCall: (id: string, options?: { notes?: string; performedBy?: string }) => JobCard | undefined;
  reopenJobCard: (id: string, options: { targetStatus: JobStatus; notes?: string; performedBy?: string }) => JobCard | undefined;
  updateJobCard: (id: string, updates: Partial<JobCard>) => void;
  deleteJobCard: (id: string) => void;
  toggleCallCompleted: (id: string, completed?: boolean) => void;
  addJobTimelineEvent: (jobId: string, event: Omit<import('../types').JobTimelineEvent, 'id'>) => void;
  toggleLinkJobAndVendorBill: (jobId: string, vendorBillId: string) => void;
  
  // Vendor Bill methods
  addVendorBill: (
    bill: Omit<VendorBill, 'id' | 'createdAt'>,
    updateStock?: boolean,
    accountMeta?: { accountType?: PaymentAccountType; bankAccountId?: string; paymentModeChoice?: PaymentModeChoice }
  ) => VendorBill;
  updateVendorBillPayment: (
    id: string, 
    paidAmount: number, 
    paymentStatus: 'paid' | 'pending' | 'partial',
    paymentMode?: PaymentMode,
    paymentReference?: string
  ) => void;
  updateVendorBill: (
    id: string,
    updates: Partial<VendorBill>,
    updateStock?: boolean,
    accountMeta?: { accountType?: PaymentAccountType; bankAccountId?: string; paymentModeChoice?: PaymentModeChoice }
  ) => VendorBill | undefined;
  deleteVendorBill: (id: string) => void;
  
  // Inventory methods
  addInventoryItem: (item: Omit<InventoryItem, 'id' | 'updatedAt'>) => InventoryItem;
  updateInventoryItem: (id: string, updates: Partial<InventoryItem>) => void;
  deleteInventoryItem: (id: string) => void;
  linkInventoryToVendorBill: (inventoryId: string, vendorBillId: string) => void;
  recordStockMovement: (itemId: string, type: 'in' | 'out', qty: number, reason: string, jobCardId?: string) => void;
  
  // Invoices & Billing
  addInvoice: (invoice: Omit<Invoice, 'id'>, options?: { advanceAllocations?: Acc.AdvanceAllocationRequest[] }) => Invoice;
  updateInvoice: (id: string, updates: Partial<Invoice>) => void;
  updateInvoicePayment: (
    id: string, 
    paidAmount: number, 
    status: 'paid' | 'partial' | 'unpaid', 
    mode: PaymentMode,
    paymentReference?: string
  ) => void;
  allocateExistingAdvanceToInvoice: (
    invoiceId: string,
    allocations: Acc.AdvanceAllocationRequest[]
  ) => { success: boolean; totalAllocated: number; error?: string };
  cancelInvoice: (id: string, reason?: string) => void;
  duplicateInvoice: (id: string) => Invoice;
  deleteInvoice: (id: string) => void;
  
  // Cash Flow & Expenses (Central Financial Transaction Engine)
  addCashFlowEntry: (entry: Omit<CashFlowEntry, 'id'> & { id?: string }) => void;
  updateCashFlowEntry: (id: string, updates: Partial<CashFlowEntry>) => void;
  deleteCashFlowEntry: (id: string, reason?: string) => void;
  editCashFlowTransaction: (
    cashFlowId: string,
    input: Omit<EditCashFlowTransactionInput, 'performedBy'>
  ) => { success: boolean; message?: string; error?: string };
  voidCashFlowTransaction: (
    cashFlowId: string,
    reason?: string
  ) => { success: boolean; message?: string; error?: string };
  editSalaryInstallment: (input: {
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
  }) => { success: boolean; error?: string };
  voidSalaryInstallment: (input: {
    salaryPaymentId: string;
    installmentId: string;
    reason?: string;
  }) => { success: boolean; error?: string };
  runFinancialReconciliationAudit: () => ReconciliationReport;
  applyFinancialReconciliationFix: (
    issue: ReconciliationIssue,
    reason: string
  ) => { success: boolean; error?: string };

  // Money Flow 3-Level Categories & Payment Ledger Records
  moneyFlowCategories: MoneyFlowCategory[];
  addMoneyFlowCategory: (input: {
    name: string;
    level: 1 | 2 | 3;
    parentId: string | null;
    type: MoneyFlowCategoryType;
  }) => { category?: MoneyFlowCategory; error?: string };
  updateMoneyFlowCategory: (id: string, name: string) => { success: boolean; error?: string };
  toggleMoneyFlowCategoryActive: (id: string, isActive?: boolean) => void;

  invoicePayments: InvoicePaymentRecord[];
  vendorPayments: VendorPaymentRecord[];
  customerPaymentAllocations: CustomerPaymentAllocation[];
  vendorPaymentAllocations: VendorPaymentAllocation[];
  recordInvoicePayment: (
    input: Omit<Acc.RecordInvoicePaymentInput, 'createdBy'>
  ) => { success: boolean; record?: InvoicePaymentRecord; duplicate?: boolean; error?: string };
  reverseInvoicePayment: (paymentRecordId: string, reason?: string) => void;
  recordCustomerMultiInvoicePayment: (
    input: Omit<Acc.RecordCustomerMultiPaymentInput, 'createdBy'>
  ) => { success: boolean; allocation?: CustomerPaymentAllocation; duplicate?: boolean; error?: string };
  allocateCustomerAdvancesToMultipleInvoices: (input: {
    customerId?: string;
    customerPhone?: string;
    invoiceAllocations: { invoiceId: string; amount: number }[];
  }) => { success: boolean; totalAllocated: number; error?: string };
  recordVendorBillPayment: (
    input: Omit<Acc.RecordVendorPaymentInput, 'createdBy'>
  ) => { success: boolean; record?: VendorPaymentRecord; duplicate?: boolean; error?: string };
  recordVendorMultiBillPayment: (
    input: Omit<Acc.RecordVendorMultiPaymentInput, 'createdBy'>
  ) => { success: boolean; allocation?: VendorPaymentAllocation; duplicate?: boolean; error?: string };
  allocateVendorAdvanceToBills: (
    input: Omit<Acc.AllocateVendorAdvanceToBillsInput, 'createdBy'>
  ) => { success: boolean; totalAllocated: number; error?: string };

  // Money Flow & Bank Accounts
  bankAccounts: BankAccount[];
  addBankAccount: (acc: Omit<BankAccount, 'id' | 'createdAt'>) => BankAccount;
  updateBankAccount: (id: string, updates: Partial<BankAccount>) => void;
  deleteBankAccount: (id: string) => void;
  toggleBankAccountStatus: (id: string) => void;
  transferFunds: (transfer: {
    date: string;
    fromAccountType: 'cash' | 'bank';
    fromBankAccountId?: string;
    toAccountType: 'cash' | 'bank';
    toBankAccountId?: string;
    amount: number;
    referenceNumber?: string;
    notes?: string;
  }) => void;

  // Loans & Gold Loans
  loans: LoanAccount[];
  loanPayments: LoanPayment[];
  addLoan: (
    loan: Omit<LoanAccount, 'id' | 'totalPrincipalRepaid' | 'totalInterestPaid' | 'totalChargesPaid' | 'createdAt' | 'updatedAt'>,
    creditDisbursementTo?: { accountType: PaymentAccountType; bankAccountId?: string }
  ) => LoanAccount;
  updateLoan: (id: string, updates: Partial<LoanAccount>) => void;
  deleteLoan: (id: string) => void;
  recordLoanPayment: (
    input: Omit<AdvFin.RecordLoanPaymentInput, 'createdBy'>
  ) => { success: boolean; payment?: LoanPayment; duplicate?: boolean; error?: string };

  // Recurring Expenses
  recurringExpenses: RecurringExpense[];
  recurringDueEntries: RecurringDueEntry[];
  addRecurringExpense: (
    tpl: Omit<RecurringExpense, 'id' | 'nextDueDate' | 'createdAt' | 'updatedAt'>
  ) => RecurringExpense;
  updateRecurringExpense: (id: string, updates: Partial<RecurringExpense>) => void;
  toggleRecurringExpenseActive: (id: string, isActive?: boolean) => void;
  deleteRecurringExpense: (id: string) => void;
  payRecurringDue: (
    input: Omit<AdvFin.PayRecurringDueInput, 'createdBy'>
  ) => { success: boolean; duplicate?: boolean; error?: string };
  skipRecurringDue: (dueEntryId: string, notes?: string) => void;
  syncRecurringDuesNow: (asOfDate?: string) => number;

  // Savings & Reserves
  savingsAccounts: SavingsAccount[];
  savingsTransactions: SavingsTransaction[];
  addSavingsAccount: (
    acc: Omit<SavingsAccount, 'id' | 'currentBalance' | 'createdAt' | 'updatedAt'>,
    initialTransferFrom?: { accountType: PaymentAccountType; bankAccountId?: string; paymentModeChoice: PaymentModeChoice; transactionRef?: string }
  ) => SavingsAccount;
  updateSavingsAccount: (id: string, updates: Partial<SavingsAccount>) => void;
  deleteSavingsAccount: (id: string) => void;
  recordSavingsTransaction: (
    input: Omit<AdvFin.RecordSavingsTxInput, 'createdBy'>
  ) => { success: boolean; transaction?: SavingsTransaction; duplicate?: boolean; error?: string };

  // Investments
  investments: InvestmentAccount[];
  investmentTransactions: InvestmentTransaction[];
  addInvestment: (
    inv: Omit<InvestmentAccount, 'id' | 'realizedProfitLoss' | 'lastValuedAt' | 'createdAt' | 'updatedAt'>,
    initialTransferFrom?: { accountType: PaymentAccountType; bankAccountId?: string; paymentModeChoice: PaymentModeChoice; transactionRef?: string }
  ) => InvestmentAccount;
  updateInvestment: (id: string, updates: Partial<InvestmentAccount>) => void;
  updateInvestmentValuation: (id: string, newCurrentValue: number, date?: string, notes?: string) => void;
  deleteInvestment: (id: string) => void;
  recordInvestmentTransaction: (
    input: Omit<AdvFin.RecordInvestmentTxInput, 'createdBy'>
  ) => { success: boolean; transaction?: InvestmentTransaction; duplicate?: boolean; error?: string };

  // Contacts, Personal Transfers & Money Lending (Receivable)
  moneyContacts: MoneyContact[];
  moneyLentRecords: MoneyLentRecord[];
  moneyLentRepayments: MoneyLentRepayment[];
  addMoneyContact: (contact: Omit<MoneyContact, 'id' | 'createdAt' | 'updatedAt'>) => MoneyContact;
  updateMoneyContact: (id: string, updates: Partial<MoneyContact>) => void;
  deleteMoneyContact: (id: string) => void;
  recordLoanGiven: (
    input: Omit<MoneyLending.RecordLoanGivenInput, 'createdBy'>
  ) => { success: boolean; record?: MoneyLentRecord; duplicate?: boolean; error?: string };
  updateLoanGiven: (
    input: Omit<MoneyLending.EditLoanGivenInput, 'editedBy'>
  ) => { success: boolean; record?: MoneyLentRecord; error?: string };
  recordLoanReturn: (
    input: Omit<MoneyLending.RecordLoanReturnInput, 'createdBy'>
  ) => { success: boolean; repayment?: MoneyLentRepayment; duplicate?: boolean; error?: string };
  updateLoanRepayment: (
    input: Omit<MoneyLending.EditLoanRepaymentInput, 'editedBy'>
  ) => { success: boolean; repayment?: MoneyLentRepayment; loan?: MoneyLentRecord; error?: string };
  
  // Admin Settings
  updateAdminSettings: (updates: Partial<AdminSettings>) => Promise<{ ok: boolean; error?: string }>;
  resetAdminSettings: () => void;
  
  // Theme Mode
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  setTheme: (theme: 'light' | 'dark') => void;

  // System Tools
  clearAllInputData: () => void;
  resetToDefaultData: () => void;
  exportDataJson: () => string;
  importDataJson: (jsonData: string) => boolean;
  
  // Helper for WhatsApp
  getWhatsAppLinks: (job: JobCard) => {
    welcomeMessage: string;
    welcomeUrl: string;
    statusMessage: string;
    statusUrl: string;
    reviewMessage: string;
    reviewUrl: string;
    paymentPendingMessage: string;
    paymentPendingUrl: string;
  };

  // Employee & Staff Allocation methods
  addEmployee: (emp: Omit<Employee, 'id'>) => Employee;
  updateEmployee: (id: string, updates: Partial<Employee>) => void;
  deleteEmployee: (id: string) => void;
  markAttendance: (employeeId: string, date: string, status: AttendanceStatus, notes?: string, checkInTime?: string) => void;
  updateAttendanceRecord: (employeeId: string, date: string, status: AttendanceStatus, notes?: string, checkInTime?: string, checkOutTime?: string, overtimeHours?: number) => void;
  recordSalaryPayment: (
    sal: Omit<SalaryPayment, 'id'> & {
      accountType?: PaymentAccountType;
      bankAccountId?: string;
      paymentModeChoice?: PaymentModeChoice;
    }
  ) => SalaryPayment;
  recordSalaryInstallment: (
    employeeId: string,
    month: string,
    installment: {
      amount: number;
      paymentDate: string;
      paymentMode: PaymentMode;
      paymentModeChoice?: PaymentModeChoice;
      accountType?: PaymentAccountType;
      bankAccountId?: string;
      referenceNumber?: string;
      notes?: string;
      paidBy?: string;
    },
    totalPayableContext?: number
  ) => void;
  updateSalaryAdjustments: (
    employeeId: string,
    month: string,
    adjustments: {
      additionalEarnings: SalaryAdjustmentItem[];
      deductions: SalaryAdjustmentItem[];
    }
  ) => void;
  allocateWorkToEmployee: (allocation: Omit<WorkAllocation, 'id'>) => WorkAllocation;
  removeWorkAllocation: (id: string) => void;
  shareJobToEmployeeWhatsApp: (employeeId: string, jobCardId: string, workNotes?: string, priorityOrder?: number) => string;
  convertQuotationToInvoice: (quotationId: string) => Invoice;

  // Module 1 & 2 Job Lifecycle & Priority Enhancements
  updateJobPriority: (jobId: string, priority: 'P1' | 'P2' | 'P3' | 'P4', priorityOrder: number, reason?: string, changedBy?: string) => void;
  assignJobToEmployee: (jobId: string, employeeId: string, employeeName: string, instructions?: string, dueDate?: string, expectedDurationHours?: number, assignedBy?: string, reason?: string) => void;
  bulkAssignJobs: (jobIds: string[], employeeId: string, employeeName: string, instructions?: string) => void;
  submitWorkCompletion: (jobId: string, completionNotes: NonNullable<JobCard['completionNotes']>) => void;
  closeJobCard: (jobId: string, closedBy: string, finalNotes?: string) => { success: boolean; error?: string };

  // Module 3 Salary Advance Management
  salaryAdvances: SalaryAdvance[];
  addSalaryAdvance: (adv: Omit<SalaryAdvance, 'id' | 'repaidAmount' | 'status' | 'repayments'>) => SalaryAdvance;
  recordAdvanceRepayment: (advanceId: string, amount: number, note?: string) => void;

  // Dedicated Manual Quotation Module (Independent of Stock & Billing)
  quotations: ManualQuotation[];
  quotationCategories: QuotationCategory[];
  quotationSubcategories: QuotationSubcategory[];
  quotationProducts: QuotationProduct[];
  quotationBrands: string[];

  addManualQuotation: (q: Omit<ManualQuotation, 'id' | 'quotationNumber' | 'createdAt' | 'updatedAt' | 'version' | 'history'>) => ManualQuotation;
  updateManualQuotation: (id: string, updates: Partial<ManualQuotation>, note?: string) => void;
  deleteManualQuotation: (id: string) => void;
  duplicateManualQuotation: (id: string) => ManualQuotation;
  updateQuotationStatus: (id: string, status: QuotationStatus, selectedModel?: CustomerModelSelection) => void;
  
  // Catalogue Management
  addQuotationCategory: (name: string) => QuotationCategory;
  updateQuotationCategory: (id: string, name: string) => void;
  deleteQuotationCategory: (id: string) => void;
  
  addQuotationSubcategory: (categoryId: string, name: string) => QuotationSubcategory;
  updateQuotationSubcategory: (id: string, name: string) => void;
  deleteQuotationSubcategory: (id: string) => void;
  
  addQuotationProduct: (prod: Omit<QuotationProduct, 'id' | 'createdAt' | 'updatedAt'>) => QuotationProduct;
  updateQuotationProduct: (id: string, updates: Partial<QuotationProduct>) => void;
  deleteQuotationProduct: (id: string) => void;
  restoreQuotationProduct: (id: string) => void;
  
  addQuotationBrand: (brand: string) => void;
  updateProductLatestPrice: (productId: string, newPrice: number) => void;
  getNextQuotationNumber: () => string;

  // Secret Price Code Calculator & Mapping
  activePriceCodeMapping: PriceCodeMapping;
  priceCodeMappingVersions: PriceCodeMappingVersion[];
  updatePriceCodeMapping: (newMapping: PriceCodeMapping, notes?: string) => { success: boolean; error?: string };
  resetPriceCodeMappingToDefault: () => void;

  // Role-Based Access Control (RBAC via Firestore allowed_users)
  isAuthenticated: boolean;
  isAuthLoading: boolean;
  currentUserEmail: string;
  setCurrentUserEmail: (email: string) => Promise<void>;
  currentUserRole: UserRole;
  setCurrentUserRole: (role: UserRole) => void;
  isAdmin: boolean;
  canDelete: boolean;
  canEditCritical: boolean;
  allowedUsers: AllowedUser[];
  refreshAllowedUsers: () => Promise<void>;
  saveAllowedUser: (user: AllowedUser) => Promise<void>;
  deleteAllowedUser: (email: string) => Promise<void>;
  handleAuthSuccess: (email: string, role: UserRole) => void;
  logout: () => Promise<void>;
}

const STORAGE_KEY = 'spider_grid_solutions_db_v1';
const FRESH_CLEARED_KEY = `${STORAGE_KEY}_fresh_cleared_v1`;

// One-time automatic fresh wipe for clean start as requested by user ("clear all input data ill chack fresh")
try {
  if (typeof window !== 'undefined' && localStorage.getItem(FRESH_CLEARED_KEY) !== 'true' && localStorage.getItem(FRESH_CLEARED_KEY) !== 'demo_loaded') {
    localStorage.setItem(`${STORAGE_KEY}_customers`, JSON.stringify([]));
    localStorage.setItem(`${STORAGE_KEY}_jobs`, JSON.stringify([]));
    localStorage.setItem(`${STORAGE_KEY}_inventory`, JSON.stringify([]));
    localStorage.setItem(`${STORAGE_KEY}_vendor_bills`, JSON.stringify([]));
    localStorage.setItem(`${STORAGE_KEY}_stock_tx`, JSON.stringify([]));
    localStorage.setItem(`${STORAGE_KEY}_invoices`, JSON.stringify([]));
    localStorage.setItem(`${STORAGE_KEY}_cashflow`, JSON.stringify([]));
    localStorage.setItem(`${STORAGE_KEY}_lead_sources`, JSON.stringify([]));
    localStorage.setItem(`${STORAGE_KEY}_vendors`, JSON.stringify([]));
    localStorage.setItem(`${STORAGE_KEY}_employees`, JSON.stringify([]));
    localStorage.setItem(`${STORAGE_KEY}_attendance`, JSON.stringify([]));
    localStorage.setItem(`${STORAGE_KEY}_salaries`, JSON.stringify([]));
    localStorage.setItem(`${STORAGE_KEY}_work_allocations`, JSON.stringify([]));
    localStorage.setItem(`${STORAGE_KEY}_salary_advances`, JSON.stringify([]));
    localStorage.removeItem('sgs_billing_draft');
    localStorage.setItem(FRESH_CLEARED_KEY, 'true');
  }
} catch (e) {
  console.warn('Failed to initialize fresh clear', e);
}

function deduplicateById<T extends { id: string }>(items: T[], prefix: string): T[] {
  const seenIds = new Set<string>();
  return items.map((item, idx) => {
    if (!item.id || seenIds.has(item.id)) {
      const uniqueId = `${item.id || prefix}-${Date.now()}-${idx}-${Math.random().toString(36).substring(2, 7)}`;
      seenIds.add(uniqueId);
      return { ...item, id: uniqueId };
    }
    seenIds.add(item.id);
    return item;
  });
}

const DEFAULT_BANK_ACCOUNTS: BankAccount[] = [];

const SgsContext = createContext<SgsContextType | undefined>(undefined);

export const SgsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [customers, setCustomers] = useState<Customer[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_customers`);
      const raw: Customer[] = stored ? JSON.parse(stored) : [];
      return deduplicateById(raw, 'cust');
    } catch {
      return [];
    }
  });

  const [jobCards, setJobCards] = useState<JobCard[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_jobs`);
      const raw: JobCard[] = stored ? JSON.parse(stored) : [];
      return deduplicateById(raw, 'job');
    } catch {
      return [];
    }
  });

  const jobCardsRef = useRef<JobCard[]>(jobCards);
  jobCardsRef.current = jobCards;
  const commitJobCards = (next: JobCard[]) => {
    jobCardsRef.current = next;
    setJobCards(next);
  };

  const [vendorBills, setVendorBills] = useState<VendorBill[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_vendor_bills`);
      const raw: VendorBill[] = stored ? JSON.parse(stored) : [];
      return deduplicateById(raw, 'vbill');
    } catch {
      return [];
    }
  });

  const [inventory, setInventory] = useState<InventoryItem[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_inventory`);
      const raw: InventoryItem[] = stored ? JSON.parse(stored) : [];
      return deduplicateById(raw, 'inv');
    } catch {
      return [];
    }
  });

  const [stockTransactions, setStockTransactions] = useState<StockTransaction[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_stock_tx`);
      const raw: StockTransaction[] = stored ? JSON.parse(stored) : [];
      return deduplicateById(raw, 'stx');
    } catch {
      return [];
    }
  });

  const [invoices, setInvoices] = useState<Invoice[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_invoices`);
      const rawInvoices: Invoice[] = stored ? JSON.parse(stored) : [];
      return deduplicateById(rawInvoices, 'inv-doc');
    } catch {
      return [];
    }
  });

  const [cashFlow, setCashFlow] = useState<CashFlowEntry[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_cashflow`);
      const raw: CashFlowEntry[] = stored ? JSON.parse(stored) : [];
      return deduplicateById(raw, 'cf');
    } catch {
      return [];
    }
  });

  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_bank_accounts`);
      if (stored) {
        const parsed: BankAccount[] = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) return deduplicateById(parsed, 'bank');
      }
      return DEFAULT_BANK_ACCOUNTS;
    } catch {
      return DEFAULT_BANK_ACCOUNTS;
    }
  });

  const [moneyFlowCategories, setMoneyFlowCategories] = useState<MoneyFlowCategory[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_money_flow_categories`);
      if (stored) {
        const parsed: MoneyFlowCategory[] = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) return deduplicateById(parsed, 'mfc');
      }
      return ensureDefaultCategories([]);
    } catch {
      return ensureDefaultCategories([]);
    }
  });

  const [invoicePayments, setInvoicePayments] = useState<InvoicePaymentRecord[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_invoice_payments`);
      const raw: InvoicePaymentRecord[] = stored ? JSON.parse(stored) : [];
      return Array.isArray(raw) ? deduplicateById(raw, 'invpay') : [];
    } catch {
      return [];
    }
  });

  const [vendorPayments, setVendorPayments] = useState<VendorPaymentRecord[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_vendor_payments`);
      const raw: VendorPaymentRecord[] = stored ? JSON.parse(stored) : [];
      return Array.isArray(raw) ? deduplicateById(raw, 'vpay') : [];
    } catch {
      return [];
    }
  });

  const [customerPaymentAllocations, setCustomerPaymentAllocations] = useState<CustomerPaymentAllocation[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_customer_allocations`);
      const raw: CustomerPaymentAllocation[] = stored ? JSON.parse(stored) : [];
      return Array.isArray(raw) ? deduplicateById(raw, 'allocpay') : [];
    } catch {
      return [];
    }
  });

  const [vendorPaymentAllocations, setVendorPaymentAllocations] = useState<VendorPaymentAllocation[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_vendor_allocations`);
      const raw: VendorPaymentAllocation[] = stored ? JSON.parse(stored) : [];
      return Array.isArray(raw) ? deduplicateById(raw, 'valloc') : [];
    } catch {
      return [];
    }
  });

  const [loans, setLoans] = useState<LoanAccount[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_loans`);
      const raw: LoanAccount[] = stored ? JSON.parse(stored) : [];
      return Array.isArray(raw) ? deduplicateById(raw, 'loan') : [];
    } catch {
      return [];
    }
  });

  const [loanPayments, setLoanPayments] = useState<LoanPayment[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_loan_payments`);
      const raw: LoanPayment[] = stored ? JSON.parse(stored) : [];
      return Array.isArray(raw) ? deduplicateById(raw, 'loanpay') : [];
    } catch {
      return [];
    }
  });

  const [recurringExpenses, setRecurringExpenses] = useState<RecurringExpense[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_recurring_expenses`);
      const raw: RecurringExpense[] = stored ? JSON.parse(stored) : [];
      return Array.isArray(raw) ? deduplicateById(raw, 'recexp') : [];
    } catch {
      return [];
    }
  });

  const [recurringDueEntries, setRecurringDueEntries] = useState<RecurringDueEntry[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_recurring_due_entries`);
      const raw: RecurringDueEntry[] = stored ? JSON.parse(stored) : [];
      return Array.isArray(raw) ? deduplicateById(raw, 'recdue') : [];
    } catch {
      return [];
    }
  });

  const [savingsAccounts, setSavingsAccounts] = useState<SavingsAccount[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_savings_accounts`);
      const raw: SavingsAccount[] = stored ? JSON.parse(stored) : [];
      return Array.isArray(raw) ? deduplicateById(raw, 'sav') : [];
    } catch {
      return [];
    }
  });

  const [savingsTransactions, setSavingsTransactions] = useState<SavingsTransaction[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_savings_transactions`);
      const raw: SavingsTransaction[] = stored ? JSON.parse(stored) : [];
      return Array.isArray(raw) ? deduplicateById(raw, 'savtx') : [];
    } catch {
      return [];
    }
  });

  const [investments, setInvestments] = useState<InvestmentAccount[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_investments`);
      const raw: InvestmentAccount[] = stored ? JSON.parse(stored) : [];
      return Array.isArray(raw) ? deduplicateById(raw, 'invest') : [];
    } catch {
      return [];
    }
  });

  const [investmentTransactions, setInvestmentTransactions] = useState<InvestmentTransaction[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_investment_transactions`);
      const raw: InvestmentTransaction[] = stored ? JSON.parse(stored) : [];
      return Array.isArray(raw) ? deduplicateById(raw, 'invtx') : [];
    } catch {
      return [];
    }
  });

  const [adminSettings, setAdminSettings] = useState<AdminSettings>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_admin_settings`);
      if (stored) {
        const parsed = JSON.parse(stored);
        let workshopPhone = parsed.workshopPhone || DEFAULT_ADMIN_SETTINGS.workshopPhone;
        if (!workshopPhone || workshopPhone.includes('9677776001')) {
          workshopPhone = '+91 9176795665';
        }
        let pandiyanPhone = parsed.pandiyanPhone || DEFAULT_ADMIN_SETTINGS.pandiyanPhone;
        if (!pandiyanPhone || pandiyanPhone.includes('9677776001')) {
          pandiyanPhone = '+91 9176795665';
        }

        return {
          ...DEFAULT_ADMIN_SETTINGS,
          ...parsed,
          workshopPhone,
          pandiyanPhone,
          paymentPendingMessageTemplate: parsed.paymentPendingMessageTemplate || DEFAULT_ADMIN_SETTINGS.paymentPendingMessageTemplate,
          quotationHeaderImageUrl: parsed.quotationHeaderImageUrl || '',
          quotationFooterImageUrl: parsed.quotationFooterImageUrl || '',
          workshopLogoUrl: parsed.workshopLogoUrl || DEFAULT_ADMIN_SETTINGS.workshopLogoUrl,
          rubberStampUrl: parsed.rubberStampUrl || DEFAULT_ADMIN_SETTINGS.rubberStampUrl,
          pandiyanLogoUrl: parsed.pandiyanLogoUrl || DEFAULT_ADMIN_SETTINGS.pandiyanLogoUrl,
          pandiyanRubberStampUrl: parsed.pandiyanRubberStampUrl || DEFAULT_ADMIN_SETTINGS.pandiyanRubberStampUrl,
          pandiyanBillingTheme: parsed.pandiyanBillingTheme || DEFAULT_ADMIN_SETTINGS.pandiyanBillingTheme || 'warm_amber',
        };
      }
      return DEFAULT_ADMIN_SETTINGS;
    } catch {
      return DEFAULT_ADMIN_SETTINGS;
    }
  });
  const adminSettingsRef = useRef<AdminSettings>(adminSettings);
  adminSettingsRef.current = adminSettings;

  const [leadSources, setLeadSources] = useState<LeadSource[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_lead_sources`);
      const raw: LeadSource[] = stored ? JSON.parse(stored) : [];
      return deduplicateById(raw, 'lead');
    } catch {
      return [];
    }
  });

  const [vendors, setVendors] = useState<Vendor[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_vendors`);
      const raw: Vendor[] = stored ? JSON.parse(stored) : [];
      return deduplicateById(raw, 'vendor');
    } catch {
      return [];
    }
  });

  const [employees, setEmployees] = useState<Employee[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_employees`);
      const raw: Employee[] = stored ? JSON.parse(stored) : [];
      return deduplicateById(raw, 'emp');
    } catch {
      return [];
    }
  });

  const [attendanceRecords, setAttendanceRecords] = useState<AttendanceRecord[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_attendance`);
      const raw: AttendanceRecord[] = stored ? JSON.parse(stored) : [];
      return deduplicateById(raw, 'att');
    } catch {
      return [];
    }
  });

  const [salaryPayments, setSalaryPayments] = useState<SalaryPayment[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_salaries`);
      const raw: SalaryPayment[] = stored ? JSON.parse(stored) : [];
      return deduplicateById(raw, 'sal');
    } catch {
      return [];
    }
  });

  const [workAllocations, setWorkAllocations] = useState<WorkAllocation[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_work_allocations`);
      const raw: WorkAllocation[] = stored ? JSON.parse(stored) : [];
      return deduplicateById(raw, 'alloc');
    } catch {
      return [];
    }
  });

  const [salaryAdvances, setSalaryAdvances] = useState<SalaryAdvance[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_salary_advances`);
      const raw: SalaryAdvance[] = stored ? JSON.parse(stored) : [];
      return deduplicateById(raw, 'adv');
    } catch {
      return [];
    }
  });

  const [moneyContacts, setMoneyContacts] = useState<MoneyContact[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_money_contacts`);
      const raw: MoneyContact[] = stored ? JSON.parse(stored) : [];
      return deduplicateById(raw, 'mcon');
    } catch {
      return [];
    }
  });

  const [moneyLentRecords, setMoneyLentRecords] = useState<MoneyLentRecord[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_money_lent`);
      const raw: MoneyLentRecord[] = stored ? JSON.parse(stored) : [];
      return deduplicateById(raw, 'mlent');
    } catch {
      return [];
    }
  });

  const [moneyLentRepayments, setMoneyLentRepayments] = useState<MoneyLentRepayment[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_money_lent_repayments`);
      const raw: MoneyLentRepayment[] = stored ? JSON.parse(stored) : [];
      return deduplicateById(raw, 'mlrep');
    } catch {
      return [];
    }
  });

  // Dedicated Manual Quotation States (Independent of Stock & Billing)
  const [quotations, setQuotations] = useState<ManualQuotation[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_quotations`);
      const raw: ManualQuotation[] = stored ? JSON.parse(stored) : [];
      return deduplicateById(raw, 'qtn');
    } catch {
      return [];
    }
  });

  const [quotationCategories, setQuotationCategories] = useState<QuotationCategory[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_q_categories`);
      if (stored) {
        const raw: QuotationCategory[] = JSON.parse(stored);
        if (Array.isArray(raw) && raw.length > 0) return deduplicateById(raw, 'cat');
      }
      return INITIAL_QUOTATION_CATEGORIES;
    } catch {
      return INITIAL_QUOTATION_CATEGORIES;
    }
  });

  const [quotationSubcategories, setQuotationSubcategories] = useState<QuotationSubcategory[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_q_subcategories`);
      if (stored) {
        const raw: QuotationSubcategory[] = JSON.parse(stored);
        if (Array.isArray(raw) && raw.length > 0) return deduplicateById(raw, 'sub');
      }
      return INITIAL_QUOTATION_SUBCATEGORIES;
    } catch {
      return INITIAL_QUOTATION_SUBCATEGORIES;
    }
  });

  const [quotationProducts, setQuotationProducts] = useState<QuotationProduct[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_q_products`);
      if (stored) {
        const raw: QuotationProduct[] = JSON.parse(stored);
        if (Array.isArray(raw) && raw.length > 0) return deduplicateById(raw, 'prod');
      }
      return INITIAL_QUOTATION_PRODUCTS;
    } catch {
      return INITIAL_QUOTATION_PRODUCTS;
    }
  });

  const [quotationBrands, setQuotationBrands] = useState<string[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_q_brands`);
      if (stored) {
        const raw: string[] = JSON.parse(stored);
        if (Array.isArray(raw) && raw.length > 0) return Array.from(new Set([...INITIAL_QUOTATION_BRANDS, ...raw]));
      }
      return INITIAL_QUOTATION_BRANDS;
    } catch {
      return INITIAL_QUOTATION_BRANDS;
    }
  });

  const [activePriceCodeMapping, setActivePriceCodeMapping] = useState<PriceCodeMapping>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_price_code_mapping`);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed && typeof parsed === 'object') return parsed;
      }
      return DEFAULT_PRICE_CODE_MAPPING;
    } catch {
      return DEFAULT_PRICE_CODE_MAPPING;
    }
  });

  const [priceCodeMappingVersions, setPriceCodeMappingVersions] = useState<PriceCodeMappingVersion[]>(() => {
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}_price_code_versions`);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
      return [INITIAL_PRICE_CODE_VERSION];
    } catch {
      return [INITIAL_PRICE_CODE_VERSION];
    }
  });

  const [theme, setThemeState] = useState<'light' | 'dark'>(() => {
    try {
      const stored = localStorage.getItem('sgs_theme');
      return (stored === 'dark' || stored === 'light') ? stored : 'light';
    } catch {
      return 'light';
    }
  });

  const toggleTheme = () => {
    setThemeState(prev => {
      const next = prev === 'light' ? 'dark' : 'light';
      localStorage.setItem('sgs_theme', next);
      return next;
    });
  };

  const setTheme = (newTheme: 'light' | 'dark') => {
    setThemeState(newTheme);
    localStorage.setItem('sgs_theme', newTheme);
  };

  // Role-Based Access Control (RBAC via Firestore allowed_users) & Mandatory Auth
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => {
    try {
      return localStorage.getItem('sgs_is_authenticated') === 'true';
    } catch {
      return false;
    }
  });
  const [isAuthLoading, setIsAuthLoading] = useState<boolean>(true);

  const [currentUserEmail, setCurrentUserEmailState] = useState<string>(() => {
    try {
      return localStorage.getItem('sgs_current_user_email') || DEFAULT_ADMIN_EMAIL;
    } catch {
      return DEFAULT_ADMIN_EMAIL;
    }
  });

  const [currentUserRole, setCurrentUserRoleState] = useState<UserRole>(() => {
    try {
      const stored = localStorage.getItem('sgs_current_user_role');
      if (stored === 'admin' || stored === 'user') return stored;
      return 'admin';
    } catch {
      return 'admin';
    }
  });

  const setCurrentUserRole = (role: UserRole) => {
    setCurrentUserRoleState(role);
    try {
      localStorage.setItem('sgs_current_user_role', role);
    } catch {}
  };

  const [allowedUsers, setAllowedUsers] = useState<AllowedUser[]>([
    {
      email: DEFAULT_ADMIN_EMAIL,
      role: 'admin',
      displayName: 'Spider Grid Admin',
      notes: 'Primary Organization Admin'
    }
  ]);

  // Mandatory Google Login Listener via onAuthStateChanged & getRedirectResult
  useEffect(() => {
    // 1. Process Google Sign-in redirect result (when returning from signInWithRedirect)
    checkGoogleRedirectResult()
      .then(async (user) => {
        if (user && user.email) {
          const cleanEmail = user.email.trim().toLowerCase();
          try {
            const verification = await fetchUserRoleFromFirestore(cleanEmail);
            if (verification.isAuthorized || cleanEmail === DEFAULT_ADMIN_EMAIL.toLowerCase()) {
              setIsAuthenticated(true);
              setCurrentUserEmailState(cleanEmail);
              setCurrentUserRoleState(verification.role);
              try {
                localStorage.setItem('sgs_is_authenticated', 'true');
                localStorage.setItem('sgs_current_user_email', cleanEmail);
                localStorage.setItem('sgs_current_user_role', verification.role);
              } catch {}
            } else {
              await signOutUser();
              setIsAuthenticated(false);
              try {
                localStorage.removeItem('sgs_is_authenticated');
              } catch {}
            }
          } catch (err) {
            console.warn('Error checking redirect user authorization:', err);
          }
        }
      })
      .catch((err) => {
        console.warn('Redirect check notice:', err);
      });

    // 2. Auth State Listener
    const unsubAuth = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser && fbUser.email) {
        const cleanEmail = fbUser.email.trim().toLowerCase();
        try {
          const verification = await fetchUserRoleFromFirestore(cleanEmail);
          if (verification.isAuthorized || cleanEmail === DEFAULT_ADMIN_EMAIL.toLowerCase()) {
            setIsAuthenticated(true);
            setCurrentUserEmailState(cleanEmail);
            setCurrentUserRoleState(verification.role);
            try {
              localStorage.setItem('sgs_is_authenticated', 'true');
              localStorage.setItem('sgs_current_user_email', cleanEmail);
              localStorage.setItem('sgs_current_user_role', verification.role);
            } catch {}
          } else {
            // Unauthorized email -> Sign out immediately and keep locked
            await signOutUser();
            setIsAuthenticated(false);
            try {
              localStorage.removeItem('sgs_is_authenticated');
            } catch {}
          }
        } catch (err) {
          console.warn('Error checking user authorization:', err);
        }
       } else {
        setIsAuthenticated(false);
        try {
          localStorage.removeItem('sgs_is_authenticated');
          localStorage.removeItem('sgs_current_user_email');
          localStorage.removeItem('sgs_current_user_role');
        } catch {}
      }
      setIsAuthLoading(false);
    });

    return () => unsubAuth();
  }, []);

  const handleAuthSuccess = (email: string, role: UserRole) => {
    setIsAuthenticated(true);
    setCurrentUserEmailState(email);
    setCurrentUserRoleState(role);
    try {
      localStorage.setItem('sgs_is_authenticated', 'true');
      localStorage.setItem('sgs_current_user_email', email);
      localStorage.setItem('sgs_current_user_role', role);
    } catch {}
  };

  const logout = async () => {
    try {
      await signOutUser();
    } catch (e) {
      console.warn('Logout error:', e);
    }
    setIsAuthenticated(false);
    try {
      localStorage.removeItem('sgs_is_authenticated');
      localStorage.removeItem('sgs_current_user_email');
      localStorage.removeItem('sgs_current_user_role');
    } catch {}
  };

  // Subscribe to allowed_users in Firestore
  useEffect(() => {
    const unsub = subscribeToAllowedUsers(
      (users) => {
        if (users && users.length > 0) {
          setAllowedUsers(users);
          const currentClean = (currentUserEmail || '').trim().toLowerCase();
          const match = users.find(u => u.email.trim().toLowerCase() === currentClean);
          if (match) {
            setCurrentUserRoleState(match.role);
            try {
              localStorage.setItem('sgs_current_user_role', match.role);
            } catch {}
          } else if (currentClean === DEFAULT_ADMIN_EMAIL.toLowerCase()) {
            setCurrentUserRoleState('admin');
          }
        }
      },
      (err) => {
        console.warn('Realtime subscription notice for allowed_users:', err);
      }
    );
    return () => unsub();
  }, [currentUserEmail]);

  const setCurrentUserEmail = async (email: string) => {
    const clean = (email || '').trim().toLowerCase();
    setCurrentUserEmailState(clean);
    try {
      localStorage.setItem('sgs_current_user_email', clean);
    } catch {}

    try {
      const res = await fetchUserRoleFromFirestore(clean);
      setCurrentUserRoleState(res.role);
      try {
        localStorage.setItem('sgs_current_user_role', res.role);
      } catch {}
    } catch (e) {
      console.warn('Could not query role from Firestore, keeping fallback:', e);
      if (clean === DEFAULT_ADMIN_EMAIL.toLowerCase()) {
        setCurrentUserRoleState('admin');
      }
    }
  };

  const isAdmin = currentUserRole === 'admin';
  const canDelete = isAdmin;
  const canEditCritical = isAdmin;

  const refreshAllowedUsers = async () => {
    try {
      const res = await fetchUserRoleFromFirestore(currentUserEmail);
      setCurrentUserRoleState(res.role);
    } catch {}
  };

  const saveAllowedUser = async (user: AllowedUser) => {
    await saveAllowedUserToFirestore(user);
    setAllowedUsers(prev => {
      const clean = user.email.trim().toLowerCase();
      const filtered = prev.filter(u => u.email.trim().toLowerCase() !== clean);
      return [...filtered, user];
    });
    if (user.email.trim().toLowerCase() === currentUserEmail.trim().toLowerCase()) {
      setCurrentUserRoleState(user.role);
      try {
        localStorage.setItem('sgs_current_user_role', user.role);
      } catch {}
    }
  };

  const deleteAllowedUser = async (email: string) => {
    await deleteAllowedUserFromFirestore(email);
    setAllowedUsers(prev => prev.filter(u => u.email.trim().toLowerCase() !== email.trim().toLowerCase()));
  };

  // ==========================================
  // REAL-TIME FIRESTORE LISTENERS (onSnapshot)
  // Job cards & Billing invoices sync instantly
  // ==========================================
    const syncOn = isAuthenticated;

  useCollectionSync('customers', customers, setCustomers, syncOn);
  useCollectionSync('job_cards', jobCards, setJobCards, syncOn);
  useCollectionSync('invoices', invoices, setInvoices, syncOn);
  useCollectionSync('vendor_bills', vendorBills, setVendorBills, syncOn);
  useCollectionSync('quotations', quotations, setQuotations, syncOn);
  useCollectionSync('inventory', inventory, setInventory, syncOn);
  useCollectionSync('stock_transactions', stockTransactions, setStockTransactions, syncOn);
  useCollectionSync('cashflow', cashFlow, setCashFlow, syncOn);
  useCollectionSync('bank_accounts', bankAccounts, setBankAccounts, syncOn);
  useCollectionSync('money_flow_categories', moneyFlowCategories, setMoneyFlowCategories, syncOn);
  useCollectionSync('invoice_payments', invoicePayments, setInvoicePayments, syncOn);
  useCollectionSync('vendor_payments', vendorPayments, setVendorPayments, syncOn);
  useCollectionSync('customer_payment_allocations', customerPaymentAllocations, setCustomerPaymentAllocations, syncOn);
  useCollectionSync('vendor_payment_allocations', vendorPaymentAllocations, setVendorPaymentAllocations, syncOn);
  useCollectionSync('lead_sources', leadSources, setLeadSources, syncOn);
  useCollectionSync('vendors', vendors, setVendors, syncOn);
  useCollectionSync('employees', employees, setEmployees, syncOn);
  useCollectionSync('attendance', attendanceRecords, setAttendanceRecords, syncOn);
  useCollectionSync('salary_payments', salaryPayments, setSalaryPayments, syncOn);
  useCollectionSync('work_allocations', workAllocations, setWorkAllocations, syncOn);
  useCollectionSync('salary_advances', salaryAdvances, setSalaryAdvances, syncOn);
  useCollectionSync('quotation_categories', quotationCategories, setQuotationCategories, syncOn);
  useCollectionSync('quotation_subcategories', quotationSubcategories, setQuotationSubcategories, syncOn);
  useCollectionSync('quotation_products', quotationProducts, setQuotationProducts, syncOn);
  useCollectionSync('loans', loans, setLoans, syncOn);
  useCollectionSync('loan_payments', loanPayments, setLoanPayments, syncOn);
  useCollectionSync('recurring_expenses', recurringExpenses, setRecurringExpenses, syncOn);
  useCollectionSync('recurring_due_entries', recurringDueEntries, setRecurringDueEntries, syncOn);
  useCollectionSync('savings_accounts', savingsAccounts, setSavingsAccounts, syncOn);
  useCollectionSync('savings_transactions', savingsTransactions, setSavingsTransactions, syncOn);
  useCollectionSync('investments', investments, setInvestments, syncOn);
  useCollectionSync('investment_transactions', investmentTransactions, setInvestmentTransactions, syncOn);
  useCollectionSync('money_contacts', moneyContacts, setMoneyContacts, syncOn);
  useCollectionSync('money_lent', moneyLentRecords, setMoneyLentRecords, syncOn);
  useCollectionSync('money_lent_repayments', moneyLentRepayments, setMoneyLentRepayments, syncOn);

  const { saveNow: saveAdminSettingsNow } = useAdminSettingsSync(adminSettings, setAdminSettings, syncOn);
  useDocSync('price_code_mapping', activePriceCodeMapping, setActivePriceCodeMapping, syncOn);
  useDocSync('price_code_versions', priceCodeMappingVersions, setPriceCodeMappingVersions, syncOn);
  useDocSync('quotation_brands', quotationBrands, setQuotationBrands, syncOn);

  // Sync to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_customers`, JSON.stringify(customers));
    } catch (e) {
      console.warn('Failed to save customers to localStorage', e);
    }
  }, [customers]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_jobs`, JSON.stringify(jobCards));
    } catch (e) {
      console.warn('Failed to save jobs to localStorage', e);
    }
  }, [jobCards]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_vendor_bills`, JSON.stringify(vendorBills));
    } catch (e) {
      console.warn('Failed to save vendor bills to localStorage', e);
    }
  }, [vendorBills]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_inventory`, JSON.stringify(inventory));
    } catch (e) {
      console.warn('Failed to save inventory to localStorage', e);
    }
  }, [inventory]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_stock_tx`, JSON.stringify(stockTransactions));
    } catch (e) {
      console.warn('Failed to save stock transactions to localStorage', e);
    }
  }, [stockTransactions]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_invoices`, JSON.stringify(invoices));
    } catch (e) {
      console.warn('Failed to save invoices to localStorage', e);
    }
  }, [invoices]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_cashflow`, JSON.stringify(cashFlow));
    } catch (e) {
      console.warn('Failed to save cashflow to localStorage', e);
    }
  }, [cashFlow]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_bank_accounts`, JSON.stringify(bankAccounts));
    } catch (e) {
      console.warn('Failed to save bank accounts to localStorage', e);
    }
  }, [bankAccounts]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_money_flow_categories`, JSON.stringify(moneyFlowCategories));
    } catch (e) {
      console.warn('Failed to save money flow categories to localStorage', e);
    }
  }, [moneyFlowCategories]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_invoice_payments`, JSON.stringify(invoicePayments));
    } catch (e) {
      console.warn('Failed to save invoice payments to localStorage', e);
    }
  }, [invoicePayments]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_vendor_payments`, JSON.stringify(vendorPayments));
    } catch (e) {
      console.warn('Failed to save vendor payments to localStorage', e);
    }
  }, [vendorPayments]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_customer_allocations`, JSON.stringify(customerPaymentAllocations));
    } catch (e) {
      console.warn('Failed to save customer allocations to localStorage', e);
    }
  }, [customerPaymentAllocations]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_vendor_allocations`, JSON.stringify(vendorPaymentAllocations));
    } catch (e) {
      console.warn('Failed to save vendor allocations to localStorage', e);
    }
  }, [vendorPaymentAllocations]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_loans`, JSON.stringify(loans));
    } catch (e) {
      console.warn('Failed to save loans to localStorage', e);
    }
  }, [loans]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_loan_payments`, JSON.stringify(loanPayments));
    } catch (e) {
      console.warn('Failed to save loan payments to localStorage', e);
    }
  }, [loanPayments]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_recurring_expenses`, JSON.stringify(recurringExpenses));
    } catch (e) {
      console.warn('Failed to save recurring expenses to localStorage', e);
    }
  }, [recurringExpenses]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_recurring_due_entries`, JSON.stringify(recurringDueEntries));
    } catch (e) {
      console.warn('Failed to save recurring due entries to localStorage', e);
    }
  }, [recurringDueEntries]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_savings_accounts`, JSON.stringify(savingsAccounts));
    } catch (e) {
      console.warn('Failed to save savings accounts to localStorage', e);
    }
  }, [savingsAccounts]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_savings_transactions`, JSON.stringify(savingsTransactions));
    } catch (e) {
      console.warn('Failed to save savings transactions to localStorage', e);
    }
  }, [savingsTransactions]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_investments`, JSON.stringify(investments));
    } catch (e) {
      console.warn('Failed to save investments to localStorage', e);
    }
  }, [investments]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_investment_transactions`, JSON.stringify(investmentTransactions));
    } catch (e) {
      console.warn('Failed to save investment transactions to localStorage', e);
    }
  }, [investmentTransactions]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_money_contacts`, JSON.stringify(moneyContacts));
    } catch (e) {
      console.warn('Failed to save money contacts to localStorage', e);
    }
  }, [moneyContacts]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_money_lent`, JSON.stringify(moneyLentRecords));
    } catch (e) {
      console.warn('Failed to save money lent records to localStorage', e);
    }
  }, [moneyLentRecords]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_money_lent_repayments`, JSON.stringify(moneyLentRepayments));
    } catch (e) {
      console.warn('Failed to save money lent repayments to localStorage', e);
    }
  }, [moneyLentRepayments]);

  // Auto-generate pending recurring expense reminders on mount / template update (NEVER deducts Cash/Bank)
  useEffect(() => {
    if (recurringExpenses.length === 0) return;
    const synced = AdvFin.syncRecurringDueEntries(recurringExpenses, recurringDueEntries, Acc.todayLocal());
    if (synced.addedCount > 0) {
      setRecurringDueEntries(synced.recurringDueEntries);
    }
    const nextDateChanged = synced.recurringExpenses.some(
      (tpl, idx) => tpl.nextDueDate !== recurringExpenses[idx]?.nextDueDate
    );
    if (nextDateChanged) {
      setRecurringExpenses(synced.recurringExpenses);
    }
  }, [recurringExpenses]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_admin_settings`, JSON.stringify(adminSettings));
    } catch (e) {
      console.warn('Failed to save admin settings to localStorage', e);
    }
  }, [adminSettings]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_lead_sources`, JSON.stringify(leadSources));
    } catch (e) {
      console.warn('Failed to save lead sources to localStorage', e);
    }
  }, [leadSources]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_vendors`, JSON.stringify(vendors));
    } catch (e) {
      console.warn('Failed to save vendors to localStorage', e);
    }
  }, [vendors]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_employees`, JSON.stringify(employees));
    } catch (e) {
      console.warn('Failed to save employees to localStorage', e);
    }
  }, [employees]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_attendance`, JSON.stringify(attendanceRecords));
    } catch (e) {
      console.warn('Failed to save attendance to localStorage', e);
    }
  }, [attendanceRecords]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_salaries`, JSON.stringify(salaryPayments));
    } catch (e) {
      console.warn('Failed to save salaries to localStorage', e);
    }
  }, [salaryPayments]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_work_allocations`, JSON.stringify(workAllocations));
    } catch (e) {
      console.warn('Failed to save work allocations to localStorage', e);
    }
  }, [workAllocations]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_salary_advances`, JSON.stringify(salaryAdvances));
    } catch (e) {
      console.warn('Failed to save salary advances to localStorage', e);
    }
  }, [salaryAdvances]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_quotations`, JSON.stringify(quotations));
    } catch (e) {
      console.warn('Failed to save quotations to localStorage', e);
    }
  }, [quotations]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_q_categories`, JSON.stringify(quotationCategories));
    } catch (e) {
      console.warn('Failed to save quotation categories to localStorage', e);
    }
  }, [quotationCategories]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_q_subcategories`, JSON.stringify(quotationSubcategories));
    } catch (e) {
      console.warn('Failed to save quotation subcategories to localStorage', e);
    }
  }, [quotationSubcategories]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_q_products`, JSON.stringify(quotationProducts));
    } catch (e) {
      console.warn('Failed to save quotation products to localStorage', e);
    }
  }, [quotationProducts]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_q_brands`, JSON.stringify(quotationBrands));
    } catch (e) {
      console.warn('Failed to save quotation brands to localStorage', e);
    }
  }, [quotationBrands]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_price_code_mapping`, JSON.stringify(activePriceCodeMapping));
    } catch (e) {
      console.warn('Failed to save price code mapping to localStorage', e);
    }
  }, [activePriceCodeMapping]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_price_code_versions`, JSON.stringify(priceCodeMappingVersions));
    } catch (e) {
      console.warn('Failed to save price code versions to localStorage', e);
    }
  }, [priceCodeMappingVersions]);

  // Customer handlers
  const addCustomer = (customerData: Omit<Customer, 'id' | 'createdAt' | 'slNo'>): Customer => {
    const nextSlNo = customers.length > 0 ? Math.max(...customers.map(c => c.slNo || 0)) + 1 : 1;
    const newCustomer: Customer = {
      ...customerData,
      id: `cust-${Date.now()}`,
      slNo: nextSlNo,
      createdAt: new Date().toISOString(),
    };
    setCustomers(prev => [newCustomer, ...prev]);
    return newCustomer;
  };

  const updateCustomer = (id: string, updates: Partial<Customer>) => {
    const synced = syncCustomerDetailsAcrossRecords(id, updates, {
      customers,
      jobCards: jobCardsRef.current,
      invoices,
      quotations,
    });
    if (!synced.updatedCustomer) return;

    setCustomers(synced.customers);

    if (synced.changedJobCards.length > 0) {
      commitJobCards(synced.jobCards);
      synced.changedJobCards.forEach(updatedJob => {
        saveJobCardToFirestore(updatedJob).catch(err =>
          console.warn('Could not sync updated customer details to job card in Firestore:', err)
        );
      });
    }

    if (synced.changedInvoices.length > 0) {
      setInvoices(synced.invoices);
      synced.changedInvoices.forEach(updatedInv => {
        saveInvoiceToFirestore(updatedInv).catch(err =>
          console.warn('Could not sync updated customer details to invoice in Firestore:', err)
        );
      });
    }

    if (synced.changedQuotations.length > 0) {
      setQuotations(synced.quotations);
    }
  };

  const deleteCustomer = (id: string) => {
    setCustomers(prev => prev.filter(c => c.id !== id));
  };

  const generateVCard = (contact: {
    name: string;
    phone?: string;
    area?: string;
    notes?: string;
    mapUrl?: string;
    category?: string;
    company?: string;
  }): string => {
    const cleanPhone = contact.phone ? contact.phone.replace(/[^0-9+]/g, '') : '';
    const formattedPhone = cleanPhone.startsWith('+') ? cleanPhone : cleanPhone.length === 10 ? `+91${cleanPhone}` : cleanPhone;
    
    let vcard = 'BEGIN:VCARD\r\nVERSION:3.0\r\n';
    vcard += `FN:${contact.name.replace(/[;,\r\n]/g, ' ')}\r\n`;
    vcard += `N:${contact.name.replace(/[;,\r\n]/g, ' ')};;;;\r\n`;
    if (formattedPhone) {
      vcard += `TEL;TYPE=CELL,VOICE:${formattedPhone}\r\n`;
    }
    if (contact.company) {
      vcard += `ORG:${contact.company.replace(/[;,\r\n]/g, ' ')}\r\n`;
    } else {
      vcard += `ORG:Spider Grid Solutions (SGS)\r\n`;
    }
    if (contact.area) {
      vcard += `ADR;TYPE=WORK:;;${contact.area.replace(/[;,\r\n]/g, ' ')};Madurai;Tamil Nadu;;India\r\n`;
    }
    const noteParts: string[] = [];
    if (contact.category) noteParts.push(`Category: ${contact.category}`);
    if (contact.notes) noteParts.push(contact.notes);
    if (contact.mapUrl) noteParts.push(`Google Maps: ${contact.mapUrl}`);
    if (noteParts.length > 0) {
      vcard += `NOTE:${noteParts.join(' | ').replace(/[\r\n]/g, ' ')}\r\n`;
    }
    if (contact.mapUrl) {
      vcard += `URL:${contact.mapUrl}\r\n`;
    }
    vcard += 'END:VCARD\r\n';
    return vcard;
  };

  const downloadVCard = (filename: string, vcardContent: string) => {
    const blob = new Blob([vcardContent], { type: 'text/vcard;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename.endsWith('.vcf') ? filename : `${filename}.vcf`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const syncCustomerToContacts = (customerId: string) => {
    const cust = customers.find(c => c.id === customerId);
    if (!cust) return;
    const vcard = generateVCard({
      name: cust.name,
      phone: cust.phone,
      area: cust.area,
      notes: `Lead Reference: ${cust.reference || 'Direct'} | ${cust.details || ''}`,
      mapUrl: cust.mapUrl,
      category: cust.about,
      company: 'Spider Grid Solutions Client',
    });
    downloadVCard(`SGS-Customer-${cust.name.replace(/\s+/g, '_')}`, vcard);
    updateCustomer(customerId, { phoneBook: 'Yes', syncedToGoogleContacts: true });
  };

  const updateCustomerCommission = (
    customerId: string, 
    amount: number, 
    status: 'paid' | 'pending' = 'pending', 
    notes?: string
  ) => {
    setCustomers(prev => prev.map(c => {
      if (c.id === customerId) {
        return {
          ...c,
          referralCommissionAmount: amount,
          referralCommissionStatus: status,
          referralCommissionNotes: notes !== undefined ? notes : c.referralCommissionNotes,
          referralCommissionPaidDate: status === 'paid' ? (c.referralCommissionPaidDate || Acc.todayLocal()) : undefined,
        };
      }
      return c;
    }));
  };

  // Lead Source handlers
  const addLeadSource = (leadData: Omit<LeadSource, 'id' | 'createdAt'>): LeadSource => {
    const newLead: LeadSource = {
      ...leadData,
      id: `lead-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    setLeadSources(prev => [newLead, ...prev]);
    return newLead;
  };

  const updateLeadSource = (id: string, updates: Partial<LeadSource>) => {
    setLeadSources(prev => prev.map(l => l.id === id ? { ...l, ...updates } : l));
  };

  const deleteLeadSource = (id: string) => {
    setLeadSources(prev => prev.filter(l => l.id !== id));
  };

  const toggleLeadSyncedContacts = (id: string, synced?: boolean) => {
    setLeadSources(prev => prev.map(l => {
      if (l.id === id) {
        const nextSynced = synced !== undefined ? synced : !l.syncedWithGoogleContacts;
        return { ...l, syncedWithGoogleContacts: nextSynced };
      }
      return l;
    }));
  };

  // Vendor handlers
  const addVendor = (vendorData: Omit<Vendor, 'id' | 'createdAt'>): Vendor => {
    const newVendor: Vendor = {
      ...vendorData,
      id: `vendor-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    setVendors(prev => [newVendor, ...prev]);
    return newVendor;
  };

  const updateVendor = (id: string, updates: Partial<Vendor>) => {
    setVendors(prev => prev.map(v => v.id === id ? { ...v, ...updates } : v));
  };

  const deleteVendor = (id: string) => {
    setVendors(prev => prev.filter(v => v.id !== id));
  };

  // Job Card handlers
  const addJobCard = (jobData: Omit<JobCard, 'id' | 'jobId' | 'updatedAt'>): JobCard => {
    const count = jobCardsRef.current.length + 1;
    const padded = String(count).padStart(3, '0');
    const year = new Date().getFullYear();
    const jobId = `SGS-${year}-${padded}`;

    const newJob: JobCard = {
      ...jobData,
      id: `job-${Date.now()}`,
      jobId,
      updatedAt: Acc.todayLocal(),
      callCompleted: false,
    };

    commitJobCards([newJob, ...jobCardsRef.current]);
    saveJobCardToFirestore(newJob).catch(err => console.warn('Could not save job to Firestore:', err));
    return newJob;
  };

  const updateJobCardStatus = (id: string, status: JobStatus, notes?: string) => {
    const existing = jobCardsRef.current.find(j => j.id === id);
    if (!existing) return;
    const now = new Date().toISOString();
    const actor = currentUserEmail || 'Admin';
    const updates: Partial<JobCard> = {
      status,
      technicianNotes: notes !== undefined ? notes : existing.technicianNotes,
    };
    if (status === 'delivered' && existing.status !== 'delivered') {
      updates.closureDetails = {
        ...existing.closureDetails,
        closedAt: now,
        closedBy: actor,
        previousStatus: existing.status,
        finalNotes: notes?.trim() || existing.closureDetails?.finalNotes || existing.technicianNotes,
      };
    }
    const { jobCards: nextJobs, updatedJob } = applyJobCardEdit(jobCardsRef.current, id, updates);
    commitJobCards(nextJobs);

    if (updatedJob) {
      saveJobCardToFirestore(updatedJob).catch(err => console.warn('Could not update job status in Firestore:', err));
    }

    if (status === 'work_completed' || status === 'completed' || status === 'delivered') {
      setWorkAllocations(prev => prev.filter(a => a.jobCardId !== id));
    }
  };

  const closeJobCardCall = (
    id: string,
    options?: { notes?: string; performedBy?: string }
  ): JobCard | undefined => {
    const existing = jobCardsRef.current.find(j => j.id === id);
    if (!existing) return undefined;
    const now = new Date().toISOString();
    const actor = options?.performedBy || currentUserEmail || 'Admin';
    const previousStatus = existing.status;
    const noteText = options?.notes?.trim() || '';

    const { jobCards: nextJobs, updatedJob } = applyJobCardEdit(
      jobCardsRef.current,
      id,
      {
        status: 'delivered',
        technicianNotes: noteText ? noteText : existing.technicianNotes,
        closureDetails: {
          ...existing.closureDetails,
          closedAt: now,
          closedBy: actor,
          previousStatus: previousStatus !== 'delivered' ? previousStatus : existing.closureDetails?.previousStatus,
          finalNotes: noteText || existing.closureDetails?.finalNotes || existing.technicianNotes,
        },
      },
      {
        stage: 'delivered',
        stageLabel: 'Call Closed & Delivered',
        notes: noteText || 'Call closed and moved to Call Closed & Delivered archive.',
        timestamp: now,
        performedBy: actor,
        activityType: 'status_change',
        previousStatus,
        newStatus: 'delivered',
        userId: currentUserEmail || undefined,
      }
    );

    if (!updatedJob) return undefined;
    commitJobCards(nextJobs);
    saveJobCardToFirestore(updatedJob).catch(err => console.warn('Could not save closed job card to Firestore:', err));
    setWorkAllocations(prev => prev.filter(a => a.jobCardId !== id));
    return updatedJob;
  };

  const reopenJobCard = (
    id: string,
    options: { targetStatus: JobStatus; notes?: string; performedBy?: string }
  ): JobCard | undefined => {
    const existing = jobCardsRef.current.find(j => j.id === id);
    if (!existing) return undefined;
    const now = new Date().toISOString();
    const actor = options.performedBy || currentUserEmail || 'Admin';
    const previousStatus = existing.status;
    const targetStatus: JobStatus = options.targetStatus === 'delivered' ? 'in_process' : options.targetStatus;
    const noteText = options.notes?.trim() || '';

    const { jobCards: nextJobs, updatedJob } = applyJobCardEdit(
      jobCardsRef.current,
      id,
      {
        status: targetStatus,
        technicianNotes: noteText ? noteText : existing.technicianNotes,
        closureDetails: {
          ...existing.closureDetails,
          reopenedAt: now,
          reopenedBy: actor,
          reopenedReason: noteText || 'Reopened from Call Closed & Delivered archive',
          reopenedStatus: targetStatus,
        },
      },
      {
        stage: targetStatus,
        stageLabel: 'Job Card Reopened',
        notes: noteText
          ? `Reopened from Call Closed & Delivered to ${targetStatus.replace(/_/g, ' ')}: ${noteText}`
          : `Reopened from Call Closed & Delivered to ${targetStatus.replace(/_/g, ' ')}.`,
        timestamp: now,
        performedBy: actor,
        activityType: 'status_change',
        previousStatus,
        newStatus: targetStatus,
        userId: currentUserEmail || undefined,
      }
    );

    if (!updatedJob) return undefined;
    commitJobCards(nextJobs);
    saveJobCardToFirestore(updatedJob).catch(err => console.warn('Could not save reopened job card to Firestore:', err));
    return updatedJob;
  };

  const updateJobCard = (id: string, updates: Partial<JobCard>) => {
    const { jobCards: nextJobs, updatedJob } = applyJobCardEdit(jobCardsRef.current, id, updates);
    if (!updatedJob) return;

    commitJobCards(nextJobs);
    saveJobCardToFirestore(updatedJob).catch(err => console.warn('Could not update job in Firestore:', err));

    if (updates.status === 'work_completed' || updates.status === 'completed' || updates.status === 'delivered') {
      setWorkAllocations(prev => prev.filter(a => a.jobCardId !== id));
    }
  };

  const deleteJobCard = (id: string) => {
    commitJobCards(jobCardsRef.current.filter(j => j.id !== id));
    setWorkAllocations(prev => prev.filter(a => a.jobCardId !== id));
    deleteJobCardFromFirestore(id).catch(err => console.warn('Could not delete job from Firestore:', err));
  };

  const toggleCallCompleted = (id: string, completed?: boolean) => {
    const existing = jobCardsRef.current.find(j => j.id === id);
    if (!existing) return;
    const nextState = completed !== undefined ? completed : !existing.callCompleted;
    const { jobCards: nextJobs, updatedJob } = applyJobCardEdit(jobCardsRef.current, id, {
      callCompleted: nextState,
      lastCalledAt: nextState ? new Date().toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' }) : undefined,
    });
    commitJobCards(nextJobs);

    if (updatedJob) {
      saveJobCardToFirestore(updatedJob).catch(err => console.warn('Could not update job in Firestore:', err));
    }
  };

  const addJobTimelineEvent = (jobId: string, eventData: Omit<import('../types').JobTimelineEvent, 'id'>) => {
    const { jobCards: nextJobs, updatedJob } = applyJobCardEdit(jobCardsRef.current, jobId, {}, eventData);
    if (!updatedJob) return;

    commitJobCards(nextJobs);
    saveJobCardToFirestore(updatedJob).catch(err => console.warn('Could not update job timeline in Firestore:', err));
  };

  const toggleLinkJobAndVendorBill = (jobId: string, vendorBillId: string) => {
    const existing = jobCardsRef.current.find(j => j.id === jobId);
    if (existing) {
      const existingLinks = existing.linkedVendorBillIds || [];
      const isLinked = existingLinks.includes(vendorBillId);
      const nextLinks = isLinked ? existingLinks.filter(id => id !== vendorBillId) : [...existingLinks, vendorBillId];
      const { jobCards: nextJobs, updatedJob } = applyJobCardEdit(jobCardsRef.current, jobId, {
        linkedVendorBillIds: nextLinks,
      });
      commitJobCards(nextJobs);
      if (updatedJob) {
        saveJobCardToFirestore(updatedJob).catch(err => console.warn('Could not update job links in Firestore:', err));
      }
    }

    setVendorBills(prev => prev.map(bill => {
      if (bill.id === vendorBillId) {
        const existingJobs = bill.linkedJobCardIds || [];
        const isLinked = existingJobs.includes(jobId);
        const nextJobs = isLinked ? existingJobs.filter(id => id !== jobId) : [...existingJobs, jobId];
        return {
          ...bill,
          linkedJobCardIds: nextJobs
        };
      }
      return bill;
    }));
  };

  // ---- Ledger helpers: all stock / cash / profit rules live in utils/accounting.ts (pure + tested)
  const getLedger = (): Acc.LedgerState => ({
    inventory,
    stockTx: stockTransactions,
    cashFlow,
    invoices,
    vendorBills,
  });
  const commitLedger = (next: Acc.LedgerState, prev: Acc.LedgerState) => {
    if (next.inventory !== prev.inventory) setInventory(next.inventory);
    if (next.stockTx !== prev.stockTx) setStockTransactions(next.stockTx);
    if (next.cashFlow !== prev.cashFlow) setCashFlow(next.cashFlow);
    if (next.invoices !== prev.invoices) setInvoices(next.invoices);
    if (next.vendorBills !== prev.vendorBills) setVendorBills(next.vendorBills);
  };

  // Vendor Bill handlers
  const addVendorBill = (
    billData: Omit<VendorBill, 'id' | 'createdAt'>,
    updateStock = true,
    accountMeta?: { accountType?: PaymentAccountType; bankAccountId?: string; paymentModeChoice?: PaymentModeChoice }
  ): VendorBill => {
    const prev = getLedger();
    const { state, bill } = Acc.addVendorBillTx(prev, billData, updateStock, accountMeta);
    commitLedger(state, prev);
    if (bill.paidAmount > 0) {
      const cfMatch = state.cashFlow.find(c => c.referenceId === bill.id && !c.isReversed);
      const bank = accountMeta?.bankAccountId ? bankAccounts.find(b => b.id === accountMeta.bankAccountId) : undefined;
      const vp: VendorPaymentRecord = {
        id: Acc.uid('vpay'),
        vendorBillId: bill.id,
        vendorBillNumber: bill.invoiceNumber,
        vendorId: bill.vendorId,
        vendorName: bill.vendorName,
        amount: bill.paidAmount,
        date: bill.invoiceDate || Acc.todayLocal(),
        paymentMode: bill.paymentMode || 'upi',
        accountType: accountMeta?.accountType || (bill.paymentMode === 'cash' ? 'cash' : 'bank'),
        bankAccountId: accountMeta?.bankAccountId,
        bankAccountName: bank?.bankName,
        transactionRef: bill.paymentReference,
        cashFlowEntryId: cfMatch?.id,
        createdBy: currentUserEmail || 'CRM User',
        createdAt: new Date().toISOString(),
      };
      setVendorPayments(old => [vp, ...old]);
    }
    return bill;
  };

  const updateVendorBillPayment = (
    id: string, 
    paidAmount: number, 
    _paymentStatus: 'paid' | 'pending' | 'partial',
    paymentMode?: PaymentMode,
    paymentReference?: string
  ) => {
    // status is always derived from the amount (paid / partial / pending)
    const prev = getLedger();
    commitLedger(Acc.payVendorBillTx(prev, id, paidAmount, paymentMode, paymentReference), prev);
  };

  const updateVendorBill = (
    id: string,
    updates: Partial<VendorBill>,
    updateStock = true,
    accountMeta?: { accountType?: PaymentAccountType; bankAccountId?: string; paymentModeChoice?: PaymentModeChoice }
  ): VendorBill | undefined => {
    const prev = getLedger();
    const { state, bill } = Acc.updateVendorBillTx(prev, id, updates, updateStock, accountMeta);
    if (!bill) return undefined;
    commitLedger(state, prev);

    const bank = accountMeta?.bankAccountId
      ? bankAccounts.find(b => b.id === accountMeta.bankAccountId)
      : undefined;

    setVendorPayments(old => {
      const billPayments = old.filter(p => p.vendorBillId === id && !p.isReversed);
      const cfMatch = state.cashFlow.find(c => (c.referenceId === bill.id || c.vendorBillId === bill.id) && !c.isReversed);
      if (billPayments.length === 1) {
        const singlePayId = billPayments[0].id;
        if (bill.paidAmount <= 0) {
          return old.filter(p => p.id !== singlePayId);
        }
        return old.map(p =>
          p.id === singlePayId
            ? {
                ...p,
                vendorId: bill.vendorId ?? p.vendorId,
                vendorName: bill.vendorName,
                vendorBillNumber: bill.invoiceNumber,
                amount: bill.paidAmount,
                date: bill.invoiceDate || p.date,
                paymentMode: bill.paymentMode || p.paymentMode,
                accountType: accountMeta?.accountType ?? p.accountType,
                bankAccountId: accountMeta
                  ? (accountMeta.accountType === 'bank' ? accountMeta.bankAccountId : undefined)
                  : p.bankAccountId,
                bankAccountName: accountMeta
                  ? (accountMeta.accountType === 'bank' ? bank?.bankName : undefined)
                  : p.bankAccountName,
                transactionRef: bill.paymentReference !== undefined ? bill.paymentReference : p.transactionRef,
                cashFlowEntryId: cfMatch?.id ?? p.cashFlowEntryId,
              }
            : p
        );
      }
      const updatedExisting = old.map(p =>
        p.vendorBillId === id
          ? {
              ...p,
              vendorId: bill.vendorId ?? p.vendorId,
              vendorName: bill.vendorName,
              vendorBillNumber: bill.invoiceNumber,
            }
          : p
      );
      if (billPayments.length === 0 && bill.paidAmount > 0) {
        const vp: VendorPaymentRecord = {
          id: Acc.uid('vpay'),
          vendorBillId: bill.id,
          vendorBillNumber: bill.invoiceNumber,
          vendorId: bill.vendorId,
          vendorName: bill.vendorName,
          amount: bill.paidAmount,
          date: bill.invoiceDate || Acc.todayLocal(),
          paymentMode: bill.paymentMode || 'upi',
          accountType: accountMeta?.accountType || (bill.paymentMode === 'cash' ? 'cash' : 'bank'),
          bankAccountId: accountMeta?.bankAccountId,
          bankAccountName: bank?.bankName,
          transactionRef: bill.paymentReference,
          cashFlowEntryId: cfMatch?.id,
          createdBy: currentUserEmail || 'CRM User',
          createdAt: new Date().toISOString(),
        };
        return [vp, ...updatedExisting];
      }
      return updatedExisting;
    });

    return bill;
  };

  const deleteVendorBill = (id: string) => {
    // also takes back the stock it added and removes its payment entries
    const prev = getLedger();
    commitLedger(Acc.deleteVendorBillTx(prev, id), prev);
  };

  // Inventory handlers
  const addInventoryItem = (itemData: Omit<InventoryItem, 'id' | 'updatedAt'>): InventoryItem => {
    const newItem: InventoryItem = {
      ...itemData,
      id: `item-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
      updatedAt: Acc.todayLocal(),
    };
    setInventory(prev => [newItem, ...prev]);
    return newItem;
  };

  const updateInventoryItem = (id: string, updates: Partial<InventoryItem>) => {
    setInventory(prev => prev.map(item => item.id === id ? { ...item, ...updates, updatedAt: Acc.todayLocal() } : item));
  };

  const deleteInventoryItem = (id: string) => {
    setInventory(prev => prev.filter(item => item.id !== id));
  };

  const linkInventoryToVendorBill = (inventoryId: string, vendorBillId: string) => {
    const bill = vendorBills.find(b => b.id === vendorBillId);
    if (!bill) return;
    setInventory(prev => prev.map(item => {
      if (item.id === inventoryId) {
        return {
          ...item,
          vendorBillId: bill.id,
          vendorName: bill.vendorName,
          vendorInvoiceNumber: bill.invoiceNumber,
          vendorBillDate: bill.invoiceDate,
          updatedAt: Acc.todayLocal(),
        };
      }
      return item;
    }));
  };

  const recordStockMovement = (itemId: string, type: 'in' | 'out', qty: number, reason: string, jobCardId?: string) => {
    const prev = getLedger();
    commitLedger(Acc.recordStockMovementTx(prev, itemId, type, qty, reason, jobCardId), prev);
  };

  // Internal helper to safely reconcile a linked Job Card when an invoice is created/cancelled/deleted
  const syncLinkedJobStatusForInvoice = (
    jobCardRefId: string | undefined,
    allNextInvoices: Invoice[],
    event: 'created' | 'cancelled' | 'deleted',
    meta: { invoiceId?: string; invoiceNumber: string; grandTotal: number; advanceAdjusted?: number; reason?: string }
  ) => {
    if (!jobCardRefId) return;
    const linkedJob = jobCardsRef.current.find(j => j.id === jobCardRefId || j.jobId === jobCardRefId);
    if (!linkedJob) return;

    const reconciled = Acc.reconcileJobStatusAfterInvoiceChange(linkedJob, allNextInvoices, event);
    const now = new Date().toISOString();
    const actor = currentUserEmail || 'Admin';

    const updates: Partial<JobCard> = {};
    if (event === 'created' && meta.invoiceId) {
      updates.invoiceId = meta.invoiceId;
    } else if ((event === 'cancelled' || event === 'deleted') && linkedJob.invoiceId === meta.invoiceId) {
      const nextActive = allNextInvoices.find(
        i => i.type === 'invoice' && i.status !== 'cancelled' && (i.jobCardId === linkedJob.id || i.jobCardId === linkedJob.jobId)
      );
      updates.invoiceId = nextActive?.id;
    }
    if (reconciled.changed) {
      updates.status = reconciled.nextStatus;
    }

    let stageLabel = '';
    let notes = '';
    if (event === 'created') {
      stageLabel = reconciled.changed
        ? `Invoice #${meta.invoiceNumber} Created — Payment Pending`
        : `Invoice #${meta.invoiceNumber} Created`;
      const advPart = (meta.advanceAdjusted || 0) > 0
        ? ` (Advance ₹${Acc.round2(meta.advanceAdjusted || 0).toLocaleString('en-IN')} auto-adjusted)`
        : '';
      notes = `Invoice #${meta.invoiceNumber} saved for ₹${Acc.round2(meta.grandTotal).toLocaleString('en-IN')}${advPart}.${
        reconciled.nextStatus === 'delivered' ? ' Job remained Call Closed & Delivered.' : ''
      }`;
    } else if (event === 'cancelled') {
      stageLabel = `Invoice #${meta.invoiceNumber} Cancelled`;
      notes = `Invoice #${meta.invoiceNumber} cancelled${meta.reason ? ` (${meta.reason})` : ''}.${
        reconciled.changed ? ` Status updated to ${reconciled.nextStatus.replace(/_/g, ' ')}.` : ''
      }`;
    } else {
      stageLabel = `Invoice #${meta.invoiceNumber} Deleted`;
      notes = `Invoice #${meta.invoiceNumber} removed.${
        reconciled.changed ? ` Status updated to ${reconciled.nextStatus.replace(/_/g, ' ')}.` : ''
      }`;
    }

    const { jobCards: nextJobs, updatedJob } = applyJobCardEdit(jobCardsRef.current, linkedJob.id, updates, {
      stage: reconciled.nextStatus,
      stageLabel,
      notes,
      timestamp: now,
      performedBy: actor,
      activityType: reconciled.changed ? 'status_change' : 'billing',
      previousStatus: reconciled.previousStatus,
      newStatus: reconciled.nextStatus,
      userId: currentUserEmail || undefined,
    });

    if (updatedJob) {
      commitJobCards(nextJobs);
      saveJobCardToFirestore(updatedJob).catch(err => console.warn('Could not sync linked job card to Firestore:', err));
    }
  };

  // Invoices & Billing
  const addInvoice = (
    invoiceData: Omit<Invoice, 'id'>,
    options?: { advanceAllocations?: Acc.AdvanceAllocationRequest[] }
  ): Invoice => {
    const prev = getLedger();
    const hasAdvAllocs = Boolean(
      invoiceData.type === 'invoice' && options?.advanceAllocations && options.advanceAllocations.length > 0
    );
    const { state: baseState, invoice: baseInvoice } = Acc.addInvoiceTx(prev, invoiceData, {
      skipInitialCashFlow: hasAdvAllocs,
    });

    let finalState = baseState;
    let finalInvoice = baseInvoice;
    let totalAllocated = 0;

    if (hasAdvAllocs && options?.advanceAllocations) {
      const allocRes = Acc.allocateAdvancesToInvoiceTx(
        baseState,
        invoicePayments,
        customerPaymentAllocations,
        {
          invoiceId: baseInvoice.id,
          allocations: options.advanceAllocations,
          createdBy: currentUserEmail || 'CRM User',
        }
      );
      if (allocRes.totalAllocated > 0) {
        finalState = allocRes.state;
        finalInvoice = finalState.invoices.find(i => i.id === baseInvoice.id) || baseInvoice;
        totalAllocated = allocRes.totalAllocated;
        setInvoicePayments(allocRes.invoicePayments);
        setCustomerPaymentAllocations(allocRes.customerAllocations);
      }
    }

    commitLedger(finalState, prev);
    saveInvoiceToFirestore(finalInvoice).catch(err => console.warn('Could not save invoice to Firestore:', err));

    // Automatically update linked Job Card status to Payment Pending ONLY after invoice is saved (never overwrite delivered)
    if (finalInvoice.type === 'invoice' && finalInvoice.jobCardId) {
      syncLinkedJobStatusForInvoice(finalInvoice.jobCardId, finalState.invoices, 'created', {
        invoiceId: finalInvoice.id,
        invoiceNumber: finalInvoice.invoiceNumber,
        grandTotal: finalInvoice.grandTotal,
        advanceAdjusted: totalAllocated || finalInvoice.advanceAdjusted || 0,
      });
    }

    return finalInvoice;
  };

  const allocateExistingAdvanceToInvoice = (
    invoiceId: string,
    allocations: Acc.AdvanceAllocationRequest[]
  ): { success: boolean; totalAllocated: number; error?: string } => {
    try {
      const prev = getLedger();
      const res = Acc.allocateAdvancesToInvoiceTx(prev, invoicePayments, customerPaymentAllocations, {
        invoiceId,
        allocations,
        createdBy: currentUserEmail || 'CRM User',
      });
      if (res.totalAllocated <= 0) {
        return { success: false, totalAllocated: 0, error: 'No available advance amount could be applied to this invoice.' };
      }
      commitLedger(res.state, prev);
      setInvoicePayments(res.invoicePayments);
      setCustomerPaymentAllocations(res.customerAllocations);
      const updated = res.state.invoices.find(i => i.id === invoiceId);
      if (updated) {
        saveInvoiceToFirestore(updated).catch(err => console.warn('Could not update invoice after advance allocation:', err));
      }
      return { success: true, totalAllocated: res.totalAllocated };
    } catch (err: any) {
      return { success: false, totalAllocated: 0, error: err?.message || 'Failed to apply advance' };
    }
  };

  const updateInvoice = (id: string, updates: Partial<Invoice>) => {
    const prev = getLedger();
    const nextState = Acc.updateInvoiceTx(prev, id, updates);
    commitLedger(nextState, prev);
    const updated = nextState.invoices.find(i => i.id === id);
    if (updated) {
      saveInvoiceToFirestore(updated).catch(err => console.warn('Could not update invoice in Firestore:', err));
    }
  };

  const updateInvoicePayment = (
    id: string, 
    paidAmount: number, 
    _status: 'paid' | 'partial' | 'unpaid', 
    mode: PaymentMode,
    paymentReference?: string
  ) => {
    // status is always derived from the amount; overpayment is capped at the bill total
    const prev = getLedger();
    const nextState = Acc.payInvoiceTx(prev, id, paidAmount, mode, paymentReference);
    commitLedger(nextState, prev);
    const updated = nextState.invoices.find(i => i.id === id);
    if (updated) {
      saveInvoiceToFirestore(updated).catch(err => console.warn('Could not update invoice payment in Firestore:', err));
    }
  };

  const cancelInvoice = (id: string, reason = 'Cancelled by Admin') => {
    // Puts stock back, releases allocated advances back to unallocated credit (no duplicate refund), and refunds only direct payments
    const prev = getLedger();
    const target = prev.invoices.find(i => i.id === id);
    const res = Acc.cancelInvoiceWithAdvancesTx(prev, invoicePayments, customerPaymentAllocations, id, reason);
    commitLedger(res.state, prev);
    setInvoicePayments(res.invoicePayments);
    setCustomerPaymentAllocations(res.customerAllocations);
    const updated = res.state.invoices.find(i => i.id === id);
    if (updated) {
      saveInvoiceToFirestore(updated).catch(err => console.warn('Could not update cancelled invoice in Firestore:', err));
    }
    if (target && target.type === 'invoice' && target.jobCardId) {
      syncLinkedJobStatusForInvoice(target.jobCardId, res.state.invoices, 'cancelled', {
        invoiceId: target.id,
        invoiceNumber: target.invoiceNumber,
        grandTotal: target.grandTotal,
        reason,
      });
    }
  };

  const duplicateInvoice = (id: string): Invoice => {
    const original = invoices.find(inv => inv.id === id);
    if (!original) {
      throw new Error('Invoice not found for duplication');
    }

    const prefix = original.billingFirm === 'pandiyan'
      ? (original.type === 'quotation' ? 'PC-QUOT-' : 'PC-EST-')
      : (original.type === 'quotation' ? 'SGS-QUOT-' : (adminSettings.invoicePrefix || 'SGS-INV-'));
    const newInvoiceNumber = Acc.nextDocNumber(invoices, prefix, original.billingFirm === 'pandiyan' ? 501 : 1043);

    const duplicateDoc: Invoice = {
      ...original,
      id: `inv-doc-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
      invoiceNumber: newInvoiceNumber,
      date: Acc.todayLocal(),
      paymentStatus: 'unpaid',
      paidAmount: 0,
      advanceAdjusted: 0,
      paymentReference: '',
      status: 'active',
      cancelledReason: undefined,
      notes: `${original.notes || ''} (Cloned from ${original.invoiceNumber})`.trim(),
    };

    // go through the ledger so stock is reduced for a duplicated SGS invoice too
    const prev = getLedger();
    const { state, invoice } = Acc.addInvoiceTx(prev, (({ id: _id, ...rest }) => rest)(duplicateDoc) as Omit<Invoice, 'id'>);
    commitLedger(state, prev);
    saveInvoiceToFirestore(invoice).catch(err => console.warn('Could not save duplicate invoice to Firestore:', err));
    return invoice;
  };

  const deleteInvoice = (id: string) => {
    const prev = getLedger();
    const target = prev.invoices.find(i => i.id === id);
    const res = Acc.deleteInvoiceWithAdvancesTx(prev, invoicePayments, customerPaymentAllocations, id);
    commitLedger(res.state, prev);
    setInvoicePayments(res.invoicePayments);
    setCustomerPaymentAllocations(res.customerAllocations);
    deleteInvoiceFromFirestore(id).catch(err => console.warn('Could not delete invoice from Firestore:', err));
    if (target && target.type === 'invoice' && target.jobCardId) {
      syncLinkedJobStatusForInvoice(target.jobCardId, res.state.invoices, 'deleted', {
        invoiceId: target.id,
        invoiceNumber: target.invoiceNumber,
        grandTotal: target.grandTotal,
      });
    }
  };

  // Admin Settings (persists immediately to localStorage + Firestore with per-asset brand docs)
  const updateAdminSettings = async (updates: Partial<AdminSettings>): Promise<{ ok: boolean; error?: string }> => {
    const next: AdminSettings = { ...adminSettingsRef.current, ...updates };
    adminSettingsRef.current = next;
    setAdminSettings(next);
    try {
      localStorage.setItem(`${STORAGE_KEY}_admin_settings`, JSON.stringify(next));
    } catch (e) {
      console.warn('Failed to cache admin settings to localStorage (quota or privacy mode)', e);
    }
    return saveAdminSettingsNow(next);
  };

  const resetAdminSettings = () => {
    adminSettingsRef.current = DEFAULT_ADMIN_SETTINGS;
    setAdminSettings(DEFAULT_ADMIN_SETTINGS);
    try {
      localStorage.setItem(`${STORAGE_KEY}_admin_settings`, JSON.stringify(DEFAULT_ADMIN_SETTINGS));
    } catch {}
    saveAdminSettingsNow(DEFAULT_ADMIN_SETTINGS).catch(() => {});
  };

  // Central Financial Snapshot & Atomic Commit Helpers
  const getFinancialSnapshot = (): FinancialSnapshot => ({
    cashFlow,
    vendorBills,
    vendorPayments,
    vendorPaymentAllocations,
    invoices,
    invoicePayments,
    customerPaymentAllocations,
    moneyLentRecords,
    moneyLentRepayments,
    salaryPayments,
    loans,
    loanPayments,
    savingsAccounts,
    savingsTransactions,
    investments,
    investmentTransactions,
    bankAccounts,
    vendors,
    customers,
    employees,
  });

  const commitFinancialSnapshot = (
    next: FinancialSnapshot,
    prev: FinancialSnapshot,
    affectedInvoiceIds: string[] = []
  ) => {
    if (next.cashFlow !== prev.cashFlow) setCashFlow(next.cashFlow);
    if (next.vendorBills !== prev.vendorBills) setVendorBills(next.vendorBills);
    if (next.vendorPayments !== prev.vendorPayments) setVendorPayments(next.vendorPayments);
    if (next.vendorPaymentAllocations !== prev.vendorPaymentAllocations) {
      setVendorPaymentAllocations(next.vendorPaymentAllocations);
    }
    if (next.invoices !== prev.invoices) {
      setInvoices(next.invoices);
      affectedInvoiceIds.forEach(invId => {
        const updated = next.invoices.find(i => i.id === invId);
        if (updated) {
          saveInvoiceToFirestore(updated).catch(err =>
            console.warn('Could not persist updated invoice to Firestore:', err)
          );
        }
      });
    }
    if (next.invoicePayments !== prev.invoicePayments) setInvoicePayments(next.invoicePayments);
    if (next.customerPaymentAllocations !== prev.customerPaymentAllocations) {
      setCustomerPaymentAllocations(next.customerPaymentAllocations);
    }
    if (next.moneyLentRecords !== prev.moneyLentRecords) setMoneyLentRecords(next.moneyLentRecords);
    if (next.moneyLentRepayments !== prev.moneyLentRepayments) {
      setMoneyLentRepayments(next.moneyLentRepayments);
    }
    if (next.salaryPayments !== prev.salaryPayments) setSalaryPayments(next.salaryPayments);
    if (next.loans !== prev.loans) setLoans(next.loans);
    if (next.loanPayments !== prev.loanPayments) setLoanPayments(next.loanPayments);
    if (next.savingsAccounts !== prev.savingsAccounts) setSavingsAccounts(next.savingsAccounts);
    if (next.savingsTransactions !== prev.savingsTransactions) setSavingsTransactions(next.savingsTransactions);
    if (next.investments !== prev.investments) setInvestments(next.investments);
    if (next.investmentTransactions !== prev.investmentTransactions) {
      setInvestmentTransactions(next.investmentTransactions);
    }
  };

  // Cash Flow & Money Flow
  const addCashFlowEntry = (entryData: Omit<CashFlowEntry, 'id'> & { id?: string }) => {
    if (entryData.uniqueSourceKey && cashFlow.some(c => !c.isReversed && c.uniqueSourceKey === entryData.uniqueSourceKey)) {
      return;
    }
    const accType: PaymentAccountType = entryData.accountType || (entryData.paymentMode === 'cash' ? 'cash' : 'bank');
    const newEntry: CashFlowEntry = {
      ...entryData,
      id: entryData.id || Acc.uid('cf'),
      accountType: accType,
      bankAccountId: accType === 'bank' ? entryData.bankAccountId : undefined,
      createdBy: entryData.createdBy || currentUserEmail || 'CRM User',
      createdAt: entryData.createdAt || new Date().toISOString(),
    };
    setCashFlow(prev => [newEntry, ...prev]);
  };

  const updateCashFlowEntry = (id: string, updates: Partial<CashFlowEntry>) => {
    setCashFlow(prev => prev.map(entry => entry.id === id ? { ...entry, ...updates } : entry));
  };

  const voidCashFlowTransaction = (
    cashFlowId: string,
    reason = 'Voided by user'
  ): { success: boolean; message?: string; error?: string } => {
    try {
      const prev = getFinancialSnapshot();
      const res = voidCashFlowTransactionTx(prev, cashFlowId, {
        reason,
        performedBy: currentUserEmail || 'CRM User',
      });
      commitFinancialSnapshot(res.snapshot, prev, res.affectedInvoiceIds);
      return { success: true, message: res.summaryMessage };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Could not void transaction.' };
    }
  };

  const editCashFlowTransaction = (
    cashFlowId: string,
    input: Omit<EditCashFlowTransactionInput, 'performedBy'>
  ): { success: boolean; message?: string; error?: string } => {
    try {
      const prev = getFinancialSnapshot();
      const res = editCashFlowTransactionTx(prev, cashFlowId, {
        ...input,
        performedBy: currentUserEmail || 'CRM User',
      });
      commitFinancialSnapshot(res.snapshot, prev, res.affectedInvoiceIds);
      return { success: true, message: res.summaryMessage };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Could not update transaction.' };
    }
  };

  // Backward-compatible deleteCashFlowEntry now routes through the full Void / Reversal engine
  // so Vendor Bills, Invoices, Advances, Salaries, Loans, and Cash/Bank NEVER go out of sync!
  const deleteCashFlowEntry = (id: string, reason = 'Voided from Money Flow') => {
    const res = voidCashFlowTransaction(id, reason);
    if (!res.success) {
      console.warn('voidCashFlowTransaction fallback warning:', res.error);
    }
  };

  const editSalaryInstallment = (input: {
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
  }): { success: boolean; error?: string } => {
    try {
      const res = editSalaryInstallmentTx(salaryPayments, cashFlow, {
        ...input,
        performedBy: currentUserEmail || 'Admin',
      });
      setSalaryPayments(res.salaryPayments);
      setCashFlow(res.cashFlow);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Could not update salary payment.' };
    }
  };

  const voidSalaryInstallment = (input: {
    salaryPaymentId: string;
    installmentId: string;
    reason?: string;
  }): { success: boolean; error?: string } => {
    try {
      const res = voidSalaryInstallmentTx(salaryPayments, cashFlow, {
        ...input,
        performedBy: currentUserEmail || 'Admin',
      });
      setSalaryPayments(res.salaryPayments);
      setCashFlow(res.cashFlow);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Could not void salary payment.' };
    }
  };

  const runFinancialReconciliationAudit = (): ReconciliationReport => {
    return runFinancialAudit(getFinancialSnapshot(), attendanceRecords, salaryAdvances);
  };

  const applyFinancialReconciliationFix = (
    issue: ReconciliationIssue,
    reason: string
  ): { success: boolean; error?: string } => {
    try {
      const prev = getFinancialSnapshot();
      const res = applyReconciliationFixTx(
        prev,
        issue,
        currentUserEmail || 'Admin',
        reason
      );
      commitFinancialSnapshot(res.snapshot, prev, res.affectedInvoiceIds);
      const nextLog = [res.auditEntry, ...(adminSettingsRef.current.reconciliationAuditLog || [])].slice(0, 200);
      updateAdminSettings({ reconciliationAuditLog: nextLog });
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Could not apply reconciliation fix.' };
    }
  };

  // Money Flow 3-Level Category Management
  const addMoneyFlowCategory = (input: {
    name: string;
    level: 1 | 2 | 3;
    parentId: string | null;
    type: MoneyFlowCategoryType;
  }): { category?: MoneyFlowCategory; error?: string } => {
    try {
      const res = createMoneyFlowCategoryNode(moneyFlowCategories, {
        ...input,
        createdBy: currentUserEmail || 'CRM User',
      });
      setMoneyFlowCategories(res.categories);
      return { category: res.category };
    } catch (err: any) {
      return { error: err?.message || 'Could not add category' };
    }
  };

  const updateMoneyFlowCategory = (id: string, name: string): { success: boolean; error?: string } => {
    try {
      const next = renameMoneyFlowCategoryNode(moneyFlowCategories, id, name);
      setMoneyFlowCategories(next);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Could not rename category' };
    }
  };

  const toggleMoneyFlowCategoryActive = (id: string, isActive?: boolean) => {
    setMoneyFlowCategories(prev => toggleMoneyFlowCategoryNodeActive(prev, id, isActive));
  };

  // Incremental Invoice / Job Advance Payment Collection
  const recordInvoicePayment = (
    input: Omit<Acc.RecordInvoicePaymentInput, 'createdBy'>
  ): { success: boolean; record?: InvoicePaymentRecord; duplicate?: boolean; error?: string } => {
    try {
      const prev = getLedger();
      const res = Acc.recordInvoicePaymentTx(prev, invoicePayments, {
        ...input,
        createdBy: currentUserEmail || 'CRM User',
      });
      if (!res.duplicate) {
        commitLedger(res.state, prev);
        setInvoicePayments(res.invoicePayments);
        if (input.invoiceId) {
          const updatedInv = res.state.invoices.find(i => i.id === input.invoiceId);
          if (updatedInv) {
            saveInvoiceToFirestore(updatedInv).catch(err => console.warn('Could not save invoice payment to Firestore:', err));
          }
        }
      }
      return { success: true, record: res.record, duplicate: res.duplicate };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Payment could not be recorded' };
    }
  };

  const reverseInvoicePayment = (paymentRecordId: string, reason = 'Payment reversed by Admin') => {
    const prev = getLedger();
    const res = Acc.reverseInvoicePaymentTx(prev, invoicePayments, paymentRecordId, reason, customerPaymentAllocations);
    commitLedger(res.state, prev);
    setInvoicePayments(res.invoicePayments);
    if (res.customerAllocations) {
      setCustomerPaymentAllocations(res.customerAllocations);
    }
    const affected = invoicePayments.find(p => p.id === paymentRecordId);
    if (affected?.invoiceId) {
      const updatedInv = res.state.invoices.find(i => i.id === affected.invoiceId);
      if (updatedInv) {
        saveInvoiceToFirestore(updatedInv).catch(err => console.warn('Could not update invoice after reversal:', err));
      }
    }
  };

  const recordCustomerMultiInvoicePayment = (
    input: Omit<Acc.RecordCustomerMultiPaymentInput, 'createdBy'>
  ): { success: boolean; allocation?: CustomerPaymentAllocation; duplicate?: boolean; error?: string } => {
    try {
      const prev = getLedger();
      const res = Acc.recordCustomerMultiPaymentTx(prev, invoicePayments, customerPaymentAllocations, {
        ...input,
        createdBy: currentUserEmail || 'CRM User',
      });
      if (!res.duplicate) {
        commitLedger(res.state, prev);
        setInvoicePayments(res.invoicePayments);
        setCustomerPaymentAllocations(res.customerAllocations);
        res.allocation.allocations.forEach(a => {
          const updatedInv = res.state.invoices.find(i => i.id === a.invoiceId);
          if (updatedInv) {
            saveInvoiceToFirestore(updatedInv).catch(err => console.warn('Could not sync allocated invoice:', err));
          }
        });
      }
      return { success: true, allocation: res.allocation, duplicate: res.duplicate };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Customer payment allocation failed' };
    }
  };

  const recordVendorBillPayment = (
    input: Omit<Acc.RecordVendorPaymentInput, 'createdBy'>
  ): { success: boolean; record?: VendorPaymentRecord; duplicate?: boolean; error?: string } => {
    try {
      const prev = getLedger();
      const res = Acc.recordVendorPaymentTx(prev, vendorPayments, {
        ...input,
        createdBy: currentUserEmail || 'CRM User',
      });
      if (!res.duplicate) {
        commitLedger(res.state, prev);
        setVendorPayments(res.vendorPayments);
      }
      return { success: true, record: res.record, duplicate: res.duplicate };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Vendor payment could not be recorded' };
    }
  };

  const recordVendorMultiBillPayment = (
    input: Omit<Acc.RecordVendorMultiPaymentInput, 'createdBy'>
  ): { success: boolean; allocation?: VendorPaymentAllocation; duplicate?: boolean; error?: string } => {
    try {
      const prev = getLedger();
      const res = Acc.recordVendorMultiBillPaymentTx(prev, vendorPayments, vendorPaymentAllocations, {
        ...input,
        createdBy: currentUserEmail || 'CRM User',
      });
      if (!res.duplicate) {
        commitLedger(res.state, prev);
        setVendorPayments(res.vendorPayments);
        setVendorPaymentAllocations(res.vendorAllocations);
      }
      return { success: true, allocation: res.allocation, duplicate: res.duplicate };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Vendor multi-bill payment failed' };
    }
  };

  const allocateVendorAdvanceToBills = (
    input: Omit<Acc.AllocateVendorAdvanceToBillsInput, 'createdBy'>
  ): { success: boolean; totalAllocated: number; error?: string } => {
    try {
      const prev = getLedger();
      const res = Acc.allocateVendorAdvanceToBillsTx(prev, vendorPayments, vendorPaymentAllocations, {
        ...input,
        createdBy: currentUserEmail || 'CRM User',
      });
      if (res.totalAllocated <= 0) {
        return {
          success: false,
          totalAllocated: 0,
          error: 'No available vendor advance could be applied to the selected bills.',
        };
      }
      commitLedger(res.state, prev);
      setVendorPayments(res.vendorPayments);
      setVendorPaymentAllocations(res.vendorAllocations);
      return { success: true, totalAllocated: res.totalAllocated };
    } catch (err: any) {
      return { success: false, totalAllocated: 0, error: err?.message || 'Vendor advance allocation failed' };
    }
  };

  const allocateCustomerAdvancesToMultipleInvoices = (input: {
    customerId?: string;
    customerPhone?: string;
    invoiceAllocations: { invoiceId: string; amount: number }[];
  }): { success: boolean; totalAllocated: number; error?: string } => {
    try {
      const prev = getLedger();
      const res = Acc.allocateCustomerAdvancesToMultipleInvoicesTx(
        prev,
        invoicePayments,
        customerPaymentAllocations,
        {
          ...input,
          createdBy: currentUserEmail || 'CRM User',
        }
      );
      if (res.totalAllocated <= 0) {
        return {
          success: false,
          totalAllocated: 0,
          error: 'No available customer advance could be applied to the selected invoices.',
        };
      }
      commitLedger(res.state, prev);
      setInvoicePayments(res.invoicePayments);
      setCustomerPaymentAllocations(res.customerAllocations);
      input.invoiceAllocations.forEach(item => {
        const updated = res.state.invoices.find(i => i.id === item.invoiceId);
        if (updated) {
          saveInvoiceToFirestore(updated).catch(err =>
            console.warn('Could not sync invoice after multi-invoice advance allocation:', err)
          );
        }
      });
      return { success: true, totalAllocated: res.totalAllocated };
    } catch (err: any) {
      return { success: false, totalAllocated: 0, error: err?.message || 'Customer advance allocation failed' };
    }
  };

  // Bank Accounts Management
  const addBankAccount = (acc: Omit<BankAccount, 'id' | 'createdAt'>): BankAccount => {
    const newAccount: BankAccount = {
      ...acc,
      id: Acc.uid('bank'),
      createdAt: Acc.todayLocal(),
    };
    setBankAccounts(prev => [...prev, newAccount]);
    return newAccount;
  };

  const updateBankAccount = (id: string, updates: Partial<BankAccount>) => {
    setBankAccounts(prev => prev.map(acc => acc.id === id ? { ...acc, ...updates } : acc));
  };

  const deleteBankAccount = (id: string) => {
    setBankAccounts(prev => prev.filter(acc => acc.id !== id));
  };

  const toggleBankAccountStatus = (id: string) => {
    setBankAccounts(prev => prev.map(acc => acc.id === id ? { ...acc, isActive: !acc.isActive } : acc));
  };

  // Internal Transfer (Cash <-> Bank, Bank <-> Bank)
  const transferFunds = (transfer: {
    date: string;
    fromAccountType: 'cash' | 'bank';
    fromBankAccountId?: string;
    toAccountType: 'cash' | 'bank';
    toBankAccountId?: string;
    amount: number;
    referenceNumber?: string;
    notes?: string;
  }) => {
    let transferType: 'cash_to_bank' | 'bank_to_cash' | 'bank_to_bank';
    let desc = '';
    const fromBank = bankAccounts.find(b => b.id === transfer.fromBankAccountId);
    const toBank = bankAccounts.find(b => b.id === transfer.toBankAccountId);

    if (transfer.fromAccountType === 'cash' && transfer.toAccountType === 'bank') {
      transferType = 'cash_to_bank';
      desc = `Cash Deposit to ${toBank?.bankName || 'Bank'} (${toBank?.accountNumber ? '•••• ' + toBank.accountNumber.slice(-4) : ''})`;
    } else if (transfer.fromAccountType === 'bank' && transfer.toAccountType === 'cash') {
      transferType = 'bank_to_cash';
      desc = `Cash Withdrawal from ${fromBank?.bankName || 'Bank'} (${fromBank?.accountNumber ? '•••• ' + fromBank.accountNumber.slice(-4) : ''})`;
    } else {
      transferType = 'bank_to_bank';
      desc = `Inter-bank Transfer from ${fromBank?.bankName || 'Bank'} to ${toBank?.bankName || 'Bank'}`;
    }

    if (transfer.notes) {
      desc += ` - ${transfer.notes}`;
    }

    const transferEntry: CashFlowEntry = {
      id: Acc.uid('cf-tr'),
      date: transfer.date || Acc.todayLocal(),
      type: 'transfer',
      category: 'Internal Transfer',
      description: desc,
      amount: transfer.amount,
      paymentMode: transfer.fromAccountType === 'cash' ? 'cash' : 'bank_transfer',
      accountType: transfer.fromAccountType,
      bankAccountId: transfer.fromBankAccountId,
      toAccountType: transfer.toAccountType,
      toBankAccountId: transfer.toBankAccountId,
      isTransfer: true,
      transferType,
      referenceNumber: transfer.referenceNumber,
      notes: transfer.notes,
      createdAt: new Date().toISOString(),
    };

    setCashFlow(prev => [transferEntry, ...prev]);
  };

  // ==========================================================================
  // ADVANCED FINANCIAL MANAGEMENT (LOANS, RECURRING, SAVINGS, INVESTMENTS)
  // ==========================================================================

  const addLoan = (
    loanData: Omit<LoanAccount, 'id' | 'totalPrincipalRepaid' | 'totalInterestPaid' | 'totalChargesPaid' | 'createdAt' | 'updatedAt'>,
    creditDisbursementTo?: { accountType: PaymentAccountType; bankAccountId?: string }
  ): LoanAccount => {
    const now = new Date().toISOString();
    const newLoan: LoanAccount = {
      ...loanData,
      id: Acc.uid('loan'),
      totalPrincipalRepaid: 0,
      totalInterestPaid: 0,
      totalChargesPaid: 0,
      createdAt: now,
      updatedAt: now,
      createdBy: currentUserEmail || 'CRM User',
    };
    setLoans(prev => [newLoan, ...prev]);

    if (creditDisbursementTo && newLoan.originalAmount > 0) {
      addCashFlowEntry({
        date: newLoan.startDate || Acc.todayLocal(),
        type: 'income',
        accountingNature: 'loan_disbursement',
        category: 'Loan Disbursement',
        categoryName: 'Loan Disbursement',
        description: `Loan Disbursed: ${newLoan.loanName} (${newLoan.lenderName})`,
        amount: newLoan.originalAmount,
        paymentMode: creditDisbursementTo.accountType === 'cash' ? 'cash' : 'bank_transfer',
        accountType: creditDisbursementTo.accountType,
        bankAccountId: creditDisbursementTo.accountType === 'bank' ? creditDisbursementTo.bankAccountId : undefined,
        payeeOrCustomer: newLoan.lenderName,
        loanId: newLoan.id,
        sourceModule: 'loan',
        sourceDocId: newLoan.id,
      });
    }
    return newLoan;
  };

  const updateLoan = (id: string, updates: Partial<LoanAccount>) => {
    const now = new Date().toISOString();
    setLoans(prev => prev.map(l => (l.id === id ? { ...l, ...updates, updatedAt: now } : l)));
  };

  const deleteLoan = (id: string) => {
    setLoans(prev => prev.filter(l => l.id !== id));
  };

  const recordLoanPayment = (
    input: Omit<AdvFin.RecordLoanPaymentInput, 'createdBy'>
  ): { success: boolean; payment?: LoanPayment; duplicate?: boolean; error?: string } => {
    const res = AdvFin.recordLoanPaymentTx(loans, loanPayments, cashFlow, {
      ...input,
      createdBy: currentUserEmail || 'CRM User',
    });
    if (res.error) {
      return { success: false, error: res.error };
    }
    if (!res.duplicate) {
      setLoans(res.loans);
      setLoanPayments(res.loanPayments);
      setCashFlow(res.cashFlow);
    }
    return { success: true, payment: res.payment, duplicate: res.duplicate };
  };

  const addRecurringExpense = (
    tplData: Omit<RecurringExpense, 'id' | 'nextDueDate' | 'createdAt' | 'updatedAt'>
  ): RecurringExpense => {
    const now = new Date().toISOString();
    const newTpl: RecurringExpense = {
      ...tplData,
      id: Acc.uid('recexp'),
      nextDueDate: tplData.startDate,
      createdAt: now,
      updatedAt: now,
      createdBy: currentUserEmail || 'CRM User',
    };
    const nextTpls = [newTpl, ...recurringExpenses];
    const synced = AdvFin.syncRecurringDueEntries(nextTpls, recurringDueEntries, Acc.todayLocal());
    setRecurringExpenses(synced.recurringExpenses);
    setRecurringDueEntries(synced.recurringDueEntries);
    return synced.recurringExpenses.find(t => t.id === newTpl.id) || newTpl;
  };

  const updateRecurringExpense = (id: string, updates: Partial<RecurringExpense>) => {
    const now = new Date().toISOString();
    // Editing template NEVER changes historical paid due entries or historical cashFlow transactions!
    setRecurringExpenses(prev =>
      prev.map(t => (t.id === id ? { ...t, ...updates, updatedAt: now } : t))
    );
  };

  const toggleRecurringExpenseActive = (id: string, isActive?: boolean) => {
    const now = new Date().toISOString();
    setRecurringExpenses(prev =>
      prev.map(t =>
        t.id === id ? { ...t, isActive: isActive !== undefined ? isActive : !t.isActive, updatedAt: now } : t
      )
    );
  };

  const deleteRecurringExpense = (id: string) => {
    setRecurringExpenses(prev => prev.filter(t => t.id !== id));
    setRecurringDueEntries(prev => prev.filter(d => d.recurringExpenseId !== id || d.status === 'paid'));
  };

  const payRecurringDue = (
    input: Omit<AdvFin.PayRecurringDueInput, 'createdBy'>
  ): { success: boolean; duplicate?: boolean; error?: string } => {
    const res = AdvFin.payRecurringDueTx(recurringDueEntries, cashFlow, {
      ...input,
      createdBy: currentUserEmail || 'CRM User',
    });
    if (res.error) return { success: false, error: res.error };
    if (!res.duplicate) {
      setRecurringDueEntries(res.recurringDueEntries);
      setCashFlow(res.cashFlow);
    }
    return { success: true, duplicate: res.duplicate };
  };

  const skipRecurringDue = (dueEntryId: string, notes?: string) => {
    const now = new Date().toISOString();
    setRecurringDueEntries(prev =>
      prev.map(d =>
        d.id === dueEntryId && d.status === 'pending'
          ? { ...d, status: 'skipped' as const, notes: notes || d.notes, updatedAt: now }
          : d
      )
    );
  };

  const syncRecurringDuesNow = (asOfDate: string = Acc.todayLocal()): number => {
    const synced = AdvFin.syncRecurringDueEntries(recurringExpenses, recurringDueEntries, asOfDate);
    setRecurringExpenses(synced.recurringExpenses);
    setRecurringDueEntries(synced.recurringDueEntries);
    return synced.addedCount;
  };

  const addSavingsAccount = (
    accData: Omit<SavingsAccount, 'id' | 'currentBalance' | 'createdAt' | 'updatedAt'>,
    initialTransferFrom?: {
      accountType: PaymentAccountType;
      bankAccountId?: string;
      paymentModeChoice: PaymentModeChoice;
      transactionRef?: string;
    }
  ): SavingsAccount => {
    const now = new Date().toISOString();
    const openAmt = Number(accData.openingBalance) || 0;
    const newAcc: SavingsAccount = {
      ...accData,
      id: Acc.uid('sav'),
      openingBalance: initialTransferFrom ? 0 : openAmt,
      currentBalance: initialTransferFrom ? 0 : openAmt,
      createdAt: now,
      updatedAt: now,
    };
    const nextSavings = [newAcc, ...savingsAccounts];
    if (initialTransferFrom && openAmt > 0) {
      const res = AdvFin.recordSavingsTx(nextSavings, savingsTransactions, cashFlow, {
        savingsAccountId: newAcc.id,
        type: 'transfer_in',
        amount: openAmt,
        date: accData.startDate || Acc.todayLocal(),
        accountType: initialTransferFrom.accountType,
        bankAccountId: initialTransferFrom.bankAccountId,
        paymentMode: initialTransferFrom.accountType === 'cash' ? 'cash' : 'bank_transfer',
        paymentModeChoice: initialTransferFrom.paymentModeChoice,
        transactionRef: initialTransferFrom.transactionRef,
        notes: 'Initial savings funding transfer',
        createdBy: currentUserEmail || 'CRM User',
      });
      setSavingsAccounts(res.savingsAccounts);
      setSavingsTransactions(res.savingsTransactions);
      setCashFlow(res.cashFlow);
      return res.savingsAccounts.find(s => s.id === newAcc.id) || newAcc;
    }
    setSavingsAccounts(nextSavings);
    return newAcc;
  };

  const updateSavingsAccount = (id: string, updates: Partial<SavingsAccount>) => {
    const now = new Date().toISOString();
    setSavingsAccounts(prev => prev.map(s => (s.id === id ? { ...s, ...updates, updatedAt: now } : s)));
  };

  const deleteSavingsAccount = (id: string) => {
    setSavingsAccounts(prev => prev.filter(s => s.id !== id));
  };

  const recordSavingsTransaction = (
    input: Omit<AdvFin.RecordSavingsTxInput, 'createdBy'>
  ): { success: boolean; transaction?: SavingsTransaction; duplicate?: boolean; error?: string } => {
    const res = AdvFin.recordSavingsTx(savingsAccounts, savingsTransactions, cashFlow, {
      ...input,
      createdBy: currentUserEmail || 'CRM User',
    });
    if (res.error) return { success: false, error: res.error };
    if (!res.duplicate) {
      setSavingsAccounts(res.savingsAccounts);
      setSavingsTransactions(res.savingsTransactions);
      setCashFlow(res.cashFlow);
    }
    return { success: true, transaction: res.transaction, duplicate: res.duplicate };
  };

  // ==========================================
  // CONTACTS & MONEY LENDING (MONEY GIVEN / LOAN RECEIVABLE)
  // ==========================================
  const addMoneyContact = (
    contactData: Omit<MoneyContact, 'id' | 'createdAt' | 'updatedAt'>
  ): MoneyContact => {
    const now = new Date().toISOString();
    const newContact: MoneyContact = {
      ...contactData,
      name: contactData.name.trim(),
      phone: contactData.phone?.trim() || undefined,
      notes: contactData.notes?.trim() || undefined,
      id: Acc.uid('mcon'),
      createdAt: now,
      updatedAt: now,
    };
    setMoneyContacts(prev => [newContact, ...prev]);
    return newContact;
  };

  const updateMoneyContact = (id: string, updates: Partial<MoneyContact>) => {
    try {
      const res = MoneyLending.updateMoneyContactDetailsTx({
        contactId: id,
        updates,
        moneyContacts,
        moneyLentRecords,
        moneyLentRepayments,
        cashFlow,
      });
      setMoneyContacts(res.moneyContacts);
      setMoneyLentRecords(res.moneyLentRecords);
      setMoneyLentRepayments(res.moneyLentRepayments);
      setCashFlow(res.cashFlow);
    } catch {
      const now = new Date().toISOString();
      setMoneyContacts(prev =>
        prev.map(c => (c.id === id ? { ...c, ...updates, updatedAt: now } : c))
      );
    }
  };

  const deleteMoneyContact = (id: string) => {
    setMoneyContacts(prev => prev.filter(c => c.id !== id));
  };

  const recordLoanGiven = (
    input: Omit<MoneyLending.RecordLoanGivenInput, 'createdBy'>
  ): { success: boolean; record?: MoneyLentRecord; duplicate?: boolean; error?: string } => {
    try {
      const res = MoneyLending.recordLoanGivenTx(moneyLentRecords, cashFlow, {
        ...input,
        createdBy: currentUserEmail || 'CRM User',
      });
      if (!res.duplicate) {
        setMoneyLentRecords(res.moneyLentRecords);
        setCashFlow(res.cashFlow);
      }
      return { success: true, record: res.record, duplicate: res.duplicate };
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'Could not record loan given.',
      };
    }
  };

  const updateLoanGiven = (
    input: Omit<MoneyLending.EditLoanGivenInput, 'editedBy'>
  ): { success: boolean; record?: MoneyLentRecord; error?: string } => {
    try {
      const res = MoneyLending.editLoanGivenTx(moneyLentRecords, moneyLentRepayments, cashFlow, {
        ...input,
        editedBy: currentUserEmail || 'CRM User',
      });
      setMoneyLentRecords(res.moneyLentRecords);
      setMoneyLentRepayments(res.moneyLentRepayments);
      setCashFlow(res.cashFlow);
      return { success: true, record: res.record };
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'Could not update loan details.',
      };
    }
  };

  const recordLoanReturn = (
    input: Omit<MoneyLending.RecordLoanReturnInput, 'createdBy'>
  ): { success: boolean; repayment?: MoneyLentRepayment; duplicate?: boolean; error?: string } => {
    try {
      const res = MoneyLending.recordLoanReturnTx(
        moneyLentRecords,
        moneyLentRepayments,
        cashFlow,
        {
          ...input,
          createdBy: currentUserEmail || 'CRM User',
        }
      );
      if (!res.duplicate) {
        setMoneyLentRecords(res.moneyLentRecords);
        setMoneyLentRepayments(res.moneyLentRepayments);
        setCashFlow(res.cashFlow);
      }
      return { success: true, repayment: res.repayment, duplicate: res.duplicate };
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'Could not record loan return.',
      };
    }
  };

  const updateLoanRepayment = (
    input: Omit<MoneyLending.EditLoanRepaymentInput, 'editedBy'>
  ): { success: boolean; repayment?: MoneyLentRepayment; loan?: MoneyLentRecord; error?: string } => {
    try {
      const res = MoneyLending.editLoanRepaymentTx(
        moneyLentRecords,
        moneyLentRepayments,
        cashFlow,
        {
          ...input,
          editedBy: currentUserEmail || 'CRM User',
        }
      );
      setMoneyLentRecords(res.moneyLentRecords);
      setMoneyLentRepayments(res.moneyLentRepayments);
      setCashFlow(res.cashFlow);
      return { success: true, repayment: res.repayment, loan: res.loan };
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'Could not update collection entry.',
      };
    }
  };

  const addInvestment = (
    invData: Omit<InvestmentAccount, 'id' | 'realizedProfitLoss' | 'lastValuedAt' | 'createdAt' | 'updatedAt'>,
    initialTransferFrom?: {
      accountType: PaymentAccountType;
      bankAccountId?: string;
      paymentModeChoice: PaymentModeChoice;
      transactionRef?: string;
    }
  ): InvestmentAccount => {
    const now = new Date().toISOString();
    const initialAmt = Number(invData.investedAmount) || 0;
    const newInv: InvestmentAccount = {
      ...invData,
      id: Acc.uid('invest'),
      investedAmount: initialTransferFrom ? 0 : initialAmt,
      currentValue: initialTransferFrom ? 0 : (Number(invData.currentValue) || initialAmt),
      lastValuedAt: invData.investmentDate || Acc.todayLocal(),
      realizedProfitLoss: 0,
      createdAt: now,
      updatedAt: now,
    };
    const nextInvs = [newInv, ...investments];
    if (initialTransferFrom && initialAmt > 0) {
      const res = AdvFin.recordInvestmentTx(nextInvs, investmentTransactions, cashFlow, {
        investmentId: newInv.id,
        type: 'add_capital',
        amount: initialAmt,
        date: invData.investmentDate || Acc.todayLocal(),
        accountType: initialTransferFrom.accountType,
        bankAccountId: initialTransferFrom.bankAccountId,
        paymentMode: initialTransferFrom.accountType === 'cash' ? 'cash' : 'bank_transfer',
        paymentModeChoice: initialTransferFrom.paymentModeChoice,
        transactionRef: initialTransferFrom.transactionRef,
        notes: 'Initial investment transfer',
        createdBy: currentUserEmail || 'CRM User',
      });
      setInvestments(res.investments);
      setInvestmentTransactions(res.investmentTransactions);
      setCashFlow(res.cashFlow);
      return res.investments.find(i => i.id === newInv.id) || newInv;
    }
    setInvestments(nextInvs);
    return newInv;
  };

  const updateInvestment = (id: string, updates: Partial<InvestmentAccount>) => {
    const now = new Date().toISOString();
    setInvestments(prev => prev.map(i => (i.id === id ? { ...i, ...updates, updatedAt: now } : i)));
  };

  const updateInvestmentValuation = (id: string, newCurrentValue: number, date?: string, notes?: string) => {
    const target = investments.find(i => i.id === id);
    if (!target) return;
    const now = new Date().toISOString();
    const valDate = date || Acc.todayLocal();
    const cleanVal = Acc.round2(Math.max(0, Number(newCurrentValue) || 0));
    const tx: InvestmentTransaction = {
      id: Acc.uid('invtx'),
      investmentId: id,
      investmentName: target.name,
      type: 'valuation_update',
      amount: 0,
      previousValue: target.currentValue,
      newValue: cleanVal,
      date: valDate,
      notes: notes || 'Manual market / current valuation update',
      createdBy: currentUserEmail || 'CRM User',
      createdAt: now,
    };
    setInvestments(prev =>
      prev.map(i => (i.id === id ? { ...i, currentValue: cleanVal, lastValuedAt: valDate, updatedAt: now } : i))
    );
    setInvestmentTransactions(prev => [tx, ...prev]);
  };

  const deleteInvestment = (id: string) => {
    setInvestments(prev => prev.filter(i => i.id !== id));
  };

  const recordInvestmentTransaction = (
    input: Omit<AdvFin.RecordInvestmentTxInput, 'createdBy'>
  ): { success: boolean; transaction?: InvestmentTransaction; duplicate?: boolean; error?: string } => {
    const res = AdvFin.recordInvestmentTx(investments, investmentTransactions, cashFlow, {
      ...input,
      createdBy: currentUserEmail || 'CRM User',
    });
    if (res.error) return { success: false, error: res.error };
    if (!res.duplicate) {
      setInvestments(res.investments);
      setInvestmentTransactions(res.investmentTransactions);
      setCashFlow(res.cashFlow);
    }
    return { success: true, transaction: res.transaction, duplicate: res.duplicate };
  };

  // Convert Quotation directly to Official Tax Invoice (auto-sets linked Job Card to Payment Pending unless already Delivered)
  const convertQuotationToInvoice = (quotationId: string): Invoice => {
    const quot = invoices.find(i => i.id === quotationId);
    if (!quot) throw new Error('Quotation not found');

    const isPandiyan = quot.billingFirm === 'pandiyan';
    const prefix = isPandiyan ? 'PC-EST-' : (adminSettings.invoicePrefix || 'SGS-INV-');
    const invNum = Acc.nextDocNumber(invoices, prefix, isPandiyan ? 501 : 1043);
    const note = quot.notes || (isPandiyan ? 'Converted from Quotation' : 'Converted from Quotation - Spares carry 1-year warranty.');

    const prev = getLedger();
    const { state: baseState, invoice: baseConverted } = Acc.convertQuotationTx(prev, quotationId, invNum, Acc.todayLocal(), note);

    let finalState = baseState;
    let finalConverted = baseConverted;
    let totalAllocated = 0;

    // Auto-apply any eligible unallocated advances directly linked to this Job Card (zero duplicate cashFlow)
    if (quot.jobCardId) {
      const linkedJob = jobCardsRef.current.find(j => j.id === quot.jobCardId || j.jobId === quot.jobCardId);
      const avail = Acc.getAvailableAdvancesForJobOrCustomer(invoicePayments, customerPaymentAllocations, {
        jobCardId: linkedJob?.id || quot.jobCardId,
        jobNumber: linkedJob?.jobId,
        customerId: quot.customerId,
        customerPhone: quot.customerPhone,
      }).filter(a => a.matchesJobCard);

      if (avail.length > 0) {
        const allocRes = Acc.allocateAdvancesToInvoiceTx(baseState, invoicePayments, customerPaymentAllocations, {
          invoiceId: baseConverted.id,
          allocations: avail.map(a => ({ sourceType: a.sourceType, sourceId: a.sourceId, amount: a.availableAmount })),
          createdBy: currentUserEmail || 'CRM User',
        });
        if (allocRes.totalAllocated > 0) {
          finalState = allocRes.state;
          finalConverted = finalState.invoices.find(i => i.id === baseConverted.id) || baseConverted;
          totalAllocated = allocRes.totalAllocated;
          setInvoicePayments(allocRes.invoicePayments);
          setCustomerPaymentAllocations(allocRes.customerAllocations);
        }
      }
    }

    commitLedger(finalState, prev);
    saveInvoiceToFirestore(finalConverted).catch(err => console.warn('Could not save converted invoice to Firestore:', err));

    if (quot.jobCardId) {
      syncLinkedJobStatusForInvoice(quot.jobCardId, finalState.invoices, 'created', {
        invoiceId: finalConverted.id,
        invoiceNumber: finalConverted.invoiceNumber,
        grandTotal: finalConverted.grandTotal,
        advanceAdjusted: totalAllocated || finalConverted.advanceAdjusted || 0,
      });
    }
    return finalConverted;
  };

  // Employee Management Handlers
  const addEmployee = (empData: Omit<Employee, 'id'>): Employee => {
    const newEmp: Employee = {
      ...empData,
      id: `emp-${Date.now()}`,
    };
    setEmployees(prev => [newEmp, ...prev]);
    return newEmp;
  };

  const updateEmployee = (id: string, updates: Partial<Employee>) => {
    setEmployees(prev => prev.map(e => e.id === id ? { ...e, ...updates } : e));
  };

  const deleteEmployee = (id: string) => {
    setEmployees(prev => prev.filter(e => e.id !== id));
  };

  const markAttendance = (
    employeeId: string, 
    date: string, 
    status: AttendanceStatus, 
    notes?: string, 
    checkInTime?: string
  ) => {
    setAttendanceRecords(prev => {
      const existing = prev.find(a => a.employeeId === employeeId && a.date === date);
      if (existing) {
        return prev.map(a => a.id === existing.id ? {
          ...a,
          status,
          notes: notes !== undefined ? notes : a.notes,
          checkInTime: checkInTime !== undefined ? checkInTime : a.checkInTime,
        } : a);
      }
      return [
        {
          id: `att-${Date.now()}`,
          employeeId,
          date,
          status,
          notes,
          checkInTime: checkInTime || '09:00 AM',
        },
        ...prev,
      ];
    });
  };

  const updateAttendanceRecord = (
    employeeId: string,
    date: string,
    status: AttendanceStatus,
    notes?: string,
    checkInTime?: string,
    checkOutTime?: string,
    overtimeHours?: number
  ) => {
    setAttendanceRecords(prev => {
      const existing = prev.find(a => a.employeeId === employeeId && a.date === date);
      if (existing) {
        return prev.map(a => a.id === existing.id ? {
          ...a,
          status,
          notes: notes !== undefined ? notes : a.notes,
          checkInTime: checkInTime !== undefined ? checkInTime : a.checkInTime,
          checkOutTime: checkOutTime !== undefined ? checkOutTime : a.checkOutTime,
          overtimeHours: overtimeHours !== undefined ? overtimeHours : a.overtimeHours,
        } : a);
      }
      return [
        {
          id: `att-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          employeeId,
          date,
          status,
          notes,
          checkInTime: checkInTime || '09:00 AM',
          checkOutTime,
          overtimeHours,
        },
        ...prev,
      ];
    });
  };

  const recordSalaryPayment = (
    salData: Omit<SalaryPayment, 'id'> & {
      accountType?: PaymentAccountType;
      bankAccountId?: string;
      paymentModeChoice?: PaymentModeChoice;
    }
  ): SalaryPayment => {
    const { accountType, bankAccountId, paymentModeChoice, ...cleanSal } = salData;
    const newSal: SalaryPayment = {
      ...cleanSal,
      id: `sal-${Date.now()}`,
    };
    setSalaryPayments(prev => [newSal, ...prev]);
    
    // Add to cashflow if marked paid
    if (newSal.status === 'paid' && newSal.netPaid > 0) {
      const emp = employees.find(e => e.id === newSal.employeeId);
      const resolvedAccType: PaymentAccountType = accountType || (newSal.paymentMode === 'cash' ? 'cash' : 'bank');
      addCashFlowEntry({
        date: newSal.paymentDate,
        type: 'expense',
        category: 'Salary & Staff Wages',
        categoryId: 'mfc-salary',
        categoryName: 'Salary & Staff Wages',
        subcategory: 'Monthly Salary',
        subcategoryId: 'mfc-salary-monthly',
        description: `Staff Salary: ${emp?.name || 'Employee'} (${newSal.month})`,
        amount: newSal.netPaid,
        paymentMode: newSal.paymentMode || 'upi',
        paymentModeChoice,
        accountType: resolvedAccType,
        bankAccountId: resolvedAccType === 'bank' ? bankAccountId : undefined,
        payeeOrCustomer: emp?.name || 'Employee',
        sourceModule: 'salary',
        sourceDocId: newSal.id,
        referenceId: newSal.id,
        referenceNumber: newSal.referenceNumber || '',
      });
    }

    return newSal;
  };

  const recordSalaryInstallment = (
    employeeId: string,
    month: string,
    installment: {
      amount: number;
      paymentDate: string;
      paymentMode: PaymentMode;
      paymentModeChoice?: PaymentModeChoice;
      accountType?: PaymentAccountType;
      bankAccountId?: string;
      referenceNumber?: string;
      notes?: string;
      paidBy?: string;
    },
    totalPayableContext?: number
  ) => {
    const emp = employees.find(e => e.id === employeeId);
    const resolvedAccType: PaymentAccountType =
      installment.accountType || (installment.paymentMode === 'cash' ? 'cash' : 'bank');
    const cfId = Acc.uid('cf');
    const installmentItem: SalaryInstallment = {
      id: `pay-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      amount: Number(installment.amount) || 0,
      paymentDate: installment.paymentDate,
      paymentMode: installment.paymentMode,
      accountType: resolvedAccType,
      bankAccountId: resolvedAccType === 'bank' ? installment.bankAccountId : undefined,
      cashFlowEntryId: cfId,
      referenceNumber: installment.referenceNumber,
      notes: installment.notes,
      paidBy: installment.paidBy || currentUserEmail || 'Admin',
    };

    setSalaryPayments(prev => {
      // Live attendance calculation so worked days and gross earnings NEVER freeze on stale snapshots
      const liveCalc = emp
        ? AdvFin.calculateEmployeeMonthlySalary(emp, attendanceRecords, prev, salaryAdvances, month)
        : null;
      const liveGross = liveCalc ? liveCalc.grossEarnings : (totalPayableContext || 0);
      const liveFullDays = liveCalc ? liveCalc.fullDays : 0;
      const liveHalfDays = liveCalc ? liveCalc.halfDays : 0;
      const liveAbsentDays = liveCalc ? liveCalc.absentDays : 0;

      const existing = prev.find(s => s.employeeId === employeeId && s.month === month);
      if (existing) {
        // Preserve any legacy record that had netPaid without a payments array
        const baseExistingPayments =
          existing.payments && existing.payments.length > 0
            ? existing.payments
            : (Number(existing.netPaid) || 0) > 0
              ? [{
                  id: `legacy-${existing.id}`,
                  amount: Number(existing.netPaid) || 0,
                  paymentDate: existing.paymentDate || `${month}-01`,
                  paymentMode: existing.paymentMode || 'upi',
                  referenceNumber: existing.referenceNumber,
                  notes: existing.notes || 'Recorded Salary Payment',
                  paidBy: 'Admin',
                }]
              : [];
        const updatedPayments = [...baseExistingPayments, installmentItem];
        const activePayments = updatedPayments.filter(p => !p.isReversed);
        const newTotalPaid = Math.round(activePayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0) * 100) / 100;
        const totalAdditional = liveCalc ? liveCalc.totalAdditionalEarnings : (Number(existing.bonus) || 0);
        const totalDeductions = liveCalc ? liveCalc.totalDeductions : (Number(existing.advanceDeduction) || 0);
        const liveNetPayable = Math.max(0, liveGross + totalAdditional - totalDeductions);
        const newStatus: 'paid' | 'partial' | 'pending' =
          liveNetPayable > 0 && newTotalPaid >= liveNetPayable
            ? 'paid'
            : newTotalPaid > 0
              ? 'partial'
              : 'pending';

        return prev.map(s => s.id === existing.id ? {
          ...s,
          daysPresent: liveFullDays,
          halfDays: liveHalfDays,
          absentDays: liveAbsentDays,
          calculatedSalary: liveGross,
          payments: updatedPayments,
          netPaid: newTotalPaid,
          status: newStatus,
          paymentDate: installment.paymentDate,
          paymentMode: installment.paymentMode,
          referenceNumber: installment.referenceNumber || s.referenceNumber,
        } : s);
      } else {
        const base = liveCalc ? liveCalc.grossEarnings : (totalPayableContext || emp?.monthlySalary || (emp?.dailySalary ? emp.dailySalary * liveFullDays : 0));
        const newStatus: 'paid' | 'partial' | 'pending' =
          base > 0 && installmentItem.amount >= base ? 'paid' : 'partial';
        const newRecord: SalaryPayment = {
          id: `sal-${Date.now()}`,
          employeeId,
          month,
          baseSalary: emp?.salaryType === 'daily' ? (emp.dailySalary || 0) : (emp?.monthlySalary || base),
          daysPresent: liveFullDays,
          halfDays: liveHalfDays,
          absentDays: liveAbsentDays,
          calculatedSalary: base,
          advanceDeduction: 0,
          bonus: 0,
          additionalEarnings: [],
          deductions: [],
          netPaid: installmentItem.amount,
          paymentDate: installment.paymentDate,
          paymentMode: installment.paymentMode,
          referenceNumber: installment.referenceNumber,
          status: newStatus,
          notes: installment.notes || `Disbursed ₹${installmentItem.amount}`,
          payments: [installmentItem],
        };
        return [newRecord, ...prev];
      }
    });

    // Also record cashflow outflow linked via cfId & paymentRecordId
    addCashFlowEntry({
      id: cfId,
      date: installment.paymentDate,
      type: 'expense',
      category: 'Salary & Staff Wages',
      categoryId: 'mfc-salary',
      categoryName: 'Salary & Staff Wages',
      subcategory: 'Monthly Salary',
      subcategoryId: 'mfc-salary-monthly',
      description: `Staff Salary Payout: ${emp?.name || 'Staff'} (${month}) - ₹${installment.amount}`,
      amount: installment.amount,
      paymentMode: installment.paymentMode || 'upi',
      paymentModeChoice: installment.paymentModeChoice,
      accountType: resolvedAccType,
      bankAccountId: resolvedAccType === 'bank' ? installment.bankAccountId : undefined,
      payeeOrCustomer: emp?.name || 'Staff',
      contactType: 'employee',
      contactPhone: emp?.phone,
      employeeId,
      paymentReason: 'Salary',
      moneyOutTxType: 'regular_expense',
      sourceModule: 'salary',
      sourceDocId: employeeId,
      paymentRecordId: installmentItem.id,
      referenceNumber: installment.referenceNumber || '',
      notes: installment.notes,
    });
  };

  // Manage approved Additional Earnings & Deductions for an employee's salary month
  // NEVER touches or duplicates payment records or CashFlow transactions!
  const updateSalaryAdjustments = (
    employeeId: string,
    month: string,
    adjustments: {
      additionalEarnings: SalaryAdjustmentItem[];
      deductions: SalaryAdjustmentItem[];
    }
  ) => {
    const emp = employees.find(e => e.id === employeeId);
    const cleanAdditional = (adjustments.additionalEarnings || [])
      .filter(item => item.reason.trim().length > 0 && Number(item.amount) > 0)
      .map(item => ({
        ...item,
        reason: item.reason.trim(),
        amount: Math.round(Number(item.amount) * 100) / 100,
      }));
    const cleanDeductions = (adjustments.deductions || [])
      .filter(item => item.reason.trim().length > 0 && Number(item.amount) > 0)
      .map(item => ({
        ...item,
        reason: item.reason.trim(),
        amount: Math.round(Number(item.amount) * 100) / 100,
      }));
    const totalAdditional = Math.round(cleanAdditional.reduce((s, i) => s + i.amount, 0) * 100) / 100;
    const totalDeductions = Math.round(cleanDeductions.reduce((s, i) => s + i.amount, 0) * 100) / 100;

    setSalaryPayments(prev => {
      const liveCalc = emp
        ? AdvFin.calculateEmployeeMonthlySalary(emp, attendanceRecords, prev, salaryAdvances, month)
        : null;
      const liveGross = liveCalc ? liveCalc.grossEarnings : 0;
      const liveNetPayable = Math.max(0, liveGross + totalAdditional - totalDeductions);
      const totalPaidSoFar = liveCalc ? liveCalc.totalPaid : 0;
      const newStatus: 'paid' | 'partial' | 'pending' =
        liveNetPayable > 0 && totalPaidSoFar >= liveNetPayable
          ? 'paid'
          : totalPaidSoFar > 0
            ? 'partial'
            : 'pending';

      const existing = prev.find(s => s.employeeId === employeeId && s.month === month);
      if (existing) {
        return prev.map(s =>
          s.id === existing.id
            ? {
                ...s,
                daysPresent: liveCalc ? liveCalc.fullDays : s.daysPresent,
                halfDays: liveCalc ? liveCalc.halfDays : s.halfDays,
                absentDays: liveCalc ? liveCalc.absentDays : s.absentDays,
                calculatedSalary: liveGross,
                additionalEarnings: cleanAdditional,
                deductions: cleanDeductions,
                bonus: totalAdditional,
                advanceDeduction: totalDeductions,
                status: newStatus,
              }
            : s
        );
      }
      const newRecord: SalaryPayment = {
        id: `sal-${Date.now()}`,
        employeeId,
        month,
        baseSalary: emp?.salaryType === 'daily' ? (emp.dailySalary || 0) : (emp?.monthlySalary || 0),
        daysPresent: liveCalc ? liveCalc.fullDays : 0,
        halfDays: liveCalc ? liveCalc.halfDays : 0,
        absentDays: liveCalc ? liveCalc.absentDays : 0,
        calculatedSalary: liveGross,
        additionalEarnings: cleanAdditional,
        deductions: cleanDeductions,
        bonus: totalAdditional,
        advanceDeduction: totalDeductions,
        netPaid: 0,
        paymentDate: '',
        paymentMode: 'upi',
        status: newStatus,
        payments: [],
      };
      return [newRecord, ...prev];
    });
  };

  const allocateWorkToEmployee = (allocationData: Omit<WorkAllocation, 'id'>): WorkAllocation => {
    const newAlloc: WorkAllocation = {
      ...allocationData,
      id: `alloc-${Date.now()}`,
    };
    setWorkAllocations(prev => [newAlloc, ...prev]);
    return newAlloc;
  };

  const removeWorkAllocation = (id: string) => {
    setWorkAllocations(prev => prev.filter(a => a.id !== id));
  };

  const shareJobToEmployeeWhatsApp = (
    employeeId: string, 
    jobCardId: string, 
    workNotes?: string, 
    priorityOrder?: number
  ): string => {
    const emp = employees.find(e => e.id === employeeId);
    const job = jobCardsRef.current.find(j => j.id === jobCardId);
    if (!emp || !job) return '';

    const priority = priorityOrder || 1;
    const notes = workNotes || 'Please diagnose and service this device with priority.';

    // Update job card
    updateJobCard(jobCardId, {
      assignedEmployeeId: emp.id,
      assignedTechnician: emp.name,
      workOrderPriority: priority,
      workOrderNotes: notes,
    });

    // Update or add work allocation
    setWorkAllocations(prev => {
      const existing = prev.find(a => a.employeeId === emp.id && a.jobCardId === jobCardId);
      if (existing) {
        return prev.map(a => a.id === existing.id ? {
          ...a,
          priorityOrder: priority,
          notes,
          sharedViaWhatsAppAt: new Date().toISOString(),
          status: 'assigned',
        } : a);
      }
      return [
        {
          id: `alloc-${Date.now()}`,
          employeeId: emp.id,
          jobCardId,
          allocatedDate: Acc.todayLocal(),
          priorityOrder: priority,
          notes,
          sharedViaWhatsAppAt: new Date().toISOString(),
          status: 'assigned',
        },
        ...prev,
      ];
    });

    // Add to Job Card Timeline
    addJobTimelineEvent(jobCardId, {
      stage: 'in_process',
      stageLabel: `Work Allocated to ${emp.name} (Priority #${priority})`,
      notes: `Technician: ${emp.name} (${emp.phone}) | Priority Order: #${priority} | Instructions: ${notes}`,
      performedBy: emp.name,
      timestamp: new Date().toISOString(),
    });

    // Build WhatsApp message
    const msg = `*SPIDER GRID SOLUTIONS (SGS) - WORK ALLOCATION ORDER*
🛠️ *Job Assignment Order: #${priority}*

Hello *${emp.name}*, you have been assigned a workshop/field service call.

📋 *Job Details:*
• *Job ID:* ${job.jobId}
• *Device:* ${job.deviceBrand} (${job.category})
• *Serial No:* ${job.serialNumber || 'N/A'}
• *Current Status:* ${job.status.toUpperCase()}
• *Reported Problem:* ${job.issueDescription}

👤 *Customer Info:*
• *Name:* ${job.customerName}
• *Phone:* ${job.customerPhone}
• *Location / Area:* ${job.customerArea || 'Madurai'}

🎯 *Work To Do / Instructions:*
${notes}

${job.estimatedDelivery ? `⏳ *Target Delivery / Completion:* ${job.estimatedDelivery}` : ''}
${job.estimatedCost ? `💰 *Est. Quote:* ₹${job.estimatedCost}` : ''}

Please update your diagnostic notes and call status upon inspection.
— *Spider Grid Solutions Workshop*`;

    let cleanPhone = emp.phone.replace(/[^0-9]/g, '');
    if (cleanPhone.length === 10) cleanPhone = `91${cleanPhone}`;
    const url = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`;
    window.open(url, '_blank');
    return url;
  };

  // Module 1 & 2: Priority Ordering & Timeline Audit
  const updateJobPriority = (
    jobId: string, 
    priority: 'P1' | 'P2' | 'P3' | 'P4', 
    priorityOrder: number, 
    reason?: string, 
    changedBy: string = 'Office Staff'
  ) => {
    const nextJobs = jobCardsRef.current.map(job => {
      if (job.id === jobId) {
        const oldPriority = job.priority || 'P3';
        const priorityLabels: Record<string, string> = {
          P1: 'Emergency P1',
          P2: 'High P2',
          P3: 'Normal P3',
          P4: 'Low P4'
        };
        const updatedJob: JobCard = {
          ...job,
          priority,
          priorityOrder,
          priorityChangeReason: reason || job.priorityChangeReason,
          priorityChangedBy: changedBy,
          priorityChangedAt: new Date().toISOString(),
          updatedAt: Acc.todayLocal(),
        };
        const timelineEvent = {
          id: `evt-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
          stage: 'in_process' as const,
          stageLabel: `Priority set to ${priorityLabels[priority]} (Seq #${priorityOrder})`,
          notes: `Priority changed from ${priorityLabels[oldPriority] || oldPriority} to ${priorityLabels[priority]} (Seq #${priorityOrder})${reason ? ` - Reason: ${reason}` : ''}`,
          performedBy: changedBy,
          timestamp: new Date().toISOString(),
        };
        updatedJob.timeline = [...(job.timeline || []), timelineEvent];
        return updatedJob;
      }
      return job;
    });
    commitJobCards(nextJobs);
  };

  // Module 1 & 2: Employee Assignment & Reassignment with Audit
  const assignJobToEmployee = (
    jobId: string,
    employeeId: string,
    employeeName: string,
    instructions?: string,
    dueDate?: string,
    expectedDurationHours?: number,
    assignedBy: string = 'Office Staff',
    reason?: string
  ) => {
    const nextJobs = jobCardsRef.current.map(job => {
      if (job.id === jobId) {
        const wasReassigned = Boolean(job.assignedEmployeeId && job.assignedEmployeeId !== employeeId);
        const previousTech = job.assignedTechnician;
        const updatedJob: JobCard = {
          ...job,
          assignedEmployeeId: employeeId,
          assignedTechnician: employeeName,
          assignedDate: new Date().toISOString(),
          assignedBy,
          workOrderNotes: instructions || job.workOrderNotes,
          estimatedDelivery: dueDate || job.estimatedDelivery,
          estimatedDurationHours: expectedDurationHours !== undefined ? expectedDurationHours : job.estimatedDurationHours,
          status: job.status === 'received' ? 'in_process' : job.status,
          reassignReason: wasReassigned ? reason : job.reassignReason,
          updatedAt: Acc.todayLocal(),
        };

        const timelineEvent = {
          id: `evt-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
          stage: 'in_process' as const,
          stageLabel: wasReassigned ? `Reassigned to ${employeeName}` : `Assigned to ${employeeName}`,
          notes: wasReassigned 
            ? `Reassigned from ${previousTech || 'unassigned'} to ${employeeName}. Reason: ${reason || 'Workload rebalance'}. Instructions: ${instructions || 'N/A'}`
            : `Allocated to ${employeeName}. Scheduled target: ${dueDate || 'Standard'}. Instructions: ${instructions || 'Diagnose and repair'}. Estimated duration: ${expectedDurationHours || 2}h`,
          performedBy: assignedBy,
          timestamp: new Date().toISOString(),
        };
        updatedJob.timeline = [...(job.timeline || []), timelineEvent];
        return updatedJob;
      }
      return job;
    });
    commitJobCards(nextJobs);

    setWorkAllocations(prev => {
      const existing = prev.find(a => a.jobCardId === jobId);
      if (existing) {
        return prev.map(a => a.id === existing.id ? {
          ...a,
          employeeId,
          notes: instructions || a.notes,
          status: 'assigned',
        } : a);
      }
      return [
        {
          id: `alloc-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          employeeId,
          jobCardId: jobId,
          allocatedDate: Acc.todayLocal(),
          priorityOrder: 1,
          notes: instructions,
          status: 'assigned',
        },
        ...prev
      ];
    });
  };

  const bulkAssignJobs = (
    jobIds: string[],
    employeeId: string,
    employeeName: string,
    instructions?: string
  ) => {
    jobIds.forEach(id => {
      assignJobToEmployee(id, employeeId, employeeName, instructions);
    });
  };

  // Module 2: Work Completion Notes
  const submitWorkCompletion = (
    jobId: string,
    completionNotes: NonNullable<JobCard['completionNotes']>
  ) => {
    const nextJobs = jobCardsRef.current.map(job => {
      if (job.id === jobId) {
        const updatedJob: JobCard = {
          ...job,
          status: 'work_completed',
          completionNotes: {
            ...completionNotes,
            completedAt: new Date().toISOString(),
          },
          updatedAt: Acc.todayLocal(),
        };
        const timelineEvent = {
          id: `evt-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
          stage: 'work_completed' as const,
          stageLabel: 'Work Completed by Technician',
          notes: `Work Done: ${completionNotes.workPerformed || 'Finished'}\nRoot Cause: ${completionNotes.diagnosis || 'Standard'}\nSolution: ${completionNotes.solutionProvided || 'N/A'}\nSpare Parts: ${completionNotes.sparePartsUsed || 'None'}\nCompleted by: ${completionNotes.completedBy || 'Technician'}`,
          performedBy: completionNotes.completedBy || 'Technician',
          timestamp: new Date().toISOString(),
        };
        updatedJob.timeline = [...(job.timeline || []), timelineEvent];
        return updatedJob;
      }
      return job;
    });
    commitJobCards(nextJobs);
  };

  // Module 2: Job Closure with Verification (delegates to closeJobCardCall for Firestore sync + full audit trail)
  const closeJobCard = (jobId: string, closedBy: string, finalNotes?: string) => {
    const updated = closeJobCardCall(jobId, {
      notes: finalNotes || 'Job verified and closed administratively.',
      performedBy: closedBy || currentUserEmail || 'Admin',
    });
    if (!updated) return { success: false, error: 'Job card not found' };
    return { success: true };
  };

  // Module 3: Salary Advances
  const addSalaryAdvance = (adv: Omit<SalaryAdvance, 'id' | 'repaidAmount' | 'status' | 'repayments'>): SalaryAdvance => {
    const newAdv: SalaryAdvance = {
      ...adv,
      id: `adv-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      repaidAmount: 0,
      status: 'active',
      repayments: [],
    };
    setSalaryAdvances(prev => [newAdv, ...prev]);
    return newAdv;
  };

  const recordAdvanceRepayment = (advanceId: string, amount: number, note?: string) => {
    setSalaryAdvances(prev => prev.map(adv => {
      if (adv.id === advanceId) {
        const nextRepaid = (adv.repaidAmount || 0) + amount;
        const isFullyRepaid = nextRepaid >= adv.amount;
        const newRepayment = {
          date: Acc.todayLocal(),
          amount,
          note: note || 'Salary deduction / settlement',
        };
        return {
          ...adv,
          repaidAmount: nextRepaid,
          status: isFullyRepaid ? ('repaid' as const) : ('active' as const),
          repayments: [...(adv.repayments || []), newRepayment],
        };
      }
      return adv;
    }));
  };

  // ==========================================================================
  // DEDICATED MANUAL QUOTATION MODULE HANDLERS
  // ==========================================================================

  const getNextQuotationNumber = (): string => {
    const currentYear = new Date().getFullYear();
    const regex = new RegExp(`^SGS/QTN/${currentYear}/(\\d+)$`, 'i');
    let maxSeq = 0;
    quotations.forEach(q => {
      const match = q.quotationNumber?.match(regex);
      if (match && match[1]) {
        const num = parseInt(match[1], 10);
        if (!isNaN(num) && num > maxSeq) {
          maxSeq = num;
        }
      }
    });
    const nextSeq = String(maxSeq + 1).padStart(3, '0');
    return `SGS/QTN/${currentYear}/${nextSeq}`;
  };

  const addManualQuotation = (qData: Omit<ManualQuotation, 'id' | 'quotationNumber' | 'createdAt' | 'updatedAt' | 'version' | 'history'>): ManualQuotation => {
    const quotationNumber = getNextQuotationNumber();
    const newQuote: ManualQuotation = {
      ...qData,
      id: `qtn-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      quotationNumber,
      version: 1,
      history: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setQuotations(prev => [newQuote, ...prev]);
    return newQuote;
  };

  const updateManualQuotation = (id: string, updates: Partial<ManualQuotation>, note?: string) => {
    setQuotations(prev => prev.map(existing => {
      if (existing.id !== id) return existing;

      // Create immutable version snapshot of the existing state
      const snapshot: QuotationVersionSnapshot = {
        version: existing.version,
        updatedAt: existing.updatedAt || new Date().toISOString(),
        notes: note || `Archived Version ${existing.version}`,
        model1: existing.model1 ? JSON.parse(JSON.stringify(existing.model1)) : {
          name: 'Model 1',
          items: [],
          internalCharges: { deliveryTransportation: 0, wireCableClipAccessories: 0, internalMargin: 0, customerReduction: 0 },
          totalItemRate: 0,
          totalDisplayAmount: 0,
          finalModelTotal: 0,
        },
        model2: existing.model2 ? JSON.parse(JSON.stringify(existing.model2)) : undefined,
        model3: existing.model3 ? JSON.parse(JSON.stringify(existing.model3)) : undefined,
        model4: existing.model4 ? JSON.parse(JSON.stringify(existing.model4)) : undefined,
        model5: existing.model5 ? JSON.parse(JSON.stringify(existing.model5)) : undefined,
        termsAndConditions: existing.termsAndConditions,
        validityDays: existing.validityDays,
        validUntil: existing.validUntil,
        paymentDetails: existing.paymentDetails,
        advanceAmount: existing.advanceAmount,
        customerNotes: existing.customerNotes,
        installationNotes: existing.installationNotes,
      };

      const newVersion = (existing.version || 1) + 1;
      return {
        ...existing,
        ...updates,
        version: newVersion,
        history: [snapshot, ...(existing.history || [])],
        updatedAt: new Date().toISOString(),
      };
    }));
  };

  const deleteManualQuotation = (id: string) => {
    setQuotations(prev => prev.map(q => q.id === id ? { ...q, isArchived: true, updatedAt: new Date().toISOString() } : q));
  };

  const duplicateManualQuotation = (id: string): ManualQuotation => {
    const source = quotations.find(q => q.id === id);
    if (!source) throw new Error('Quotation not found');
    const quotationNumber = getNextQuotationNumber();
    const duplicated: ManualQuotation = {
      ...JSON.parse(JSON.stringify(source)),
      id: `qtn-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      quotationNumber,
      status: 'Draft',
      selectedModel: 'Not Decided',
      confirmationDate: undefined,
      version: 1,
      history: [],
      isArchived: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setQuotations(prev => [duplicated, ...prev]);
    return duplicated;
  };

  const updateQuotationStatus = (id: string, status: QuotationStatus, selectedModel?: CustomerModelSelection) => {
    setQuotations(prev => prev.map(q => {
      if (q.id !== id) return q;
      const isConfirming = status === 'Confirmed';
      return {
        ...q,
        status,
        selectedModel: selectedModel !== undefined ? selectedModel : q.selectedModel,
        confirmationDate: isConfirming ? (q.confirmationDate || new Date().toISOString().split('T')[0]) : q.confirmationDate,
        updatedAt: new Date().toISOString(),
      };
    }));
  };

  // Catalogue Management
  const addQuotationCategory = (name: string): QuotationCategory => {
    const newCat: QuotationCategory = {
      id: `cat-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      name: name.trim(),
      createdAt: new Date().toISOString(),
    };
    setQuotationCategories(prev => [...prev, newCat]);
    return newCat;
  };

  const updateQuotationCategory = (id: string, name: string) => {
    setQuotationCategories(prev => prev.map(c => c.id === id ? { ...c, name: name.trim() } : c));
  };

  const deleteQuotationCategory = (id: string) => {
    setQuotationCategories(prev => prev.map(c => c.id === id ? { ...c, isDeleted: true } : c));
  };

  const addQuotationSubcategory = (categoryId: string, name: string): QuotationSubcategory => {
    const newSub: QuotationSubcategory = {
      id: `sub-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      categoryId,
      name: name.trim(),
      createdAt: new Date().toISOString(),
    };
    setQuotationSubcategories(prev => [...prev, newSub]);
    return newSub;
  };

  const updateQuotationSubcategory = (id: string, name: string) => {
    setQuotationSubcategories(prev => prev.map(s => s.id === id ? { ...s, name: name.trim() } : s));
  };

  const deleteQuotationSubcategory = (id: string) => {
    setQuotationSubcategories(prev => prev.map(s => s.id === id ? { ...s, isDeleted: true } : s));
  };

  const addQuotationProduct = (prod: Omit<QuotationProduct, 'id' | 'createdAt' | 'updatedAt'>): QuotationProduct => {
    const newProd: QuotationProduct = {
      ...prod,
      id: `prod-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setQuotationProducts(prev => [newProd, ...prev]);
    if (prod.brand && !quotationBrands.includes(prod.brand)) {
      addQuotationBrand(prod.brand);
    }
    return newProd;
  };

  const updateQuotationProduct = (id: string, updates: Partial<QuotationProduct>) => {
    setQuotationProducts(prev => prev.map(p => {
      if (p.id !== id) return p;
      return { ...p, ...updates, updatedAt: new Date().toISOString() };
    }));
    if (updates.brand && !quotationBrands.includes(updates.brand)) {
      addQuotationBrand(updates.brand);
    }
  };

  const deleteQuotationProduct = (id: string) => {
    setQuotationProducts(prev => prev.map(p => p.id === id ? { ...p, isDeleted: true, updatedAt: new Date().toISOString() } : p));
  };

  const restoreQuotationProduct = (id: string) => {
    setQuotationProducts(prev => prev.map(p => p.id === id ? { ...p, isDeleted: false, updatedAt: new Date().toISOString() } : p));
  };

  const addQuotationBrand = (brand: string) => {
    const trimmed = brand.trim();
    if (!trimmed) return;
    setQuotationBrands(prev => {
      if (prev.some(b => b.toLowerCase() === trimmed.toLowerCase())) return prev;
      return [...prev, trimmed];
    });
  };

  const updateProductLatestPrice = (productId: string, newPrice: number) => {
    if (!productId || isNaN(newPrice)) return;
    setQuotationProducts(prev => prev.map(p => {
      if (p.id === productId) {
        return { ...p, latestQuotationPrice: newPrice, updatedAt: new Date().toISOString() };
      }
      return p;
    }));
  };

  // Price Code Mapping Handlers
  const updatePriceCodeMapping = (newMapping: PriceCodeMapping, notes?: string): { success: boolean; error?: string } => {
    const val = validateMapping(newMapping);
    if (!val.isValid) {
      return { success: false, error: val.error || 'Invalid mapping' };
    }

    const normalized: PriceCodeMapping = {
      '0': newMapping['0'].trim().toUpperCase(),
      '1': newMapping['1'].trim().toUpperCase(),
      '2': newMapping['2'].trim().toUpperCase(),
      '3': newMapping['3'].trim().toUpperCase(),
      '4': newMapping['4'].trim().toUpperCase(),
      '5': newMapping['5'].trim().toUpperCase(),
      '6': newMapping['6'].trim().toUpperCase(),
      '7': newMapping['7'].trim().toUpperCase(),
      '8': newMapping['8'].trim().toUpperCase(),
      '9': newMapping['9'].trim().toUpperCase(),
    };

    const nextVer = (priceCodeMappingVersions[0]?.version || 1) + 1;
    const newVersionObj: PriceCodeMappingVersion = {
      version: nextVer,
      mapping: normalized,
      createdAt: new Date().toISOString(),
      changedBy: 'CRM User',
      notes: notes || `Custom Price Code Mapping v${nextVer}`,
    };

    setPriceCodeMappingVersions(prev => [newVersionObj, ...prev]);
    setActivePriceCodeMapping(normalized);
    return { success: true };
  };

  const resetPriceCodeMappingToDefault = () => {
    const nextVer = (priceCodeMappingVersions[0]?.version || 1) + 1;
    const defaultVersionObj: PriceCodeMappingVersion = {
      version: nextVer,
      mapping: DEFAULT_PRICE_CODE_MAPPING,
      createdAt: new Date().toISOString(),
      changedBy: 'CRM User',
      notes: `Reset to Default SGS Mapping (v${nextVer})`,
    };
    setPriceCodeMappingVersions(prev => [defaultVersionObj, ...prev]);
    setActivePriceCodeMapping(DEFAULT_PRICE_CODE_MAPPING);
  };

  // System Tools - Clear All Input Data (Start 100% Fresh with 0 records)
  const clearAllInputData = () => {
    setCustomers([]);
    setJobCards([]);
    setInventory([]);
    setVendorBills([]);
    setStockTransactions([]);
    setInvoices([]);
    setCashFlow([]);
    setInvoicePayments([]);
    setVendorPayments([]);
    setCustomerPaymentAllocations([]);
    setLeadSources([]);
    setVendors([]);
    setEmployees([]);
    setAttendanceRecords([]);
    setSalaryPayments([]);
    setWorkAllocations([]);
    setSalaryAdvances([]);
    setQuotations([]);
    setLoans([]);
    setLoanPayments([]);
    setRecurringExpenses([]);
    setRecurringDueEntries([]);
    setSavingsAccounts([]);
    setSavingsTransactions([]);
    setInvestments([]);
    setInvestmentTransactions([]);

    try {
      localStorage.setItem(`${STORAGE_KEY}_customers`, JSON.stringify([]));
      localStorage.setItem(`${STORAGE_KEY}_jobs`, JSON.stringify([]));
      localStorage.setItem(`${STORAGE_KEY}_inventory`, JSON.stringify([]));
      localStorage.setItem(`${STORAGE_KEY}_vendor_bills`, JSON.stringify([]));
      localStorage.setItem(`${STORAGE_KEY}_stock_tx`, JSON.stringify([]));
      localStorage.setItem(`${STORAGE_KEY}_invoices`, JSON.stringify([]));
      localStorage.setItem(`${STORAGE_KEY}_cashflow`, JSON.stringify([]));
      localStorage.setItem(`${STORAGE_KEY}_invoice_payments`, JSON.stringify([]));
      localStorage.setItem(`${STORAGE_KEY}_vendor_payments`, JSON.stringify([]));
      localStorage.setItem(`${STORAGE_KEY}_customer_allocations`, JSON.stringify([]));
      localStorage.setItem(`${STORAGE_KEY}_loans`, JSON.stringify([]));
      localStorage.setItem(`${STORAGE_KEY}_loan_payments`, JSON.stringify([]));
      localStorage.setItem(`${STORAGE_KEY}_recurring_expenses`, JSON.stringify([]));
      localStorage.setItem(`${STORAGE_KEY}_recurring_due_entries`, JSON.stringify([]));
      localStorage.setItem(`${STORAGE_KEY}_savings_accounts`, JSON.stringify([]));
      localStorage.setItem(`${STORAGE_KEY}_savings_transactions`, JSON.stringify([]));
      localStorage.setItem(`${STORAGE_KEY}_investments`, JSON.stringify([]));
      localStorage.setItem(`${STORAGE_KEY}_investment_transactions`, JSON.stringify([]));
      localStorage.setItem(`${STORAGE_KEY}_lead_sources`, JSON.stringify([]));
      localStorage.setItem(`${STORAGE_KEY}_vendors`, JSON.stringify([]));
      localStorage.setItem(`${STORAGE_KEY}_employees`, JSON.stringify([]));
      localStorage.setItem(`${STORAGE_KEY}_attendance`, JSON.stringify([]));
      localStorage.setItem(`${STORAGE_KEY}_salaries`, JSON.stringify([]));
      localStorage.setItem(`${STORAGE_KEY}_work_allocations`, JSON.stringify([]));
      localStorage.setItem(`${STORAGE_KEY}_salary_advances`, JSON.stringify([]));
      localStorage.setItem(`${STORAGE_KEY}_quotations`, JSON.stringify([]));
      localStorage.setItem(FRESH_CLEARED_KEY, 'true');

      try {
        localStorage.removeItem('sgs_billing_draft');
      } catch {}
    } catch (e) {
      console.warn('Failed to clear localStorage keys', e);
    }
  };

  // System Tools - Factory Defaults Demo Reset
  const resetToDefaultData = () => {
    // Deep clone seeds to ensure no in-memory mutation contaminates the fresh reset
    const freshCustomers = JSON.parse(JSON.stringify(SEED_CUSTOMERS));
    const freshJobs = JSON.parse(JSON.stringify(SEED_JOB_CARDS));
    const freshInventory = JSON.parse(JSON.stringify(SEED_INVENTORY));
    const freshVendorBills = JSON.parse(JSON.stringify(SEED_VENDOR_BILLS));
    const freshStockTx = JSON.parse(JSON.stringify(SEED_STOCK_TRANSACTIONS));
    const freshInvoices = JSON.parse(JSON.stringify(SEED_INVOICES));
    const freshCashFlow = JSON.parse(JSON.stringify(SEED_CASH_FLOW));
    const freshAdminSettings = JSON.parse(JSON.stringify(DEFAULT_ADMIN_SETTINGS));
    const freshLeadSources = JSON.parse(JSON.stringify(SEED_LEAD_SOURCES));
    const freshVendors = JSON.parse(JSON.stringify(SEED_VENDORS));
    const freshEmployees = JSON.parse(JSON.stringify(SEED_EMPLOYEES));
    const freshAttendance = JSON.parse(JSON.stringify(SEED_ATTENDANCE));
    const freshSalaries = JSON.parse(JSON.stringify(SEED_SALARIES));
    const freshWorkAllocations = JSON.parse(JSON.stringify(SEED_WORK_ALLOCATIONS));
    const freshSalaryAdvances = JSON.parse(JSON.stringify(SEED_SALARY_ADVANCES));

    setCustomers(freshCustomers);
    setJobCards(freshJobs);
    setInventory(freshInventory);
    setVendorBills(freshVendorBills);
    setStockTransactions(freshStockTx);
    setInvoices(freshInvoices);
    setCashFlow(freshCashFlow);
    setAdminSettings(freshAdminSettings);
    setLeadSources(freshLeadSources);
    setVendors(freshVendors);
    setEmployees(freshEmployees);
    setAttendanceRecords(freshAttendance);
    setSalaryPayments(freshSalaries);
    setWorkAllocations(freshWorkAllocations);
    setSalaryAdvances(freshSalaryAdvances);
    setQuotations([]);
    setQuotationCategories(INITIAL_QUOTATION_CATEGORIES);
    setQuotationSubcategories(INITIAL_QUOTATION_SUBCATEGORIES);
    setQuotationProducts(INITIAL_QUOTATION_PRODUCTS);
    setQuotationBrands(INITIAL_QUOTATION_BRANDS);

    try {
      localStorage.clear();

      localStorage.setItem(`${STORAGE_KEY}_customers`, JSON.stringify(freshCustomers));
      localStorage.setItem(`${STORAGE_KEY}_jobs`, JSON.stringify(freshJobs));
      localStorage.setItem(`${STORAGE_KEY}_inventory`, JSON.stringify(freshInventory));
      localStorage.setItem(`${STORAGE_KEY}_vendor_bills`, JSON.stringify(freshVendorBills));
      localStorage.setItem(`${STORAGE_KEY}_stock_tx`, JSON.stringify(freshStockTx));
      localStorage.setItem(`${STORAGE_KEY}_invoices`, JSON.stringify(freshInvoices));
      localStorage.setItem(`${STORAGE_KEY}_cashflow`, JSON.stringify(freshCashFlow));
      localStorage.setItem(`${STORAGE_KEY}_admin_settings`, JSON.stringify(freshAdminSettings));
      localStorage.setItem(`${STORAGE_KEY}_lead_sources`, JSON.stringify(freshLeadSources));
      localStorage.setItem(`${STORAGE_KEY}_vendors`, JSON.stringify(freshVendors));
      localStorage.setItem(`${STORAGE_KEY}_employees`, JSON.stringify(freshEmployees));
      localStorage.setItem(`${STORAGE_KEY}_attendance`, JSON.stringify(freshAttendance));
      localStorage.setItem(`${STORAGE_KEY}_salaries`, JSON.stringify(freshSalaries));
      localStorage.setItem(`${STORAGE_KEY}_work_allocations`, JSON.stringify(freshWorkAllocations));
      localStorage.setItem(`${STORAGE_KEY}_salary_advances`, JSON.stringify(freshSalaryAdvances));
      localStorage.setItem(`${STORAGE_KEY}_quotations`, JSON.stringify([]));
      localStorage.setItem(`${STORAGE_KEY}_q_categories`, JSON.stringify(INITIAL_QUOTATION_CATEGORIES));
      localStorage.setItem(`${STORAGE_KEY}_q_subcategories`, JSON.stringify(INITIAL_QUOTATION_SUBCATEGORIES));
      localStorage.setItem(`${STORAGE_KEY}_q_products`, JSON.stringify(INITIAL_QUOTATION_PRODUCTS));
      localStorage.setItem(`${STORAGE_KEY}_q_brands`, JSON.stringify(INITIAL_QUOTATION_BRANDS));
      localStorage.setItem(`${STORAGE_KEY}_price_code_mapping`, JSON.stringify(DEFAULT_PRICE_CODE_MAPPING));
      localStorage.setItem(`${STORAGE_KEY}_price_code_versions`, JSON.stringify([INITIAL_PRICE_CODE_VERSION]));
      localStorage.setItem(FRESH_CLEARED_KEY, 'demo_loaded');

      // Clear any pending billing drafts or temporary caches
      try {
        localStorage.removeItem('sgs_billing_draft');
      } catch {}
    } catch (e) {
      console.warn('Failed to reset localStorage keys', e);
    }
  };

  const exportDataJson = () => {
    const fullBackup = {
      timestamp: new Date().toISOString(),
      company: 'Spider Grid Solutions',
      adminSettings,
      customers,
      jobCards,
      vendorBills,
      inventory,
      stockTransactions,
      invoices,
      cashFlow,
      bankAccounts,
      moneyFlowCategories,
      invoicePayments,
      vendorPayments,
      customerPaymentAllocations,
      vendorPaymentAllocations,
      loans,
      loanPayments,
      recurringExpenses,
      recurringDueEntries,
      savingsAccounts,
      savingsTransactions,
      investments,
      investmentTransactions,
      moneyContacts,
      moneyLentRecords,
      moneyLentRepayments,
      leadSources,
      vendors,
      employees,
      attendanceRecords,
      salaryPayments,
      workAllocations,
      salaryAdvances,
      quotations,
      quotationCategories,
      quotationSubcategories,
      quotationProducts,
      quotationBrands,
      activePriceCodeMapping,
      priceCodeMappingVersions,
    };
    return JSON.stringify(fullBackup, null, 2);
  };

  const importDataJson = (jsonData: string): boolean => {
    try {
      const parsed = JSON.parse(jsonData);
      if (parsed.adminSettings) setAdminSettings(parsed.adminSettings);
      if (parsed.customers && Array.isArray(parsed.customers)) setCustomers(parsed.customers);
      if (parsed.jobCards && Array.isArray(parsed.jobCards)) setJobCards(parsed.jobCards);
      if (parsed.vendorBills && Array.isArray(parsed.vendorBills)) setVendorBills(parsed.vendorBills);
      if (parsed.inventory && Array.isArray(parsed.inventory)) setInventory(parsed.inventory);
      if (parsed.stockTransactions && Array.isArray(parsed.stockTransactions)) setStockTransactions(parsed.stockTransactions);
      if (parsed.invoices && Array.isArray(parsed.invoices)) setInvoices(parsed.invoices);
      if (parsed.cashFlow && Array.isArray(parsed.cashFlow)) setCashFlow(parsed.cashFlow);
      if (parsed.bankAccounts && Array.isArray(parsed.bankAccounts)) setBankAccounts(parsed.bankAccounts);
      if (parsed.moneyFlowCategories && Array.isArray(parsed.moneyFlowCategories)) setMoneyFlowCategories(parsed.moneyFlowCategories);
      if (parsed.invoicePayments && Array.isArray(parsed.invoicePayments)) setInvoicePayments(parsed.invoicePayments);
      if (parsed.vendorPayments && Array.isArray(parsed.vendorPayments)) setVendorPayments(parsed.vendorPayments);
      if (parsed.customerPaymentAllocations && Array.isArray(parsed.customerPaymentAllocations)) setCustomerPaymentAllocations(parsed.customerPaymentAllocations);
      if (parsed.vendorPaymentAllocations && Array.isArray(parsed.vendorPaymentAllocations)) setVendorPaymentAllocations(parsed.vendorPaymentAllocations);
      if (parsed.loans && Array.isArray(parsed.loans)) setLoans(parsed.loans);
      if (parsed.loanPayments && Array.isArray(parsed.loanPayments)) setLoanPayments(parsed.loanPayments);
      if (parsed.recurringExpenses && Array.isArray(parsed.recurringExpenses)) setRecurringExpenses(parsed.recurringExpenses);
      if (parsed.recurringDueEntries && Array.isArray(parsed.recurringDueEntries)) setRecurringDueEntries(parsed.recurringDueEntries);
      if (parsed.savingsAccounts && Array.isArray(parsed.savingsAccounts)) setSavingsAccounts(parsed.savingsAccounts);
      if (parsed.savingsTransactions && Array.isArray(parsed.savingsTransactions)) setSavingsTransactions(parsed.savingsTransactions);
      if (parsed.investments && Array.isArray(parsed.investments)) setInvestments(parsed.investments);
      if (parsed.investmentTransactions && Array.isArray(parsed.investmentTransactions)) setInvestmentTransactions(parsed.investmentTransactions);
      if (parsed.moneyContacts && Array.isArray(parsed.moneyContacts)) setMoneyContacts(parsed.moneyContacts);
      if (parsed.moneyLentRecords && Array.isArray(parsed.moneyLentRecords)) setMoneyLentRecords(parsed.moneyLentRecords);
      if (parsed.moneyLentRepayments && Array.isArray(parsed.moneyLentRepayments)) setMoneyLentRepayments(parsed.moneyLentRepayments);
      if (parsed.leadSources && Array.isArray(parsed.leadSources)) setLeadSources(parsed.leadSources);
      if (parsed.vendors && Array.isArray(parsed.vendors)) setVendors(parsed.vendors);
      if (parsed.employees && Array.isArray(parsed.employees)) setEmployees(parsed.employees);
      if (parsed.attendanceRecords && Array.isArray(parsed.attendanceRecords)) setAttendanceRecords(parsed.attendanceRecords);
      if (parsed.salaryPayments && Array.isArray(parsed.salaryPayments)) setSalaryPayments(parsed.salaryPayments);
      if (parsed.workAllocations && Array.isArray(parsed.workAllocations)) setWorkAllocations(parsed.workAllocations);
      if (parsed.salaryAdvances && Array.isArray(parsed.salaryAdvances)) setSalaryAdvances(parsed.salaryAdvances);
      if (parsed.quotations && Array.isArray(parsed.quotations)) setQuotations(parsed.quotations);
      if (parsed.quotationCategories && Array.isArray(parsed.quotationCategories)) setQuotationCategories(parsed.quotationCategories);
      if (parsed.quotationSubcategories && Array.isArray(parsed.quotationSubcategories)) setQuotationSubcategories(parsed.quotationSubcategories);
      if (parsed.quotationProducts && Array.isArray(parsed.quotationProducts)) setQuotationProducts(parsed.quotationProducts);
      if (parsed.quotationBrands && Array.isArray(parsed.quotationBrands)) setQuotationBrands(parsed.quotationBrands);
      if (parsed.activePriceCodeMapping && typeof parsed.activePriceCodeMapping === 'object') {
        setActivePriceCodeMapping(parsed.activePriceCodeMapping);
      }
      if (parsed.priceCodeMappingVersions && Array.isArray(parsed.priceCodeMappingVersions)) {
        setPriceCodeMappingVersions(parsed.priceCodeMappingVersions);
      }
      return true;
    } catch (e) {
      console.error('Invalid JSON file format for import:', e);
      return false;
    }
  };

  // Dynamic WhatsApp Message Generator with Admin Custom Templates
  const getWhatsAppLinks = (job: JobCard) => {
    const custPending = getCustomerPendingSummaryForJob(job, quotations, invoices, invoicePayments, customers, cashFlow);
    const liveCustomerName = custPending.liveCustomer?.name || job.customerName || 'Customer';
    const effectivePhone = custPending.liveCustomer?.phone || job.customerPhone || '';
    const cleanPhone = effectivePhone.replace(/[^0-9]/g, '');
    const phoneWithCountry = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;

    const statusTitleMap: Record<JobStatus, string> = {
      received: 'Intake Registered & In Inspection',
      in_process: 'Diagnosis & Repair In Progress',
      quotation_pending: 'Quotation Ready - Awaiting Approval',
      waiting_parts: 'Waiting for Spares / Replacement Parts',
      customer_approval: 'Quotation Approved by Customer',
      customer_discussion: 'Technical Discussion with Customer',
      work_completed: 'Service Completed & Quality Checked',
      billed: 'Invoice Generated',
      payment_pending: 'Payment Pending - Awaiting Clearance',
      pickup_ready: 'Device Ready for Pickup',
      completed: 'Work Completed - Ready for Pickup / Delivery',
      delivered: 'Delivered & Handed Over',
      hold: 'Job Temporarily On Hold',
      other: 'Workshop Special Process Stage',
    };

    const replaceTags = (template: string) => {
      let amountNum: number;
      let paidNum: number;
      let pendingNum: number;

      if (custPending.allCustomerInvoices.length > 0) {
        if (custPending.allPendingInvoices.length > 0) {
          amountNum = custPending.totalBilledAcrossPendingBills;
          paidNum = custPending.totalPaidAcrossPendingBills;
          pendingNum = custPending.totalPendingAcrossBills;
        } else {
          amountNum = custPending.totalValidInvoiceAmount;
          paidNum = custPending.totalValidPaymentsReceived;
          pendingNum = 0;
        }
      } else {
        amountNum = job.finalCost > 0 ? job.finalCost : (job.estimatedCost || 0);
        paidNum = (job.advancePaid || 0) + custPending.jobSummary.totalUnlinkedAdvance;
        pendingNum = Math.max(0, amountNum - paidNum);
      }

      const amountVal = amountNum.toLocaleString('en-IN');
      const paidVal = paidNum.toLocaleString('en-IN');
      const pendingVal = pendingNum.toLocaleString('en-IN');

      return template
        .replace(/{customerName}/g, liveCustomerName)
        .replace(/{jobId}/g, job.jobId || '')
        .replace(/{category}/g, (job.category || 'Device').toUpperCase())
        .replace(/{deviceBrand}/g, job.deviceBrand || '')
        .replace(/{reportedIssue}/g, job.issueDescription || '')
        .replace(/{intakeDate}/g, job.intakeDate || '')
        .replace(/{estimatedDelivery}/g, job.estimatedDelivery || '2-3 Business Days')
        .replace(/{estimatedCost}/g, (job.estimatedCost || 0).toLocaleString('en-IN'))
        .replace(/{status}/g, statusTitleMap[job.status] || job.status.toUpperCase())
        .replace(/{technicianNotes}/g, job.technicianNotes || 'Quality inspection in progress')
        .replace(/{amount}/g, amountVal)
        .replace(/{paidAmount}/g, paidVal)
        .replace(/{pendingBalance}/g, pendingVal)
        .replace(/{workshopUpiId}/g, adminSettings.workshopUpiId || '9176795665@okbizaxis')
        .replace(/{googleReviewUrl}/g, adminSettings.googleReviewUrl || 'https://g.page/r/spidergridsolutions/review')
        .replace(/{workshopPhone}/g, adminSettings.workshopPhone || '+91 9176795665');
    };

    const welcomeMessage = replaceTags(adminSettings.welcomeMessageTemplate || DEFAULT_ADMIN_SETTINGS.welcomeMessageTemplate);
    const statusMessage = replaceTags(adminSettings.statusMessageTemplate || DEFAULT_ADMIN_SETTINGS.statusMessageTemplate);
    const reviewMessage = replaceTags(adminSettings.reviewMessageTemplate || DEFAULT_ADMIN_SETTINGS.reviewMessageTemplate);
    const basePaymentPendingMessage = replaceTags(adminSettings.paymentPendingMessageTemplate || DEFAULT_ADMIN_SETTINGS.paymentPendingMessageTemplate || '');
    const billBreakdownLines = custPending.allPendingInvoices.map((inv, idx) => {
      const due = Math.max(0, (Number(inv.grandTotal) || 0) - (Number(inv.paidAmount) || 0));
      return `${idx + 1}. *${inv.invoiceNumber}* (${inv.date}) — Bill: ₹${(Number(inv.grandTotal) || 0).toLocaleString('en-IN')} | Paid: ₹${(Number(inv.paidAmount) || 0).toLocaleString('en-IN')} | Pending: *₹${due.toLocaleString('en-IN')}*`;
    });
    const paymentPendingMessage = custPending.allPendingInvoices.length > 0
      ? `${basePaymentPendingMessage}\n\n*Pending Bills Breakdown (${custPending.allPendingInvoices.length}):*\n${billBreakdownLines.join('\n')}`
      : basePaymentPendingMessage;

    const welcomeUrl = `https://wa.me/${phoneWithCountry}?text=${encodeURIComponent(welcomeMessage)}`;
    const statusUrl = `https://wa.me/${phoneWithCountry}?text=${encodeURIComponent(statusMessage)}`;
    const reviewUrl = `https://wa.me/${phoneWithCountry}?text=${encodeURIComponent(reviewMessage)}`;
    const paymentPendingUrl = `https://wa.me/${phoneWithCountry}?text=${encodeURIComponent(paymentPendingMessage)}`;

    return {
      welcomeMessage,
      welcomeUrl,
      statusMessage,
      statusUrl,
      reviewMessage,
      reviewUrl,
      paymentPendingMessage,
      paymentPendingUrl,
    };
  };

  return (
    <SgsContext.Provider
      value={{
        customers,
        jobCards,
        vendorBills,
        inventory,
        stockTransactions,
        invoices,
        cashFlow,
        bankAccounts,
        adminSettings,
        leadSources,
        vendors,
        employees,
        attendanceRecords,
        salaryPayments,
        workAllocations,
        salaryAdvances,
        quotations,
        quotationCategories,
        quotationSubcategories,
        quotationProducts,
        quotationBrands,
        activePriceCodeMapping,
        priceCodeMappingVersions,
        updatePriceCodeMapping,
        resetPriceCodeMappingToDefault,
        addManualQuotation,
        updateManualQuotation,
        deleteManualQuotation,
        duplicateManualQuotation,
        updateQuotationStatus,
        addQuotationCategory,
        updateQuotationCategory,
        deleteQuotationCategory,
        addQuotationSubcategory,
        updateQuotationSubcategory,
        deleteQuotationSubcategory,
        addQuotationProduct,
        updateQuotationProduct,
        deleteQuotationProduct,
        restoreQuotationProduct,
        addQuotationBrand,
        updateProductLatestPrice,
        getNextQuotationNumber,
        addCustomer,
        updateCustomer,
        deleteCustomer,
        syncCustomerToContacts,
        updateCustomerCommission,
        addLeadSource,
        updateLeadSource,
        deleteLeadSource,
        toggleLeadSyncedContacts,
        addVendor,
        updateVendor,
        deleteVendor,
        generateVCard,
        downloadVCard,
        addJobCard,
        updateJobCardStatus,
        closeJobCardCall,
        reopenJobCard,
        updateJobCard,
        deleteJobCard,
        toggleCallCompleted,
        addJobTimelineEvent,
        toggleLinkJobAndVendorBill,
        addVendorBill,
        updateVendorBillPayment,
        updateVendorBill,
        deleteVendorBill,
        addInventoryItem,
        updateInventoryItem,
        deleteInventoryItem,
        linkInventoryToVendorBill,
        recordStockMovement,
        addInvoice,
        allocateExistingAdvanceToInvoice,
        updateInvoice,
        updateInvoicePayment,
        cancelInvoice,
        duplicateInvoice,
        deleteInvoice,
        convertQuotationToInvoice,
        addCashFlowEntry,
        updateCashFlowEntry,
        deleteCashFlowEntry,
        editCashFlowTransaction,
        voidCashFlowTransaction,
        editSalaryInstallment,
        voidSalaryInstallment,
        runFinancialReconciliationAudit,
        applyFinancialReconciliationFix,
        moneyFlowCategories,
        addMoneyFlowCategory,
        updateMoneyFlowCategory,
        toggleMoneyFlowCategoryActive,
        invoicePayments,
        vendorPayments,
        customerPaymentAllocations,
        vendorPaymentAllocations,
        recordInvoicePayment,
        reverseInvoicePayment,
        recordCustomerMultiInvoicePayment,
        allocateCustomerAdvancesToMultipleInvoices,
        recordVendorBillPayment,
        recordVendorMultiBillPayment,
        allocateVendorAdvanceToBills,
        addBankAccount,
        updateBankAccount,
        deleteBankAccount,
        toggleBankAccountStatus,
        transferFunds,
        loans,
        loanPayments,
        addLoan,
        updateLoan,
        deleteLoan,
        recordLoanPayment,
        recurringExpenses,
        recurringDueEntries,
        addRecurringExpense,
        updateRecurringExpense,
        toggleRecurringExpenseActive,
        deleteRecurringExpense,
        payRecurringDue,
        skipRecurringDue,
        syncRecurringDuesNow,
        savingsAccounts,
        savingsTransactions,
        addSavingsAccount,
        updateSavingsAccount,
        deleteSavingsAccount,
        recordSavingsTransaction,
        investments,
        investmentTransactions,
        addInvestment,
        updateInvestment,
        updateInvestmentValuation,
        deleteInvestment,
        recordInvestmentTransaction,
        moneyContacts,
        moneyLentRecords,
        moneyLentRepayments,
        addMoneyContact,
        updateMoneyContact,
        deleteMoneyContact,
        recordLoanGiven,
        updateLoanGiven,
        recordLoanReturn,
        updateLoanRepayment,
        addEmployee,
        updateEmployee,
        deleteEmployee,
        markAttendance,
        updateAttendanceRecord,
        recordSalaryPayment,
        recordSalaryInstallment,
        updateSalaryAdjustments,
        allocateWorkToEmployee,
        removeWorkAllocation,
        shareJobToEmployeeWhatsApp,
        updateJobPriority,
        assignJobToEmployee,
        bulkAssignJobs,
        submitWorkCompletion,
        closeJobCard,
        addSalaryAdvance,
        recordAdvanceRepayment,
        updateAdminSettings,
        resetAdminSettings,
        clearAllInputData,
        resetToDefaultData,
        exportDataJson,
        importDataJson,
        getWhatsAppLinks,
        theme,
        toggleTheme,
        setTheme,
        // RBAC via Firestore allowed_users & Mandatory Auth
        isAuthenticated,
        isAuthLoading,
        handleAuthSuccess,
        logout,
        currentUserEmail,
        setCurrentUserEmail,
        currentUserRole,
        setCurrentUserRole,
        isAdmin,
        canDelete,
        canEditCritical,
        allowedUsers,
        refreshAllowedUsers,
        saveAllowedUser,
        deleteAllowedUser,
      }}
    >
      {children}
    </SgsContext.Provider>
  );
};

export const useSgs = () => {
  const context = useContext(SgsContext);
  if (!context) {
    throw new Error('useSgs must be used within an SgsProvider');
  }
  return context;
};
