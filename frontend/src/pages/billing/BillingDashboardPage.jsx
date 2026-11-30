import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  Package,
  Users,
  FileText,
  FileCheck2,
  IndianRupee,
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  Plus,
  RefreshCw,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from 'recharts';
import PageHeader from '../../components/common/PageHeader';
import StatCard from '../../components/common/StatCard';
import StatusBadge from '../../components/common/StatusBadge';
import EmptyState from '../../components/common/EmptyState';
import { billingApi } from '../../api/billingApi';
import BillingNavTabs, { formatINR, formatShortDate } from './components/BillingNavTabs';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const BillingDashboardPage = () => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [search, setSearch] = useState('');

  const fetchDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await billingApi.getDashboard({
        startDate: startDate || undefined,
        endDate: endDate || undefined,
      });
      setData(res.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load billing overview');
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate]);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  const kpis = data?.kpis || {};

  const monthlyChartData = useMemo(() => {
    const map = new Map();
    (data?.monthlyQuotations || []).forEach((q) => {
      const key = `${q._id.year}-${String(q._id.month).padStart(2, '0')}`;
      const label = `${MONTH_NAMES[(q._id.month || 1) - 1]} ${q._id.year}`;
      map.set(key, { key, label, Quotations: Number(q.totalAmount) || 0, Invoices: 0, Collected: 0 });
    });
    (data?.monthlyInvoices || []).forEach((inv) => {
      const key = `${inv._id.year}-${String(inv._id.month).padStart(2, '0')}`;
      const label = `${MONTH_NAMES[(inv._id.month || 1) - 1]} ${inv._id.year}`;
      const existing = map.get(key) || { key, label, Quotations: 0, Invoices: 0, Collected: 0 };
      existing.Invoices = Number(inv.totalAmount) || 0;
      existing.Collected = Number(inv.paidAmount) || 0;
      map.set(key, existing);
    });
    return Array.from(map.values()).sort((a, b) => a.key.localeCompare(b.key));
  }, [data]);

  const filteredQuotations = useMemo(() => {
    const list = data?.recentQuotations || [];
    if (!search.trim()) return list;
    const q = search.toLowerCase();
    return list.filter(
      (item) =>
        item.quotationNumber?.toLowerCase().includes(q) ||
        item.customerSnapshot?.customerName?.toLowerCase().includes(q)
    );
  }, [data, search]);

  const filteredInvoices = useMemo(() => {
    const list = data?.recentInvoices || [];
    if (!search.trim()) return list;
    const q = search.toLowerCase();
    return list.filter(
      (item) =>
        item.invoiceNumber?.toLowerCase().includes(q) ||
        item.customerSnapshot?.customerName?.toLowerCase().includes(q)
    );
  }, [data, search]);

  return (
    <div className="erp-fade-in pb-4">
      <PageHeader
        title="Billing & Commercial Management"
        subtitle="Super Admin commercial suite for catalogues, Excel price imports, quotations, tax invoices & collections"
        breadcrumbs={[{ label: 'Super Admin' }, { label: 'Billing & Commercial' }]}
        actions={
          <div className="d-flex flex-wrap align-items-center gap-2">
            {/* Hidden for now: Excel Import button */}
            {/* <Link to="/billing/excel-import" className="erp-btn erp-btn-secondary erp-btn-sm">
              <FileSpreadsheet size={15} /> Excel Import
            </Link> */}
            <Link to="/billing/quotations" className="erp-btn erp-btn-primary erp-btn-sm">
              <Plus size={15} /> New Quotation
            </Link>
            <Link to="/billing/invoices" className="erp-btn erp-btn-success erp-btn-sm">
              <Plus size={15} /> New Invoice
            </Link>
          </div>
        }
      />

      <BillingNavTabs />

      {/* Filter Bar */}
      <div className="erp-card p-3 mb-4">
        <div className="row g-2 align-items-end">
          <div className="col-md-4">
            <label className="erp-label">Quick Search (Recent Docs)</label>
            <input
              type="text"
              className="erp-input"
              placeholder="Search quotation #, invoice #, or customer..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="col-md-3">
            <label className="erp-label">From Date</label>
            <input
              type="date"
              className="erp-input"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
          </div>
          <div className="col-md-3">
            <label className="erp-label">To Date</label>
            <input
              type="date"
              className="erp-input"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </div>
          <div className="col-md-2 d-flex gap-2">
            <button type="button" className="erp-btn erp-btn-secondary w-100" onClick={fetchDashboard}>
              <RefreshCw size={14} /> Refresh
            </button>
          </div>
        </div>
      </div>

      {error && <div className="alert alert-danger small mb-4">{error}</div>}

      {/* KPI Row 1 */}
      <div className="row g-3 mb-3">
        <div className="col-6 col-md-4 col-xl-2">
          <StatCard title="Total Products" value={kpis.totalProducts ?? 0} subtitle={`${kpis.activeProducts ?? 0} Active`} icon={Package} variant="primary" />
        </div>
        <div className="col-6 col-md-4 col-xl-2">
          <StatCard title="Billing Users" value={kpis.totalCustomers ?? 0} subtitle="Customers & Buyers" icon={Users} variant="purple" />
        </div>
        <div className="col-6 col-md-4 col-xl-2">
          <StatCard title="Quotations" value={kpis.totalQuotations ?? 0} subtitle={`${kpis.pendingQuotations ?? 0} Pending`} icon={FileText} variant="warning" />
        </div>
        <div className="col-6 col-md-4 col-xl-2">
          <StatCard title="Proforma Inv" value={kpis.totalProformaInvoices ?? 0} subtitle={`${kpis.openProformaInvoices ?? 0} Open PI`} icon={CheckCircle2} variant="success" />
        </div>
        <div className="col-6 col-md-4 col-xl-2">
          <StatCard title="Total Invoices" value={kpis.totalInvoices ?? 0} subtitle={`${kpis.paidInvoices ?? 0} Paid`} icon={FileCheck2} variant="primary" />
        </div>
        <div className="col-6 col-md-4 col-xl-2">
          <StatCard title="Overdue" value={kpis.overdueInvoices ?? 0} subtitle="Requires follow-up" icon={AlertTriangle} variant="danger" />
        </div>
      </div>

      {/* Financial Summary Strip */}
      <div className="row g-3 mb-4">
        <div className="col-md-4">
          <StatCard title="Total Billed (Issued)" value={formatINR(kpis.totalBilled)} subtitle="Net invoiced value" icon={IndianRupee} variant="primary" />
        </div>
        <div className="col-md-4">
          <StatCard title="Total Collected" value={formatINR(kpis.totalCollected)} subtitle="Recorded payments" icon={CheckCircle2} variant="success" />
        </div>
        <div className="col-md-4">
          <StatCard title="Outstanding Balance" value={formatINR(kpis.outstandingAmount)} subtitle="Receivable balance" icon={Clock} variant="danger" />
        </div>
      </div>

      {/* Chart + Payment Summary */}
      <div className="row g-4 mb-4">
        <div className="col-lg-8">
          <div className="erp-card p-4 h-100">
            <h6 className="fw-bold mb-3">Monthly Quotations vs Invoices</h6>
            {monthlyChartData.length === 0 ? (
              <EmptyState icon={FileText} title="No commercial activity yet" description="Create quotations or issue invoices to see live monthly trends." />
            ) : (
              <div style={{ width: '100%', height: 270 }}>
                <ResponsiveContainer>
                  <BarChart data={monthlyChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} />
                    <Tooltip formatter={(v) => formatINR(v)} />
                    <Legend />
                    <Bar dataKey="Quotations" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Invoices" fill="#0284c7" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Collected" fill="#10b981" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </div>

        <div className="col-lg-4">
          <div className="erp-card p-4 h-100">
            <h6 className="fw-bold mb-3">Payment Mode Summary</h6>
            {loading ? (
              <div className="small text-muted">Loading...</div>
            ) : (data?.paymentSummary || []).length === 0 ? (
              <EmptyState icon={IndianRupee} title="No payments recorded" description="Payment receipts will appear here once recorded." />
            ) : (
              <div className="d-flex flex-column gap-2">
                {data.paymentSummary.map((pm) => (
                  <div key={pm._id} className="p-2.5 rounded-3 border d-flex justify-content-between align-items-center bg-light">
                    <div>
                      <div className="fw-bold small">{pm._id}</div>
                      <small className="text-muted">{pm.count} transaction(s)</small>
                    </div>
                    <div className="fw-bold text-success">{formatINR(pm.totalAmount)}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Recent Quotations & Recent Invoices */}
      <div className="row g-4 mb-4">
        <div className="col-lg-6">
          <div className="erp-card p-4">
            <div className="d-flex justify-content-between align-items-center mb-3">
              <h6 className="fw-bold mb-0">Recent Quotations</h6>
              <Link to="/billing/quotations" className="small text-primary fw-semibold text-decoration-none">View All →</Link>
            </div>
            {filteredQuotations.length === 0 ? (
              <EmptyState icon={FileText} title="No quotations" description="Create your first quotation from the Quotations tab." />
            ) : (
              <div className="table-responsive">
                <table className="erp-table">
                  <thead>
                    <tr>
                      <th>Quotation #</th>
                      <th>Customer</th>
                      <th>Date</th>
                      <th className="text-end">Total</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredQuotations.map((q) => (
                      <tr key={q._id}>
                        <td className="fw-bold font-monospace small">{q.quotationNumber}</td>
                        <td className="small">{q.customerSnapshot?.customerName}</td>
                        <td className="small text-muted">{formatShortDate(q.quotationDate)}</td>
                        <td className="small fw-bold text-end">{formatINR(q.grandTotal)}</td>
                        <td><StatusBadge status={q.status} size="sm" /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <div className="col-lg-6">
          <div className="erp-card p-4">
            <div className="d-flex justify-content-between align-items-center mb-3">
              <h6 className="fw-bold mb-0">Recent Invoices</h6>
              <Link to="/billing/invoices" className="small text-primary fw-semibold text-decoration-none">View All →</Link>
            </div>
            {filteredInvoices.length === 0 ? (
              <EmptyState icon={FileCheck2} title="No invoices" description="Convert an accepted quotation or create a direct invoice." />
            ) : (
              <div className="table-responsive">
                <table className="erp-table">
                  <thead>
                    <tr>
                      <th>Invoice #</th>
                      <th>Customer</th>
                      <th className="text-end">Total</th>
                      <th className="text-end">Balance</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredInvoices.map((inv) => (
                      <tr key={inv._id}>
                        <td className="fw-bold font-monospace small">{inv.invoiceNumber}</td>
                        <td className="small">{inv.customerSnapshot?.customerName}</td>
                        <td className="small fw-bold text-end">{formatINR(inv.grandTotal)}</td>
                        <td className="small text-danger fw-semibold text-end">{formatINR(inv.outstandingBalance)}</td>
                        <td><StatusBadge status={inv.status} size="sm" /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Top Selling Products */}
      <div className="erp-card p-4">
        <h6 className="fw-bold mb-3">Top-Selling Products (Based on Recorded Invoices)</h6>
        {(data?.topSellingProducts || []).length === 0 ? (
          <EmptyState icon={Package} title="No invoiced product sales yet" description="Top products will populate automatically from issued invoices." />
        ) : (
          <div className="table-responsive">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>Product Code</th>
                  <th>Product Name</th>
                  <th>Brand</th>
                  <th className="text-end">Qty Sold</th>
                  <th className="text-end">Invoices</th>
                  <th className="text-end">Total Revenue</th>
                </tr>
              </thead>
              <tbody>
                {data.topSellingProducts.map((p, idx) => (
                  <tr key={idx}>
                    <td className="font-monospace small">{p.productCode || '—'}</td>
                    <td className="fw-semibold small">{p.productName}</td>
                    <td className="small text-muted">{p.brand || '—'}</td>
                    <td className="small text-end fw-semibold">{p.totalQty}</td>
                    <td className="small text-end">{p.invoiceCount}</td>
                    <td className="small text-end fw-bold text-primary">{formatINR(p.totalRevenue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default BillingDashboardPage;
