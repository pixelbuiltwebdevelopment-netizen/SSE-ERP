import React, { useState, useEffect, useCallback } from 'react';
import {
  FileCheck2,
  Plus,
  Search,
  Eye,
  Edit2,
  Send,
  CreditCard,
  XCircle,
  Trash2,
} from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import StatusBadge from '../../components/common/StatusBadge';
import EmptyState from '../../components/common/EmptyState';
import Pagination from '../../components/common/Pagination';
import Modal from '../../components/common/Modal';
import { billingApi } from '../../api/billingApi';
import BillingNavTabs, { formatINR, formatShortDate, sanitizeNumericInput } from './components/BillingNavTabs';
import CommercialDocBuilderModal from './components/CommercialDocBuilderModal';
import DocumentPreviewModal from './components/DocumentPreviewModal';

const getInvoiceDisplayStatus = (inv) => {
  if (!inv) return 'Pending';
  if (inv.status === 'Cancelled') return 'Cancelled';
  if (inv.status === 'Draft') return 'Draft';
  if (
    inv.status === 'Paid' ||
    inv.paymentStatus === 'Paid' ||
    (Number(inv.grandTotal || 0) > 0 && Number(inv.outstandingBalance ?? 1) <= 0.01)
  ) {
    return 'Paid';
  }
  return 'Pending';
};

