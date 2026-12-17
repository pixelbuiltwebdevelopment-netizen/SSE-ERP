import React, { useState, useEffect } from 'react';
import { SlidersHorizontal, Save, Upload } from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import { billingApi } from '../../api/billingApi';
import BillingNavTabs, { INDIAN_STATES, sanitizeNumericInput } from './components/BillingNavTabs';

const BillingSettingsPage = () => {
  const [form, setForm] = useState({
    companyLegalName: '',
    tradeName: '',
    logoUrl: '',
    registeredAddress: '',
    branchAddress: '',
    state: 'Telangana',
    stateCode: '36',
    pinCode: '',
    phone: '',
    email: '',
    website: '',
    gstin: '',
    cin: '',
    pan: '',
    bankDetails: {
      bankName: '',
      accountName: '',
      accountNumber: '',
      ifscCode: '',
      branch: '',
      upiId: '',
    },
    authorizedSignatoryName: 'D.VENKATA LAKSHMI',
    authorizedSignatoryDesignation: 'Authorized Signatory',
    signatureUrl: '',
    stampText: 'Satya Sai Electricals Miryalaguda',
    stampUrl: '',
    showStampOnQuotation: true,
    showStampOnProforma: true,
    showStampOnInvoice: true,
    headerText: '',
    footerText: '',
    defaultQuotationTerms: '',
    defaultProformaTerms: '',
    defaultInvoiceTerms: '',
    paymentInstructions: '',
    quotationPrefix: 'QTN',
    proformaPrefix: 'PI',
    invoicePrefix: 'INV',
    defaultGstPercentage: 18,
  });

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const res = await billingApi.getSettings();
        if (res.data) {
          const isStampV2 = Number(res.data.stampDefaultsVersion || 0) >= 2;
          setForm((prev) => ({
            ...prev,
            ...res.data,
            ...(isStampV2
              ? {}
              : {
                  showStampOnQuotation: true,
                  showStampOnProforma: true,
                  showStampOnInvoice: true,
                }),
            bankDetails: { ...prev.bankDetails, ...(res.data.bankDetails || {}) },
          }));
        }
      } catch (err) {
        setError(err.response?.data?.message || 'Failed to load company settings');
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const handleStateChange = (stateName) => {
    const matched = INDIAN_STATES.find((s) => s.name === stateName);
    setForm((prev) => ({
      ...prev,
      state: stateName,
      stateCode: matched ? matched.code : prev.stateCode,
    }));
  };

  const handleAssetUpload = async (e, assetType) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const res = await billingApi.uploadSettingsAsset(file, assetType);
      if (assetType === 'logo') {
        setForm((p) => ({ ...p, logoUrl: res.data.url, logoPublicId: res.data.publicId || '' }));
      } else if (assetType === 'stamp') {
        setForm((p) => ({ ...p, stampUrl: res.data.url, stampPublicId: res.data.publicId || '' }));
      } else {
        setForm((p) => ({ ...p, signatureUrl: res.data.url, signaturePublicId: res.data.publicId || '' }));
      }
      const assetLabel =
        assetType === 'logo'
          ? 'Company logo'
          : assetType === 'stamp'
          ? 'Company stamp'
          : 'Authorized signature';
      setMsg(`${assetLabel} uploaded.`);
    } catch (err) {
      setError(err.response?.data?.message || 'Upload failed');
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setMsg('');
    setError('');
    try {
      const res = await billingApi.updateSettings(form);
      setForm((prev) => ({ ...prev, ...res.data }));
      setMsg('Company letterhead & document settings saved successfully.');
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="erp-fade-in pb-4">
      <PageHeader
        title="Company & Document Letterhead Settings"
        subtitle="Configure official legal letterhead, logo, GSTIN, bank details, signature & terms for Quotations and Tax Invoices"
        breadcrumbs={[{ label: 'Billing' }, { label: 'Company & Document Settings' }]}
      />

      <BillingNavTabs />

      {msg && <div className="alert alert-success small py-2 mb-3">{msg}</div>}
      {error && <div className="alert alert-danger small py-2 mb-3">{error}</div>}

      {loading ? (
        <div className="erp-card p-5 text-center text-muted small">Loading settings...</div>
      ) : (
        <form onSubmit={handleSave} className="erp-card p-4">
          <div className="row g-3">
            <div className="col-12">
              <h6 className="fw-bold border-bottom pb-2 mb-2 d-flex align-items-center gap-2">
                <SlidersHorizontal size={16} className="text-primary" /> Company Identity &amp; Tax Registration
              </h6>
            </div>

            <div className="col-md-4">
              <label className="erp-label">Company Legal Name *</label>
              <input type="text" className="erp-input" value={form.companyLegalName} onChange={(e) => setForm({ ...form, companyLegalName: e.target.value })} required />
            </div>
            <div className="col-md-4">
              <label className="erp-label">Trade / Brand Name</label>
              <input type="text" className="erp-input" value={form.tradeName} onChange={(e) => setForm({ ...form, tradeName: e.target.value })} />
            </div>
            <div className="col-md-4">
              <label className="erp-label">Website</label>
              <input type="text" className="erp-input" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} />
            </div>

            <div className="col-md-3">
              <label className="erp-label">GSTIN</label>
              <input type="text" className="erp-input text-uppercase" value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })} />
            </div>
            <div className="col-md-3">
              <label className="erp-label">PAN</label>
              <input type="text" className="erp-input text-uppercase" value={form.pan} onChange={(e) => setForm({ ...form, pan: e.target.value.toUpperCase() })} />
            </div>
            <div className="col-md-3">
              <label className="erp-label">CIN</label>
              <input type="text" className="erp-input text-uppercase" value={form.cin} onChange={(e) => setForm({ ...form, cin: e.target.value.toUpperCase() })} />
            </div>
            <div className="col-md-3">
              <label className="erp-label">Default GST %</label>
              <input type="text" inputMode="decimal" className="erp-input" value={form.defaultGstPercentage} onChange={(e) => setForm({ ...form, defaultGstPercentage: sanitizeNumericInput(e.target.value) })} />
            </div>

            <div className="col-md-4">
              <label className="erp-label">Phone Number</label>
              <input type="text" className="erp-input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </div>
            <div className="col-md-4">
              <label className="erp-label">Official Email</label>
              <input type="email" className="erp-input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
            <div className="col-md-2">
              <label className="erp-label">Supplier State</label>
              <select className="erp-select" value={form.state} onChange={(e) => handleStateChange(e.target.value)}>
                <option value="">Select</option>
                {INDIAN_STATES.map((s) => (
                  <option key={s.code} value={s.name}>{s.name}</option>
                ))}
              </select>
            </div>
            <div className="col-md-2">
              <label className="erp-label">State Code</label>
              <input type="text" className="erp-input" value={form.stateCode} onChange={(e) => setForm({ ...form, stateCode: e.target.value })} />
            </div>

            <div className="col-md-6">
              <label className="erp-label">Registered Address</label>
              <textarea className="erp-textarea" rows={2} value={form.registeredAddress} onChange={(e) => setForm({ ...form, registeredAddress: e.target.value })} />
            </div>
            <div className="col-md-6">
              <label className="erp-label">Branch / Works Address</label>
              <textarea className="erp-textarea" rows={2} value={form.branchAddress} onChange={(e) => setForm({ ...form, branchAddress: e.target.value })} />
            </div>

            {/* Logo, Signature & Stamp Uploads */}
            <div className="col-md-4">
              <div className="p-3 rounded-3 bg-light border h-100">
                <label className="erp-label">Company Logo (Used in A4 PDF Header)</label>
                <div className="d-flex align-items-center gap-3">
                  {form.logoUrl && (
                    <img src={form.logoUrl} alt="Company Logo" style={{ height: 48, width: 48, objectFit: 'contain', background: '#fff', borderRadius: 6, border: '1px solid #cbd5e1', padding: 4 }} />
                  )}
                  <label className="erp-btn erp-btn-secondary erp-btn-sm mb-0" style={{ cursor: 'pointer' }}>
                    <Upload size={14} /> Upload Logo
                    <input type="file" accept="image/*" hidden onChange={(e) => handleAssetUpload(e, 'logo')} />
                  </label>
                </div>
              </div>
            </div>
            <div className="col-md-4">
              <div className="p-3 rounded-3 bg-light border h-100">
                <label className="erp-label">Authorized Signature Image</label>
                <div className="d-flex align-items-center gap-3 flex-wrap">
                  {form.signatureUrl ? (
                    <img src={form.signatureUrl} alt="Signature" style={{ height: 48, width: 110, objectFit: 'contain', background: '#fff', borderRadius: 6, border: '1px solid #cbd5e1', padding: 4 }} />
                  ) : (
                    <span className="px-2 py-1 rounded bg-white border small fw-semibold fst-italic" style={{ color: '#163072', fontFamily: 'Georgia, serif' }}>
                      {form.authorizedSignatoryName || 'D.VENKATA LAKSHMI'}
                    </span>
                  )}
                  <label className="erp-btn erp-btn-secondary erp-btn-sm mb-0" style={{ cursor: 'pointer' }}>
                    <Upload size={14} /> Upload Signature
                    <input type="file" accept="image/*" hidden onChange={(e) => handleAssetUpload(e, 'signature')} />
                  </label>
                </div>
              </div>
            </div>
            <div className="col-md-4">
              <div className="p-3 rounded-3 bg-light border h-100">
                <label className="erp-label">Company Stamp (Optional Image)</label>
                <div className="d-flex align-items-center gap-3 flex-wrap">
                  {form.stampUrl ? (
                    <img src={form.stampUrl} alt="Company Stamp" style={{ height: 48, width: 48, objectFit: 'contain', background: '#fff', borderRadius: '50%', border: '1px solid #cbd5e1', padding: 4 }} />
                  ) : (
                    <span className="small text-muted">Auto seal: <strong>{form.stampText || 'Satya Sai Electricals Miryalaguda'}</strong></span>
                  )}
                  <label className="erp-btn erp-btn-secondary erp-btn-sm mb-0" style={{ cursor: 'pointer' }}>
                    <Upload size={14} /> Upload Stamp
                    <input type="file" accept="image/*" hidden onChange={(e) => handleAssetUpload(e, 'stamp')} />
                  </label>
                </div>
              </div>
            </div>

            {/* Bank Details */}
            <div className="col-12 mt-4">
              <h6 className="fw-bold border-bottom pb-2 mb-2">Bank &amp; Payment Details</h6>
            </div>
            <div className="col-md-4">
              <label className="erp-label">Bank Name</label>
              <input type="text" className="erp-input" value={form.bankDetails.bankName} onChange={(e) => setForm({ ...form, bankDetails: { ...form.bankDetails, bankName: e.target.value } })} />
            </div>
            <div className="col-md-4">
              <label className="erp-label">Account Holder Name</label>
              <input type="text" className="erp-input" value={form.bankDetails.accountName} onChange={(e) => setForm({ ...form, bankDetails: { ...form.bankDetails, accountName: e.target.value } })} />
            </div>
            <div className="col-md-4">
              <label className="erp-label">Account Number</label>
              <input type="text" className="erp-input" value={form.bankDetails.accountNumber} onChange={(e) => setForm({ ...form, bankDetails: { ...form.bankDetails, accountNumber: e.target.value } })} />
            </div>
            <div className="col-md-4">
              <label className="erp-label">IFSC Code</label>
              <input type="text" className="erp-input text-uppercase" value={form.bankDetails.ifscCode} onChange={(e) => setForm({ ...form, bankDetails: { ...form.bankDetails, ifscCode: e.target.value.toUpperCase() } })} />
            </div>
            <div className="col-md-4">
              <label className="erp-label">Bank Branch</label>
              <input type="text" className="erp-input" value={form.bankDetails.branch} onChange={(e) => setForm({ ...form, bankDetails: { ...form.bankDetails, branch: e.target.value } })} />
            </div>
            <div className="col-md-4">
              <label className="erp-label">UPI ID</label>
              <input type="text" className="erp-input" value={form.bankDetails.upiId} onChange={(e) => setForm({ ...form, bankDetails: { ...form.bankDetails, upiId: e.target.value } })} />
            </div>

            {/* Signatory, Prefixes & Terms */}
            <div className="col-12 mt-4">
              <h6 className="fw-bold border-bottom pb-2 mb-2">Signatory, Numbering &amp; Terms</h6>
            </div>
            <div className="col-md-3">
              <label className="erp-label">Authorized Signatory Name</label>
              <input type="text" className="erp-input" value={form.authorizedSignatoryName} onChange={(e) => setForm({ ...form, authorizedSignatoryName: e.target.value })} />
            </div>
            <div className="col-md-3">
              <label className="erp-label">Signatory Designation</label>
              <input type="text" className="erp-input" value={form.authorizedSignatoryDesignation} onChange={(e) => setForm({ ...form, authorizedSignatoryDesignation: e.target.value })} />
            </div>
            <div className="col-md-2">
              <label className="erp-label">Quotation Prefix</label>
              <input type="text" className="erp-input text-uppercase" value={form.quotationPrefix} onChange={(e) => setForm({ ...form, quotationPrefix: e.target.value.toUpperCase() })} />
            </div>
            <div className="col-md-2">
              <label className="erp-label">Proforma Prefix</label>
              <input type="text" className="erp-input text-uppercase" value={form.proformaPrefix} onChange={(e) => setForm({ ...form, proformaPrefix: e.target.value.toUpperCase() })} />
            </div>
            <div className="col-md-2">
              <label className="erp-label">Invoice Prefix</label>
              <input type="text" className="erp-input text-uppercase" value={form.invoicePrefix} onChange={(e) => setForm({ ...form, invoicePrefix: e.target.value.toUpperCase() })} />
            </div>

            <div className="col-md-6">
              <label className="erp-label">Company Stamp Text</label>
              <input
                type="text"
                className="erp-input"
                placeholder="Satya Sai Electricals Miryalaguda"
                value={form.stampText || ''}
                onChange={(e) => setForm({ ...form, stampText: e.target.value })}
              />
            </div>
            <div className="col-md-6 d-flex flex-column justify-content-end">
              <label className="erp-label">
                Show Company Stamp On{' '}
                <span className="text-muted fw-normal">(Controlled per document in Create / Edit)</span>
              </label>
              <div className="d-flex align-items-center gap-4 flex-wrap py-2">
                <label className="d-flex align-items-center gap-2 small fw-semibold mb-0" style={{ cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={Boolean(form.showStampOnQuotation)}
                    onChange={(e) => setForm({ ...form, showStampOnQuotation: e.target.checked })}
                  />
                  Quotations
                </label>
                <label className="d-flex align-items-center gap-2 small fw-semibold mb-0" style={{ cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={Boolean(form.showStampOnProforma)}
                    onChange={(e) => setForm({ ...form, showStampOnProforma: e.target.checked })}
                  />
                  Proforma Invoices
                </label>
                <label className="d-flex align-items-center gap-2 small fw-semibold mb-0" style={{ cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={Boolean(form.showStampOnInvoice)}
                    onChange={(e) => setForm({ ...form, showStampOnInvoice: e.target.checked })}
                  />
                  Tax Invoices
                </label>
              </div>
            </div>

            <div className="col-md-6">
              <label className="erp-label">Letterhead Header Tagline</label>
              <input type="text" className="erp-input" value={form.headerText} onChange={(e) => setForm({ ...form, headerText: e.target.value })} />
            </div>
            <div className="col-md-6">
              <label className="erp-label">Document Footer Text</label>
              <input type="text" className="erp-input" value={form.footerText} onChange={(e) => setForm({ ...form, footerText: e.target.value })} />
            </div>

            <div className="col-md-4">
              <label className="erp-label">Default Quotation Terms &amp; Conditions</label>
              <textarea className="erp-textarea" rows={4} value={form.defaultQuotationTerms} onChange={(e) => setForm({ ...form, defaultQuotationTerms: e.target.value })} />
            </div>
            <div className="col-md-4">
              <label className="erp-label">Default Proforma Invoice Terms &amp; Conditions</label>
              <textarea className="erp-textarea" rows={4} value={form.defaultProformaTerms} onChange={(e) => setForm({ ...form, defaultProformaTerms: e.target.value })} />
            </div>
            <div className="col-md-4">
              <label className="erp-label">Default Invoice Terms &amp; Conditions</label>
              <textarea className="erp-textarea" rows={4} value={form.defaultInvoiceTerms} onChange={(e) => setForm({ ...form, defaultInvoiceTerms: e.target.value })} />
            </div>

            <div className="col-12">
              <label className="erp-label">Payment Instructions</label>
              <input type="text" className="erp-input" value={form.paymentInstructions} onChange={(e) => setForm({ ...form, paymentInstructions: e.target.value })} />
            </div>

            <div className="col-12 d-flex justify-content-end mt-3">
              <button type="submit" className="erp-btn erp-btn-primary" disabled={saving}>
                <Save size={16} /> {saving ? 'Saving...' : 'Save Company Letterhead Settings'}
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
};

export default BillingSettingsPage;
