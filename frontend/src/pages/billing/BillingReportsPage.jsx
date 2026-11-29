import React, { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BarChart3, Download, RefreshCw, BookOpen, FileText, Printer, Eye } from 'lucide-react';
import * as XLSX from 'xlsx';
import PageHeader from '../../components/common/PageHeader';
import StatCard from '../../components/common/StatCard';
import StatusBadge from '../../components/common/StatusBadge';
import EmptyState from '../../components/common/EmptyState';
import Modal from '../../components/common/Modal';
import { billingApi } from '../../api/billingApi';
import { buildCustomerLedgerPDF } from '../../utils/billingPdfUtils';
import BillingNavTabs, { formatINR, formatShortDate } from './components/BillingNavTabs';

const BillingReportsPage = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialCustomerId = searchParams.get('customerId') || '';

  const [activeTab, setActiveTab] = useState(initialCustomerId ? 'ledger' : 'overview');
  const [report, setReport] = useState(null);
  const [customers, setCustomers] = useState([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState(initialCustomerId);
  const [ledger, setLedger] = useState(null);
  const [ledgerLoading, setLedgerLoading] = useState(false);

  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // PDF Preview Modal State
  const [showPdfPreview, setShowPdfPreview] = useState(false);
  const [pdfPreviewState, setPdfPreviewState] = useState({ doc: null, blobUrl: '', fileName: '' });
  const [pdfLoading, setPdfLoading] = useState(false);

  const fetchReports = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [repRes, custRes] = await Promise.all([
        billingApi.getReports({
          startDate: startDate || undefined,
          endDate: endDate || undefined,
        }),
        billingApi.getCustomers({ limit: 200 }),
      ]);
      setReport(repRes.data);
      setCustomers(custRes.data?.customers || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to generate commercial reports');
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate]);

  const fetchLedger = useCallback(async (custId = selectedCustomerId) => {
    if (!custId) {
      setLedger(null);
      return;
    }
    setLedgerLoading(true);
    setError('');
    try {
      const res = await billingApi.getCustomerLedger(custId, {
        startDate: startDate || undefined,
        endDate: endDate || undefined,
      });
      setLedger(res.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to generate customer ledger');
    } finally {
      setLedgerLoading(false);
    }
  }, [selectedCustomerId, startDate, endDate]);

  useEffect(() => {
    fetchReports();
  }, [fetchReports]);

  useEffect(() => {
    if (activeTab === 'ledger' && selectedCustomerId) {
      fetchLedger(selectedCustomerId);
    }
  }, [activeTab, selectedCustomerId, fetchLedger]);

  useEffect(() => {
    return () => {
      if (pdfPreviewState.blobUrl) URL.revokeObjectURL(pdfPreviewState.blobUrl);
    };
  }, [pdfPreviewState.blobUrl]);

  const openCustomerLedger = (custId) => {
    setSelectedCustomerId(custId);
    setActiveTab('ledger');
    setSearchParams({ customerId: custId });
  };

  const exportReceivablesExcel = () => {
    const rows = (report?.customerReceivables || []).map((r) => ({
      'Customer Name': r.customerName,
      'GSTIN': r.gstin || '',
      'Invoices': r.invoiceCount,
      'Total Billed': r.totalBilled,
      'Total Paid': r.totalPaid,
      'Outstanding Balance': r.outstandingBalance,
    }));
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, 'Customer Receivables');
    XLSX.writeFile(wb, `Billing_Receivables_Report_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  const exportLedgerExcel = () => {
    if (!ledger) return;
    const rows = [];
    if (startDate) {
      rows.push({
        'Date': formatShortDate(startDate),
        'Reference #': '—',
        'Entry Type': 'OPENING',
        'Description': 'Opening Balance brought forward',
        'Debit (Billed)': 0,
        'Credit (Paid / CN)': 0,
        'Running Balance': ledger.summary?.openingBalance || 0,
      });
    }
    (ledger.statement || []).forEach((row) => {
      rows.push({
        'Date': formatShortDate(row.date),
        'Reference #': row.referenceNumber,
        'Entry Type': row.entryType,
        'Description': row.description,
        'Debit (Billed)': row.debit || 0,
        'Credit (Paid / CN)': row.credit || 0,
        'Running Balance': row.runningBalance,
      });
    });
    rows.push({
      'Date': '',
      'Reference #': '',
      'Entry Type': 'TOTAL',
      'Description': 'Closing Balance',
      'Debit (Billed)': ledger.summary?.totalDebits || 0,
      'Credit (Paid / CN)': ledger.summary?.totalCredits || 0,
      'Running Balance': ledger.summary?.closingBalance || 0,
    });
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, 'Customer Ledger');
    const cleanName = (ledger.customer?.customerName || 'Customer').replace(/[^a-zA-Z0-9]/g, '_');
    XLSX.writeFile(wb, `Ledger_${cleanName}_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  const exportLedgerCSV = () => {
    if (!ledger) return;
    const headers = ['Date', 'Reference #', 'Type', 'Description', 'Debit', 'Credit', 'Running Balance'];
    const lines = (ledger.statement || []).map((row) => [
      formatShortDate(row.date),
      row.referenceNumber || '',
      row.entryType || '',
      `"${(row.description || '').replace(/"/g, '""')}"`,
      row.debit || 0,
      row.credit || 0,
      row.runningBalance || 0,
    ]);
    const csv = [headers.join(','), ...lines.map((l) => l.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const cleanName = (ledger.customer?.customerName || 'Customer').replace(/[^a-zA-Z0-9]/g, '_');
    link.href = url;
    link.setAttribute('download', `Ledger_${cleanName}_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleDownloadLedgerPdfDirect = async () => {
    if (!ledger) return;
    setPdfLoading(true);
    setError('');
    try {
      const settingsRes = await billingApi.getSettings();
      const result = await buildCustomerLedgerPDF({
        ledger,
        settings: settingsRes.data || {},
      });
      result.doc.save(result.fileName);
      if (result.blobUrl) URL.revokeObjectURL(result.blobUrl);
    } catch (err) {
      setError(err.message || 'Failed to download ledger PDF');
    } finally {
      setPdfLoading(false);
    }
  };

  const handleOpenLedgerPdf = async () => {
    if (!ledger) return;
    setPdfLoading(true);
    setShowPdfPreview(true);
    try {
      const settingsRes = await billingApi.getSettings();
      const result = await buildCustomerLedgerPDF({
        ledger,
        settings: settingsRes.data || {},
      });
      setPdfPreviewState(result);
    } catch (err) {
      setError(err.message || 'Failed to build ledger PDF');
      setShowPdfPreview(false);
    } finally {
      setPdfLoading(false);
    }
  };

  const gst = report?.gstSummary || {};
  const ledgerSummary = ledger?.summary || {};

  return (
    <div className="erp-fade-in pb-4">
      <PageHeader
        title="Commercial, GST & Ledger Reports"
        subtitle="Customer account ledger statements, receivables summary, GST output tax & quotation conversion funnel"
        breadcrumbs={[{ label: 'Billing' }, { label: 'Reports' }]}
        actions={
          activeTab === 'overview' ? (
            <button
              type="button"
              className="erp-btn erp-btn-secondary erp-btn-sm"
              onClick={exportReceivablesExcel}
              disabled={!report?.customerReceivables?.length}
            >
              <Download size={14} /> Export Receivables Excel
            </button>
          ) : (
            <div className="d-flex flex-wrap gap-2">
              <button
                type="button"
                className="erp-btn erp-btn-secondary erp-btn-sm"
                onClick={exportLedgerCSV}
                disabled={!ledger}
              >
                <Download size={14} /> CSV
              </button>
              <button
                type="button"
                className="erp-btn erp-btn-secondary erp-btn-sm"
                onClick={exportLedgerExcel}
                disabled={!ledger}
              >
                <Download size={14} /> Excel
              </button>
              <button
                type="button"
                className="erp-btn erp-btn-secondary erp-btn-sm"
                onClick={handleOpenLedgerPdf}
                disabled={!ledger || pdfLoading}
              >
                <Eye size={14} /> Preview PDF
              </button>
              <button
                type="button"
                className="erp-btn erp-btn-primary erp-btn-sm"
                onClick={handleDownloadLedgerPdfDirect}
                disabled={!ledger || pdfLoading}
              >
                <FileText size={14} /> {pdfLoading ? 'Generating...' : 'Download PDF'}
              </button>
            </div>
          )
        }
      />

      <BillingNavTabs />

      {/* Report Sub-tabs */}
      <div className="erp-tabs-nav mb-3">
        <button
          type="button"
          className={`erp-tab-btn ${activeTab === 'overview' ? 'active' : ''}`}
          onClick={() => setActiveTab('overview')}
        >
          <BarChart3 size={15} /> Receivables &amp; GST Summary
        </button>
        <button
          type="button"
          className={`erp-tab-btn ${activeTab === 'ledger' ? 'active' : ''}`}
          onClick={() => setActiveTab('ledger')}
        >
          <BookOpen size={15} /> Customer Ledger Statement
        </button>
      </div>

      {/* Filter Bar */}
      <div className="erp-card p-3 mb-4">
        <div className="row g-2 align-items-end">
          {activeTab === 'ledger' && (
            <div className="col-md-4">
              <label className="erp-label">Select Customer *</label>
              <select
                className="erp-select"
                value={selectedCustomerId}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedCustomerId(val);
                  if (val) setSearchParams({ customerId: val });
                  else setSearchParams({});
                }}
              >
                <option value="">Choose a customer...</option>
                {customers.map((c) => (
                  <option key={c._id} value={c._id}>
                    {c.customerCode} — {c.customerName}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="col-md-3">
            <label className="erp-label">From Date</label>
            <input type="date" className="erp-input" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </div>
          <div className="col-md-3">
            <label className="erp-label">To Date</label>
            <input type="date" className="erp-input" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </div>
          <div className="col-md-2">
            <button
              type="button"
              className="erp-btn erp-btn-primary w-100"
              onClick={() => (activeTab === 'overview' ? fetchReports() : fetchLedger(selectedCustomerId))}
            >
              <RefreshCw size={14} /> Apply Filter
            </button>
          </div>
        </div>
      </div>

      {error && <div className="alert alert-danger small mb-3">{error}</div>}

      {activeTab === 'overview' ? (
        <>
          {/* GST Summary Cards */}
          <div className="row g-3 mb-4">
            <div className="col-6 col-md-4 col-xl-2">
              <StatCard title="Taxable Value" value={formatINR(gst.totalTaxable)} variant="primary" />
            </div>
            <div className="col-6 col-md-4 col-xl-2">
              <StatCard title="CGST" value={formatINR(gst.totalCgst)} variant="default" />
            </div>
            <div className="col-6 col-md-4 col-xl-2">
              <StatCard title="SGST" value={formatINR(gst.totalSgst)} variant="default" />
            </div>
            <div className="col-6 col-md-4 col-xl-2">
              <StatCard title="IGST" value={formatINR(gst.totalIgst)} variant="purple" />
            </div>
            <div className="col-6 col-md-4 col-xl-2">
              <StatCard title="Total GST" value={formatINR(gst.totalGst)} variant="warning" />
            </div>
            <div className="col-6 col-md-4 col-xl-2">
              <StatCard title="Invoiced Total" value={formatINR(gst.grandTotal)} variant="success" />
            </div>
          </div>

          <div className="row g-4">
            <div className="col-lg-8">
              <div className="erp-card p-4">
                <h6 className="fw-bold mb-3">Customer-Wise Receivables &amp; Collections</h6>
                {loading ? (
                  <div className="small text-muted">Loading...</div>
                ) : (report?.customerReceivables || []).length === 0 ? (
                  <EmptyState icon={BarChart3} title="No receivables data" description="Issued invoices will appear in this customer summary." />
                ) : (
                  <div className="table-responsive">
                    <table className="erp-table">
                      <thead>
                        <tr>
                          <th>Customer</th>
                          <th>GSTIN</th>
                          <th className="text-end">Invoices</th>
                          <th className="text-end">Total Billed</th>
                          <th className="text-end">Paid</th>
                          <th className="text-end">Outstanding</th>
                          <th className="text-end">Statement</th>
                        </tr>
                      </thead>
                      <tbody>
                        {report.customerReceivables.map((r, idx) => (
                          <tr key={idx}>
                            <td className="fw-semibold small">{r.customerName}</td>
                            <td className="small font-monospace">{r.gstin || '—'}</td>
                            <td className="small text-end">{r.invoiceCount}</td>
                            <td className="small text-end">{formatINR(r.totalBilled)}</td>
                            <td className="small text-end text-success">{formatINR(r.totalPaid)}</td>
                            <td className="small text-end fw-bold text-danger">{formatINR(r.outstandingBalance)}</td>
                            <td className="text-end">
                              {r._id && (
                                <button
                                  type="button"
                                  className="erp-btn erp-btn-secondary erp-btn-sm"
                                  onClick={() => openCustomerLedger(r._id)}
                                >
                                  <BookOpen size={13} /> Ledger
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            <div className="col-lg-4">
              <div className="erp-card p-4">
                <h6 className="fw-bold mb-3">Quotation Funnel Breakdown</h6>
                {(report?.quotationStatusBreakdown || []).length === 0 ? (
                  <EmptyState icon={BarChart3} title="No quotations yet" description="Quotation status metrics will appear here." />
                ) : (
                  <div className="d-flex flex-column gap-2">
                    {report.quotationStatusBreakdown.map((item) => (
                      <div key={item._id} className="p-2.5 rounded-3 border bg-light d-flex justify-content-between align-items-center">
                        <div>
                          <StatusBadge status={item._id} size="sm" />
                          <div className="small text-muted mt-1">{item.count} quotation(s)</div>
                        </div>
                        <div className="fw-bold">{formatINR(item.totalAmount)}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      ) : (
        /* Customer Ledger Statement View */
        <div>
          {!selectedCustomerId ? (
            <div className="erp-card p-4">
              <EmptyState
                icon={BookOpen}
                title="Select a Customer to View Ledger"
                description="Choose a customer from the dropdown above to view their chronological invoices, credit notes, payments & running balance."
              />
            </div>
          ) : ledgerLoading ? (
            <div className="erp-card p-5 text-center text-muted small">Generating customer account ledger...</div>
          ) : ledger ? (
            <>
              <div className="row g-3 mb-4">
                <div className="col-6 col-md-3">
                  <StatCard title="Opening Balance" value={formatINR(ledgerSummary.openingBalance)} variant="default" />
                </div>
                <div className="col-6 col-md-3">
                  <StatCard title="Total Billed (Debit)" value={formatINR(ledgerSummary.totalDebits)} variant="primary" />
                </div>
                <div className="col-6 col-md-3">
                  <StatCard title="Total Received (Credit)" value={formatINR(ledgerSummary.totalCredits)} variant="success" />
                </div>
                <div className="col-6 col-md-3">
                  <StatCard
                    title="Closing Balance"
                    value={formatINR(ledgerSummary.closingBalance)}
                    subtitle={`${ledgerSummary.transactionCount || 0} entries`}
                    variant={ledgerSummary.closingBalance > 0 ? 'danger' : 'success'}
                  />
                </div>
              </div>

              <div className="erp-table-container">
                <div className="p-3 border-bottom bg-light d-flex flex-wrap justify-content-between align-items-center gap-2">
                  <div>
                    <span className="fw-bold">{ledger.customer?.customerName}</span>
                    <span className="text-muted small ms-2">
                      ({ledger.customer?.customerCode}) {ledger.customer?.gstin ? `• GSTIN: ${ledger.customer.gstin}` : ''}
                    </span>
                    <div className="small text-muted">
                      {startDate || endDate
                        ? `Period: ${startDate || 'Beginning'} to ${endDate || 'Present'}`
                        : 'Period: All Dates'}
                    </div>
                  </div>
                  <div className="d-flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      className="erp-btn erp-btn-secondary erp-btn-sm"
                      onClick={exportLedgerCSV}
                    >
                      <Download size={13} /> CSV
                    </button>
                    <button
                      type="button"
                      className="erp-btn erp-btn-secondary erp-btn-sm"
                      onClick={exportLedgerExcel}
                    >
                      <Download size={13} /> Excel
                    </button>
                    <button
                      type="button"
                      className="erp-btn erp-btn-secondary erp-btn-sm"
                      onClick={handleOpenLedgerPdf}
                      disabled={pdfLoading}
                    >
                      <Eye size={13} /> Preview PDF
                    </button>
                    <button
                      type="button"
                      className="erp-btn erp-btn-primary erp-btn-sm"
                      onClick={handleDownloadLedgerPdfDirect}
                      disabled={pdfLoading}
                    >
                      <Download size={13} /> {pdfLoading ? 'Generating...' : 'Download A4 PDF'}
                    </button>
                  </div>
                </div>

                {(ledger.statement || []).length === 0 ? (
                  <EmptyState
                    icon={BookOpen}
                    title="No ledger transactions in this period"
                    description="Issued invoices, credit notes, and recorded payments will appear here chronologically."
                  />
                ) : (
                  <div className="table-responsive">
                    <table className="erp-table">
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>Reference #</th>
                          <th>Type</th>
                          <th>Particulars / Description</th>
                          <th className="text-end">Debit (Billed +)</th>
                          <th className="text-end">Credit (Paid -)</th>
                          <th className="text-end">Running Balance</th>
                        </tr>
                      </thead>
                      <tbody>
                        {startDate && (
                          <tr className="bg-light">
                            <td className="small">{formatShortDate(startDate)}</td>
                            <td className="small">—</td>
                            <td><StatusBadge status="OPENING" size="sm" /></td>
                            <td className="small fst-italic text-muted">Opening Balance brought forward</td>
                            <td className="small text-end">—</td>
                            <td className="small text-end">—</td>
                            <td className="small text-end fw-bold">{formatINR(ledgerSummary.openingBalance)}</td>
                          </tr>
                        )}
                        {ledger.statement.map((row, idx) => (
                          <tr key={idx}>
                            <td className="small">{formatShortDate(row.date)}</td>
                            <td className="font-monospace fw-bold small text-primary">{row.referenceNumber}</td>
                            <td>
                              <StatusBadge
                                status={
                                  row.entryType === 'INVOICE'
                                    ? 'Issued'
                                    : row.entryType === 'PAYMENT'
                                    ? 'Paid'
                                    : 'Cancelled'
                                }
                                size="sm"
                              />
                            </td>
                            <td className="small">{row.description}</td>
                            <td className="small text-end fw-semibold text-primary">
                              {row.debit > 0 ? formatINR(row.debit) : '—'}
                            </td>
                            <td className="small text-end fw-semibold text-success">
                              {row.credit > 0 ? formatINR(row.credit) : '—'}
                            </td>
                            <td className={`small text-end fw-bold ${row.runningBalance > 0 ? 'text-danger' : 'text-success'}`}>
                              {formatINR(row.runningBalance)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>
      )}

      {/* Ledger PDF Preview Modal */}
      <Modal
        show={showPdfPreview}
        onClose={() => setShowPdfPreview(false)}
        title={`Customer Ledger Statement A4 Preview — ${ledger?.customer?.customerName || ''}`}
        icon={FileText}
        size="xl"
        footer={
          <>
            <button type="button" className="erp-btn erp-btn-secondary erp-btn-sm" onClick={() => setShowPdfPreview(false)}>
              Close
            </button>
            <button
              type="button"
              className="erp-btn erp-btn-secondary erp-btn-sm"
              disabled={pdfLoading || !pdfPreviewState.blobUrl}
              onClick={() => {
                const win = window.open(pdfPreviewState.blobUrl, '_blank');
                if (win) win.onload = () => win.print();
              }}
            >
              <Printer size={14} /> Print
            </button>
            <button
              type="button"
              className="erp-btn erp-btn-primary erp-btn-sm"
              disabled={pdfLoading || !pdfPreviewState.doc}
              onClick={() => pdfPreviewState.doc && pdfPreviewState.doc.save(pdfPreviewState.fileName)}
            >
              <Download size={14} /> Download A4 PDF
            </button>
          </>
        }
      >
        {pdfLoading ? (
          <div className="text-center py-5">
            <div className="spinner-border text-primary mb-2" role="status" />
            <div className="small text-muted">Generating Customer Ledger Statement PDF...</div>
          </div>
        ) : pdfPreviewState.blobUrl ? (
          <div style={{ height: '70vh', border: '1px solid var(--erp-border)', borderRadius: '8px', overflow: 'hidden' }}>
            <iframe
              title="Customer Ledger PDF Preview"
              src={pdfPreviewState.blobUrl}
              style={{ width: '100%', height: '100%', border: 'none' }}
            />
          </div>
        ) : null}
      </Modal>
    </div>
  );
};

export default BillingReportsPage;
