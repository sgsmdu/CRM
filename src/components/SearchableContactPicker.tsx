import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Search, UserCheck, X } from 'lucide-react';
import { CONTACT_TYPE_LABELS, UnifiedContactOption } from '../utils/moneyLending';
import type { ContactType } from '../types';

export interface SearchableContactPickerProps {
  contacts: UnifiedContactOption[];
  selectedContactId?: string;
  selectedSource?: UnifiedContactOption['source'];
  selectedName?: string;
  placeholder?: string;
  allowedTypes?: ContactType[];
  onSelect: (contact: UnifiedContactOption | null) => void;
  onAddNewContact?: (initialQuery?: string) => void;
  allowOneTimeManual?: boolean;
  onManualNameChange?: (name: string) => void;
}

const GROUP_ORDER: { key: ContactType; label: string; badgeClass: string }[] = [
  { key: 'vendor', label: 'Existing Vendors', badgeClass: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300' },
  { key: 'customer', label: 'Existing Customers', badgeClass: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300' },
  { key: 'employee', label: 'Employees', badgeClass: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300' },
  { key: 'friend', label: 'Friends', badgeClass: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300' },
  { key: 'relative', label: 'Relatives', badgeClass: 'bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300' },
  { key: 'other', label: 'Other Contacts', badgeClass: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300' },
];

export const SearchableContactPicker: React.FC<SearchableContactPickerProps> = ({
  contacts,
  selectedContactId,
  selectedSource,
  selectedName,
  placeholder = 'Search customer, vendor, employee, friend, or phone...',
  allowedTypes,
  onSelect,
  onAddNewContact,
  allowOneTimeManual = false,
  onManualNameChange,
}) => {
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [typeFilter, setTypeFilter] = useState<'all' | ContactType>('all');
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const selectedContact = useMemo(() => {
    if (!selectedContactId) return null;
    return (
      contacts.find(
        c => c.id === selectedContactId && (!selectedSource || c.source === selectedSource)
      ) ||
      contacts.find(c => c.id === selectedContactId) ||
      null
    );
  }, [contacts, selectedContactId, selectedSource]);

  const filteredContacts = useMemo(() => {
    const q = query.trim().toLowerCase();
    const digits = q.replace(/\D/g, '');
    return contacts.filter(c => {
      if (allowedTypes && !allowedTypes.includes(c.contactType)) return false;
      if (typeFilter !== 'all' && c.contactType !== typeFilter) return false;
      if (!q) return true;
      const nameMatch = c.name.toLowerCase().includes(q);
      const phoneMatch = digits.length > 0 && (c.phone || '').replace(/\D/g, '').includes(digits);
      const subtitleMatch = (c.subtitle || '').toLowerCase().includes(q);
      return nameMatch || phoneMatch || subtitleMatch;
    });
  }, [contacts, allowedTypes, typeFilter, query]);

  const grouped = useMemo(() => {
    const groups: { key: ContactType; label: string; badgeClass: string; items: UnifiedContactOption[] }[] = [];
    for (const grp of GROUP_ORDER) {
      if (allowedTypes && !allowedTypes.includes(grp.key)) continue;
      if (typeFilter !== 'all' && typeFilter !== grp.key) continue;
      const items = filteredContacts.filter(c => c.contactType === grp.key);
      if (items.length > 0) {
        groups.push({ ...grp, items });
      }
    }
    return groups;
  }, [filteredContacts, allowedTypes, typeFilter]);

  const availableTypeTabs = useMemo(() => {
    const types = allowedTypes || GROUP_ORDER.map(g => g.key);
    return GROUP_ORDER.filter(g => types.includes(g.key));
  }, [allowedTypes]);

  return (
    <div ref={containerRef} className="relative">
      {selectedContact ? (
        <div className="flex items-center justify-between gap-2 px-3 py-2 bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-700 rounded-xl">
          <div className="min-w-0 flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                {selectedContact.name}
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
                {CONTACT_TYPE_LABELS[selectedContact.contactType]}
                {selectedContact.phone ? ` · ${selectedContact.phone}` : ''}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              onSelect(null);
              setQuery('');
              setIsOpen(true);
            }}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-white/70 dark:hover:bg-slate-800 transition-colors"
            title="Change contact"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ) : (
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query || selectedName || ''}
            onFocus={() => setIsOpen(true)}
            onChange={e => {
              const val = e.target.value;
              setQuery(val);
              setIsOpen(true);
              if (allowOneTimeManual && onManualNameChange) {
                onManualNameChange(val);
              }
            }}
            placeholder={placeholder}
            className="w-full pl-9 pr-9 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          {(query || selectedName) && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                if (onManualNameChange) onManualNameChange('');
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              title="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {isOpen && !selectedContact && (
        <div className="absolute z-40 mt-1.5 w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl overflow-hidden">
          {availableTypeTabs.length > 1 && (
            <div className="flex items-center gap-1 px-2 py-1.5 border-b border-slate-100 dark:border-slate-800 overflow-x-auto">
              <button
                type="button"
                onClick={() => setTypeFilter('all')}
                className={`px-2 py-0.5 rounded-md text-[11px] font-semibold whitespace-nowrap transition-colors ${
                  typeFilter === 'all'
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                All ({contacts.filter(c => !allowedTypes || allowedTypes.includes(c.contactType)).length})
              </button>
              {availableTypeTabs.map(tab => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setTypeFilter(tab.key)}
                  className={`px-2 py-0.5 rounded-md text-[11px] font-semibold whitespace-nowrap transition-colors ${
                    typeFilter === tab.key
                      ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {CONTACT_TYPE_LABELS[tab.key]}
                </button>
              ))}
            </div>
          )}

          <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {grouped.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                No matching contacts found{query.trim() ? ` for "${query.trim()}"` : ''}.
              </div>
            ) : (
              grouped.map(group => (
                <div key={group.key}>
                  <div className="px-3 py-1 bg-slate-50 dark:bg-slate-800/70 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {group.label} ({group.items.length})
                  </div>
                  {group.items.slice(0, 30).map(item => (
                    <button
                      key={`${item.source}:${item.id}`}
                      type="button"
                      onClick={() => {
                        onSelect(item);
                        setQuery('');
                        setIsOpen(false);
                      }}
                      className="w-full px-3 py-2 text-left hover:bg-blue-50 dark:hover:bg-blue-950/30 flex items-center justify-between gap-2 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 dark:text-white truncate">
                          {item.name}
                        </div>
                        {item.phone && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {item.phone}
                          </div>
                        )}
                      </div>
                      <span
                        className={`shrink-0 px-2 py-0.5 rounded text-[10px] font-bold uppercase ${group.badgeClass}`}
                      >
                        {CONTACT_TYPE_LABELS[item.contactType]}
                      </span>
                    </button>
                  ))}
                </div>
              ))
            )}
          </div>

          {onAddNewContact && (
            <div className="p-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/40">
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  onAddNewContact(query.trim());
                }}
                className="w-full px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Add New Contact{query.trim() ? ` "${query.trim()}"` : ''}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
