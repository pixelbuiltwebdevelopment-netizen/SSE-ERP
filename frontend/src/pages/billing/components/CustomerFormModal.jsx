import React, { useState, useEffect } from 'react';
import { UserCheck } from 'lucide-react';
import Modal from '../../../components/common/Modal';
import { billingApi } from '../../../api/billingApi';
import { INDIAN_STATES } from './BillingNavTabs';

const INITIAL_FORM = {
  customerName: '',
  contactPerson: '',
  mobile: '',
  email: '',
  gstin: '',
  pan: '',
  billingAddress: '',
  shippingAddress: '',
  state: 'Telangana',
  stateCode: '36',
  pinCode: '',
  partyType: 'Customer',
  customerType: 'B2B',
  notes: '',
};

const CustomerFormModal = ({
  show,
  onClose,
  onSaved,
  initialCustomer = null,
  defaultPartyType = 'Customer',
}) => {
  const [form, setForm] = useState({ ...INITIAL_FORM, partyType: defaultPartyType });
  const [sameAsBilling, setSameAsBilling] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (show) {
      setError('');
      if (initialCustomer) {
        setForm({
          customerName: initialCustomer.customerName || '',
          contactPerson: initialCustomer.contactPerson || '',
          mobile: initialCustomer.mobile || '',
          email: initialCustomer.email || '',
          gstin: initialCustomer.gstin || '',
          pan: initialCustomer.pan || '',
          billingAddress: initialCustomer.billingAddress || '',
          shippingAddress: initialCustomer.shippingAddress || '',
          state: initialCustomer.state || 'Telangana',
          stateCode: initialCustomer.stateCode || '36',
          pinCode: initialCustomer.pinCode || '',
          partyType: initialCustomer.partyType || 'Customer',
          customerType: initialCustomer.customerType || 'B2B',
          notes: initialCustomer.notes || '',
        });
        setSameAsBilling(
          !initialCustomer.shippingAddress ||
            initialCustomer.shippingAddress === initialCustomer.billingAddress
        );
      } else {
        setForm({ ...INITIAL_FORM, partyType: defaultPartyType === 'Buyer' ? 'Buyer' : 'Customer' });
        setSameAsBilling(true);
      }
    }
  }, [show, initialCustomer, defaultPartyType]);

  const handleStateChange = (stateName) => {
    const matched = INDIAN_STATES.find((s) => s.name === stateName);
    setForm((prev) => ({
      ...prev,
      state: stateName,
      stateCode: matched ? matched.code : prev.stateCode,
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!form.customerName.trim() || !form.mobile.trim()) {
      setError('User / Company Name and Mobile Number are required.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        ...form,
        shippingAddress: sameAsBilling ? form.billingAddress : form.shippingAddress,
      };
      const res = initialCustomer?._id
        ? await billingApi.updateCustomer(initialCustomer._id, payload)
        : await billingApi.createCustomer(payload);
      if (onSaved) onSaved(res.data);
      onClose();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to save user.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      show={show}
      onClose={onClose}
      title={initialCustomer?._id ? 'Edit Billing User Profile' : 'Register New Billing User'}
      icon={UserCheck}
      size="lg"
      footer={
        <>
          <button type="button" className="erp-btn erp-btn-secondary erp-btn-sm" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            form="billing-customer-form"
            className="erp-btn erp-btn-primary erp-btn-sm"
            disabled={saving}
          >
            {saving ? 'Saving...' : initialCustomer?._id ? 'Update User' : `Save ${form.partyType}`}
          </button>
        </>
      }
    >
      <form id="billing-customer-form" onSubmit={handleSubmit}>
        {error && <div className="alert alert-danger small py-2 mb-3">{error}</div>}
        <div className="row g-3">
          <div className="col-12">
            <label className="erp-label">User Type *</label>
            <div className="d-flex flex-wrap gap-2">
              {[
                { value: 'Customer', label: 'Customer', hint: 'Shown in Quotations & Tax Invoices' },
                { value: 'Buyer', label: 'Buyer', hint: 'Shown in Proforma Invoices' },
              ].map((opt) => {
                const active = form.partyType === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setForm({ ...form, partyType: opt.value })}
                    className={`btn btn-sm text-start px-3 py-2 border rounded-3 ${
                      active ? 'btn-primary text-white border-primary' : 'btn-light text-dark'
                    }`}
                    style={{ minWidth: '220px' }}
                  >
                    <div className="fw-bold">{opt.label}</div>
                    <div style={{ fontSize: '0.72rem', opacity: active ? 0.9 : 0.7 }}>{opt.hint}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="col-md-6">
            <label className="erp-label">{form.partyType} / Company Name *</label>
            <input
              type="text"
              className="erp-input"
              value={form.customerName}
              onChange={(e) => setForm({ ...form, customerName: e.target.value })}
              required
            />
          </div>
          <div className="col-md-6">
            <label className="erp-label">Contact Person</label>
            <input
              type="text"
              className="erp-input"
              value={form.contactPerson}
              onChange={(e) => setForm({ ...form, contactPerson: e.target.value })}
            />
          </div>

          <div className="col-md-4">
            <label className="erp-label">Mobile Number *</label>
            <input
              type="text"
              className="erp-input"
              value={form.mobile}
              onChange={(e) => setForm({ ...form, mobile: e.target.value })}
              required
            />
          </div>
          <div className="col-md-4">
            <label className="erp-label">Email</label>
            <input
              type="email"
              className="erp-input"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
          </div>
          <div className="col-md-4">
            <label className="erp-label">PIN Code</label>
            <input
              type="text"
              className="erp-input"
              value={form.pinCode}
              onChange={(e) => setForm({ ...form, pinCode: e.target.value })}
            />
          </div>

          <div className="col-md-4">
            <label className="erp-label">GSTIN</label>
            <input
              type="text"
              className="erp-input text-uppercase"
              placeholder="e.g. 36AABCS1429B1Z5"
              value={form.gstin}
              onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })}
            />
          </div>
          <div className="col-md-3">
            <label className="erp-label">PAN (Optional)</label>
            <input
              type="text"
              className="erp-input text-uppercase"
              value={form.pan}
              onChange={(e) => setForm({ ...form, pan: e.target.value.toUpperCase() })}
            />
          </div>
          <div className="col-md-3">
            <label className="erp-label">State</label>
            <select
              className="erp-select"
              value={form.state}
              onChange={(e) => handleStateChange(e.target.value)}
            >
              <option value="">Select State</option>
              {INDIAN_STATES.map((s) => (
                <option key={s.code} value={s.name}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-2">
            <label className="erp-label">State Code</label>
            <input
              type="text"
              className="erp-input"
              value={form.stateCode}
              onChange={(e) => setForm({ ...form, stateCode: e.target.value })}
            />
          </div>

          <div className="col-md-6">
            <label className="erp-label">Billing Address *</label>
            <textarea
              className="erp-textarea"
              rows={2}
              placeholder="e.g. H.NO 17-1-382/N/13, Nagarjuna Colony, Hyderabad"
              value={form.billingAddress}
              onChange={(e) => setForm({ ...form, billingAddress: e.target.value })}
              required
            />
          </div>
          <div className="col-md-6">
            <div className="d-flex justify-content-between align-items-center">
              <label className="erp-label mb-1">Shipping Address</label>
              <label className="small text-muted d-flex align-items-center gap-1" style={{ cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={sameAsBilling}
                  onChange={(e) => setSameAsBilling(e.target.checked)}
                />
                Same as billing
              </label>
            </div>
            <textarea
              className="erp-textarea"
              rows={2}
              disabled={sameAsBilling}
              value={sameAsBilling ? form.billingAddress : form.shippingAddress}
              onChange={(e) => setForm({ ...form, shippingAddress: e.target.value })}
            />
          </div>

          <div className="col-12">
            <label className="erp-label">Notes</label>
            <input
              type="text"
              className="erp-input"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </div>
        </div>
      </form>
    </Modal>
  );
};

export default CustomerFormModal;
