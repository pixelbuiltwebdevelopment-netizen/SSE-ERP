import React, { useState, useEffect, useCallback } from 'react';
import { CreditCard, Plus, Search } from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import StatusBadge from '../../components/common/StatusBadge';
import EmptyState from '../../components/common/EmptyState';
import Pagination from '../../components/common/Pagination';
import Modal from '../../components/common/Modal';
import { billingApi } from '../../api/billingApi';
import BillingNavTabs, { formatINR, formatShortDate, sanitizeNumericInput } from './components/BillingNavTabs';

const BillingPaymentsPage = () => {
  const [payments, setPayments] = useState([]);
  const [openInvoices, setOpenInvoices] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [paymentMode, setPaymentMode] = useState('');
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const [showRecordModal, setShowRecordModal] = useState(false);
  const [form, setForm] = useState({
    invoiceId: '',
    amount: '',
    paymentDate: new Date().toISOString().split('T')[0],
    paymentMode: 'NEFT',
    transactionReference: '',
    remarks: '',
  });
  const [submitting, setSubmitting] = useState(false);

  const fetchPayments = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [payRes, invRes] = await Promise.all([
        billingApi.getPayments({
          page,
          limit: 15,
          search: search || undefined,
          paymentMode: paymentMode || undefined,
        }),
        billingApi.getInvoices({ limit: 100 }),
      ]);
      setPayments(payRes.data.payments || []);
      setPagination(payRes.data.pagination || { page: 1, pages: 1, total: 0 });
      const open = (invRes.data?.invoices || []).filter(
        (i) => i.status !== 'Draft' && i.status !== 'Cancelled' && i.outstandingBalance > 0
      );
      setOpenInvoices(open);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load payments');
    } finally {
      setLoading(false);
    }
  }, [page, search, paymentMode]);

  useEffect(() => {
    fetchPayments();
  }, [fetchPayments]);

  const handleRecord = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const res = await billingApi.recordPayment({
        ...form,
        amount: Number(form.amount),
      });
      setMsg(res.message);
      setShowRecordModal(false);
      fetchPayments();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to record payment');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="erp-fade-in pb-4">
      <PageHeader
        title="Payments & Receipts Ledger"
        subtitle="Track partial and full customer payments, transaction references, and invoice settlements"
        breadcrumbs={[{ label: 'Billing' }, { label: 'Payments' }]}
        actions={
          <button
            type="button"
            className="erp-btn erp-btn-primary erp-btn-sm"
            onClick={() => {
              setForm({
                invoiceId: '',
                amount: '',
                paymentDate: new Date().toISOString().split('T')[0],
                paymentMode: 'NEFT',
                transactionReference: '',
                remarks: '',
              });
              setShowRecordModal(true);
            }}
          >
            <Plus size={15} /> Record Payment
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
                placeholder="Search receipt #, invoice #, customer, or UTR..."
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
              value={paymentMode}
              onChange={(e) => {
                setPaymentMode(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Payment Modes</option>
              <option value="NEFT">NEFT</option>
              <option value="RTGS">RTGS</option>
              <option value="IMPS">IMPS</option>
              <option value="UPI">UPI</option>
              <option value="Bank Transfer">Bank Transfer</option>
              <option value="Cheque">Cheque</option>
              <option value="Cash">Cash</option>
              <option value="Card">Card</option>
            </select>
          </div>
        </div>
      </div>

      <div className="erp-table-container">
        {loading ? (
          <div className="p-4 text-center text-muted small">Loading payment ledger...</div>
        ) : payments.length === 0 ? (
          <EmptyState
            icon={CreditCard}
            title="No payment receipts found"
            description="Record customer payments against issued invoices to track collections."
            actionLabel="Record Payment"
            onAction={() => setShowRecordModal(true)}
          />
        ) : (
          <div className="table-responsive">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>Receipt #</th>
                  <th>Date</th>
                  <th>Invoice #</th>
                  <th>Customer</th>
                  <th>Mode / Reference</th>
                  <th className="text-end">Amount Paid</th>
                  <th className="text-end">Invoice Balance</th>
                  <th>Recorded By</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p._id}>
                    <td className="font-monospace fw-bold small text-success">{p.receiptNumber}</td>
                    <td className="small">{formatShortDate(p.paymentDate)}</td>
                    <td className="font-monospace small fw-semibold text-primary">{p.invoiceNumber}</td>
                    <td className="small fw-semibold">{p.customerName || p.customerId?.customerName}</td>
                    <td className="small">
                      <StatusBadge status={p.paymentMode} size="sm" />
                      {p.transactionReference && <div className="text-muted font-monospace mt-0.5">{p.transactionReference}</div>}
                    </td>
                    <td className="small text-end fw-bold text-success">{formatINR(p.amount)}</td>
                    <td className="small text-end">{formatINR(p.invoiceId?.outstandingBalance ?? 0)}</td>
                    <td className="small text-muted">{p.recordedByName}</td>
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

      <Modal
        show={showRecordModal}
        onClose={() => setShowRecordModal(false)}
        title="Record Customer Payment"
        icon={CreditCard}
        footer={
          <>
            <button type="button" className="erp-btn erp-btn-secondary erp-btn-sm" onClick={() => setShowRecordModal(false)}>Cancel</button>
            <button type="submit" form="ledger-pay-form" className="erp-btn erp-btn-success erp-btn-sm" disabled={submitting}>
              {submitting ? 'Saving...' : 'Save Payment Receipt'}
            </button>
          </>
        }
      >
        <form id="ledger-pay-form" onSubmit={handleRecord}>
          <div className="row g-3">
            <div className="col-12">
              <label className="erp-label">Select Open Invoice *</label>
              <select
                className="erp-select"
                value={form.invoiceId}
                onChange={(e) => {
                  const inv = openInvoices.find((i) => i._id === e.target.value);
                  setForm({
                    ...form,
                    invoiceId: e.target.value,
                    amount: inv ? inv.outstandingBalance : '',
                  });
                }}
                required
              >
                <option value="">Choose unpaid/partially paid invoice...</option>
                {openInvoices.map((inv) => (
                  <option key={inv._id} value={inv._id}>
                    {inv.invoiceNumber} — {inv.customerSnapshot?.customerName} (Due: {formatINR(inv.outstandingBalance)})
                  </option>
                ))}
              </select>
            </div>
            <div className="col-md-6">
              <label className="erp-label">Amount (₹) *</label>
              <input type="text" inputMode="decimal" className="erp-input" value={form.amount} onChange={(e) => setForm({ ...form, amount: sanitizeNumericInput(e.target.value) })} required />
            </div>
            <div className="col-md-6">
              <label className="erp-label">Payment Date *</label>
              <input type="date" className="erp-input" value={form.paymentDate} onChange={(e) => setForm({ ...form, paymentDate: e.target.value })} required />
            </div>
            <div className="col-md-6">
              <label className="erp-label">Payment Mode</label>
              <select className="erp-select" value={form.paymentMode} onChange={(e) => setForm({ ...form, paymentMode: e.target.value })}>
                <option value="NEFT">NEFT</option>
                <option value="RTGS">RTGS</option>
                <option value="IMPS">IMPS</option>
                <option value="UPI">UPI</option>
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="Cheque">Cheque</option>
                <option value="Cash">Cash</option>
                <option value="Card">Card</option>
              </select>
            </div>
            <div className="col-md-6">
              <label className="erp-label">Transaction Reference</label>
              <input type="text" className="erp-input" value={form.transactionReference} onChange={(e) => setForm({ ...form, transactionReference: e.target.value })} />
            </div>
            <div className="col-12">
              <label className="erp-label">Remarks</label>
              <input type="text" className="erp-input" value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} />
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default BillingPaymentsPage;
