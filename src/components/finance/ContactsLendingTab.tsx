import React, { useEffect, useMemo, useState } from 'react';
import {
  Users,
  Plus,
  Search,
  HandCoins,
  ArrowDownLeft,
  ArrowUpRight,
  Phone,
  Calendar,
  UserPlus,
  History,
  X,
  CheckCircle2,
  AlertCircle,
  Trash2,
  Landmark,
  Coins,
  MessageCircle,
  BookOpen,
  ExternalLink,
  Edit2,
  Eye,
  MapPin,
  ShieldCheck,
} from 'lucide-react';
import { useSgs } from '../../context/SgsContext';
import {
  ContactType,
  LendingCollectionFrequency,
  LendingInterestType,
  MoneyLentRecord,
  MoneyLentRepayment,
  PaymentAccountType,
  PaymentModeChoice,
} from '../../types';
import { round2, todayLocal } from '../../utils/accounting';
import {
  formatAccountLabel,
  mapChoiceToPaymentMode,
  paymentModeToChoice,
  validatePaymentAccountSelection,
} from '../../utils/moneyFlow';
import {
  buildDailyCollectionWhatsAppMessage,
  buildPersonWiseLedger,
  buildUnifiedContacts,
  CONTACT_TYPE_LABELS,
  LOAN_GIVEN_REASONS,
  PersonLedgerSummary,
} from '../../utils/moneyLending';
import { buildWhatsAppWebUrl, formatWhatsAppPhone } from '../../utils/pdfShare';
import { PaymentAccountSelector } from '../PaymentAccountSelector';
import { SearchableContactPicker } from '../SearchableContactPicker';

interface ContactsLendingTabProps {
  onShowToast?: (msg: string) => void;
  initialView?: 'ledger' | 'loans';
  viewNonce?: number;
}

