import React, { useState, useEffect, useCallback } from 'react';
import {
  FileText,
  Plus,
  Search,
  Eye,
  Edit2,
  Copy,
  CheckCircle2,
  ArrowRightCircle,
  XCircle,
  Trash2,
} from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import StatusBadge from '../../components/common/StatusBadge';
import EmptyState from '../../components/common/EmptyState';
import Pagination from '../../components/common/Pagination';
import { billingApi } from '../../api/billingApi';
import BillingNavTabs, { formatINR, formatShortDate } from './components/BillingNavTabs';
import CommercialDocBuilderModal from './components/CommercialDocBuilderModal';
import DocumentPreviewModal from './components/DocumentPreviewModal';

const BillingQuotationsPage = () => {
  const [quotations, setQuotations] = useState([]);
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

  const fetchQuotations = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await billingApi.getQuotations({
        page,
        limit: 15,
        search: search || undefined,
        status: status || undefined,
      });
      setQuotations(res.data.quotations || []);
      setPagination(res.data.pagination || { page: 1, pages: 1, total: 0 });
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load quotations');
    } finally {
      setLoading(false);
    }
  }, [page, search, status]);

  useEffect(() => {
    fetchQuotations();
  }, [fetchQuotations]);

  const handleOpenPreview = async (q) => {
    try {
      const res = await billingApi.getQuotationById(q._id);
      setPreviewDoc(res.data);
      setShowPreview(true);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load quotation for preview');
    }
  };

  const handleStatusChange = async (q, nextStatus) => {
    if (!window.confirm(`Mark quotation ${q.quotationNumber} as ${nextStatus}?`)) return;
    try {
      const res = await billingApi.updateQuotationStatus(q._id, { status: nextStatus });
      setMsg(res.message);
      fetchQuotations();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to update quotation status');
    }
  };

  const handleDuplicate = async (q) => {
    try {
      const res = await billingApi.duplicateQuotation(q._id);
      setMsg(res.message);
      fetchQuotations();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to duplicate quotation');
    }
  };

  const handleDelete = async (q) => {
    if (!window.confirm(`Delete quotation ${q.quotationNumber}? This action cannot be undone.`)) return;
    setError('');
    try {
      const res = await billingApi.deleteQuotation(q._id);
      setMsg(res.message || `Quotation ${q.quotationNumber} deleted.`);
      fetchQuotations();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to delete quotation');
    }
  };

  const handleConvertToInvoice = async (q) => {
    if (!window.confirm(`Convert accepted quotation ${q.quotationNumber} into a new Invoice?`)) return;
    try {
      const res = await billingApi.convertQuotationToInvoice(q._id, { issueImmediately: false });
      setMsg(`${res.message}. You can review and issue it from the Invoices tab.`);
      fetchQuotations();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to convert quotation');
    }
  };

  const handleConvertToProforma = async (q) => {
    if (!window.confirm(`Convert accepted quotation ${q.quotationNumber} into a Proforma Invoice?`)) return;
    try {
      const res = await billingApi.convertQuotationToProforma(q._id, { issueImmediately: false });
      setMsg(`${res.message}. You can review and issue it from the Proforma Invoices tab.`);
      fetchQuotations();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to convert quotation to Proforma Invoice');
    }
  };

  return (
    <div className="erp-fade-in pb-4">
      <PageHeader
        title="Quotation Management"
        subtitle="Build GST quotations, preview A4 PDFs, track acceptance, duplicate revisions & convert to invoices"
        breadcrumbs={[{ label: 'Billing' }, { label: 'Quotations' }]}
        actions={
          <button
            type="button"
            className="erp-btn erp-btn-primary erp-btn-sm"
            onClick={() => {
              setEditingDoc(null);
              setShowBuilder(true);
            }}
          >
            <Plus size={15} /> Create Quotation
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
                placeholder="Search quotation #, customer name, mobile, GSTIN..."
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
              <option value="Draft">Draft</option>
              <option value="Sent">Sent</option>
              <option value="Accepted">Accepted</option>
              <option value="Rejected">Rejected</option>
              <option value="Expired">Expired</option>
              <option value="Converted to Invoice">Converted to Invoice</option>
            </select>
          </div>
        </div>
      </div>

      <div className="erp-table-container">
        {loading ? (
          <div className="p-4 text-center text-muted small">Loading quotations...</div>
        ) : quotations.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="No quotations found"
            description="Create a commercial quotation using products from your catalogue."
            actionLabel="Create Quotation"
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
                  <th>Quotation #</th>
                  <th>Customer</th>
                  <th>Date / Validity</th>
                  <th className="text-end">Taxable</th>
                  <th className="text-end">GST</th>
                  <th className="text-end">Grand Total</th>
                  <th>Status</th>
                  <th className="text-end">Actions</th>
                </tr>
              </thead>
              <tbody>
                {quotations.map((q) => (
                  <tr key={q._id}>
                    <td>
                      <div className="font-monospace fw-bold small text-primary">{q.quotationNumber}</div>
                      {q.reference && (
                        <small className="text-muted d-block">Ref: {q.reference}</small>
                      )}
                      {q.convertedInvoiceId && (
                        <small className="text-muted">Inv: {q.convertedInvoiceId.invoiceNumber}</small>
                      )}
                    </td>
                    <td className="small">
                      <div className="fw-semibold">{q.customerSnapshot?.customerName}</div>
                      <small className="text-muted">{q.customerSnapshot?.mobile}</small>
                    </td>
                    <td className="small">
                      <div>{formatShortDate(q.quotationDate)}</div>
                      <small className="text-muted">Valid: {formatShortDate(q.validUntil)}</small>
                    </td>
                    {q.billType === 'WITHOUT_GST' ? (
                      <>
                        <td className="small text-end text-muted">—</td>
                        <td className="small text-end">
                          <span className="badge bg-light text-secondary border">Without GST</span>
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="small text-end">{formatINR(q.totalTaxableAmount)}</td>
                        <td className="small text-end">{formatINR(q.totalGst)}</td>
                      </>
                    )}
                    <td className="small text-end fw-bold">{formatINR(q.grandTotal)}</td>
                    <td><StatusBadge status={q.status} size="sm" /></td>
                    <td className="text-end">
                      <div className="d-inline-flex flex-wrap justify-content-end gap-1">
                        <button type="button" className="erp-btn erp-btn-secondary erp-btn-sm" onClick={() => handleOpenPreview(q)} title="Preview & Print PDF">
                          <Eye size={13} /> PDF
                        </button>
                        {q.status !== 'Converted to Invoice' && (
                          <button
                            type="button"
                            className="erp-btn erp-btn-ghost erp-btn-sm"
                            onClick={async () => {
                              const res = await billingApi.getQuotationById(q._id);
                              setEditingDoc(res.data);
                              setShowBuilder(true);
                            }}
                            title="Edit"
                          >
                            <Edit2 size={13} />
                          </button>
                        )}
                        <button type="button" className="erp-btn erp-btn-ghost erp-btn-sm" onClick={() => handleDuplicate(q)} title="Duplicate Quotation">
                          <Copy size={13} />
                        </button>
                        {(q.status === 'Draft' || q.status === 'Sent') && (
                          <>
                            <button type="button" className="erp-btn erp-btn-success erp-btn-sm" onClick={() => handleStatusChange(q, 'Accepted')} title="Accept">
                              <CheckCircle2 size={13} /> Accept
                            </button>
                            <button type="button" className="erp-btn erp-btn-danger-outline erp-btn-sm" onClick={() => handleStatusChange(q, 'Rejected')} title="Reject">
                              <XCircle size={13} />
                            </button>
                          </>
                        )}
                        {q.status === 'Accepted' && (
                          <>
                            <button type="button" className="erp-btn erp-btn-secondary erp-btn-sm" onClick={() => handleConvertToProforma(q)} title="Convert to Proforma Invoice">
                              <ArrowRightCircle size={13} /> Convert to PI
                            </button>
                            <button type="button" className="erp-btn erp-btn-primary erp-btn-sm" onClick={() => handleConvertToInvoice(q)}>
                              <ArrowRightCircle size={13} /> Convert to Invoice
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          className="erp-btn erp-btn-danger-outline erp-btn-sm"
                          onClick={() => handleDelete(q)}
                          title="Delete Quotation"
                        >
                          <Trash2 size={13} />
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

      <CommercialDocBuilderModal
        show={showBuilder}
        onClose={() => setShowBuilder(false)}
        mode="QUOTATION"
        initialDoc={editingDoc}
        onSaved={() => {
          setMsg('Quotation saved successfully.');
          fetchQuotations();
        }}
      />

      <DocumentPreviewModal
        show={showPreview}
        onClose={() => setShowPreview(false)}
        type="QUOTATION"
        documentData={previewDoc}
      />
    </div>
  );
};

export default BillingQuotationsPage;