const BillingInvoicesPage = () => {
  const [invoices, setInvoices] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const [showBuilder, setShowBuilder] = useState(false);
  const [editingDoc, setEditingDoc] = useState(null);

  const [previewDoc, setPreviewDoc] = useState(null);
  const [showPreview, setShowPreview] = useState(false);

  // Record Payment Modal
  const [paymentInvoice, setPaymentInvoice] = useState(null);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [paymentForm, setPaymentForm] = useState({
    amount: '',
    paymentDate: new Date().toISOString().split('T')[0],
    paymentMode: 'NEFT',
    transactionReference: '',
    remarks: '',
  });
  const [paymentSubmitting, setPaymentSubmitting] = useState(false);

  // Cancel Invoice Modal
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelReason, setCancelReason] = useState('');

  const fetchInvoices = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await billingApi.getInvoices({
        page,
        limit: 15,
        search: search || undefined,
        status: status || undefined,
      });
      setInvoices(res.data.invoices || []);
      setPagination(res.data.pagination || { page: 1, pages: 1, total: 0 });
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load invoices');
    } finally {
      setLoading(false);
    }
  }, [page, search, status]);

  useEffect(() => {
    fetchInvoices();
  }, [fetchInvoices]);

  const handleOpenPreview = async (inv) => {
    try {
      const res = await billingApi.getInvoiceById(inv._id);
      setPreviewDoc(res.data.invoice);
      setShowPreview(true);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load invoice');
    }
  };

  const handleIssueInvoice = async (inv) => {
    if (!window.confirm(`Issue invoice ${inv.invoiceNumber}? Once issued, silent editing is locked.`)) return;
    try {
      const res = await billingApi.issueInvoice(inv._id);
      setMsg(res.message);
      fetchInvoices();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to issue invoice');
    }
  };

  const openRecordPayment = (inv) => {
    setPaymentInvoice(inv);
    setPaymentForm({
      amount: inv.outstandingBalance,
      paymentDate: new Date().toISOString().split('T')[0],
      paymentMode: 'NEFT',
      transactionReference: '',
      remarks: '',
    });
    setShowPaymentModal(true);
  };

  const handleRecordPayment = async (e) => {
    e.preventDefault();
    if (!paymentInvoice) return;
    setPaymentSubmitting(true);
    setError('');
    try {
      const res = await billingApi.recordPayment({
        invoiceId: paymentInvoice._id,
        ...paymentForm,
        amount: Number(paymentForm.amount),
      });
      setMsg(res.message);
      setShowPaymentModal(false);
      fetchInvoices();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to record payment');
    } finally {
      setPaymentSubmitting(false);
    }
  };

  const handleCancelInvoice = async (e) => {
    e.preventDefault();
    if (!cancelTarget) return;
    try {
      const res = await billingApi.cancelInvoice(cancelTarget._id, { reason: cancelReason });
      setMsg(res.message);
      setCancelTarget(null);
      setCancelReason('');
      fetchInvoices();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to cancel invoice');
    }
  };

  const handleDeleteInvoice = async (inv) => {
    if (!window.confirm(`Delete invoice ${inv.invoiceNumber}? This action cannot be undone.`)) return;
    setError('');
    try {
      const res = await billingApi.deleteInvoice(inv._id);
      setMsg(res.message || `Invoice ${inv.invoiceNumber} deleted.`);
      fetchInvoices();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to delete invoice');
    }
  };

  return (
    <div className="erp-fade-in pb-4">
      <PageHeader
        title="Invoice Management"
        subtitle="Generate tax invoices, issue finalized bills, track partial/full payments & download A4 PDFs"
        breadcrumbs={[{ label: 'Billing' }, { label: 'Invoices' }]}
        actions={
          <button
            type="button"
            className="erp-btn erp-btn-primary erp-btn-sm"
            onClick={() => {
              setEditingDoc(null);
              setShowBuilder(true);
            }}
          >
            <Plus size={15} /> Create Direct Invoice
          </button>
        }
      />

      <BillingNavTabs />

      {msg && <div className="alert alert-success small py-2 mb-3">{msg}</div>}
      {error && <div className="alert alert-danger small py-2 mb-3">{error}</div>}

      <div className="erp-card p-3 mb-3">
        <div className="row g-2">
          <div className="col-md-5">
            <div className="erp-search-group">
              <span className="erp-search-icon"><Search size={15} /></span>
              <input
                type="text"
                className="erp-input erp-search-input"
                placeholder="Search invoice #, quotation #, customer name, GSTIN..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />
            </div>
          </div>
          <div className="col-md-3">
            <select
              className="erp-select"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Statuses</option>
              <option value="Paid">Paid</option>
              <option value="Pending">Pending</option>
              <option value="Partially Paid">Partially Paid</option>
              <option value="Overdue">Overdue</option>
              <option value="Draft">Draft</option>
              <option value="Cancelled">Cancelled</option>
            </select>
          </div>
        </div>
      </div>

      <div className="erp-table-container">
        {loading ? (
          <div className="p-4 text-center text-muted small">Loading invoices...</div>
        ) : invoices.length === 0 ? (
          <EmptyState
            icon={FileCheck2}
            title="No invoices found"
            description="Create a direct invoice or convert an accepted quotation."
            actionLabel="Create Invoice"
            onAction={() => {
              setEditingDoc(null);
              setShowBuilder(true);
            }}
          />
        ) : (
          <div className="table-responsive">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>Invoice #</th>
                  <th>Customer</th>
                  <th>Date / Due</th>
                  <th className="text-end">Total</th>
                  <th className="text-end">Paid</th>
                  <th className="text-end">Balance</th>
                  <th>Status</th>
                  <th className="text-end">Actions</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((inv) => {
                  const displayStatus = getInvoiceDisplayStatus(inv);
                  return (
                  <tr key={inv._id}>
                    <td>
                      <div className="font-monospace fw-bold small text-primary">{inv.invoiceNumber}</div>
                      {inv.reference && <small className="text-muted d-block">Ref: {inv.reference}</small>}
                      {inv.quotationNumber && <small className="text-muted">From: {inv.quotationNumber}</small>}
                      {inv.creditNoteNumber && <small className="text-danger d-block">CN: {inv.creditNoteNumber}</small>}
                    </td>
                    <td className="small">
                      <div className="fw-semibold">{inv.customerSnapshot?.customerName}</div>
                      <small className="text-muted">{inv.customerSnapshot?.gstin || inv.customerSnapshot?.mobile}</small>
                    </td>
                    <td className="small">
                      <div>{formatShortDate(inv.invoiceDate)}</div>
                      <small className="text-muted">Due: {formatShortDate(inv.dueDate)}</small>
                    </td>
                    <td className="small text-end fw-bold">{formatINR(inv.grandTotal)}</td>
                    <td className="small text-end text-success fw-semibold">{formatINR(inv.totalPaid)}</td>
                    <td className="small text-end text-danger fw-bold">{formatINR(inv.outstandingBalance)}</td>
                    <td>
                      <StatusBadge status={displayStatus} size="sm" />
                      {displayStatus === 'Pending' && (inv.status === 'Partially Paid' || inv.status === 'Overdue') && (
                        <small className="text-muted d-block mt-0.5" style={{ fontSize: '0.68rem' }}>
                          {inv.status}
                        </small>
                      )}
                    </td>
                    <td className="text-end">
                      <div className="d-inline-flex flex-wrap justify-content-end gap-1">
                        <button type="button" className="erp-btn erp-btn-secondary erp-btn-sm" onClick={() => handleOpenPreview(inv)} title="Preview & Print PDF">
                          <Eye size={13} /> PDF
                        </button>
                        {inv.status === 'Draft' && (
                          <button type="button" className="erp-btn erp-btn-primary erp-btn-sm" onClick={() => handleIssueInvoice(inv)}>
                            <Send size={13} /> Issue
                          </button>
                        )}
                        {displayStatus !== 'Paid' && inv.status !== 'Cancelled' && (
                          <button
                            type="button"
                            className="erp-btn erp-btn-ghost erp-btn-sm"
                            onClick={async () => {
                              const res = await billingApi.getInvoiceById(inv._id);
                              setEditingDoc(res.data.invoice);
                              setShowBuilder(true);
                            }}
                            title={inv.status === 'Draft' ? 'Edit Draft' : 'Authorized Amendment'}
                          >
                            <Edit2 size={13} />
                          </button>
                        )}
                        {inv.status !== 'Draft' && inv.status !== 'Cancelled' && inv.outstandingBalance > 0 && (
                          <button type="button" className="erp-btn erp-btn-success erp-btn-sm" onClick={() => openRecordPayment(inv)}>
                            <CreditCard size={13} /> Pay
                          </button>
                        )}
                        {inv.status !== 'Cancelled' && inv.totalPaid === 0 && (
                          <button
                            type="button"
                            className="erp-btn erp-btn-danger-outline erp-btn-sm"
                            onClick={() => setCancelTarget(inv)}
                            title="Cancel / Credit Note"
                          >
                            <XCircle size={13} />
                          </button>
                        )}
                        {Number(inv.totalPaid || 0) === 0 && (
                          <button
                            type="button"
                            className="erp-btn erp-btn-danger-outline erp-btn-sm"
                            onClick={() => handleDeleteInvoice(inv)}
                            title="Delete Invoice"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="mt-3">
        <Pagination pagination={pagination} onPageChange={setPage} />
      </div>

      <CommercialDocBuilderModal
        show={showBuilder}
        onClose={() => setShowBuilder(false)}
        mode="INVOICE"
        initialDoc={editingDoc}
        onSaved={() => {
          setMsg('Invoice saved successfully.');
          fetchInvoices();
        }}
      />

      <DocumentPreviewModal
        show={showPreview}
        onClose={() => setShowPreview(false)}
        type="INVOICE"
        documentData={previewDoc}
      />

      {/* Record Payment Modal */}
      <Modal
        show={showPaymentModal}
        onClose={() => setShowPaymentModal(false)}
        title={`Record Payment — ${paymentInvoice?.invoiceNumber || ''}`}
        icon={CreditCard}
        footer={
          <>
            <button type="button" className="erp-btn erp-btn-secondary erp-btn-sm" onClick={() => setShowPaymentModal(false)}>Cancel</button>
            <button type="submit" form="record-payment-form" className="erp-btn erp-btn-success erp-btn-sm" disabled={paymentSubmitting}>
              {paymentSubmitting ? 'Recording...' : 'Record Payment'}
            </button>
          </>
        }
      >
        {paymentInvoice && (
          <form id="record-payment-form" onSubmit={handleRecordPayment}>
            <div className="p-2.5 rounded-3 bg-light border small mb-3 d-flex justify-content-between">
              <span>Invoice Total: <strong>{formatINR(paymentInvoice.grandTotal)}</strong></span>
              <span>Paid: <strong className="text-success">{formatINR(paymentInvoice.totalPaid)}</strong></span>
              <span>Outstanding: <strong className="text-danger">{formatINR(paymentInvoice.outstandingBalance)}</strong></span>
            </div>
            <div className="row g-3">
              <div className="col-md-6">
                <label className="erp-label">Payment Amount (₹) *</label>
                <input
                  type="text"
                  inputMode="decimal"
                  className="erp-input"
                  value={paymentForm.amount}
                  onChange={(e) => setPaymentForm({ ...paymentForm, amount: sanitizeNumericInput(e.target.value) })}
                  required
                />
              </div>
              <div className="col-md-6">
                <label className="erp-label">Payment Date *</label>
                <input
                  type="date"
                  className="erp-input"
                  value={paymentForm.paymentDate}
                  onChange={(e) => setPaymentForm({ ...paymentForm, paymentDate: e.target.value })}
                  required
                />
              </div>
              <div className="col-md-6">
                <label className="erp-label">Payment Mode *</label>
                <select
                  className="erp-select"
                  value={paymentForm.paymentMode}
                  onChange={(e) => setPaymentForm({ ...paymentForm, paymentMode: e.target.value })}
                >
                  <option value="NEFT">NEFT</option>
                  <option value="RTGS">RTGS</option>
                  <option value="IMPS">IMPS</option>
                  <option value="UPI">UPI</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Cheque">Cheque</option>
                  <option value="Cash">Cash</option>
                  <option value="Card">Card</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div className="col-md-6">
                <label className="erp-label">Transaction Reference / UTR</label>
                <input
                  type="text"
                  className="erp-input"
                  value={paymentForm.transactionReference}
                  onChange={(e) => setPaymentForm({ ...paymentForm, transactionReference: e.target.value })}
                />
              </div>
              <div className="col-12">
                <label className="erp-label">Remarks</label>
                <input
                  type="text"
                  className="erp-input"
                  value={paymentForm.remarks}
                  onChange={(e) => setPaymentForm({ ...paymentForm, remarks: e.target.value })}
                />
              </div>
            </div>
          </form>
        )}
      </Modal>

      {/* Cancel Invoice Modal */}
      <Modal
        show={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        title={`Cancel Invoice — ${cancelTarget?.invoiceNumber || ''}`}
        icon={XCircle}
        footer={
          <>
            <button type="button" className="erp-btn erp-btn-secondary erp-btn-sm" onClick={() => setCancelTarget(null)}>Close</button>
            <button type="submit" form="cancel-invoice-form" className="erp-btn erp-btn-danger erp-btn-sm">Confirm Cancellation</button>
          </>
        }
      >
        <form id="cancel-invoice-form" onSubmit={handleCancelInvoice}>
          <p className="small text-muted">
            Cancelling an issued invoice generates a Credit Note number and zeroes the outstanding balance.
          </p>
          <label className="erp-label">Cancellation Reason *</label>
          <textarea
            className="erp-textarea"
            rows={3}
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            required
          />
        </form>
      </Modal>
    </div>
  );
};

export default BillingInvoicesPage;
