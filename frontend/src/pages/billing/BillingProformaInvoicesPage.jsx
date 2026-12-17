import React, { useState, useEffect, useCallback } from 'react';
import {
  FileSpreadsheet,
  Plus,
  Search,
  Eye,
  Edit2,
  Copy,
  Send,
  CheckCircle2,
  ArrowRightCircle,
  XCircle,
  PackageCheck,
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

const BillingProformaInvoicesPage = () => {
  const [proformaInvoices, setProformaInvoices] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [stockStatus, setStockStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const [showBuilder, setShowBuilder] = useState(false);
  const [editingDoc, setEditingDoc] = useState(null);

  const [previewDoc, setPreviewDoc] = useState(null);
  const [showPreview, setShowPreview] = useState(false);

  // Stock Arrival Tracker Modal State
  const [stockModalDoc, setStockModalDoc] = useState(null);
  const [showStockModal, setShowStockModal] = useState(false);
  const [stockItemsForm, setStockItemsForm] = useState([]);
  const [stockArrivalDate, setStockArrivalDate] = useState(new Date().toISOString().split('T')[0]);
  const [stockChallan, setStockChallan] = useState('');
  const [stockRemarks, setStockRemarks] = useState('');
  const [stockSaving, setStockSaving] = useState(false);

  const fetchProformaInvoices = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await billingApi.getProformaInvoices({
        page,
        limit: 15,
        search: search || undefined,
        status: status || undefined,
        stockStatus: stockStatus || undefined,
      });
      setProformaInvoices(res.data?.proformaInvoices || []);
      setPagination(res.data?.pagination || { page: 1, pages: 1, total: 0 });
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load proforma invoices');
    } finally {
      setLoading(false);
    }
  }, [page, search, status, stockStatus]);

  useEffect(() => {
    fetchProformaInvoices();
  }, [fetchProformaInvoices]);

  const handleOpenPreview = async (pi) => {
    try {
      const res = await billingApi.getProformaInvoiceById(pi._id);
      setPreviewDoc(res.data?.proforma || res.data);
      setShowPreview(true);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load proforma invoice for preview');
    }
  };

  const handleOpenStockTracker = async (pi) => {
    try {
      const res = await billingApi.getProformaInvoiceById(pi._id);
      const doc = res.data?.proforma || res.data;
      setStockModalDoc(doc);
      setStockItemsForm(
        (doc.items || []).map((it) => ({
          itemId: it._id,
          productName: it.productName,
          brand: it.brand || '',
          catalogueNumber: it.catalogueNumber || '',
          unit: it.unit || 'Nos',
          wantedQty: Number(it.quantity) || 0,
          receivedQuantity: String(Number(it.receivedQuantity) || 0),
          stockRemarks: it.stockRemarks || '',
        }))
      );
      setStockArrivalDate(new Date().toISOString().split('T')[0]);
      setStockChallan('');
      setStockRemarks('');
      setShowStockModal(true);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load stock tracking details');
    }
  };

  const handleSaveStockTracking = async (e) => {
    e.preventDefault();
    if (!stockModalDoc) return;
    setStockSaving(true);
    setError('');
    try {
      const res = await billingApi.updateProformaStockTracking(stockModalDoc._id, {
        arrivalDate: stockArrivalDate,
        challanNumber: stockChallan,
        remarks: stockRemarks,
        items: stockItemsForm.map((it) => ({
          itemId: it.itemId,
          receivedQuantity: Number(it.receivedQuantity) || 0,
          stockRemarks: it.stockRemarks,
        })),
      });
      setMsg(res.message || 'Stock arrival tracking updated.');
      setShowStockModal(false);
      fetchProformaInvoices();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to update stock tracking');
    } finally {
      setStockSaving(false);
    }
  };

  const handleStatusChange = async (pi, nextStatus) => {
    if (!window.confirm(`Mark Proforma Invoice ${pi.proformaNumber} as ${nextStatus}?`)) return;
    try {
      const res = await billingApi.updateProformaInvoiceStatus(pi._id, { status: nextStatus });
      setMsg(res.message);
      fetchProformaInvoices();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to update proforma invoice status');
    }
  };

  const handleDuplicate = async (pi) => {
    try {
      const res = await billingApi.duplicateProformaInvoice(pi._id);
      setMsg(res.message);
      fetchProformaInvoices();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to duplicate proforma invoice');
    }
  };

  const handleConvertToInvoice = async (pi) => {
    if (!window.confirm(`Convert Proforma Invoice ${pi.proformaNumber} into a formal Tax Invoice?`)) return;
    try {
      const res = await billingApi.convertProformaToInvoice(pi._id, { issueImmediately: false });
      setMsg(`${res.message}. You can review and issue it from the Invoices tab.`);
      fetchProformaInvoices();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to convert proforma invoice to tax invoice');
    }
  };

  const handleDelete = async (pi) => {
    if (!window.confirm(`Delete Proforma Invoice ${pi.proformaNumber}? This action cannot be undone.`)) return;
    setError('');
    try {
      const res = await billingApi.deleteProformaInvoice(pi._id);
      setMsg(res.message || `Proforma Invoice ${pi.proformaNumber} deleted.`);
      fetchProformaInvoices();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to delete proforma invoice');
    }
  };

  const getQtyMetrics = (pi) => {
    const wanted =
      Number(pi.totalWantedQty) > 0
        ? Number(pi.totalWantedQty)
        : (pi.items || []).reduce((s, it) => s + (Number(it.quantity) || 0), 0);
    const recd =
      pi.totalReceivedQty !== undefined
        ? Number(pi.totalReceivedQty) || 0
        : (pi.items || []).reduce((s, it) => s + (Number(it.receivedQuantity) || 0), 0);
    const pct = wanted > 0 ? Math.min(100, Math.round((recd / wanted) * 100)) : 0;
    return { wanted, recd, pct };
  };

  const hasPricingColumns = (pi) => {
    const vc = pi.visibleColumns;
    if (!vc) return true;
    return Boolean(vc.lp || vc.rate || vc.disc || vc.gst || vc.lineTotal);
  };

  return (
    <div className="erp-fade-in pb-4">
      <PageHeader
        title="Proforma Invoices & Wanting Stock Tracker"
        subtitle="Customize fields for product wanting lists, send to Buyers, and track stock arrivals once material arrives"
        breadcrumbs={[{ label: 'Billing' }, { label: 'Proforma Invoices' }]}
        actions={
          <button
            type="button"
            className="erp-btn erp-btn-primary erp-btn-sm"
            onClick={() => {
              setEditingDoc(null);
              setShowBuilder(true);
            }}
          >
            <Plus size={15} /> Create Proforma / Wanting List
          </button>
        }
      />

      <BillingNavTabs />

      <div className="alert alert-info small py-2 mb-3">
        <strong>Workflow:</strong> Select the <strong>Buyer</strong>, customize which columns appear (e.g. <em>Wanting List Only</em> or full pricing), send the Proforma, and use <strong>Track Stock</strong> as material arrives to monitor pending vs. received quantities.
      </div>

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
                placeholder="Search PI #, buyer name, buyer PO #, mobile, GSTIN..."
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
              <option value="">All PI Statuses</option>
              <option value="Draft">Draft</option>
              <option value="Issued">Issued (Wanting Sent)</option>
              <option value="Approved">Approved</option>
              <option value="Converted to Invoice">Converted to Invoice</option>
              <option value="Cancelled">Cancelled</option>
            </select>
          </div>
          <div className="col-md-4">
            <select
              className="erp-select"
              value={stockStatus}
              onChange={(e) => {
                setStockStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Stock Arrival States</option>
              <option value="Pending">Pending Stock Arrival</option>
              <option value="Partially Received">Partially Received</option>
              <option value="Stock Received">Stock Received (Complete)</option>
            </select>
          </div>
        </div>
      </div>

      <div className="erp-table-container">
        {loading ? (
          <div className="p-4 text-center text-muted small">Loading proforma invoices...</div>
        ) : proformaInvoices.length === 0 ? (
          <EmptyState
            icon={FileSpreadsheet}
            title="No proforma invoices found"
            description="Select a Buyer, add wanted products, customize visible columns, and track stock arrivals."
            actionLabel="Create Proforma Invoice"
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
                  <th>Proforma #</th>
                  <th>Buyer &amp; PO Ref</th>
                  <th>Date / Validity</th>
                  <th>Stock Arrival Progress</th>
                  <th>Payment / Delivery</th>
                  <th className="text-end">Value / Mode</th>
                  <th>Status</th>
                  <th className="text-end">Actions</th>
                </tr>
              </thead>
              <tbody>
                {proformaInvoices.map((pi) => {
                  const qty = getQtyMetrics(pi);
                  const showMoney = hasPricingColumns(pi);
                  const effStockStatus = pi.stockStatus || 'Pending';
                  return (
                    <tr key={pi._id}>
                      <td>
                        <div className="font-monospace fw-bold small text-primary">{pi.proformaNumber}</div>
                        {pi.reference && <small className="text-muted d-block">Ref: {pi.reference}</small>}
                        {pi.quotationNumber && <small className="text-muted d-block">Qtn: {pi.quotationNumber}</small>}
                        {pi.convertedInvoiceId && (
                          <small className="text-success d-block">Inv: {pi.convertedInvoiceId.invoiceNumber}</small>
                        )}
                      </td>
                      <td className="small">
                        <div className="fw-semibold">{pi.customerSnapshot?.customerName}</div>
                        <small className="text-muted d-block">{pi.customerSnapshot?.gstin || pi.customerSnapshot?.mobile}</small>
                        {pi.buyerPoNumber && <small className="text-primary">PO: {pi.buyerPoNumber}</small>}
                      </td>
                      <td className="small">
                        <div>{formatShortDate(pi.proformaDate)}</div>
                        <small className="text-muted">Valid: {formatShortDate(pi.validUntil)}</small>
                      </td>
                      <td className="small" style={{ minWidth: '170px' }}>
                        <div className="d-flex justify-content-between align-items-center mb-1 gap-2">
                          <StatusBadge status={effStockStatus} size="sm" />
                          <span className="fw-semibold" style={{ fontSize: '0.76rem' }}>
                            {qty.recd} / {qty.wanted} Qty
                          </span>
                        </div>
                        <div className="progress" style={{ height: '5px' }}>
                          <div
                            className={`progress-bar ${
                              effStockStatus === 'Stock Received'
                                ? 'bg-success'
                                : effStockStatus === 'Partially Received'
                                ? 'bg-warning'
                                : 'bg-secondary'
                            }`}
                            style={{ width: `${qty.pct}%` }}
                          />
                        </div>
                        {pi.lastStockUpdatedAt && (
                          <small className="text-muted d-block mt-1" style={{ fontSize: '0.7rem' }}>
                            Updated: {formatShortDate(pi.lastStockUpdatedAt)}
                          </small>
                        )}
                      </td>
                      <td className="small">
                        <div>{pi.paymentTerms || '100% Advance / Against PI'}</div>
                        <small className="text-muted">{pi.deliveryTerms || 'Ex-Works'}</small>
                      </td>
                      <td className="small text-end">
                        {showMoney ? (
                          <div>
                            <div className="fw-bold">{formatINR(pi.grandTotal)}</div>
                            <small className="text-muted">
                              {pi.billType === 'WITHOUT_GST' ? 'Without GST' : `Tax: ${formatINR(pi.totalGst)}`}
                            </small>
                          </div>
                        ) : (
                          <span className="badge bg-light text-secondary border">Wanting List</span>
                        )}
                      </td>
                      <td><StatusBadge status={pi.status} size="sm" /></td>
                      <td className="text-end">
                        <div className="d-inline-flex flex-wrap justify-content-end gap-1">
                          {pi.status !== 'Cancelled' && (
                            <button
                              type="button"
                              className="erp-btn erp-btn-secondary erp-btn-sm text-primary border-primary"
                              onClick={() => handleOpenStockTracker(pi)}
                              title="Update & Track Stock Arrival"
                            >
                              <PackageCheck size={13} /> Track Stock
                            </button>
                          )}
                          <button type="button" className="erp-btn erp-btn-secondary erp-btn-sm" onClick={() => handleOpenPreview(pi)} title="Preview & Print PDF">
                            <Eye size={13} /> PDF
                          </button>
                          {pi.status !== 'Converted to Invoice' && pi.status !== 'Cancelled' && (
                            <button
                              type="button"
                              className="erp-btn erp-btn-ghost erp-btn-sm"
                              onClick={async () => {
                                const res = await billingApi.getProformaInvoiceById(pi._id);
                                setEditingDoc(res.data?.proforma || res.data);
                                setShowBuilder(true);
                              }}
                              title="Edit Proforma Invoice"
                            >
                              <Edit2 size={13} />
                            </button>
                          )}
                          <button type="button" className="erp-btn erp-btn-ghost erp-btn-sm" onClick={() => handleDuplicate(pi)} title="Duplicate Proforma Invoice">
                            <Copy size={13} />
                          </button>
                          {pi.status === 'Draft' && (
                            <button type="button" className="erp-btn erp-btn-primary erp-btn-sm" onClick={() => handleStatusChange(pi, 'Issued')} title="Send / Issue PI">
                              <Send size={13} /> Send / Issue
                            </button>
                          )}
                          {pi.status === 'Issued' && (
                            <button type="button" className="erp-btn erp-btn-success erp-btn-sm" onClick={() => handleStatusChange(pi, 'Approved')} title="Mark Buyer Approved">
                              <CheckCircle2 size={13} /> Approve
                            </button>
                          )}
                          {(pi.status === 'Issued' || pi.status === 'Approved') && (
                            <button type="button" className="erp-btn erp-btn-primary erp-btn-sm" onClick={() => handleConvertToInvoice(pi)} title="Convert to Tax Invoice">
                              <ArrowRightCircle size={13} /> Convert to Invoice
                            </button>
                          )}
                          {pi.status !== 'Converted to Invoice' && pi.status !== 'Cancelled' && (
                            <button type="button" className="erp-btn erp-btn-danger-outline erp-btn-sm" onClick={() => handleStatusChange(pi, 'Cancelled')} title="Cancel PI">
                              <XCircle size={13} />
                            </button>
                          )}
                          <button
                            type="button"
                            className="erp-btn erp-btn-danger-outline erp-btn-sm"
                            onClick={() => handleDelete(pi)}
                            title="Delete Proforma Invoice"
                          >
                            <Trash2 size={13} />
                          </button>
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
        mode="PROFORMA"
        initialDoc={editingDoc}
        onSaved={() => {
          setMsg('Proforma Invoice saved successfully.');
          fetchProformaInvoices();
        }}
      />

      <DocumentPreviewModal
        show={showPreview}
        onClose={() => setShowPreview(false)}
        type="PROFORMA"
        documentData={previewDoc}
      />

      {/* Stock Arrival Tracker Modal */}
      <Modal
        show={showStockModal}
        onClose={() => setShowStockModal(false)}
        title={`Track Stock Arrival — ${stockModalDoc?.proformaNumber || ''}`}
        icon={PackageCheck}
        size="xl"
        footer={
          <>
            <button type="button" className="erp-btn erp-btn-secondary erp-btn-sm" onClick={() => setShowStockModal(false)}>
              Cancel
            </button>
            <button
              type="submit"
              form="proforma-stock-tracker-form"
              className="erp-btn erp-btn-primary erp-btn-sm"
              disabled={stockSaving}
            >
              {stockSaving ? 'Saving Stock Update...' : 'Save Stock Arrival Update'}
            </button>
          </>
        }
      >
        {stockModalDoc && (
          <form id="proforma-stock-tracker-form" onSubmit={handleSaveStockTracking}>
            <div className="p-2.5 rounded-3 bg-light border mb-3 d-flex flex-wrap justify-content-between align-items-center gap-2 small">
              <div>
                <div className="fw-bold text-dark">
                  Buyer: {stockModalDoc.customerSnapshot?.customerName}
                </div>
                <div className="text-muted">
                  Sent / Issued: {formatShortDate(stockModalDoc.stockSentDate || stockModalDoc.proformaDate)}
                  {stockModalDoc.buyerPoNumber ? ` • PO: ${stockModalDoc.buyerPoNumber}` : ''}
                </div>
              </div>
              <button
                type="button"
                className="erp-btn erp-btn-secondary erp-btn-sm text-success border-success"
                onClick={() =>
                  setStockItemsForm((prev) =>
                    prev.map((it) => ({ ...it, receivedQuantity: String(it.wantedQty) }))
                  )
                }
              >
                <CheckCircle2 size={14} /> Mark All Stock Received
              </button>
            </div>

            <div className="row g-2 mb-3">
              <div className="col-md-3">
                <label className="erp-label">Stock Arrival Date</label>
                <input
                  type="date"
                  className="erp-input"
                  value={stockArrivalDate}
                  onChange={(e) => setStockArrivalDate(e.target.value)}
                />
              </div>
              <div className="col-md-4">
                <label className="erp-label">Challan / DC / LR No.</label>
                <input
                  type="text"
                  className="erp-input"
                  placeholder="Optional delivery challan or transport ref"
                  value={stockChallan}
                  onChange={(e) => setStockChallan(e.target.value)}
                />
              </div>
              <div className="col-md-5">
                <label className="erp-label">Arrival Remarks</label>
                <input
                  type="text"
                  className="erp-input"
                  placeholder="e.g. Received partial lot from Bangalore warehouse"
                  value={stockRemarks}
                  onChange={(e) => setStockRemarks(e.target.value)}
                />
              </div>
            </div>

            <div className="table-responsive border rounded-3 mb-3">
              <table className="erp-table">
                <thead>
                  <tr>
                    <th>SNO</th>
                    <th>Product / Make / Cat. No.</th>
                    <th className="text-end">Wanted Qty</th>
                    <th className="text-end" style={{ width: '140px' }}>Stock Received Qty</th>
                    <th className="text-end">Pending Qty</th>
                    <th>Status</th>
                    <th>Item Remark</th>
                  </tr>
                </thead>
                <tbody>
                  {stockItemsForm.map((row, idx) => {
                    const recNum = Math.max(0, Number(row.receivedQuantity) || 0);
                    const pending = Math.max(0, Math.round(((row.wantedQty - recNum) + Number.EPSILON) * 1000) / 1000);
                    const rowStatus =
                      recNum <= 0 ? 'Pending' : recNum >= row.wantedQty ? 'Stock Received' : 'Partially Received';
                    return (
                      <tr key={row.itemId || idx}>
                        <td className="small text-muted">{idx + 1}</td>
                        <td className="small">
                          <div className="fw-semibold">{row.productName}</div>
                          {(row.brand || row.catalogueNumber) && (
                            <small className="text-muted">
                              {[row.brand, row.catalogueNumber].filter(Boolean).join(' • ')}
                            </small>
                          )}
                        </td>
                        <td className="small text-end fw-semibold">
                          {row.wantedQty} {row.unit}
                        </td>
                        <td>
                          <div className="d-flex align-items-center gap-1">
                            <input
                              type="text"
                              inputMode="decimal"
                              className="erp-input text-end"
                              style={{ padding: '0.35rem 0.5rem', fontSize: '0.84rem' }}
                              value={row.receivedQuantity}
                              onChange={(e) => {
                                const val = sanitizeNumericInput(e.target.value);
                                setStockItemsForm((prev) =>
                                  prev.map((it, i) => (i === idx ? { ...it, receivedQuantity: val } : it))
                                );
                              }}
                            />
                            <button
                              type="button"
                              className="btn btn-xs btn-outline-success px-1.5 py-0.5"
                              style={{ fontSize: '0.7rem' }}
                              title="Set full wanted qty received"
                              onClick={() =>
                                setStockItemsForm((prev) =>
                                  prev.map((it, i) =>
                                    i === idx ? { ...it, receivedQuantity: String(it.wantedQty) } : it
                                  )
                                )
                              }
                            >
                              Full
                            </button>
                          </div>
                        </td>
                        <td className="small text-end fw-bold text-danger">
                          {pending} {row.unit}
                        </td>
                        <td>
                          <StatusBadge status={rowStatus} size="sm" />
                        </td>
                        <td>
                          <input
                            type="text"
                            className="erp-input"
                            style={{ padding: '0.35rem 0.5rem', fontSize: '0.8rem' }}
                            placeholder="Optional note..."
                            value={row.stockRemarks}
                            onChange={(e) =>
                              setStockItemsForm((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, stockRemarks: e.target.value } : it))
                              )
                            }
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {Array.isArray(stockModalDoc.stockArrivalHistory) && stockModalDoc.stockArrivalHistory.length > 0 && (
              <div className="p-2.5 rounded-3 bg-light border">
                <h6 className="fw-bold small mb-2">Stock Arrival Log ({stockModalDoc.stockArrivalHistory.length})</h6>
                <div className="d-flex flex-column gap-1.5" style={{ maxHeight: '140px', overflowY: 'auto' }}>
                  {[...stockModalDoc.stockArrivalHistory].reverse().map((h, i) => (
                    <div key={i} className="small bg-white border rounded-2 px-2.5 py-1.5 d-flex justify-content-between gap-2">
                      <div>
                        <span className="fw-semibold">{formatShortDate(h.arrivalDate || h.updatedAt)}</span>
                        {h.challanNumber && <span className="text-primary ms-2">Challan: {h.challanNumber}</span>}
                        {h.remarks && <span className="text-muted ms-2">— {h.remarks}</span>}
                      </div>
                      <span className="text-muted">{h.updatedByName || 'Admin'}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </form>
        )}
      </Modal>
    </div>
  );
};

export default BillingProformaInvoicesPage;