const CONTACT_TYPE_BADGE: Record<ContactType, string> = {
  friend: 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300',
  relative: 'bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-300',
  customer: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300',
  vendor: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  employee: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300',
  other: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

export const ContactsLendingTab: React.FC<ContactsLendingTabProps> = ({
  onShowToast,
  initialView = 'ledger',
  viewNonce = 0,
}) => {
  const {
    customers,
    updateCustomer,
    vendors,
    updateVendor,
    employees,
    updateEmployee,
    moneyContacts,
    addMoneyContact,
    updateMoneyContact,
    deleteMoneyContact,
    moneyLentRecords,
    moneyLentRepayments,
    recordLoanGiven,
    updateLoanGiven,
    recordLoanReturn,
    updateLoanRepayment,
    cashFlow,
    bankAccounts,
    canDelete,
    theme,
  } = useSgs();

  const isDark = theme === 'dark';

  // Filters
  const [activeView, setActiveView] = useState<'ledger' | 'loans'>(initialView);
  const [contactTypeFilter, setContactTypeFilter] = useState<'all' | ContactType>('all');
  const [loanStatusFilter, setLoanStatusFilter] = useState<'all' | 'open' | 'settled'>('open');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (initialView) {
      setActiveView(initialView);
    }
  }, [initialView, viewNonce]);

  // Live Person Detail modal (keyed so edits immediately refresh)
  const [viewingPersonKey, setViewingPersonKey] = useState<string | null>(null);

  // Add / Edit Contact Modal
  const [isAddContactOpen, setIsAddContactOpen] = useState(false);
  const [editingContactTarget, setEditingContactTarget] = useState<PersonLedgerSummary | null>(null);
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactAddress, setContactAddress] = useState('');
  const [contactType, setContactType] = useState<ContactType>('friend');
  const [contactNotes, setContactNotes] = useState('');
  const [contactErr, setContactErr] = useState<string | null>(null);

  // Edit Loan Modal
  const [editingLoan, setEditingLoan] = useState<MoneyLentRecord | null>(null);
  const [editLoanContactId, setEditLoanContactId] = useState<string>('');
  const [editLoanContactSrc, setEditLoanContactSrc] = useState<'customer' | 'vendor' | 'employee' | 'money_contact' | undefined>(undefined);
  const [editLoanPersonName, setEditLoanPersonName] = useState('');
  const [editLoanPhone, setEditLoanPhone] = useState('');
  const [editLoanContactType, setEditLoanContactType] = useState<ContactType>('friend');
  const [editLoanAmount, setEditLoanAmount] = useState('');
  const [editLoanDate, setEditLoanDate] = useState('');
  const [editLoanModeChoice, setEditLoanModeChoice] = useState<PaymentModeChoice>('upi');
  const [editLoanAccountType, setEditLoanAccountType] = useState<PaymentAccountType>('cash');
  const [editLoanBankId, setEditLoanBankId] = useState('');
  const [editLoanRef, setEditLoanRef] = useState('');
  const [editLoanFrequency, setEditLoanFrequency] = useState<LendingCollectionFrequency>('daily');
  const [editLoanDailyTarget, setEditLoanDailyTarget] = useState('');
  const [editLoanMethod, setEditLoanMethod] = useState('');
  const [editLoanStartDate, setEditLoanStartDate] = useState('');
  const [editLoanEndDate, setEditLoanEndDate] = useState('');
  const [editLoanInterestType, setEditLoanInterestType] = useState<LendingInterestType>('none');
  const [editLoanInterestRate, setEditLoanInterestRate] = useState('');
  const [editLoanReason, setEditLoanReason] = useState('');
  const [editLoanNotes, setEditLoanNotes] = useState('');
  const [editLoanConfirm, setEditLoanConfirm] = useState(false);
  const [editLoanErr, setEditLoanErr] = useState<string | null>(null);

  // View & Edit Individual Daily Collection Entry Modals
  const [viewingRepaymentId, setViewingRepaymentId] = useState<string | null>(null);
  const [editingRepayment, setEditingRepayment] = useState<MoneyLentRepayment | null>(null);
  const [editRepDate, setEditRepDate] = useState('');
  const [editRepPrincipal, setEditRepPrincipal] = useState('');
  const [editRepInterest, setEditRepInterest] = useState('');
  const [editRepModeChoice, setEditRepModeChoice] = useState<PaymentModeChoice>('cash');
  const [editRepAccountType, setEditRepAccountType] = useState<PaymentAccountType>('cash');
  const [editRepBankId, setEditRepBankId] = useState('');
  const [editRepRef, setEditRepRef] = useState('');
  const [editRepNotes, setEditRepNotes] = useState('');
  const [editRepConfirm, setEditRepConfirm] = useState(false);
  const [editRepErr, setEditRepErr] = useState<string | null>(null);

  // Give Loan Modal
  const [isGiveLoanOpen, setIsGiveLoanOpen] = useState(false);
  const [loanContactMode, setLoanContactMode] = useState<'existing' | 'new' | 'direct'>('existing');
  const [selectedUnifiedId, setSelectedUnifiedId] = useState('');
  const [selectedUnifiedSource, setSelectedUnifiedSource] = useState<'customer' | 'vendor' | 'employee' | 'money_contact' | undefined>(undefined);
  const [directPersonName, setDirectPersonName] = useState('');
  const [directPersonPhone, setDirectPersonPhone] = useState('');
  const [directPersonType, setDirectPersonType] = useState<ContactType>('friend');
  const [loanAmount, setLoanAmount] = useState<string>('');
  const [loanDate, setLoanDate] = useState(() => todayLocal());
  const [loanExpectedReturn, setLoanExpectedReturn] = useState('');
  const [loanCollectionFrequency, setLoanCollectionFrequency] = useState<LendingCollectionFrequency>('daily');
  const [loanDailyTarget, setLoanDailyTarget] = useState<string>('500');
  const [loanCollectionMethod, setLoanCollectionMethod] = useState<string>('Daily Collection');
  const [loanStartDate, setLoanStartDate] = useState(() => todayLocal());
  const [loanInterestType, setLoanInterestType] = useState<LendingInterestType>('none');
  const [loanInterestRate, setLoanInterestRate] = useState<string>('');
  const [loanInterestAmount, setLoanInterestAmount] = useState<string>('');
  const loanReasonOptions = useMemo(() => Array.from(LOAN_GIVEN_REASONS), []);
  const [loanReason, setLoanReason] = useState<string>(Array.from(LOAN_GIVEN_REASONS)[0] || 'Friend Loan Given');
  const [loanNotes, setLoanNotes] = useState('');
  const [loanModeChoice, setLoanModeChoice] = useState<PaymentModeChoice>('upi');
  const [loanAccountType, setLoanAccountType] = useState<PaymentAccountType>(() =>
    bankAccounts.length > 0 ? 'bank' : 'cash'
  );
  const [loanBankId, setLoanBankId] = useState<string>(() => bankAccounts[0]?.id || '');
  const [loanRef, setLoanRef] = useState('');
  const [loanErr, setLoanErr] = useState<string | null>(null);

  // Receive Loan Return / Collect Money Modal
  const [isReturnModalOpen, setIsReturnModalOpen] = useState(false);
  const [returnLoanId, setReturnLoanId] = useState('');
  const [returnPrincipal, setReturnPrincipal] = useState<string>('');
  const [returnInterest, setReturnInterest] = useState<string>('');
  const [returnDate, setReturnDate] = useState(() => todayLocal());
  const [returnModeChoice, setReturnModeChoice] = useState<PaymentModeChoice>('cash');
  const [returnAccountType, setReturnAccountType] = useState<PaymentAccountType>('cash');
  const [returnBankId, setReturnBankId] = useState<string>(() => bankAccounts[0]?.id || '');
  const [returnRef, setReturnRef] = useState('');
  const [returnNotes, setReturnNotes] = useState('');
  const [returnErr, setReturnErr] = useState<string | null>(null);

  // Daily Collection Ledger Modal & WhatsApp Collection Reminder Modal
  const [ledgerLoanId, setLedgerLoanId] = useState<string | null>(null);
  const [waReminderLoan, setWaReminderLoan] = useState<MoneyLentRecord | null>(null);
  const [waReminderPhone, setWaReminderPhone] = useState<string>('');
  const [waReminderMessage, setWaReminderMessage] = useState<string>('');
  const [waReminderError, setWaReminderError] = useState<string | null>(null);

  const notify = (msg: string) => {
    if (onShowToast) onShowToast(msg);
  };

  const unifiedContacts = useMemo(
    () => buildUnifiedContacts({ customers, vendors, employees, moneyContacts }),
    [customers, vendors, employees, moneyContacts]
  );

  const personLedgers = useMemo(
    () =>
      buildPersonWiseLedger({
        moneyContacts,
        customers,
        vendors,
        employees,
        moneyLentRecords,
        moneyLentRepayments,
        cashFlow,
      }),
    [moneyContacts, customers, vendors, employees, moneyLentRecords, moneyLentRepayments, cashFlow]
  );

  const filteredLedgers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return personLedgers.filter(p => {
      if (contactTypeFilter !== 'all' && p.contactType !== contactTypeFilter) return false;
      if (q) {
        const hay = `${p.name} ${p.phone || ''} ${p.contactType}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [personLedgers, contactTypeFilter, searchQuery]);

  const openLoans = useMemo(
    () => moneyLentRecords.filter(l => l.status !== 'settled' && l.outstandingBalance > 0),
    [moneyLentRecords]
  );

  const filteredLoans = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return moneyLentRecords
      .filter(l => {
        if (loanStatusFilter === 'open' && (l.status === 'settled' || l.outstandingBalance <= 0)) return false;
        if (loanStatusFilter === 'settled' && l.status !== 'settled' && l.outstandingBalance > 0) return false;
        if (contactTypeFilter !== 'all' && l.contactType !== contactTypeFilter) return false;
        if (q) {
          const hay = `${l.personName} ${l.mobileNumber || ''} ${l.reason} ${l.notes || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.dateGiven || '').localeCompare(a.dateGiven || ''));
  }, [moneyLentRecords, loanStatusFilter, contactTypeFilter, searchQuery]);

  const kpis = useMemo(() => {
    const totalGiven = moneyLentRecords.reduce((s, l) => s + (Number(l.amountGiven) || 0), 0);
    const totalPrincipalReturned = moneyLentRecords.reduce((s, l) => s + (Number(l.totalPrincipalReturned) || 0), 0);
    const totalInterestReceived = moneyLentRecords.reduce((s, l) => s + (Number(l.totalInterestReceived) || 0), 0);
    const totalOutstanding = moneyLentRecords.reduce((s, l) => s + (Number(l.outstandingBalance) || 0), 0);
    return {
      totalGiven,
      totalPrincipalReturned,
      totalInterestReceived,
      totalOutstanding,
      activeLoanCount: openLoans.length,
    };
  }, [moneyLentRecords, openLoans]);

  const selectedReturnLoan = useMemo(
    () => moneyLentRecords.find(l => l.id === returnLoanId) || null,
    [moneyLentRecords, returnLoanId]
  );

  const viewingPerson = useMemo(
    () => (viewingPersonKey ? personLedgers.find(p => p.key === viewingPersonKey) || null : null),
    [personLedgers, viewingPersonKey]
  );

  // Handlers
  const handleOpenAddContact = () => {
    setEditingContactTarget(null);
    setContactName('');
    setContactPhone('');
    setContactAddress('');
    setContactType('friend');
    setContactNotes('');
    setContactErr(null);
    setIsAddContactOpen(true);
  };

  const handleOpenEditContact = (person: PersonLedgerSummary) => {
    setEditingContactTarget(person);
    setContactName(person.name || '');
    setContactPhone(person.phone || '');
    setContactAddress(person.address || '');
    setContactType(person.contactType || 'friend');
    setContactNotes(person.notes || '');
    setContactErr(null);
    setIsAddContactOpen(true);
  };

  const handleSaveContact = (e: React.FormEvent) => {
    e.preventDefault();
    setContactErr(null);
    const trimmedName = contactName.trim();
    if (!trimmedName) {
      setContactErr('Please enter a contact name.');
      return;
    }

    if (editingContactTarget) {
      const { contactId, contactSource } = editingContactTarget;
      if (contactId && contactSource === 'money_contact') {
        updateMoneyContact(contactId, {
          name: trimmedName,
          phone: contactPhone.trim() || undefined,
          address: contactAddress.trim() || undefined,
          contactType,
          notes: contactNotes.trim() || undefined,
        });
      } else if (contactId && contactSource === 'customer') {
        updateCustomer(contactId, {
          name: trimmedName,
          phone: contactPhone.trim(),
          address: contactAddress.trim() || undefined,
          details: contactNotes.trim() || undefined,
        });
      } else if (contactId && contactSource === 'vendor') {
        updateVendor(contactId, {
          name: trimmedName,
          phone: contactPhone.trim() || undefined,
          address: contactAddress.trim() || undefined,
          notes: contactNotes.trim() || undefined,
        });
      } else if (contactId && contactSource === 'employee') {
        updateEmployee(contactId, {
          name: trimmedName,
          phone: contactPhone.trim(),
        });
      } else {
        // Legacy unlinked contact: create saved MoneyContact
        addMoneyContact({
          name: trimmedName,
          phone: contactPhone.trim() || undefined,
          address: contactAddress.trim() || undefined,
          contactType,
          notes: contactNotes.trim() || undefined,
        });
      }
      notify(`Updated contact details for "${trimmedName}".`);
    } else {
      const created = addMoneyContact({
        name: trimmedName,
        phone: contactPhone.trim() || undefined,
        address: contactAddress.trim() || undefined,
        contactType,
        notes: contactNotes.trim() || undefined,
      });
      notify(`Saved contact "${created.name}" (${CONTACT_TYPE_LABELS[created.contactType]}).`);
    }

    setEditingContactTarget(null);
    setContactName('');
    setContactPhone('');
    setContactAddress('');
    setContactNotes('');
    setContactType('friend');
    setIsAddContactOpen(false);
  };

  const handleOpenEditLoan = (loan: MoneyLentRecord) => {
    setEditingLoan(loan);
    setEditLoanContactId(loan.contactId || '');
    const matchedUnified = loan.contactId ? unifiedContacts.find(c => c.id === loan.contactId) : undefined;
    setEditLoanContactSrc(matchedUnified?.source);
    setEditLoanPersonName(loan.personName || '');
    setEditLoanPhone(loan.mobileNumber || '');
    setEditLoanContactType(loan.contactType || 'friend');
    setEditLoanAmount(String(loan.amountGiven || ''));
    setEditLoanDate(loan.dateGiven || todayLocal());
    const modeChoice = loan.paymentModeChoice || paymentModeToChoice(loan.paymentMode);
    setEditLoanModeChoice(modeChoice);
    setEditLoanAccountType(loan.accountType || (loan.paymentMode === 'cash' ? 'cash' : 'bank'));
    setEditLoanBankId(loan.bankAccountId || bankAccounts[0]?.id || '');
    setEditLoanRef(loan.transactionRef || '');
    setEditLoanFrequency(loan.collectionFrequency || 'daily');
    setEditLoanDailyTarget(loan.dailyCollectionAmount ? String(loan.dailyCollectionAmount) : '');
    setEditLoanMethod(loan.collectionMethod || 'Daily Collection');
    setEditLoanStartDate(loan.expectedStartDate || loan.dateGiven || '');
    setEditLoanEndDate(loan.expectedEndDate || loan.expectedReturnDate || '');
    setEditLoanInterestType(loan.interestType || 'none');
    setEditLoanInterestRate(loan.interestRateOrAmount !== undefined ? String(loan.interestRateOrAmount) : '');
    setEditLoanReason(loan.reason || 'Friend Loan Given');
    setEditLoanNotes(loan.notes || '');
    setEditLoanConfirm(false);
    setEditLoanErr(null);
  };

  const handleSubmitEditLoan = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLoan) return;
    setEditLoanErr(null);

    const amt = Number(editLoanAmount);
    if (!amt || amt <= 0) {
      setEditLoanErr('Enter a valid loan amount greater than ₹0.');
      return;
    }
    if (!editLoanPersonName.trim()) {
      setEditLoanErr('Person name is required.');
      return;
    }

    const accCheck = validatePaymentAccountSelection({
      paymentModeChoice: editLoanModeChoice,
      accountType: editLoanAccountType,
      bankAccountId: editLoanBankId,
      bankAccounts,
      transactionRef: editLoanRef,
      requireReferenceForOther: true,
    });
    if (!accCheck.valid) {
      setEditLoanErr(accCheck.error || 'Select a valid source Cash or Bank account.');
      return;
    }

    if (!editLoanConfirm) {
      setEditLoanConfirm(true);
      return;
    }

    const res = updateLoanGiven({
      loanId: editingLoan.id,
      contactId: editLoanContactId || undefined,
      personName: editLoanPersonName.trim(),
      mobileNumber: editLoanPhone.trim() || undefined,
      contactType: editLoanContactType,
      amountGiven: amt,
      dateGiven: editLoanDate,
      paymentMode: mapChoiceToPaymentMode(editLoanModeChoice),
      paymentModeChoice: editLoanModeChoice,
      accountType: accCheck.resolvedAccountType,
      bankAccountId: accCheck.resolvedBankAccountId,
      bankAccountName: accCheck.resolvedBankName,
      transactionRef: editLoanRef.trim() || undefined,
      collectionFrequency: editLoanFrequency,
      dailyCollectionAmount: editLoanDailyTarget ? Number(editLoanDailyTarget) : null,
      collectionMethod: editLoanMethod.trim() || undefined,
      expectedStartDate: editLoanStartDate || undefined,
      expectedEndDate: editLoanEndDate || undefined,
      expectedReturnDate: editLoanEndDate || undefined,
      interestType: editLoanInterestType,
      interestRateOrAmount:
        editLoanInterestType === 'none'
          ? null
          : editLoanInterestRate
            ? Number(editLoanInterestRate)
            : null,
      reason: editLoanReason.trim() || editingLoan.reason,
      notes: editLoanNotes.trim() || undefined,
    });

    if (!res.success) {
      setEditLoanErr(res.error || 'Could not update loan details.');
      setEditLoanConfirm(false);
      return;
    }

    notify(`Updated loan details for ${editLoanPersonName.trim()} (remaining balance recalculated safely).`);
    setEditingLoan(null);
    setEditLoanConfirm(false);
  };

  const handleOpenEditRepayment = (rep: MoneyLentRepayment) => {
    setEditingRepayment(rep);
    setEditRepDate(rep.date || todayLocal());
    setEditRepPrincipal(String(rep.principalReturned ?? ''));
    setEditRepInterest(rep.interestReceived ? String(rep.interestReceived) : '');
    const choice = rep.paymentModeChoice || paymentModeToChoice(rep.paymentMode);
    setEditRepModeChoice(choice);
    setEditRepAccountType(rep.accountType || (rep.paymentMode === 'cash' ? 'cash' : 'bank'));
    setEditRepBankId(rep.bankAccountId || bankAccounts[0]?.id || '');
    setEditRepRef(rep.transactionRef || '');
    setEditRepNotes(rep.notes || '');
    setEditRepConfirm(false);
    setEditRepErr(null);
  };

  const handleSubmitEditRepayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRepayment) return;
    setEditRepErr(null);

    const prin = Number(editRepPrincipal) || 0;
    const intr = Number(editRepInterest) || 0;
    if (prin <= 0 && intr <= 0) {
      setEditRepErr('Collection amount must be greater than ₹0.');
      return;
    }

    const accCheck = validatePaymentAccountSelection({
      paymentModeChoice: editRepModeChoice,
      accountType: editRepAccountType,
      bankAccountId: editRepBankId,
      bankAccounts,
      transactionRef: editRepRef,
      requireReferenceForOther: true,
    });
    if (!accCheck.valid) {
      setEditRepErr(accCheck.error || 'Select a valid receiving Cash or Bank account.');
      return;
    }

    if (!editRepConfirm) {
      setEditRepConfirm(true);
      return;
    }

    const res = updateLoanRepayment({
      repaymentId: editingRepayment.id,
      date: editRepDate,
      principalReturned: prin,
      interestReceived: intr,
      paymentMode: mapChoiceToPaymentMode(editRepModeChoice),
      paymentModeChoice: editRepModeChoice,
      accountType: accCheck.resolvedAccountType,
      bankAccountId: accCheck.resolvedBankAccountId,
      bankAccountName: accCheck.resolvedBankName,
      transactionRef: editRepRef.trim() || undefined,
      notes: editRepNotes.trim() || undefined,
    });

    if (!res.success) {
      setEditRepErr(res.error || 'Could not update collection entry.');
      setEditRepConfirm(false);
      return;
    }

    notify(`Updated collection entry (${editRepDate}) — Money In & loan balance recalculated.`);
    setEditingRepayment(null);
    setEditRepConfirm(false);
  };

  const handleOpenGiveLoan = () => {
    setLoanErr(null);
    setLoanAmount('');
    setLoanDate(todayLocal());
    setLoanStartDate(todayLocal());
    setLoanExpectedReturn('');
    setLoanCollectionFrequency('daily');
    setLoanDailyTarget('500');
    setLoanCollectionMethod('Daily Collection');
    setLoanInterestType('none');
    setLoanInterestRate('');
    setLoanInterestAmount('');
    setLoanReason(loanReasonOptions[0] || 'Friend Loan Given');
    setLoanNotes('');
    setLoanRef('');
    setLoanModeChoice('upi');
    setLoanAccountType(bankAccounts.length > 0 ? 'bank' : 'cash');
    setLoanBankId(bankAccounts[0]?.id || '');
    setIsGiveLoanOpen(true);
  };

  const handleSubmitGiveLoan = (e: React.FormEvent) => {
    e.preventDefault();
    setLoanErr(null);
    const amt = Number(loanAmount);
    if (!amt || amt <= 0) {
      setLoanErr('Enter a valid loan amount greater than ₹0.');
      return;
    }

    const accCheck = validatePaymentAccountSelection({
      paymentModeChoice: loanModeChoice,
      accountType: loanAccountType,
      bankAccountId: loanBankId,
      bankAccounts,
      transactionRef: loanRef,
      requireReferenceForOther: true,
    });
    if (!accCheck.valid) {
      setLoanErr(accCheck.error || 'Select a valid Cash or Bank account.');
      return;
    }

    let resolvedContactId: string | undefined;
    let resolvedName = '';
    let resolvedPhone: string | undefined;
    let resolvedType: ContactType = directPersonType;

    if (loanContactMode === 'existing') {
      const found = unifiedContacts.find(c => c.id === selectedUnifiedId);
      if (!found) {
        setLoanErr('Please select a contact, or switch to Add New / Direct Name.');
        return;
      }
      resolvedContactId = found.id;
      resolvedName = found.name;
      resolvedPhone = found.phone;
      resolvedType = found.contactType;
    } else if (loanContactMode === 'new') {
      if (!directPersonName.trim()) {
        setLoanErr('Please enter the person name.');
        return;
      }
      const saved = addMoneyContact({
        name: directPersonName.trim(),
        phone: directPersonPhone.trim() || undefined,
        contactType: directPersonType,
      });
      resolvedContactId = saved.id;
      resolvedName = saved.name;
      resolvedPhone = saved.phone;
      resolvedType = saved.contactType;
    } else {
      if (!directPersonName.trim()) {
        setLoanErr('Please enter the person name.');
        return;
      }
      resolvedName = directPersonName.trim();
      resolvedPhone = directPersonPhone.trim() || undefined;
      resolvedType = directPersonType;
    }

    const res = recordLoanGiven({
      contactId: resolvedContactId,
      personName: resolvedName,
      mobileNumber: resolvedPhone,
      contactType: resolvedType,
      amountGiven: amt,
      dateGiven: loanDate,
      expectedReturnDate: loanExpectedReturn || undefined,
      collectionMethod: loanCollectionMethod.trim() || undefined,
      collectionFrequency: loanCollectionFrequency,
      dailyCollectionAmount: loanDailyTarget ? Number(loanDailyTarget) : undefined,
      expectedStartDate: loanStartDate || loanDate,
      expectedEndDate: loanExpectedReturn || undefined,
      interestType: loanInterestType,
      interestRateOrAmount:
        loanInterestType === 'interest' && loanInterestRate
          ? Number(loanInterestRate)
          : loanInterestType === 'manual' && loanInterestAmount
          ? Number(loanInterestAmount)
          : undefined,
      paymentMode: mapChoiceToPaymentMode(loanModeChoice),
      paymentModeChoice: loanModeChoice,
      accountType: accCheck.resolvedAccountType,
      bankAccountId: accCheck.resolvedBankAccountId,
      bankAccountName: accCheck.resolvedBankName,
      transactionRef: loanRef.trim() || undefined,
      reason: loanReason.trim() || 'Personal Loan Given',
      notes: loanNotes.trim() || undefined,
    });

    if (!res.success) {
      setLoanErr(res.error || 'Could not record loan given.');
      return;
    }

    notify(`Recorded ₹${amt.toLocaleString('en-IN')} loan given to ${resolvedName} (Loan Receivable).`);
    setIsGiveLoanOpen(false);
    setDirectPersonName('');
    setDirectPersonPhone('');
  };

  const getSuggestedCollectAmount = (loan: MoneyLentRecord | null): string => {
    if (!loan) return '';
    if (loan.dailyCollectionAmount && loan.dailyCollectionAmount > 0) {
      return String(round2(Math.min(loan.dailyCollectionAmount, loan.outstandingBalance)));
    }
    return String(loan.outstandingBalance);
  };

  const handleOpenReceiveReturn = (loan?: MoneyLentRecord) => {
    setReturnErr(null);
    const target = loan || openLoans[0] || null;
    setReturnLoanId(target?.id || '');
    setReturnPrincipal(getSuggestedCollectAmount(target));
    setReturnInterest('');
    setReturnDate(todayLocal());
    setReturnModeChoice('cash');
    setReturnAccountType('cash');
    setReturnBankId(bankAccounts[0]?.id || '');
    setReturnRef('');
    setReturnNotes('');
    setIsReturnModalOpen(true);
  };

  const handleOpenWhatsAppReminder = (loan: MoneyLentRecord, customTodaysCollection?: number) => {
    const today = todayLocal();
    const collectedToday = round2(
      moneyLentRepayments
        .filter(r => !r.isReversed && r.moneyLentId === loan.id && r.date === today)
        .reduce((sum, r) => sum + (Number(r.principalReturned) || 0), 0)
    );
    const displayToday =
      customTodaysCollection !== undefined
        ? customTodaysCollection
        : collectedToday > 0
          ? collectedToday
          : loan.dailyCollectionAmount || 0;
    setWaReminderLoan(loan);
    setWaReminderPhone(loan.mobileNumber || '');
    setWaReminderMessage(buildDailyCollectionWhatsAppMessage(loan, displayToday));
    setWaReminderError(null);
  };

  const handleSubmitLoanReturn = (e: React.FormEvent) => {
    e.preventDefault();
    setReturnErr(null);
    if (!returnLoanId) {
      setReturnErr('Please select an active loan.');
      return;
    }
    const prinAmt = Number(returnPrincipal) || 0;
    const intAmt = Number(returnInterest) || 0;
    if (prinAmt <= 0 && intAmt <= 0) {
      setReturnErr('Enter a principal returned amount or interest received greater than ₹0.');
      return;
    }

    const accCheck = validatePaymentAccountSelection({
      paymentModeChoice: returnModeChoice,
      accountType: returnAccountType,
      bankAccountId: returnBankId,
      bankAccounts,
      transactionRef: returnRef,
      requireReferenceForOther: true,
    });
    if (!accCheck.valid) {
      setReturnErr(accCheck.error || 'Please choose a valid receiving Cash or Bank account.');
      return;
    }

    const res = recordLoanReturn({
      moneyLentId: returnLoanId,
      principalReturned: prinAmt,
      interestReceived: intAmt,
      date: returnDate,
      paymentMode: mapChoiceToPaymentMode(returnModeChoice),
      paymentModeChoice: returnModeChoice,
      accountType: accCheck.resolvedAccountType,
      bankAccountId: accCheck.resolvedBankAccountId,
      bankAccountName: accCheck.resolvedBankName,
      transactionRef: returnRef.trim() || undefined,
      notes: returnNotes.trim() || undefined,
    });

    if (!res.success) {
      setReturnErr(res.error || 'Could not record loan repayment.');
      return;
    }

    const totalGot = prinAmt + intAmt;
    notify(
      `Recorded ₹${totalGot.toLocaleString('en-IN')} return from ${selectedReturnLoan?.personName || 'Contact'}` +
        (intAmt > 0 ? ` (Principal ₹${prinAmt.toLocaleString('en-IN')} + Interest ₹${intAmt.toLocaleString('en-IN')})` : '')
    );
    setIsReturnModalOpen(false);
  };

  const todayStr = todayLocal();

  return (
    <div className="space-y-4">
      {/* Header & Quick Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight flex items-center gap-2">
            <Users className="w-5 h-5 text-sky-500" />
            <span>Contacts, Personal Ledger & Money Lending</span>
          </h2>
          <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Track loans given to friends/relatives, repayments, personal transfers, and person-wise balances (strictly separated from operating expenses)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleOpenGiveLoan}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-sky-600 hover:bg-sky-700 rounded-xl shadow-sm cursor-pointer"
          >
            <HandCoins className="w-3.5 h-3.5" /> + Give Loan / Lend
          </button>
          <button
            type="button"
            onClick={() => handleOpenReceiveReturn()}
            disabled={openLoans.length === 0}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-xl shadow-sm cursor-pointer"
          >
            <ArrowDownLeft className="w-3.5 h-3.5" /> Receive Loan Return
          </button>
          <button
            type="button"
            onClick={handleOpenAddContact}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xl border cursor-pointer ${
              isDark
                ? 'border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5 text-purple-500" /> + New Contact
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className={`p-4 rounded-xl border ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
          <span className="text-[10px] font-bold uppercase text-sky-500">Outstanding Loan Receivable</span>
          <div className="mt-1.5 text-xl font-bold font-mono text-sky-600 dark:text-sky-400">
            ₹{kpis.totalOutstanding.toLocaleString('en-IN')}
          </div>
          <span className="text-[10px] text-slate-400">{kpis.activeLoanCount} active loan{kpis.activeLoanCount === 1 ? '' : 's'}</span>
        </div>
        <div className={`p-4 rounded-xl border ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
          <span className="text-[10px] font-bold uppercase text-slate-400">Total Money Lent</span>
          <div className="mt-1.5 text-xl font-bold font-mono">
            ₹{kpis.totalGiven.toLocaleString('en-IN')}
          </div>
          <span className="text-[10px] text-slate-400">{moneyLentRecords.length} record{moneyLentRecords.length === 1 ? '' : 's'}</span>
        </div>
        <div className={`p-4 rounded-xl border ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
          <span className="text-[10px] font-bold uppercase text-emerald-500">Principal Returned</span>
          <div className="mt-1.5 text-xl font-bold font-mono text-emerald-600">
            ₹{kpis.totalPrincipalReturned.toLocaleString('en-IN')}
          </div>
          <span className="text-[10px] text-slate-400">Not counted as income</span>
        </div>
        <div className={`p-4 rounded-xl border ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
          <span className="text-[10px] font-bold uppercase text-purple-500">Interest Earned</span>
          <div className="mt-1.5 text-xl font-bold font-mono text-purple-600">
            ₹{kpis.totalInterestReceived.toLocaleString('en-IN')}
          </div>
          <span className="text-[10px] text-slate-400">Recorded as income</span>
        </div>
        <div className={`p-4 rounded-xl border col-span-2 lg:col-span-1 ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
          <span className="text-[10px] font-bold uppercase text-slate-400">Saved Personal Contacts</span>
          <div className="mt-1.5 text-xl font-bold font-mono">
            {moneyContacts.length}
          </div>
          <span className="text-[10px] text-slate-400">{personLedgers.length} total contacts</span>
        </div>
      </div>

      {/* View Toggle + Contact Type Filter + Search */}
      <div className={`p-3 rounded-xl border flex flex-col md:flex-row md:items-center justify-between gap-3 ${
        isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
      }`}>
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setActiveView('ledger')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
              activeView === 'ledger'
                ? 'bg-blue-600 text-white'
                : isDark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-700'
            }`}
          >
            Contacts & Personal Ledger ({filteredLedgers.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveView('loans')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
              activeView === 'loans'
                ? 'bg-sky-600 text-white'
                : isDark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-700'
            }`}
          >
            Loans Given / Receivable ({moneyLentRecords.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border min-w-[180px] ${
            isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'
          }`}>
            <Search className="w-3.5 h-3.5 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name or mobile..."
              className="w-full text-xs bg-transparent focus:outline-none"
            />
          </div>

          <select
            value={contactTypeFilter}
            onChange={(e) => setContactTypeFilter(e.target.value as 'all' | ContactType)}
            className={`px-2.5 py-1.5 text-xs rounded-lg border font-medium ${
              isDark ? 'bg-slate-950 border-slate-800 text-slate-200' : 'bg-slate-50 border-slate-300 text-slate-700'
            }`}
          >
            <option value="all">All Contact Types</option>
            <option value="friend">Friend</option>
            <option value="relative">Relative</option>
            <option value="customer">Customer</option>
            <option value="vendor">Vendor</option>
            <option value="employee">Employee</option>
            <option value="other">Other</option>
          </select>

          {activeView === 'loans' && (
            <select
              value={loanStatusFilter}
              onChange={(e) => setLoanStatusFilter(e.target.value as 'all' | 'open' | 'settled')}
              className={`px-2.5 py-1.5 text-xs rounded-lg border font-medium ${
                isDark ? 'bg-slate-950 border-slate-800 text-slate-200' : 'bg-slate-50 border-slate-300 text-slate-700'
              }`}
            >
              <option value="open">Open / Outstanding</option>
              <option value="all">All Loans</option>
              <option value="settled">Returned / Settled</option>
            </select>
          )}
        </div>
      </div>

      {/* VIEW 1: PERSON-WISE LEDGER TABLE */}
      {activeView === 'ledger' && (
        <div className={`rounded-2xl border overflow-hidden ${
          isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-sm'
        }`}>
          <div className="overflow-x-auto scrollbar-thin">
            <table className="w-full text-left text-xs min-w-[780px]">
              <thead className={`uppercase text-[10px] font-bold tracking-wider border-b ${
                isDark ? 'bg-slate-950/60 text-slate-400 border-slate-800' : 'bg-slate-50 text-slate-600 border-slate-200'
              }`}>
                <tr>
                  <th className="py-3 px-4">Person / Contact</th>
                  <th className="py-3 px-3">Type</th>
                  <th className="py-3 px-3 text-right">Total Money Given</th>
                  <th className="py-3 px-3 text-right">Received Back</th>
                  <th className="py-3 px-3 text-right">Outstanding Loan</th>
                  <th className="py-3 px-3">Last Tx Date</th>
                  <th className="py-3 px-4 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${isDark ? 'divide-slate-800' : 'divide-slate-100'}`}>
                {filteredLedgers.map((person) => {
                  const personOpenLoan = person.activeLoans[0];
                  const isSavedContact = moneyContacts.some(c => c.id === person.contactId);
                  return (
                    <tr key={person.key} className={isDark ? 'hover:bg-slate-800/30' : 'hover:bg-slate-50'}>
                      <td className="py-3 px-4">
                        <div className="font-bold">{person.name}</div>
                        {person.phone && (
                          <div className="text-[10px] text-slate-400 font-mono flex items-center gap-1 mt-0.5">
                            <Phone className="w-2.5 h-2.5" /> {person.phone}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${CONTACT_TYPE_BADGE[person.contactType]}`}>
                          {CONTACT_TYPE_LABELS[person.contactType]}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold text-rose-600">
                        ₹{person.totalMoneyGiven.toLocaleString('en-IN')}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold text-emerald-600">
                        ₹{person.totalMoneyReceivedBack.toLocaleString('en-IN')}
                        {person.totalLoanInterestReceived > 0 && (
                          <span className="block text-[10px] font-normal text-purple-500">
                            (incl. ₹{person.totalLoanInterestReceived.toLocaleString('en-IN')} int.)
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold">
                        {person.outstandingLoanBalance > 0 ? (
                          <span className="text-sky-600 dark:text-sky-400">
                            ₹{person.outstandingLoanBalance.toLocaleString('en-IN')}
                          </span>
                        ) : (
                          <span className="text-slate-400 font-normal">₹0</span>
                        )}
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-500">
                        {person.lastTransactionDate || '—'}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <div className="flex items-center justify-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => setViewingPersonKey(person.key)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border flex items-center gap-1 cursor-pointer ${
                              isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            <History className="w-3 h-3 text-blue-500" /> Details ({person.history.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEditContact(person)}
                            title="Edit Contact Details"
                            className={`px-2 py-1 rounded-lg text-[11px] font-semibold border flex items-center gap-1 cursor-pointer ${
                              isDark ? 'border-slate-700 hover:bg-slate-800 text-indigo-300' : 'border-slate-200 hover:bg-slate-100 text-indigo-700'
                            }`}
                          >
                            <Edit2 className="w-3 h-3" /> Edit
                          </button>
                          {personOpenLoan && (
                            <button
                              type="button"
                              onClick={() => handleOpenReceiveReturn(personOpenLoan)}
                              className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                            >
                              Collect Money
                            </button>
                          )}
                          {canDelete && isSavedContact && person.history.length === 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                if (person.contactId) deleteMoneyContact(person.contactId);
                                notify(`Removed contact "${person.name}".`);
                              }}
                              className="p-1 rounded text-slate-400 hover:text-rose-500 cursor-pointer"
                              title="Delete unused contact"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredLedgers.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-400 text-xs">
                      No contacts or personal transactions match the current filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* VIEW 2: LOANS GIVEN / RECEIVABLE TABLE */}
      {activeView === 'loans' && (
        <div className={`rounded-2xl border overflow-hidden ${
          isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-sm'
        }`}>
          <div className="overflow-x-auto scrollbar-thin">
            <table className="w-full text-left text-xs min-w-[840px]">
              <thead className={`uppercase text-[10px] font-bold tracking-wider border-b ${
                isDark ? 'bg-slate-950/60 text-slate-400 border-slate-800' : 'bg-slate-50 text-slate-600 border-slate-200'
              }`}>
                <tr>
                  <th className="py-3 px-4">Borrower & Reason</th>
                  <th className="py-3 px-3">Date Given</th>
                  <th className="py-3 px-3">Expected Return</th>
                  <th className="py-3 px-3">Account</th>
                  <th className="py-3 px-3 text-right">Amount Given</th>
                  <th className="py-3 px-3 text-right">Repaid</th>
                  <th className="py-3 px-3 text-right">Outstanding</th>
                  <th className="py-3 px-3 text-center">Status</th>
                  <th className="py-3 px-4 text-center">Action</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${isDark ? 'divide-slate-800' : 'divide-slate-100'}`}>
                {filteredLoans.map((loan) => {
                  const isOverdue =
                    loan.status !== 'settled' &&
                    loan.expectedReturnDate &&
                    loan.expectedReturnDate < todayStr;
                  const isPartial = loan.status === 'active' && loan.totalPrincipalReturned > 0;
                  return (
                    <tr key={loan.id} className={isDark ? 'hover:bg-slate-800/30' : 'hover:bg-slate-50'}>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold">{loan.personName}</span>
                          <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${CONTACT_TYPE_BADGE[loan.contactType]}`}>
                            {CONTACT_TYPE_LABELS[loan.contactType]}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5 flex flex-wrap items-center gap-1.5">
                          <span>{loan.reason}</span>
                          {loan.dailyCollectionAmount && loan.dailyCollectionAmount > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 font-mono font-bold text-[10px]">
                              {loan.collectionFrequency === 'weekly'
                                ? 'Weekly'
                                : loan.collectionFrequency === 'monthly'
                                  ? 'Monthly'
                                  : loan.collectionFrequency === 'custom'
                                    ? 'Target'
                                    : 'Daily'}{' '}
                              ₹{loan.dailyCollectionAmount.toLocaleString('en-IN')}
                            </span>
                          )}
                          {loan.interestType !== 'none' && (
                            <span className="text-purple-500 font-semibold">
                              · {loan.interestType === 'interest' && loan.interestRateOrAmount
                                ? `${loan.interestRateOrAmount}% Interest`
                                : loan.interestRateOrAmount
                                ? `₹${loan.interestRateOrAmount} Interest`
                                : 'Manual Interest'}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-500">{loan.dateGiven}</td>
                      <td className="py-3 px-3 font-mono">
                        {loan.expectedReturnDate ? (
                          <span className={isOverdue ? 'text-rose-500 font-bold' : 'text-slate-500'}>
                            {loan.expectedReturnDate} {isOverdue ? '(Overdue)' : ''}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-[11px]">
                        {formatAccountLabel(loan.accountType, loan.bankAccountId, bankAccounts, loan.paymentMode)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold">
                        ₹{loan.amountGiven.toLocaleString('en-IN')}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-emerald-600 font-semibold">
                        ₹{loan.totalPrincipalReturned.toLocaleString('en-IN')}
                        {loan.totalInterestReceived > 0 && (
                          <span className="block text-[10px] text-purple-500">+₹{loan.totalInterestReceived.toLocaleString('en-IN')} int</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold text-sky-600 dark:text-sky-400">
                        ₹{loan.outstandingBalance.toLocaleString('en-IN')}
                      </td>
                      <td className="py-3 px-3 text-center">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          loan.status === 'settled'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                            : isPartial
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                            : 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300'
                        }`}>
                          {loan.status === 'settled' ? 'Settled' : isPartial ? 'Partial' : 'Active'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-center">
                        <div className="flex items-center justify-center gap-1.5 flex-wrap">
                          {loan.status !== 'settled' && loan.outstandingBalance > 0 ? (
                            <button
                              type="button"
                              onClick={() => handleOpenReceiveReturn(loan)}
                              className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer whitespace-nowrap"
                            >
                              Collect Money
                            </button>
                          ) : (
                            <span className="text-[10px] text-emerald-500 font-semibold inline-flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" /> Settled
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => handleOpenEditLoan(loan)}
                            title="Edit Loan Details"
                            className={`px-2 py-1 rounded-lg text-[11px] font-semibold border inline-flex items-center gap-1 cursor-pointer ${
                              isDark ? 'border-slate-700 hover:bg-slate-800 text-indigo-300' : 'border-slate-200 hover:bg-slate-100 text-indigo-700'
                            }`}
                          >
                            <Edit2 className="w-3 h-3" /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setLedgerLoanId(loan.id)}
                            title="Daily Collection Ledger"
                            className={`px-2 py-1 rounded-lg text-[11px] font-semibold border inline-flex items-center gap-1 cursor-pointer ${
                              isDark ? 'border-slate-700 hover:bg-slate-800 text-slate-200' : 'border-slate-200 hover:bg-slate-100 text-slate-700'
                            }`}
                          >
                            <BookOpen className="w-3 h-3 text-sky-500" /> Ledger
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenWhatsAppReminder(loan)}
                            title="WhatsApp Collection Reminder / Statement"
                            className="p-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/50 text-emerald-600 dark:text-emerald-400 cursor-pointer"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredLoans.length === 0 && (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-slate-400 text-xs">
                      No loans given records found. Click "+ Give Loan / Lend" to record money lent.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MODAL A: ADD / EDIT CONTACT */}
      {isAddContactOpen && (
        <div className="sgs-modal-backdrop">
          <div className={`sgs-modal-sheet sm:max-w-md block p-5 space-y-4 ${
            isDark ? 'bg-slate-900 border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'
          }`}>
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-bold flex items-center gap-2">
                {editingContactTarget ? (
                  <>
                    <Edit2 className="w-4 h-4 text-indigo-500" /> Edit Contact Details
                  </>
                ) : (
                  <>
                    <UserPlus className="w-4 h-4 text-purple-500" /> Add Personal / Business Contact
                  </>
                )}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setIsAddContactOpen(false);
                  setEditingContactTarget(null);
                }}
                className="text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveContact} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Contact Name *</label>
                <input
                  type="text"
                  required
                  value={contactName}
                  onChange={e => setContactName(e.target.value)}
                  placeholder="e.g. Karthik / Ramesh Uncle"
                  className={`w-full rounded-xl px-3 py-2 border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Mobile Number</label>
                  <input
                    type="tel"
                    value={contactPhone}
                    onChange={e => setContactPhone(e.target.value)}
                    placeholder="10-digit mobile"
                    className={`w-full rounded-xl px-3 py-2 border font-mono ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Contact Type *</label>
                  <select
                    value={contactType}
                    onChange={e => setContactType(e.target.value as ContactType)}
                    disabled={editingContactTarget?.contactSource === 'customer' || editingContactTarget?.contactSource === 'vendor' || editingContactTarget?.contactSource === 'employee'}
                    className={`w-full rounded-xl px-3 py-2 border font-semibold disabled:opacity-60 ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                  >
                    <option value="friend">Friend</option>
                    <option value="relative">Relative</option>
                    <option value="customer">Customer</option>
                    <option value="vendor">Vendor</option>
                    <option value="employee">Employee</option>
                    <option value="other">Other</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Address (Optional)</label>
                <input
                  type="text"
                  value={contactAddress}
                  onChange={e => setContactAddress(e.target.value)}
                  placeholder="Street, area or city"
                  className={`w-full rounded-xl px-3 py-2 border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                />
              </div>
              <div>
                <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Notes (Optional)</label>
                <input
                  type="text"
                  value={contactNotes}
                  onChange={e => setContactNotes(e.target.value)}
                  placeholder="Relationship or details"
                  className={`w-full rounded-xl px-3 py-2 border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                />
              </div>
              {editingContactTarget && (
                <p className="text-[11px] text-slate-400">
                  Existing contact ID and historical transaction amounts/references will be preserved.
                </p>
              )}
              {contactErr && (
                <div className="p-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-500 font-semibold">{contactErr}</div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsAddContactOpen(false);
                    setEditingContactTarget(null);
                  }}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold cursor-pointer">
                  {editingContactTarget ? 'Save Changes' : 'Save Contact'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL B: GIVE LOAN / MONEY LENT */}
      {isGiveLoanOpen && (
        <div className="sgs-modal-backdrop">
          <div className={`sgs-modal-sheet sm:max-w-lg block overflow-y-auto p-5 space-y-4 ${
            isDark ? 'bg-slate-900 border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'
          }`}>
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold flex items-center gap-2 text-sky-600 dark:text-sky-400">
                  <HandCoins className="w-5 h-5" /> Record Loan Given / Money Lent
                </h3>
                <p className="text-[11px] text-slate-400">Tracked as Loan Receivable — excluded from business operating expenses</p>
              </div>
              <button type="button" onClick={() => setIsGiveLoanOpen(false)} className="text-slate-400 hover:text-slate-200 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitGiveLoan} className="space-y-3.5 text-xs">
              {/* Contact mode selector */}
              <div>
                <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1.5">Money Given To *</label>
                <div className="grid grid-cols-3 gap-1.5 mb-2">
                  {[
                    { id: 'existing', label: 'Existing Contact' },
                    { id: 'new', label: '+ Add & Save Contact' },
                    { id: 'direct', label: 'Direct Name' },
                  ].map(m => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setLoanContactMode(m.id as 'existing' | 'new' | 'direct')}
                      className={`py-1.5 px-2 rounded-lg text-[11px] font-bold border cursor-pointer ${
                        loanContactMode === m.id
                          ? 'bg-sky-600 text-white border-sky-600'
                          : isDark ? 'bg-slate-950 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-300 text-slate-700'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                {loanContactMode === 'existing' ? (
                  <SearchableContactPicker
                    contacts={unifiedContacts}
                    selectedContactId={selectedUnifiedId}
                    selectedSource={selectedUnifiedSource}
                    placeholder="Search friend, relative, customer, vendor, employee, or phone..."
                    onSelect={(c) => {
                      setSelectedUnifiedId(c?.id || '');
                      setSelectedUnifiedSource(c?.source);
                    }}
                    onAddNewContact={(q) => {
                      setLoanContactMode('new');
                      if (q) setDirectPersonName(q);
                    }}
                  />
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="text"
                      required
                      value={directPersonName}
                      onChange={e => setDirectPersonName(e.target.value)}
                      placeholder="Person Name *"
                      className={`rounded-xl px-3 py-2 border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                    />
                    <input
                      type="tel"
                      value={directPersonPhone}
                      onChange={e => setDirectPersonPhone(e.target.value)}
                      placeholder="Mobile (Optional)"
                      className={`rounded-xl px-3 py-2 border font-mono ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                    />
                    <select
                      value={directPersonType}
                      onChange={e => setDirectPersonType(e.target.value as ContactType)}
                      className={`rounded-xl px-3 py-2 border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                    >
                      <option value="friend">Friend</option>
                      <option value="relative">Relative</option>
                      <option value="customer">Customer</option>
                      <option value="vendor">Vendor</option>
                      <option value="employee">Employee</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Amount Given (₹) *</label>
                  <input
                    type="number"
                    required
                    min="1"
                    step="0.01"
                    value={loanAmount}
                    onChange={e => setLoanAmount(e.target.value)}
                    placeholder="e.g. 10000"
                    className={`w-full rounded-xl px-3 py-2 border font-mono font-bold text-sm text-sky-600 ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Date Given *</label>
                  <input
                    type="date"
                    required
                    value={loanDate}
                    onChange={e => setLoanDate(e.target.value)}
                    className={`w-full rounded-xl px-3 py-2 border font-mono ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                  />
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Expected End Date</label>
                  <input
                    type="date"
                    value={loanExpectedReturn}
                    onChange={e => setLoanExpectedReturn(e.target.value)}
                    className={`w-full rounded-xl px-3 py-2 border font-mono ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                  />
                </div>
              </div>

              {/* Daily / Periodic Collection Schedule */}
              <div className={`p-3 rounded-xl border space-y-2.5 ${
                isDark ? 'bg-emerald-950/20 border-emerald-900/50' : 'bg-emerald-50/60 border-emerald-200'
              }`}>
                <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 uppercase">
                  Daily Collection Plan (Optional)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block font-bold text-slate-500 uppercase text-[10px] mb-1">Collection Frequency</label>
                    <select
                      value={loanCollectionFrequency}
                      onChange={e => setLoanCollectionFrequency(e.target.value as LendingCollectionFrequency)}
                      className={`w-full rounded-lg px-2.5 py-1.5 border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-white border-slate-300'}`}
                    >
                      <option value="daily">Daily Collection</option>
                      <option value="weekly">Weekly Collection</option>
                      <option value="monthly">Monthly Collection</option>
                      <option value="custom">Custom / Flexible</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold text-slate-500 uppercase text-[10px] mb-1">Daily Collection Target (₹)</label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={loanDailyTarget}
                      onChange={e => setLoanDailyTarget(e.target.value)}
                      placeholder="e.g. 500"
                      className={`w-full rounded-lg px-2.5 py-1.5 border font-mono font-bold text-emerald-600 ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-white border-slate-300'}`}
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-500 uppercase text-[10px] mb-1">Start Date</label>
                    <input
                      type="date"
                      value={loanStartDate}
                      onChange={e => setLoanStartDate(e.target.value)}
                      className={`w-full rounded-lg px-2.5 py-1.5 border font-mono ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-white border-slate-300'}`}
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] font-semibold text-slate-500">Quick Daily Amount:</span>
                    {[100, 200, 500, 1000].map(preset => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setLoanDailyTarget(String(preset))}
                        className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border cursor-pointer ${
                          loanDailyTarget === String(preset)
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : isDark ? 'bg-slate-900 border-slate-700 text-slate-300' : 'bg-white border-slate-300 text-slate-700'
                        }`}
                      >
                        ₹{preset}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={loanCollectionMethod}
                    onChange={e => setLoanCollectionMethod(e.target.value)}
                    placeholder="Collection method (e.g. Daily Visit / UPI)"
                    className={`rounded-lg px-2.5 py-1 text-[11px] border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-white border-slate-300'}`}
                  />
                </div>
              </div>

              <PaymentAccountSelector
                paymentModeChoice={loanModeChoice}
                onChangePaymentModeChoice={setLoanModeChoice}
                accountType={loanAccountType}
                onChangeAccountType={setLoanAccountType}
                bankAccountId={loanBankId}
                onChangeBankAccountId={setLoanBankId}
                transactionRef={loanRef}
                onChangeTransactionRef={setLoanRef}
                bankAccounts={bankAccounts}
                isDark={isDark}
                labelPrefix="Pay Loan From"
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Reason *</label>
                  <select
                    value={loanReason}
                    onChange={e => setLoanReason(e.target.value)}
                    className={`w-full rounded-xl px-3 py-2 border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                  >
                    {loanReasonOptions.map(r => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Interest Type</label>
                  <select
                    value={loanInterestType}
                    onChange={e => setLoanInterestType(e.target.value as LendingInterestType)}
                    className={`w-full rounded-xl px-3 py-2 border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                  >
                    <option value="none">No Interest</option>
                    <option value="interest">Interest (%)</option>
                    <option value="manual">Manual Interest Amount</option>
                  </select>
                </div>
              </div>

              {loanInterestType !== 'none' && (
                <div className="grid grid-cols-2 gap-3">
                  {loanInterestType === 'interest' && (
                    <div>
                      <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Interest Rate (%)</label>
                      <input
                        type="number"
                        min="0"
                        step="0.1"
                        value={loanInterestRate}
                        onChange={e => setLoanInterestRate(e.target.value)}
                        placeholder="e.g. 2"
                        className={`w-full rounded-xl px-3 py-2 border font-mono ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                      />
                    </div>
                  )}
                  <div>
                    <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Expected Interest (₹)</label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={loanInterestAmount}
                      onChange={e => setLoanInterestAmount(e.target.value)}
                      placeholder="Optional"
                      className={`w-full rounded-xl px-3 py-2 border font-mono ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Notes</label>
                <input
                  type="text"
                  value={loanNotes}
                  onChange={e => setLoanNotes(e.target.value)}
                  placeholder="Optional remarks or return commitment"
                  className={`w-full rounded-xl px-3 py-2 border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                />
              </div>

              {loanErr && (
                <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-500 font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" /> {loanErr}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button type="button" onClick={() => setIsGiveLoanOpen(false)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold cursor-pointer">
                  Save Loan Given
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL C: RECEIVE LOAN RETURN */}
      {isReturnModalOpen && (
        <div className="sgs-modal-backdrop">
          <div className={`sgs-modal-sheet sm:max-w-lg block overflow-y-auto p-5 space-y-4 ${
            isDark ? 'bg-slate-900 border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'
          }`}>
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold flex items-center gap-2 text-emerald-600">
                  <ArrowDownLeft className="w-5 h-5" /> Collect Money / Loan Return (Money In)
                </h3>
                <p className="text-[11px] text-slate-400">
                  Daily target auto-fills and is fully editable. Principal reduces Loan Receivable (not income). Optional interest is recorded separately as income.
                </p>
              </div>
              <button type="button" onClick={() => setIsReturnModalOpen(false)} className="text-slate-400 hover:text-slate-200 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitLoanReturn} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Select Active Loan *</label>
                <select
                  value={returnLoanId}
                  onChange={e => {
                    const id = e.target.value;
                    setReturnLoanId(id);
                    const found = moneyLentRecords.find(l => l.id === id) || null;
                    setReturnPrincipal(getSuggestedCollectAmount(found));
                  }}
                  className={`w-full rounded-xl px-3 py-2 border font-semibold ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                >
                  <option value="">-- Choose Person / Loan --</option>
                  {openLoans.map(l => (
                    <option key={l.id} value={l.id}>
                      {l.personName} ({CONTACT_TYPE_LABELS[l.contactType]}) — Remaining: ₹{l.outstandingBalance.toLocaleString('en-IN')}
                      {l.dailyCollectionAmount ? ` · Daily ₹${l.dailyCollectionAmount.toLocaleString('en-IN')}` : ''}
                    </option>
                  ))}
                </select>
              </div>

              {selectedReturnLoan && (
                <div className="space-y-2">
                  <div className={`p-3 rounded-xl border grid grid-cols-3 gap-2 text-center ${
                    isDark ? 'bg-slate-950 border-slate-800' : 'bg-sky-50 border-sky-200'
                  }`}>
                    <div>
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">Original Loan</span>
                      <span className="font-mono font-bold">₹{selectedReturnLoan.amountGiven.toLocaleString('en-IN')}</span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase font-bold text-emerald-500 block">Total Collected</span>
                      <span className="font-mono font-bold text-emerald-600">₹{selectedReturnLoan.totalPrincipalReturned.toLocaleString('en-IN')}</span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase font-bold text-sky-500 block">Remaining</span>
                      <span className="font-mono font-bold text-sky-600 dark:text-sky-400">₹{selectedReturnLoan.outstandingBalance.toLocaleString('en-IN')}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] font-semibold text-slate-500">Quick Amount:</span>
                    {selectedReturnLoan.dailyCollectionAmount && selectedReturnLoan.dailyCollectionAmount > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setReturnPrincipal(
                            String(round2(Math.min(selectedReturnLoan.dailyCollectionAmount!, selectedReturnLoan.outstandingBalance)))
                          )
                        }
                        className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-mono font-bold cursor-pointer"
                      >
                        Daily ₹{selectedReturnLoan.dailyCollectionAmount.toLocaleString('en-IN')}
                      </button>
                    )}
                    {[100, 200, 500, 1000]
                      .filter(v => v <= selectedReturnLoan.outstandingBalance)
                      .map(v => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => setReturnPrincipal(String(v))}
                          className={`px-2 py-0.5 rounded border text-[10px] font-mono font-bold cursor-pointer ${
                            isDark ? 'bg-slate-950 border-slate-700 text-slate-200' : 'bg-white border-slate-300 text-slate-700'
                          }`}
                        >
                          ₹{v}
                        </button>
                      ))}
                    <button
                      type="button"
                      onClick={() => setReturnPrincipal(String(selectedReturnLoan.outstandingBalance))}
                      className="px-2 py-0.5 rounded border border-sky-400 text-sky-600 dark:text-sky-400 text-[10px] font-mono font-bold cursor-pointer"
                    >
                      Full ₹{selectedReturnLoan.outstandingBalance.toLocaleString('en-IN')}
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Amount Collected (₹) *</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    max={selectedReturnLoan?.outstandingBalance}
                    value={returnPrincipal}
                    onChange={e => setReturnPrincipal(e.target.value)}
                    placeholder="e.g. 500"
                    className={`w-full rounded-xl px-3 py-2 border font-mono font-bold text-emerald-600 ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Interest Received (₹)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={returnInterest}
                    onChange={e => setReturnInterest(e.target.value)}
                    placeholder="0 (Optional)"
                    className={`w-full rounded-xl px-3 py-2 border font-mono font-bold text-purple-600 ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Return Date *</label>
                  <input
                    type="date"
                    required
                    value={returnDate}
                    onChange={e => setReturnDate(e.target.value)}
                    className={`w-full rounded-xl px-3 py-2 border font-mono ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                  />
                </div>
              </div>

              <PaymentAccountSelector
                paymentModeChoice={returnModeChoice}
                onChangePaymentModeChoice={setReturnModeChoice}
                accountType={returnAccountType}
                onChangeAccountType={setReturnAccountType}
                bankAccountId={returnBankId}
                onChangeBankAccountId={setReturnBankId}
                transactionRef={returnRef}
                onChangeTransactionRef={setReturnRef}
                bankAccounts={bankAccounts}
                isDark={isDark}
                labelPrefix="Receive Into Account"
              />

              <div>
                <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Notes</label>
                <input
                  type="text"
                  value={returnNotes}
                  onChange={e => setReturnNotes(e.target.value)}
                  placeholder="Optional repayment remarks"
                  className={`w-full rounded-xl px-3 py-2 border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                />
              </div>

              {returnErr && (
                <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-500 font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" /> {returnErr}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button type="button" onClick={() => setIsReturnModalOpen(false)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer">
                  Save Loan Return
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL D: CONTACT & LOAN DETAIL VIEW */}
      {viewingPerson && (() => {
        const primaryTargetLoan = viewingPerson.activeLoans[0] || viewingPerson.allLoans[0];
        const totalDailyTarget = viewingPerson.activeLoans.reduce(
          (sum, l) => sum + (Number(l.dailyCollectionAmount) || 0),
          0
        );
        return (
          <div className="sgs-modal-backdrop">
            <div className={`sgs-modal-sheet sm:max-w-3xl animate-in fade-in zoom-in-95 duration-150 ${
              isDark ? 'bg-slate-900 border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'
            }`}>
              <div className={`px-5 py-4 border-b flex flex-wrap items-start justify-between gap-3 shrink-0 ${
                isDark ? 'border-slate-800' : 'border-slate-200'
              }`}>
                <div className="space-y-1">
                  <h3 className="text-base font-bold flex items-center gap-2 flex-wrap">
                    <span>{viewingPerson.name}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${CONTACT_TYPE_BADGE[viewingPerson.contactType]}`}>
                      {CONTACT_TYPE_LABELS[viewingPerson.contactType]}
                    </span>
                  </h3>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                    <span className="inline-flex items-center gap-1 font-mono">
                      <Phone className="w-3 h-3" /> {viewingPerson.phone || 'No mobile number'}
                    </span>
                    {viewingPerson.address && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-rose-400" /> {viewingPerson.address}
                      </span>
                    )}
                  </div>
                  {viewingPerson.notes && (
                    <p className="text-[11px] italic text-slate-400">"{viewingPerson.notes}"</p>
                  )}
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => handleOpenEditContact(viewingPerson)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border inline-flex items-center gap-1 cursor-pointer ${
                      isDark ? 'border-slate-700 hover:bg-slate-800 text-indigo-300' : 'border-slate-300 hover:bg-slate-100 text-indigo-700'
                    }`}
                  >
                    <Edit2 className="w-3.5 h-3.5" /> Edit Contact
                  </button>
                  {primaryTargetLoan && primaryTargetLoan.status !== 'settled' && (
                    <button
                      type="button"
                      onClick={() => handleOpenReceiveReturn(primaryTargetLoan)}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1 cursor-pointer"
                    >
                      <ArrowDownLeft className="w-3.5 h-3.5" /> Collect Money
                    </button>
                  )}
                  <button type="button" onClick={() => setViewingPersonKey(null)} className="text-slate-400 hover:text-slate-200 cursor-pointer p-1">
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1 text-xs">
                {/* Summary Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
                  <div className={`p-3 rounded-xl border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Total Loan Given</span>
                    <span className="text-sm font-mono font-bold text-rose-600">
                      ₹{viewingPerson.totalLoanGiven.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div className={`p-3 rounded-xl border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-emerald-50 border-emerald-200'}`}>
                    <span className="text-[10px] uppercase font-bold text-emerald-500 block">Total Collected</span>
                    <span className="text-sm font-mono font-bold text-emerald-600">
                      ₹{viewingPerson.totalLoanPrincipalReturned.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div className={`p-3 rounded-xl border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-sky-50 border-sky-200'}`}>
                    <span className="text-[10px] uppercase font-bold text-sky-500 block">Remaining Balance</span>
                    <span className="text-sm font-mono font-bold text-sky-600 dark:text-sky-400">
                      ₹{viewingPerson.outstandingLoanBalance.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div className={`p-3 rounded-xl border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-purple-50 border-purple-200'}`}>
                    <span className="text-[10px] uppercase font-bold text-purple-500 block">Collection Target</span>
                    <span className="text-sm font-mono font-bold text-purple-600">
                      {totalDailyTarget > 0 ? `₹${totalDailyTarget.toLocaleString('en-IN')}` : '—'}
                    </span>
                  </div>
                </div>

                {/* Loans List for this Contact */}
                {viewingPerson.allLoans.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Loans ({viewingPerson.allLoans.length})
                    </h4>
                    <div className="space-y-2">
                      {viewingPerson.allLoans.map(loan => (
                        <div
                          key={loan.id}
                          className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                            isDark ? 'bg-slate-950/70 border-slate-800' : 'bg-slate-50 border-slate-200'
                          }`}
                        >
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold">₹{loan.amountGiven.toLocaleString('en-IN')}</span>
                              <span className="text-[11px] text-slate-400 font-mono">Given {loan.dateGiven}</span>
                              <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                                loan.status === 'settled'
                                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                                  : 'bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300'
                              }`}>
                                {loan.status}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              Collected: <strong className="text-emerald-600">₹{loan.totalPrincipalReturned.toLocaleString('en-IN')}</strong>
                              {' · '}Remaining: <strong className="text-sky-600">₹{loan.outstandingBalance.toLocaleString('en-IN')}</strong>
                              {loan.dailyCollectionAmount ? ` · Target ₹${loan.dailyCollectionAmount.toLocaleString('en-IN')}/${loan.collectionFrequency || 'daily'}` : ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <button
                              type="button"
                              onClick={() => handleOpenEditLoan(loan)}
                              className={`px-2 py-1 rounded-lg text-[11px] font-semibold border inline-flex items-center gap-1 cursor-pointer ${
                                isDark ? 'border-slate-700 hover:bg-slate-800 text-indigo-300' : 'border-slate-300 hover:bg-white text-indigo-700'
                              }`}
                            >
                              <Edit2 className="w-3 h-3" /> Edit Loan
                            </button>
                            <button
                              type="button"
                              onClick={() => setLedgerLoanId(loan.id)}
                              className={`px-2 py-1 rounded-lg text-[11px] font-semibold border inline-flex items-center gap-1 cursor-pointer ${
                                isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-300 hover:bg-white'
                              }`}
                            >
                              <BookOpen className="w-3 h-3 text-sky-500" /> Ledger
                            </button>
                            {loan.status !== 'settled' && loan.outstandingBalance > 0 && (
                              <button
                                type="button"
                                onClick={() => handleOpenReceiveReturn(loan)}
                                className="px-2 py-1 rounded-lg text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                              >
                                Collect
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Complete Collection & Transaction History */}
                <div className="space-y-1.5">
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Collection &amp; Transaction History ({viewingPerson.history.length})
                  </h4>
                  <div className={`rounded-xl border overflow-x-auto ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
                    <table className="w-full text-left text-xs min-w-[540px]">
                      <thead className={`uppercase text-[10px] font-bold border-b ${
                        isDark ? 'bg-slate-950 text-slate-400 border-slate-800' : 'bg-slate-50 text-slate-600 border-slate-200'
                      }`}>
                        <tr>
                          <th className="py-2 px-3">Date</th>
                          <th className="py-2 px-3">Direction &amp; Reason</th>
                          <th className="py-2 px-3">Account</th>
                          <th className="py-2 px-3 text-right">Amount</th>
                          <th className="py-2 px-3 text-center">Actions</th>
                        </tr>
                      </thead>
                      <tbody className={`divide-y ${isDark ? 'divide-slate-800' : 'divide-slate-100'}`}>
                        {viewingPerson.history.map((h) => {
                          const repRecord = h.kind === 'loan_return'
                            ? moneyLentRepayments.find(r => r.id === h.id)
                            : undefined;
                          const loanRecord = h.kind === 'loan_given'
                            ? moneyLentRecords.find(l => l.id === h.id)
                            : undefined;
                          return (
                            <tr key={h.id}>
                              <td className="py-2 px-3 font-mono text-slate-500 whitespace-nowrap">{h.date}</td>
                              <td className="py-2 px-3">
                                <div className="flex items-center gap-1.5 font-semibold">
                                  {h.direction === 'out' ? (
                                    <ArrowUpRight className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                                  ) : (
                                    <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                                  )}
                                  <span>{h.reason || h.title}</span>
                                </div>
                                {h.notes && <p className="text-[10px] text-slate-400 mt-0.5">{h.notes}</p>}
                              </td>
                              <td className="py-2 px-3 text-[11px] whitespace-nowrap">
                                <span className="inline-flex items-center gap-1">
                                  {h.accountType === 'cash' ? <Coins className="w-3 h-3 text-amber-500" /> : <Landmark className="w-3 h-3 text-blue-500" />}
                                  {formatAccountLabel(h.accountType, h.bankAccountId, bankAccounts, h.paymentMode)}
                                </span>
                              </td>
                              <td className={`py-2 px-3 text-right font-mono font-bold whitespace-nowrap ${
                                h.direction === 'out' ? 'text-rose-600' : 'text-emerald-600'
                              }`}>
                                {h.direction === 'out' ? '-' : '+'}₹{h.amount.toLocaleString('en-IN')}
                              </td>
                              <td className="py-2 px-3 text-center whitespace-nowrap">
                                {repRecord ? (
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => setViewingRepaymentId(repRecord.id)}
                                      className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 text-sky-500 cursor-pointer"
                                      title="View Collection Details"
                                    >
                                      <Eye className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleOpenEditRepayment(repRecord)}
                                      className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 text-indigo-500 cursor-pointer"
                                      title="Edit Collection Entry"
                                    >
                                      <Edit2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                ) : loanRecord ? (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenEditLoan(loanRecord)}
                                    className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 text-indigo-500 cursor-pointer"
                                    title="Edit Loan Details"
                                  >
                                    <Edit2 className="w-3.5 h-3.5" />
                                  </button>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                        {viewingPerson.history.length === 0 && (
                          <tr>
                            <td colSpan={5} className="py-6 text-center text-slate-400 italic">
                              No payment transactions recorded yet for this contact.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              <div className={`px-5 py-3 border-t flex justify-end shrink-0 ${
                isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'
              }`}>
                <button
                  type="button"
                  onClick={() => setViewingPersonKey(null)}
                  className="px-4 py-1.5 rounded-lg bg-slate-800 text-white text-xs font-bold cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODAL E: DAILY COLLECTION LEDGER FOR A SPECIFIC LOAN */}
      {ledgerLoanId && (() => {
        const loan = moneyLentRecords.find(l => l.id === ledgerLoanId);
        if (!loan) return null;
        const loanRepayments = moneyLentRepayments
          .filter(r => !r.isReversed && r.moneyLentId === loan.id)
          .sort((a, b) => (b.date + (b.createdAt || '')).localeCompare(a.date + (a.createdAt || '')));
        return (
          <div className="sgs-modal-backdrop">
            <div className={`sgs-modal-sheet sm:max-w-4xl animate-in fade-in zoom-in-95 duration-150 ${
              isDark ? 'bg-slate-900 border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'
            }`}>
              <div className={`px-5 py-4 border-b flex items-center justify-between gap-2 shrink-0 ${
                isDark ? 'border-slate-800' : 'border-slate-200'
              }`}>
                <div>
                  <h3 className="text-base font-bold flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-sky-500" />
                    Daily Collection Ledger — {loan.personName}
                  </h3>
                  <p className="text-xs text-slate-400">
                    Loan Given: {loan.dateGiven}
                    {loan.dailyCollectionAmount ? ` · Target: ₹${loan.dailyCollectionAmount.toLocaleString('en-IN')}/${loan.collectionFrequency || 'daily'}` : ''}
                    {loan.mobileNumber ? ` · ${loan.mobileNumber}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleOpenEditLoan(loan)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border inline-flex items-center gap-1 cursor-pointer ${
                      isDark ? 'border-slate-700 hover:bg-slate-800 text-indigo-300' : 'border-slate-300 hover:bg-slate-100 text-indigo-700'
                    }`}
                  >
                    <Edit2 className="w-3.5 h-3.5" /> Edit Loan
                  </button>
                  <button type="button" onClick={() => setLedgerLoanId(null)} className="text-slate-400 hover:text-slate-200 cursor-pointer">
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1 text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                  <div className={`p-3 rounded-xl border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Original Loan</span>
                    <span className="text-sm font-mono font-bold">₹{loan.amountGiven.toLocaleString('en-IN')}</span>
                  </div>
                  <div className={`p-3 rounded-xl border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-emerald-50 border-emerald-200'}`}>
                    <span className="text-[10px] uppercase font-bold text-emerald-500 block">Total Collected</span>
                    <span className="text-sm font-mono font-bold text-emerald-600">₹{loan.totalPrincipalReturned.toLocaleString('en-IN')}</span>
                  </div>
                  <div className={`p-3 rounded-xl border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-sky-50 border-sky-200'}`}>
                    <span className="text-[10px] uppercase font-bold text-sky-500 block">Remaining Balance</span>
                    <span className="text-sm font-mono font-bold text-sky-600 dark:text-sky-400">₹{loan.outstandingBalance.toLocaleString('en-IN')}</span>
                  </div>
                  <div className={`p-3 rounded-xl border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-purple-50 border-purple-200'}`}>
                    <span className="text-[10px] uppercase font-bold text-purple-500 block">Collections Count</span>
                    <span className="text-sm font-mono font-bold text-purple-600">{loanRepayments.length}</span>
                  </div>
                </div>

                <div className={`rounded-xl border overflow-x-auto ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
                  <table className="w-full text-left text-xs min-w-[700px]">
                    <thead className={`uppercase text-[10px] font-bold border-b ${
                      isDark ? 'bg-slate-950 text-slate-400 border-slate-800' : 'bg-slate-50 text-slate-600 border-slate-200'
                    }`}>
                      <tr>
                        <th className="py-2 px-3">Date</th>
                        <th className="py-2 px-3 text-right">Amount Collected</th>
                        <th className="py-2 px-3">Payment Mode</th>
                        <th className="py-2 px-3">Receiving Account</th>
                        <th className="py-2 px-3">Reference #</th>
                        <th className="py-2 px-3">Remarks</th>
                        <th className="py-2 px-3">Collected By</th>
                        <th className="py-2 px-3 text-center">Actions</th>
                      </tr>
                    </thead>
                    <tbody className={`divide-y ${isDark ? 'divide-slate-800' : 'divide-slate-100'}`}>
                      {loanRepayments.map(rep => (
                        <tr key={rep.id}>
                          <td className="py-2 px-3 font-mono whitespace-nowrap">{rep.date}</td>
                          <td className="py-2 px-3 text-right font-mono font-bold text-emerald-600 whitespace-nowrap">
                            ₹{rep.principalReturned.toLocaleString('en-IN')}
                            {rep.interestReceived > 0 && (
                              <span className="block text-[10px] text-purple-500">
                                +₹{rep.interestReceived.toLocaleString('en-IN')} int
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 uppercase text-[11px]">{rep.paymentMode.replace('_', ' ')}</td>
                          <td className="py-2 px-3 text-[11px]">
                            {formatAccountLabel(rep.accountType, rep.bankAccountId, bankAccounts, rep.paymentMode)}
                          </td>
                          <td className="py-2 px-3 font-mono text-slate-500">{rep.transactionRef || '—'}</td>
                          <td className="py-2 px-3 text-slate-500">{rep.notes || '—'}</td>
                          <td className="py-2 px-3 text-slate-500">{rep.createdBy || 'CRM User'}</td>
                          <td className="py-2 px-3 text-center whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setViewingRepaymentId(rep.id)}
                                title="View Collection Details"
                                className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Eye className="w-3 h-3 text-sky-500" /> View
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenEditRepayment(rep)}
                                title="Edit Collection Entry"
                                className="px-2 py-1 rounded-md border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Edit2 className="w-3 h-3" /> Edit
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                      {loanRepayments.length === 0 && (
                        <tr>
                          <td colSpan={8} className="py-8 text-center text-slate-400 italic">
                            No daily collections recorded yet for this loan.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Audit History Trail on the Loan */}
                {loan.auditHistory && loan.auditHistory.length > 0 && (
                  <div className={`p-3 rounded-xl border space-y-2 ${isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                    <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase text-slate-400">
                      <ShieldCheck className="w-3.5 h-3.5 text-indigo-500" />
                      <span>Audit History ({loan.auditHistory.length})</span>
                    </div>
                    <div className="space-y-1.5 max-h-40 overflow-y-auto">
                      {loan.auditHistory.map(aud => (
                        <div key={aud.id} className={`p-2 rounded-lg border text-[11px] ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold">{aud.summary}</span>
                            <span className="text-[10px] font-mono text-slate-400">
                              {new Date(aud.timestamp).toLocaleString('en-IN')} · {aud.editedBy}
                            </span>
                          </div>
                          {aud.changes.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1.5 text-[10px] text-slate-500">
                              {aud.changes.map((c, idx) => (
                                <span key={idx} className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                                  <strong>{c.field}:</strong> {c.before} → {c.after}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className={`px-5 py-3 border-t flex items-center justify-between gap-2 flex-wrap shrink-0 ${
                isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'
              }`}>
                <div className="flex items-center gap-2">
                  {loan.status !== 'settled' && loan.outstandingBalance > 0 && (
                    <button
                      type="button"
                      onClick={() => handleOpenReceiveReturn(loan)}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                    >
                      + Collect Money
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleOpenWhatsAppReminder(loan)}
                    className="px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <MessageCircle className="w-3.5 h-3.5" /> WhatsApp Statement
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setLedgerLoanId(null)}
                  className="px-4 py-1.5 rounded-lg bg-slate-800 text-white text-xs font-bold cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODAL F: WHATSAPP DAILY COLLECTION REMINDER / MESSAGE */}
      {waReminderLoan && (
        <div className="sgs-modal-backdrop">
          <div className={`sgs-modal-sheet sm:max-w-lg block p-5 space-y-4 ${
            isDark ? 'bg-slate-900 border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'
          }`}>
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold flex items-center gap-2 text-emerald-600">
                  <MessageCircle className="w-5 h-5" /> WhatsApp Collection Message
                </h3>
                <p className="text-[11px] text-slate-400">
                  Review and edit the message before opening WhatsApp. Nothing is auto-sent.
                </p>
              </div>
              <button type="button" onClick={() => setWaReminderLoan(null)} className="text-slate-400 hover:text-slate-200 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Person Name</label>
                  <div className={`px-3 py-2 rounded-xl border font-bold ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                    {waReminderLoan.personName}
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">WhatsApp Mobile *</label>
                  <input
                    type="tel"
                    value={waReminderPhone}
                    onChange={e => setWaReminderPhone(e.target.value)}
                    placeholder="10-digit mobile number"
                    className={`w-full rounded-xl px-3 py-2 border font-mono ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Message Preview (Editable)</label>
                <textarea
                  rows={9}
                  value={waReminderMessage}
                  onChange={e => setWaReminderMessage(e.target.value)}
                  className={`w-full rounded-xl p-3 border font-sans leading-relaxed ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                />
              </div>

              {waReminderError && (
                <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-500 font-semibold">
                  {waReminderError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setWaReminderLoan(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const formatted = formatWhatsAppPhone(waReminderPhone);
                    if (!formatted) {
                      setWaReminderError('Please enter a valid 10-digit WhatsApp mobile number.');
                      return;
                    }
                    const url = buildWhatsAppWebUrl(waReminderPhone, waReminderMessage);
                    const a = document.createElement('a');
                    a.href = url;
                    a.target = '_blank';
                    a.rel = 'noopener noreferrer';
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    setWaReminderLoan(null);
                  }}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Open WhatsApp
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL G: EDIT LOAN DETAILS */}
      {editingLoan && (() => {
        const currentLoanLive = moneyLentRecords.find(l => l.id === editingLoan.id) || editingLoan;
        const collectedPrincipal = currentLoanLive.totalPrincipalReturned || 0;
        const previewOutstanding = round2(Math.max(0, (Number(editLoanAmount) || 0) - collectedPrincipal));
        return (
          <div className="sgs-modal-backdrop">
            <div className={`sgs-modal-sheet sm:max-w-xl block overflow-y-auto p-5 space-y-4 ${
              isDark ? 'bg-slate-900 border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'
            }`}>
              <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <h3 className="text-base font-bold flex items-center gap-2 text-indigo-600 dark:text-indigo-400">
                    <Edit2 className="w-4 h-4" /> Edit Loan Details
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Existing loan ID &amp; all historical collections are preserved. Balance recalculates automatically.
                  </p>
                </div>
                <button type="button" onClick={() => setEditingLoan(null)} className="text-slate-400 hover:text-slate-200 cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSubmitEditLoan} className="space-y-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">
                    Linked Contact (Optional Re-link)
                  </label>
                  <SearchableContactPicker
                    contacts={unifiedContacts}
                    selectedContactId={editLoanContactId}
                    selectedSource={editLoanContactSrc}
                    placeholder="Search contact to link or leave as is..."
                    onSelect={(c) => {
                      if (!c) {
                        setEditLoanContactId('');
                        setEditLoanContactSrc(undefined);
                        return;
                      }
                      setEditLoanContactId(c.id);
                      setEditLoanContactSrc(c.source);
                      setEditLoanPersonName(c.name);
                      if (c.phone) setEditLoanPhone(c.phone);
                      setEditLoanContactType(c.contactType);
                      setEditLoanConfirm(false);
                    }}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Person Name *</label>
                    <input
                      type="text"
                      required
                      value={editLoanPersonName}
                      onChange={e => { setEditLoanPersonName(e.target.value); setEditLoanConfirm(false); }}
                      className={`w-full rounded-xl px-3 py-2 border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Mobile</label>
                    <input
                      type="tel"
                      value={editLoanPhone}
                      onChange={e => { setEditLoanPhone(e.target.value); setEditLoanConfirm(false); }}
                      className={`w-full rounded-xl px-3 py-2 border font-mono ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Contact Type</label>
                    <select
                      value={editLoanContactType}
                      onChange={e => { setEditLoanContactType(e.target.value as ContactType); setEditLoanConfirm(false); }}
                      className={`w-full rounded-xl px-3 py-2 border font-semibold ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                    >
                      <option value="friend">Friend</option>
                      <option value="relative">Relative</option>
                      <option value="customer">Customer</option>
                      <option value="vendor">Vendor</option>
                      <option value="employee">Employee</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Loan Amount (₹) *</label>
                    <input
                      type="number"
                      min="1"
                      step="any"
                      required
                      value={editLoanAmount}
                      onChange={e => { setEditLoanAmount(e.target.value); setEditLoanConfirm(false); }}
                      className={`w-full rounded-xl px-3 py-2 border font-mono font-bold ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Loan Given Date *</label>
                    <input
                      type="date"
                      required
                      value={editLoanDate}
                      onChange={e => { setEditLoanDate(e.target.value); setEditLoanConfirm(false); }}
                      className={`w-full rounded-xl px-3 py-2 border font-mono ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                    />
                  </div>
                </div>

                {/* Live Balance Recalculation Preview */}
                <div className={`p-2.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-[11px] ${
                  isDark ? 'bg-sky-950/30 border-sky-900/60' : 'bg-sky-50 border-sky-200'
                }`}>
                  <span>Already Collected: <strong className="font-mono text-emerald-600">₹{collectedPrincipal.toLocaleString('en-IN')}</strong></span>
                  <span>Recalculated Balance: <strong className="font-mono text-sky-600 dark:text-sky-400">₹{previewOutstanding.toLocaleString('en-IN')}</strong></span>
                </div>

                <PaymentAccountSelector
                  paymentModeChoice={editLoanModeChoice}
                  onChangePaymentModeChoice={(v) => { setEditLoanModeChoice(v); setEditLoanConfirm(false); }}
                  accountType={editLoanAccountType}
                  onChangeAccountType={(v) => { setEditLoanAccountType(v); setEditLoanConfirm(false); }}
                  bankAccountId={editLoanBankId}
                  onChangeBankAccountId={(v) => { setEditLoanBankId(v); setEditLoanConfirm(false); }}
                  transactionRef={editLoanRef}
                  onChangeTransactionRef={(v) => { setEditLoanRef(v); setEditLoanConfirm(false); }}
                  bankAccounts={bankAccounts}
                  isDark={isDark}
                  labelPrefix="Source Account"
                />

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Collection Frequency</label>
                    <select
                      value={editLoanFrequency}
                      onChange={e => { setEditLoanFrequency(e.target.value as LendingCollectionFrequency); setEditLoanConfirm(false); }}
                      className={`w-full rounded-xl px-3 py-2 border font-semibold ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                    >
                      <option value="daily">Daily</option>
                      <option value="weekly">Weekly</option>
                      <option value="monthly">Monthly</option>
                      <option value="custom">Custom</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Daily Target (₹)</label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={editLoanDailyTarget}
                      onChange={e => { setEditLoanDailyTarget(e.target.value); setEditLoanConfirm(false); }}
                      placeholder="e.g. 500"
                      className={`w-full rounded-xl px-3 py-2 border font-mono ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Collection Method</label>
                    <input
                      type="text"
                      value={editLoanMethod}
                      onChange={e => { setEditLoanMethod(e.target.value); setEditLoanConfirm(false); }}
                      placeholder="Cash / UPI Pickup"
                      className={`w-full rounded-xl px-3 py-2 border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Expected Start Date</label>
                    <input
                      type="date"
                      value={editLoanStartDate}
                      onChange={e => { setEditLoanStartDate(e.target.value); setEditLoanConfirm(false); }}
                      className={`w-full rounded-xl px-3 py-2 border font-mono ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Expected End Date</label>
                    <input
                      type="date"
                      value={editLoanEndDate}
                      onChange={e => { setEditLoanEndDate(e.target.value); setEditLoanConfirm(false); }}
                      className={`w-full rounded-xl px-3 py-2 border font-mono ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Interest Type</label>
                    <select
                      value={editLoanInterestType}
                      onChange={e => { setEditLoanInterestType(e.target.value as LendingInterestType); setEditLoanConfirm(false); }}
                      className={`w-full rounded-xl px-3 py-2 border font-semibold ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                    >
                      <option value="none">No Interest</option>
                      <option value="interest">Interest (%)</option>
                      <option value="manual">Manual Interest (₹)</option>
                    </select>
                  </div>
                  {editLoanInterestType !== 'none' && (
                    <div>
                      <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">
                        {editLoanInterestType === 'interest' ? 'Interest Rate (%)' : 'Interest Amount (₹)'}
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={editLoanInterestRate}
                        onChange={e => { setEditLoanInterestRate(e.target.value); setEditLoanConfirm(false); }}
                        className={`w-full rounded-xl px-3 py-2 border font-mono ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                      />
                    </div>
                  )}
                </div>

                <div>
                  <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Notes</label>
                  <input
                    type="text"
                    value={editLoanNotes}
                    onChange={e => { setEditLoanNotes(e.target.value); setEditLoanConfirm(false); }}
                    placeholder="Optional loan remarks"
                    className={`w-full rounded-xl px-3 py-2 border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                  />
                </div>

                {editLoanConfirm && (
                  <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/40 text-amber-700 dark:text-amber-300 font-semibold">
                    Confirm Financial Update: Saving will update this loan record, sync its original Money Out account entry, recalculate remaining balance to ₹{previewOutstanding.toLocaleString('en-IN')}, and log an audit trail entry. Click "Confirm &amp; Save" to proceed.
                  </div>
                )}

                {editLoanErr && (
                  <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-500 font-semibold flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" /> {editLoanErr}
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setEditingLoan(null)}
                    className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className={`px-4 py-2 rounded-xl text-white font-bold cursor-pointer ${
                      editLoanConfirm ? 'bg-amber-600 hover:bg-amber-700' : 'bg-indigo-600 hover:bg-indigo-700'
                    }`}
                  >
                    {editLoanConfirm ? 'Confirm & Save Loan Changes' : 'Review & Save Changes'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* MODAL H: VIEW INDIVIDUAL COLLECTION DETAILS */}
      {viewingRepaymentId && (() => {
        const rep = moneyLentRepayments.find(r => r.id === viewingRepaymentId);
        if (!rep) return null;
        const parentLoan = moneyLentRecords.find(l => l.id === rep.moneyLentId);
        return (
          <div className="sgs-modal-backdrop">
            <div className={`sgs-modal-sheet sm:max-w-lg block p-5 space-y-4 ${
              isDark ? 'bg-slate-900 border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'
            }`}>
              <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
                <h3 className="text-base font-bold flex items-center gap-2">
                  <Eye className="w-4 h-4 text-sky-500" /> Collection Entry Details
                </h3>
                <button type="button" onClick={() => setViewingRepaymentId(null)} className="text-slate-400 hover:text-slate-200 cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className={`p-2.5 rounded-xl border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Borrower</span>
                  <span className="font-bold">{rep.personName}</span>
                </div>
                <div className={`p-2.5 rounded-xl border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Collection Date</span>
                  <span className="font-mono font-bold">{rep.date}</span>
                </div>
                <div className={`p-2.5 rounded-xl border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-emerald-50 border-emerald-200'}`}>
                  <span className="text-[10px] uppercase font-bold text-emerald-500 block">Principal Collected</span>
                  <span className="font-mono font-bold text-emerald-600">₹{rep.principalReturned.toLocaleString('en-IN')}</span>
                </div>
                <div className={`p-2.5 rounded-xl border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-purple-50 border-purple-200'}`}>
                  <span className="text-[10px] uppercase font-bold text-purple-500 block">Interest Received</span>
                  <span className="font-mono font-bold text-purple-600">₹{rep.interestReceived.toLocaleString('en-IN')}</span>
                </div>
                <div className={`p-2.5 rounded-xl border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Receiving Account</span>
                  <span className="font-semibold">
                    {formatAccountLabel(rep.accountType, rep.bankAccountId, bankAccounts, rep.paymentMode)}
                  </span>
                </div>
                <div className={`p-2.5 rounded-xl border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Reference #</span>
                  <span className="font-mono">{rep.transactionRef || '—'}</span>
                </div>
                <div className={`p-2.5 rounded-xl border col-span-2 ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Remarks &amp; Metadata</span>
                  <div>{rep.notes || 'No remarks'}</div>
                  <div className="text-[10px] text-slate-400 mt-1 font-mono">
                    Collected by {rep.createdBy || 'CRM User'} · Money In ID: {rep.principalCashFlowId || rep.interestCashFlowId || 'Linked'}
                    {parentLoan ? ` · Loan Balance Now: ₹${parentLoan.outstandingBalance.toLocaleString('en-IN')}` : ''}
                  </div>
                </div>
              </div>

              {rep.auditHistory && rep.auditHistory.length > 0 && (
                <div className={`p-3 rounded-xl border space-y-1.5 text-[11px] ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                  <div className="font-bold uppercase text-[10px] text-slate-400">Collection Edit Audit Log</div>
                  {rep.auditHistory.map(aud => (
                    <div key={aud.id} className="border-t border-slate-200 dark:border-slate-800 pt-1.5">
                      <div className="flex justify-between gap-2">
                        <span className="font-semibold">{aud.summary}</span>
                        <span className="text-[10px] text-slate-400 font-mono">{new Date(aud.timestamp).toLocaleString('en-IN')}</span>
                      </div>
                      <div className="flex flex-wrap gap-1 mt-0.5 text-[10px] text-slate-500">
                        {aud.changes.map((c, idx) => (
                          <span key={idx} className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800">
                            {c.field}: {c.before} → {c.after}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex justify-between items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setViewingRepaymentId(null);
                    handleOpenEditRepayment(rep);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Edit2 className="w-3.5 h-3.5" /> Edit Collection
                </button>
                <button
                  type="button"
                  onClick={() => setViewingRepaymentId(null)}
                  className="px-4 py-1.5 rounded-lg bg-slate-800 text-white text-xs font-bold cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODAL I: EDIT DAILY COLLECTION ENTRY */}
      {editingRepayment && (() => {
        const parentLoan = moneyLentRecords.find(l => l.id === editingRepayment.moneyLentId);
        const otherCollected = parentLoan
          ? round2(
              moneyLentRepayments
                .filter(r => !r.isReversed && r.moneyLentId === parentLoan.id && r.id !== editingRepayment.id)
                .reduce((s, r) => s + (Number(r.principalReturned) || 0), 0)
            )
          : 0;
        const previewRemaining = parentLoan
          ? round2(Math.max(0, parentLoan.amountGiven - (otherCollected + (Number(editRepPrincipal) || 0))))
          : 0;
        return (
          <div className="sgs-modal-backdrop">
            <div className={`sgs-modal-sheet sm:max-w-lg block overflow-y-auto p-5 space-y-4 ${
              isDark ? 'bg-slate-900 border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'
            }`}>
              <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <h3 className="text-base font-bold flex items-center gap-2 text-indigo-600 dark:text-indigo-400">
                    <Edit2 className="w-4 h-4" /> Edit Daily Collection Entry
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Updates linked Money In transaction &amp; Cash/Bank balances in-place without creating duplicates.
                  </p>
                </div>
                <button type="button" onClick={() => setEditingRepayment(null)} className="text-slate-400 hover:text-slate-200 cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSubmitEditRepayment} className="space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Collection Date *</label>
                    <input
                      type="date"
                      required
                      value={editRepDate}
                      onChange={e => { setEditRepDate(e.target.value); setEditRepConfirm(false); }}
                      className={`w-full rounded-xl px-3 py-2 border font-mono ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Collection Amount (₹) *</label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      required
                      value={editRepPrincipal}
                      onChange={e => { setEditRepPrincipal(e.target.value); setEditRepConfirm(false); }}
                      className={`w-full rounded-xl px-3 py-2 border font-mono font-bold text-emerald-600 ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Interest (₹ Optional)</label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={editRepInterest}
                      onChange={e => { setEditRepInterest(e.target.value); setEditRepConfirm(false); }}
                      className={`w-full rounded-xl px-3 py-2 border font-mono ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                    />
                  </div>
                </div>

                {parentLoan && (
                  <div className={`p-2.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-[11px] ${
                    isDark ? 'bg-emerald-950/30 border-emerald-900/60' : 'bg-emerald-50 border-emerald-200'
                  }`}>
                    <span>Loan: <strong>{parentLoan.personName}</strong> (₹{parentLoan.amountGiven.toLocaleString('en-IN')})</span>
                    <span>New Remaining Balance: <strong className="font-mono text-sky-600 dark:text-sky-400">₹{previewRemaining.toLocaleString('en-IN')}</strong></span>
                  </div>
                )}

                <PaymentAccountSelector
                  paymentModeChoice={editRepModeChoice}
                  onChangePaymentModeChoice={(v) => { setEditRepModeChoice(v); setEditRepConfirm(false); }}
                  accountType={editRepAccountType}
                  onChangeAccountType={(v) => { setEditRepAccountType(v); setEditRepConfirm(false); }}
                  bankAccountId={editRepBankId}
                  onChangeBankAccountId={(v) => { setEditRepBankId(v); setEditRepConfirm(false); }}
                  transactionRef={editRepRef}
                  onChangeTransactionRef={(v) => { setEditRepRef(v); setEditRepConfirm(false); }}
                  bankAccounts={bankAccounts}
                  isDark={isDark}
                  labelPrefix="Receiving Cash / Bank Account"
                />

                <div>
                  <label className="block font-bold text-slate-400 uppercase text-[10px] mb-1">Remarks</label>
                  <input
                    type="text"
                    value={editRepNotes}
                    onChange={e => { setEditRepNotes(e.target.value); setEditRepConfirm(false); }}
                    placeholder="Optional remarks"
                    className={`w-full rounded-xl px-3 py-2 border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-300'}`}
                  />
                </div>

                {editRepConfirm && (
                  <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/40 text-amber-700 dark:text-amber-300 font-semibold">
                    Confirm Financial Change: This will update the Money In transaction, adjust Cash/Bank balances, recalculate total collected and remaining balance (₹{previewRemaining.toLocaleString('en-IN')}), and record an audit entry. Click "Confirm &amp; Save" to proceed.
                  </div>
                )}

                {editRepErr && (
                  <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-500 font-semibold flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" /> {editRepErr}
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setEditingRepayment(null)}
                    className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className={`px-4 py-2 rounded-xl text-white font-bold cursor-pointer ${
                      editRepConfirm ? 'bg-amber-600 hover:bg-amber-700' : 'bg-indigo-600 hover:bg-indigo-700'
                    }`}
                  >
                    {editRepConfirm ? 'Confirm & Save Collection' : 'Review & Save Collection'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}
    </div>
  );
};


