import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  LayoutGrid,
  Package,
  FileSpreadsheet,
  Tags,
  UserCheck,
  FileText,
  FileCheck2,
  CreditCard,
  BarChart3,
  SlidersHorizontal,
} from 'lucide-react';

export const BILLING_TABS = [
  { label: 'Overview', path: '/billing', icon: LayoutGrid, end: true },
  { label: 'Products', path: '/billing/products', icon: Package },
  // Hidden for now: Excel Import & Price Lists
  // { label: 'Excel Import', path: '/billing/excel-import', icon: FileSpreadsheet },
  // { label: 'Price Lists', path: '/billing/price-lists', icon: Tags },
  { label: 'Users', path: '/billing/users', icon: UserCheck },
  { label: 'Quotations', path: '/billing/quotations', icon: FileText },
  { label: 'Proforma Invoices', path: '/billing/proforma-invoices', icon: FileSpreadsheet },
  { label: 'Invoices', path: '/billing/invoices', icon: FileCheck2 },
  { label: 'Payments', path: '/billing/payments', icon: CreditCard },
  { label: 'Reports', path: '/billing/reports', icon: BarChart3 },
  { label: 'Settings', path: '/billing/settings', icon: SlidersHorizontal },
];

export const INDIAN_STATES = [
  { name: 'Andhra Pradesh', code: '37' },
  { name: 'Arunachal Pradesh', code: '12' },
  { name: 'Assam', code: '18' },
  { name: 'Bihar', code: '10' },
  { name: 'Chhattisgarh', code: '22' },
  { name: 'Delhi', code: '07' },
  { name: 'Goa', code: '30' },
  { name: 'Gujarat', code: '24' },
  { name: 'Haryana', code: '06' },
  { name: 'Himachal Pradesh', code: '02' },
  { name: 'Jammu and Kashmir', code: '01' },
  { name: 'Jharkhand', code: '20' },
  { name: 'Karnataka', code: '29' },
  { name: 'Kerala', code: '32' },
  { name: 'Madhya Pradesh', code: '23' },
  { name: 'Maharashtra', code: '27' },
  { name: 'Odisha', code: '21' },
  { name: 'Punjab', code: '03' },
  { name: 'Rajasthan', code: '08' },
  { name: 'Tamil Nadu', code: '33' },
  { name: 'Telangana', code: '36' },
  { name: 'Uttar Pradesh', code: '09' },
  { name: 'Uttarakhand', code: '05' },
  { name: 'West Bengal', code: '19' },
];

export const formatINR = (val) => {
  const n = Number(val) || 0;
  return `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

export const sanitizeNumericInput = (raw, { allowDecimal = true, allowNegative = false } = {}) => {
  let str = String(raw ?? '');
  const isNeg = allowNegative && str.startsWith('-');
  str = str.replace(allowDecimal ? /[^0-9.]/g : /[^0-9]/g, '');
  if (allowDecimal) {
    const firstDot = str.indexOf('.');
    if (firstDot !== -1) {
      str = str.slice(0, firstDot + 1) + str.slice(firstDot + 1).replace(/\./g, '');
    }
  }
  return isNeg ? `-${str}` : str;
};

export const formatShortDate = (d) => {
  if (!d) return '—';
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

const BillingNavTabs = () => {
  return (
    <div className="erp-card p-1.5 mb-3 overflow-auto">
      <div className="d-flex align-items-center gap-1 flex-nowrap">
        {BILLING_TABS.map((tab) => {
          const Icon = tab.icon;
          return (
            <NavLink
              key={tab.path}
              to={tab.path}
              end={Boolean(tab.end)}
              className={({ isActive }) =>
                `d-inline-flex align-items-center gap-1.5 px-3 py-1.5 rounded-2 text-decoration-none text-nowrap fw-semibold ${
                  isActive ? 'text-white shadow-xs' : 'text-secondary'
                }`
              }
              style={({ isActive }) => ({
                fontSize: '0.8rem',
                backgroundColor: isActive ? 'var(--erp-primary)' : 'transparent',
                transition: 'var(--erp-transition-fast)',
              })}
            >
              <Icon size={14} />
              <span>{tab.label}</span>
            </NavLink>
          );
        })}
      </div>
    </div>
  );
};

export default BillingNavTabs;
