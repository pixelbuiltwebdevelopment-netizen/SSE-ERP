import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Search, Edit2, Building2, UserCheck, BookOpen } from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import StatusBadge from '../../components/common/StatusBadge';
import EmptyState from '../../components/common/EmptyState';
import Pagination from '../../components/common/Pagination';
import Modal from '../../components/common/Modal';
import { billingApi } from '../../api/billingApi';
import BillingNavTabs from './components/BillingNavTabs';
import CustomerFormModal from './components/CustomerFormModal';

const BillingCustomersPage = () => {
  const [customers, setCustomers] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [partyType, setPartyType] = useState('');
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const [showForm, setShowForm] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState(null);

  const [showImportModal, setShowImportModal] = useState(false);
  const [erpCompanies, setErpCompanies] = useState([]);

  const fetchCustomers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await billingApi.getCustomers({
        page,
        limit: 15,
        search: search || undefined,
        partyType: partyType || undefined,
      });
      setCustomers(res.data.customers || []);
      setPagination(res.data.pagination || { page: 1, pages: 1, total: 0 });
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load billing users');
    } finally {
      setLoading(false);
    }
  }, [page, search, partyType]);

  useEffect(() => {
    fetchCustomers();
  }, [fetchCustomers]);

  const openErpCompanyImport = async () => {
    try {
      const res = await billingApi.getErpCompaniesForCustomerImport();
      setErpCompanies(res.data || []);
      setShowImportModal(true);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load ERP companies');
    }
  };

  const handleImportCompanyAsCustomer = async (comp) => {
    try {
      await billingApi.createCustomer({
        customerName: comp.company,
        contactPerson: comp.contactPerson,
        mobile: comp.contactNumber,
        email: comp.contactEmail,
        billingAddress: [comp.addressLine1, comp.city, comp.state].filter(Boolean).join(', '),
        shippingAddress: [comp.addressLine1, comp.city, comp.state].filter(Boolean).join(', '),
        state: comp.state || '',
        pinCode: comp.pincode || '',
        customerType: 'B2B',
        partyType: partyType === 'Buyer' ? 'Buyer' : 'Customer',
        linkedCompanyId: comp._id,
      });
      setMsg(`Imported "${comp.company}" into Billing Users.`);
      setShowImportModal(false);
      fetchCustomers();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to import company');
    }
  };

  return (
    <div className="erp-fade-in pb-4">
      <PageHeader
        title="Billing Users"
        subtitle="Manage Customers (Quotations & Tax Invoices) and Buyers (Proforma Invoices), GSTIN, and addresses"
        breadcrumbs={[{ label: 'Billing' }, { label: 'Users' }]}
        actions={
          <div className="d-flex gap-2">
            <button type="button" className="erp-btn erp-btn-secondary erp-btn-sm" onClick={openErpCompanyImport}>
              <Building2 size={15} /> Link ERP Company
            </button>
            <button
              type="button"
              className="erp-btn erp-btn-primary erp-btn-sm"
              onClick={() => {
                setEditingCustomer(null);
                setShowForm(true);
              }}
            >
              <Plus size={15} /> Add User
            </button>
          </div>
        }
      />

      <BillingNavTabs />

      {msg && <div className="alert alert-success small py-2 mb-3">{msg}</div>}
      {error && <div className="alert alert-danger small py-2 mb-3">{error}</div>}

      <div className="erp-card p-3 mb-3">
        <div className="row g-2">
          <div className="col-md-8">
            <div className="erp-search-group">
              <span className="erp-search-icon"><Search size={15} /></span>
              <input
                type="text"
                className="erp-input erp-search-input"
                placeholder="Search by name, code, mobile, GSTIN, or email..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />
            </div>
          </div>
          <div className="col-md-4">
            <select
              className="erp-select"
              value={partyType}
              onChange={(e) => {
                setPartyType(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All User Types (Customers &amp; Buyers)</option>
              <option value="Customer">Customers (Qtns &amp; Invoices)</option>
              <option value="Buyer">Buyers (Proforma Invoices)</option>
            </select>
          </div>
        </div>
      </div>

      <div className="erp-table-container">
        {loading ? (
          <div className="p-4 text-center text-muted small">Loading billing users...</div>
        ) : customers.length === 0 ? (
          <EmptyState
            icon={UserCheck}
            title="No billing users found"
            description="Register a Customer or Buyer, or link an existing ERP company profile."
            actionLabel="Add User"
            onAction={() => {
              setEditingCustomer(null);
              setShowForm(true);
            }}
          />
        ) : (
          <div className="table-responsive">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>User / Company</th>
                  <th>User Type</th>
                  <th>Contact</th>
                  <th>GSTIN / PAN</th>
                  <th>State (Code)</th>
                  <th>Status</th>
                  <th className="text-end">Actions</th>
                </tr>
              </thead>
              <tbody>
                {customers.map((c) => (
                  <tr key={c._id}>
                    <td className="font-monospace fw-bold small text-primary">{c.customerCode}</td>
                    <td>
                      <div className="fw-semibold">{c.customerName || '—'}</div>
                      <small className="text-muted text-truncate d-block" style={{ maxWidth: '240px' }}>
                        {c.billingAddress || '—'}
                      </small>
                    </td>
                    <td>
                      <StatusBadge status={c.partyType || 'Customer'} size="sm" />
                    </td>
                    <td className="small">
                      <div>{c.contactPerson || '—'}</div>
                      <div className="text-muted">{c.mobile || '—'} {c.email ? `• ${c.email}` : ''}</div>
                    </td>
                    <td className="small font-monospace">
                      <div>{c.gstin || 'Unregistered'}</div>
                      {c.pan && <small className="text-muted">PAN: {c.pan}</small>}
                    </td>
                    <td className="small">{c.state ? `${c.state} (${c.stateCode || '—'})` : '—'}</td>
                    <td><StatusBadge status={c.isActive ? 'Active' : 'Inactive'} size="sm" /></td>
                    <td className="text-end">
                      <div className="d-inline-flex gap-1">
                        <Link
                          to={`/billing/reports?customerId=${c._id}`}
                          className="erp-btn erp-btn-secondary erp-btn-sm"
                          title="View User Ledger Statement"
                        >
                          <BookOpen size={13} /> Ledger
                        </Link>
                        <button
                          type="button"
                          className="erp-btn erp-btn-secondary erp-btn-sm"
                          onClick={() => {
                            setEditingCustomer(c);
                            setShowForm(true);
                          }}
                        >
                          <Edit2 size={13} /> Edit
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="mt-3">
        <Pagination pagination={pagination} onPageChange={setPage} />
      </div>

      <CustomerFormModal
        show={showForm}
        onClose={() => setShowForm(false)}
        initialCustomer={editingCustomer}
        defaultPartyType={partyType === 'Buyer' ? 'Buyer' : 'Customer'}
        onSaved={() => {
          setMsg('Billing user saved successfully.');
          fetchCustomers();
        }}
      />

      <Modal
        show={showImportModal}
        onClose={() => setShowImportModal(false)}
        title="Link Existing ERP Company as Billing User"
        icon={Building2}
        size="lg"
      >
        {erpCompanies.length === 0 ? (
          <div className="small text-muted">No active ERP company profiles found.</div>
        ) : (
          <div className="table-responsive">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Company</th>
                  <th>Contact</th>
                  <th>Location</th>
                  <th className="text-end">Action</th>
                </tr>
              </thead>
              <tbody>
                {erpCompanies.map((comp) => (
                  <tr key={comp._id}>
                    <td className="font-monospace small">{comp.profileCode}</td>
                    <td className="fw-semibold small">{comp.company}</td>
                    <td className="small">{comp.contactPerson} ({comp.contactNumber})</td>
                    <td className="small">{comp.city}, {comp.state}</td>
                    <td className="text-end">
                      <button
                        type="button"
                        className="erp-btn erp-btn-primary erp-btn-sm"
                        onClick={() => handleImportCompanyAsCustomer(comp)}
                      >
                        Import
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>
    </div>
  );
};

export default BillingCustomersPage;
