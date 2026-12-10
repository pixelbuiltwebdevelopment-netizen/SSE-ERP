import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Package,
  Plus,
  Search,
  Edit2,
  Eye,
  Trash2,
  Download,
  TrendingUp,
  AlertTriangle,
  Table2,
  Loader2,
} from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import StatusBadge from '../../components/common/StatusBadge';
import EmptyState from '../../components/common/EmptyState';
import Modal from '../../components/common/Modal';
import { billingApi } from '../../api/billingApi';
import BillingNavTabs, { formatINR, formatShortDate, sanitizeNumericInput } from './components/BillingNavTabs';
import BulkEditProductsModal from './components/BulkEditProductsModal';

const PAGE_SIZE = 25;

const EMPTY_PRODUCT = {
  productName: '',
  categoryName: 'Switchgear',
  brandName: '',
  catalogueNumber: '',
  hsnCode: '',
  listPrice: 0,
  discountPercentage: 0,
  gstPercentage: 18,
  status: 'Active',
};

const BillingProductsPage = () => {
  const [products, setProducts] = useState([]);
  const [brands, setBrands] = useState([]);
  const [categories, setCategories] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  // Filters & sorting
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [filterBrand, setFilterBrand] = useState('');
  const [filterCategory, setFilterCategory] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [sortBy, setSortBy] = useState('createdAt');
  const [sortOrder, setSortOrder] = useState('desc');

  const requestIdRef = useRef(0);
  const loadingMoreRef = useRef(false);
  const loadMoreRef = useRef(null);

  // Selection for Bulk Price Update
  const [selectedIds, setSelectedIds] = useState([]);
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [bulkForm, setBulkForm] = useState({ mode: 'PERCENTAGE_ADJUST', value: 0, changeReason: 'Bulk Price Revision' });

  // Create / Edit Modal
  const [showFormModal, setShowFormModal] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_PRODUCT);
  const [dupWarnings, setDupWarnings] = useState([]);
  const [confirmDuplicate, setConfirmDuplicate] = useState(false);
  const [saving, setSaving] = useState(false);

  // Detail & History Modal
  const [detailData, setDetailData] = useState(null);
  const [showDetailModal, setShowDetailModal] = useState(false);

  // Excel-style Edit All Products Modal
  const [showExcelEditModal, setShowExcelEditModal] = useState(false);

  const fetchProductsPage = useCallback(
    async (targetPage = 1, { append = false } = {}) => {
      const reqId = append ? requestIdRef.current : ++requestIdRef.current;

      if (append) {
        if (loadingMoreRef.current) return;
        loadingMoreRef.current = true;
        setLoadingMore(true);
      } else {
        loadingMoreRef.current = false;
        setLoading(true);
        setLoadingMore(false);
      }
      setError('');

      try {
        const prodRes = await billingApi.getProducts({
          page: targetPage,
          limit: PAGE_SIZE,
          search: search || undefined,
          brand: filterBrand || undefined,
          category: filterCategory || undefined,
          status: filterStatus || undefined,
          sortBy,
          sortOrder,
        });

        if (reqId !== requestIdRef.current) return;

        const fetched = prodRes.data.products || [];
        const nextPagination = prodRes.data.pagination || { page: targetPage, pages: 1, total: fetched.length };

        setProducts((prev) => {
          if (!append) return fetched;
          const seen = new Set(prev.map((item) => item._id));
          const uniqueNext = fetched.filter((item) => !seen.has(item._id));
          return [...prev, ...uniqueNext];
        });
        setBrands(prodRes.data.filters?.brands || []);
        setCategories(prodRes.data.filters?.categories || []);
        setPagination(nextPagination);
        setPage(targetPage);
        setHasMore(targetPage < (nextPagination.pages || 1) && fetched.length > 0);
      } catch (err) {
        if (reqId !== requestIdRef.current) return;
        setError(err.response?.data?.message || 'Failed to load products');
      } finally {
        if (append) {
          loadingMoreRef.current = false;
          if (reqId === requestIdRef.current) {
            setLoadingMore(false);
          }
        } else if (reqId === requestIdRef.current) {
          setLoading(false);
        }
      }
    },
    [search, filterBrand, filterCategory, filterStatus, sortBy, sortOrder]
  );

  const resetAndFetchProducts = useCallback(() => {
    setSelectedIds([]);
    fetchProductsPage(1, { append: false });
  }, [fetchProductsPage]);

  useEffect(() => {
    resetAndFetchProducts();
  }, [resetAndFetchProducts]);

  const loadMoreProducts = useCallback(() => {
    if (loading || loadingMore || loadingMoreRef.current || !hasMore) return;
    fetchProductsPage(page + 1, { append: true });
  }, [loading, loadingMore, hasMore, page, fetchProductsPage]);

  useEffect(() => {
    const sentinel = loadMoreRef.current;
    if (!sentinel || loading || loadingMore || !hasMore) return;

    const scrollRoot = sentinel.closest('main') || null;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          loadMoreProducts();
        }
      },
      {
        root: scrollRoot,
        rootMargin: '250px 0px',
        threshold: 0,
      }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [loading, loadingMore, hasMore, products.length, loadMoreProducts]);

  // Live preview calculations in Add/Edit modal
  const liveCalc = useMemo(() => {
    const lp = Math.max(0, Number(form.listPrice) || 0);
    const discPct = Math.max(0, Math.min(100, Number(form.discountPercentage) || 0));
    const gstPct = Math.max(0, Math.min(100, Number(form.gstPercentage) || 0));
    const discAmt = Math.round((lp * discPct) / 100 * 100) / 100;
    const selling = Math.round((lp - discAmt) * 100) / 100;
    const finalUnit = Math.round(selling * (1 + gstPct / 100) * 100) / 100;
    return { discAmt, selling, finalUnit };
  }, [form.listPrice, form.discountPercentage, form.gstPercentage]);

  const checkDuplicates = async () => {
    if (!form.productName && !form.catalogueNumber) return;
    try {
      const res = await billingApi.checkDuplicateProduct({
        productName: form.productName,
        catalogueNumber: form.catalogueNumber,
        brandName: form.brandName,
        excludeId: editingId || undefined,
      });
      setDupWarnings(res.data?.duplicates || []);
    } catch {
      // silent
    }
  };

  const openAddModal = () => {
    setEditingId(null);
    setForm(EMPTY_PRODUCT);
    setDupWarnings([]);
    setConfirmDuplicate(false);
    setShowFormModal(true);
  };

  const openEditModal = (p) => {
    setEditingId(p._id);
    setForm({
      productName: p.productName || '',
      categoryName: p.categoryName || 'General',
      brandName: p.brandName || '',
      catalogueNumber: p.catalogueNumber || '',
      hsnCode: p.hsnCode || '',
      listPrice: p.listPrice || 0,
      discountPercentage: p.discountPercentage || 0,
      gstPercentage: p.gstPercentage ?? 18,
      status: p.status || 'Active',
    });
    setDupWarnings([]);
    setConfirmDuplicate(false);
    setShowFormModal(true);
  };

  const handleSaveProduct = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload = {
        ...form,
        listPrice: Number(form.listPrice) || 0,
        discountPercentage: Number(form.discountPercentage) || 0,
        gstPercentage: form.gstPercentage === '' ? 18 : Number(form.gstPercentage),
        confirmDuplicate,
      };
      if (editingId) {
        const res = await billingApi.updateProduct(editingId, payload);
        setMsg('Product updated successfully.');
        setShowFormModal(false);
        const updated = res.data;
        if (updated?._id) {
          if (filterStatus && updated.status !== filterStatus) {
            setProducts((prev) => prev.filter((item) => item._id !== editingId));
            setPagination((prev) => ({ ...prev, total: Math.max(0, (prev.total || 1) - 1) }));
          } else {
            setProducts((prev) => prev.map((item) => (item._id === editingId ? updated : item)));
          }
        } else {
          resetAndFetchProducts();
        }
      } else {
        await billingApi.createProduct(payload);
        setMsg('Product registered successfully.');
        setShowFormModal(false);
        resetAndFetchProducts();
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to save product');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteOrDeactivate = async (p) => {
    if (!window.confirm(`Delete or deactivate "${p.productName}" (${p.productCode})?`)) return;
    try {
      const res = await billingApi.deleteOrDeactivateProduct(p._id);
      setMsg(res.message);
      if (res.data?.action === 'deleted') {
        setProducts((prev) => prev.filter((item) => item._id !== p._id));
        setSelectedIds((prev) => prev.filter((id) => id !== p._id));
        setPagination((prev) => ({ ...prev, total: Math.max(0, (prev.total || 1) - 1) }));
      } else if (res.data?.action === 'deactivated') {
        if (filterStatus === 'Active') {
          setProducts((prev) => prev.filter((item) => item._id !== p._id));
          setSelectedIds((prev) => prev.filter((id) => id !== p._id));
          setPagination((prev) => ({ ...prev, total: Math.max(0, (prev.total || 1) - 1) }));
        } else {
          setProducts((prev) =>
            prev.map((item) => (item._id === p._id ? { ...item, status: 'Inactive' } : item))
          );
        }
      } else {
        resetAndFetchProducts();
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Action failed');
    }
  };

  const openDetails = async (p) => {
    try {
      const res = await billingApi.getProductById(p._id);
      setDetailData(res.data);
      setShowDetailModal(true);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load product details');
    }
  };

  const handleBulkUpdate = async (e) => {
    e.preventDefault();
    try {
      const res = await billingApi.bulkUpdatePrices({
        productIds: selectedIds,
        ...bulkForm,
      });
      setMsg(res.message);
      setSelectedIds([]);
      setShowBulkModal(false);
      resetAndFetchProducts();
    } catch (err) {
      setError(err.response?.data?.message || 'Bulk price update failed');
    }
  };

  const handleExportExcel = async () => {
    try {
      const res = await billingApi.exportProductsExcel({
        brand: filterBrand || undefined,
        category: filterCategory || undefined,
        status: filterStatus || undefined,
      });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `Billing_Products_${new Date().toISOString().split('T')[0]}.xlsx`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch {
      setError('Failed to export product catalogue');
    }
  };

  const toggleSort = (col) => {
    if (sortBy === col) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(col);
      setSortOrder('asc');
    }
  };

  return (
    <div className="erp-fade-in pb-4">
      <PageHeader
        title="Product Catalogue Management"
        subtitle="Manage electrical switchgear, cables, motors, capacitors, HSN codes, discounts & price history"
        breadcrumbs={[{ label: 'Billing' }, { label: 'Products' }]}
        actions={
          <div className="d-flex flex-wrap gap-2">
            {selectedIds.length > 0 && (
              <button
                type="button"
                className="erp-btn erp-btn-secondary erp-btn-sm"
                onClick={() => setShowBulkModal(true)}
              >
                <TrendingUp size={14} /> Bulk Price Update ({selectedIds.length})
              </button>
            )}
            <button
              type="button"
              className="erp-btn erp-btn-secondary erp-btn-sm"
              onClick={() => setShowExcelEditModal(true)}
            >
              <Table2 size={14} /> Edit All Products
            </button>
            <button type="button" className="erp-btn erp-btn-secondary erp-btn-sm" onClick={handleExportExcel}>
              <Download size={14} /> Export Excel
            </button>
            <button type="button" className="erp-btn erp-btn-primary erp-btn-sm" onClick={openAddModal}>
              <Plus size={14} /> Add Product
            </button>
          </div>
        }
      />

      <BillingNavTabs />

      {msg && <div className="alert alert-success small py-2 mb-3">{msg}</div>}
      {error && <div className="alert alert-danger small py-2 mb-3">{error}</div>}

      {/* Filter Bar */}
      <div className="erp-card p-3 mb-3">
        <div className="row g-2">
          <div className="col-md-5">
            <div className="erp-search-group">
              <span className="erp-search-icon"><Search size={15} /></span>
              <input
                type="text"
                className="erp-input erp-search-input"
                placeholder="Search name, catalogue no, product code, HSN..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />
            </div>
          </div>
          <div className="col-md-2">
            <select
              className="erp-select"
              value={filterBrand}
              onChange={(e) => {
                setFilterBrand(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Brands</option>
              {brands.map((b) => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>
          </div>
          <div className="col-md-3">
            <select
              className="erp-select"
              value={filterCategory}
              onChange={(e) => {
                setFilterCategory(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Categories</option>
              {categories.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          {/* Hidden for now: Price Lists filter */}
          <div className="col-md-2">
            <select
              className="erp-select"
              value={filterStatus}
              onChange={(e) => {
                setFilterStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Status</option>
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
            </select>
          </div>
        </div>
      </div>

      {/* Products Table */}
      <div className="erp-table-container">
        {loading ? (
          <div className="p-4 text-center text-muted small">Loading product catalogue...</div>
        ) : products.length === 0 ? (
          <EmptyState
            icon={Package}
            title="No products in catalogue"
            description="Register your first product to build quotations and invoices."
            actionLabel="Add Product"
            onAction={openAddModal}
          />
        ) : (
          <div className="table-responsive">
            <table className="erp-table">
              <thead>
                <tr>
                  <th style={{ width: 32 }}>
                    <input
                      type="checkbox"
                      checked={products.length > 0 && selectedIds.length === products.length}
                      onChange={(e) =>
                        setSelectedIds(e.target.checked ? products.map((p) => p._id) : [])
                      }
                    />
                  </th>
                  <th style={{ cursor: 'pointer' }} onClick={() => toggleSort('productCode')}>Code</th>
                  <th style={{ cursor: 'pointer' }} onClick={() => toggleSort('productName')}>Product / Cat. No.</th>
                  <th style={{ cursor: 'pointer' }} onClick={() => toggleSort('brandName')}>Brand / Category</th>
                  <th className="text-end" style={{ cursor: 'pointer' }} onClick={() => toggleSort('listPrice')}>List Price</th>
                  <th className="text-end">Disc %</th>
                  <th className="text-end" style={{ cursor: 'pointer' }} onClick={() => toggleSort('sellingPrice')}>Net (Excl. GST)</th>
                  <th className="text-end" style={{ cursor: 'pointer' }} onClick={() => toggleSort('finalUnitPrice')}>Final (Incl. GST)</th>
                  <th>Status</th>
                  <th className="text-end">Actions</th>
                </tr>
              </thead>
              <tbody>
                {products.map((p) => (
                  <tr key={p._id}>
                    <td>
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(p._id)}
                        onChange={(e) =>
                          setSelectedIds((prev) =>
                            e.target.checked ? [...prev, p._id] : prev.filter((id) => id !== p._id)
                          )
                        }
                      />
                    </td>
                    <td className="font-monospace fw-bold small text-primary">{p.productCode}</td>
                    <td>
                      <div className="fw-semibold small">{p.productName}</div>
                      <small className="text-muted">
                        {p.catalogueNumber ? `Cat: ${p.catalogueNumber}` : 'No Cat. No.'}
                        {p.hsnCode ? ` • HSN: ${p.hsnCode}` : ''}
                        {p.variantLabel ? ` • ${p.variantLabel}` : ''}
                      </small>
                    </td>
                    <td className="small">
                      <div className="fw-semibold">{p.brandName || '—'}</div>
                      <small className="text-muted">{p.categoryName}</small>
                    </td>
                    <td className="text-end small">{formatINR(p.listPrice)}</td>
                    <td className="text-end small">{Number(p.discountPercentage || 0).toFixed(1)}%</td>
                    <td className="text-end small fw-semibold">{formatINR(p.sellingPrice)}</td>
                    <td className="text-end small fw-bold text-primary">
                      {formatINR(p.finalUnitPrice)}
                      <small className="d-block text-muted fw-normal">GST {p.gstPercentage}%</small>
                    </td>
                    <td><StatusBadge status={p.status} size="sm" /></td>
                    <td className="text-end">
                      <div className="d-inline-flex gap-1">
                        <button type="button" className="erp-btn erp-btn-ghost erp-btn-sm" onClick={() => openDetails(p)} title="Details & Price History">
                          <Eye size={14} />
                        </button>
                        <button type="button" className="erp-btn erp-btn-ghost erp-btn-sm" onClick={() => openEditModal(p)} title="Edit">
                          <Edit2 size={14} />
                        </button>
                        <button type="button" className="erp-btn erp-btn-ghost erp-btn-sm text-danger" onClick={() => handleDeleteOrDeactivate(p)} title="Delete / Deactivate">
                          <Trash2 size={14} />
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

      {/* Infinite Scroll Sentinel & Status */}
      {!loading && products.length > 0 && (
        <div
          ref={loadMoreRef}
          className="mt-3 d-flex flex-column flex-sm-row align-items-center justify-content-between gap-2 px-1 py-2"
        >
          <small className="text-muted" style={{ fontSize: '0.78rem' }}>
            Showing <strong className="text-dark">{products.length}</strong> of{' '}
            <strong className="text-dark">{pagination.total || products.length}</strong> products
          </small>

          {loadingMore ? (
            <div className="d-inline-flex align-items-center gap-2 text-primary small fw-semibold">
              <Loader2 size={15} className="erp-spin" />
              Loading more products...
            </div>
          ) : hasMore ? (
            <button
              type="button"
              className="erp-btn erp-btn-secondary erp-btn-sm"
              onClick={loadMoreProducts}
            >
              Load More Products
            </button>
          ) : (
            <small className="text-muted" style={{ fontSize: '0.78rem' }}>
              All products loaded
            </small>
          )}
        </div>
      )}

      {/* Add / Edit Product Modal */}
      <Modal
        show={showFormModal}
        onClose={() => setShowFormModal(false)}
        title={editingId ? 'Edit Product Details' : 'Register New Product'}
        icon={Package}
        size="lg"
        footer={
          <>
            <button type="button" className="erp-btn erp-btn-secondary erp-btn-sm" onClick={() => setShowFormModal(false)}>Cancel</button>
            <button type="submit" form="product-form" className="erp-btn erp-btn-primary erp-btn-sm" disabled={saving}>
              {saving ? 'Saving...' : editingId ? 'Update Product' : 'Register Product'}
            </button>
          </>
        }
      >
        <form id="product-form" onSubmit={handleSaveProduct}>
          {dupWarnings.length > 0 && (
            <div className="alert alert-warning small py-2 mb-3">
              <div className="fw-bold d-flex align-items-center gap-1">
                <AlertTriangle size={14} /> Potential Duplicate Product(s) Detected:
              </div>
              <ul className="mb-1 ps-3">
                {dupWarnings.map((d) => (
                  <li key={d._id}>{d.productCode}: {d.productName} ({d.brandName || 'No Brand'} • Cat: {d.catalogueNumber || '—'})</li>
                ))}
              </ul>
              {!editingId && (
                <label className="d-flex align-items-center gap-1 fw-semibold mt-1" style={{ cursor: 'pointer' }}>
                  <input type="checkbox" checked={confirmDuplicate} onChange={(e) => setConfirmDuplicate(e.target.checked)} />
                  Register intentionally as a separate variant
                </label>
              )}
            </div>
          )}

          <div className="row g-3">
            <div className="col-md-8">
              <label className="erp-label">Product Name *</label>
              <input
                type="text"
                className="erp-input"
                value={form.productName}
                onChange={(e) => setForm({ ...form, productName: e.target.value })}
                onBlur={checkDuplicates}
                required
              />
            </div>
            <div className="col-md-4">
              <label className="erp-label">Catalogue / Part Number</label>
              <input
                type="text"
                className="erp-input"
                value={form.catalogueNumber}
                onChange={(e) => setForm({ ...form, catalogueNumber: e.target.value })}
                onBlur={checkDuplicates}
              />
            </div>

            <div className="col-md-3">
              <label className="erp-label">Brand / Manufacturer</label>
              <input
                type="text"
                className="erp-input"
                value={form.brandName}
                onChange={(e) => setForm({ ...form, brandName: e.target.value })}
                onBlur={checkDuplicates}
              />
            </div>
            <div className="col-md-3">
              <label className="erp-label">Category</label>
              <input
                type="text"
                className="erp-input"
                value={form.categoryName}
                onChange={(e) => setForm({ ...form, categoryName: e.target.value })}
              />
            </div>
            <div className="col-md-3">
              <label className="erp-label">HSN Code</label>
              <input
                type="text"
                className="erp-input"
                value={form.hsnCode}
                onChange={(e) => setForm({ ...form, hsnCode: e.target.value })}
              />
            </div>
            <div className="col-md-3">
              <label className="erp-label">Status</label>
              <select
                className="erp-select"
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
              >
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>

            <div className="col-md-4">
              <label className="erp-label">List Price (₹) *</label>
              <input
                type="text"
                inputMode="decimal"
                className="erp-input"
                value={form.listPrice}
                onChange={(e) => setForm({ ...form, listPrice: sanitizeNumericInput(e.target.value) })}
                required
              />
            </div>
            <div className="col-md-4">
              <label className="erp-label">Discount (%)</label>
              <input
                type="text"
                inputMode="decimal"
                className="erp-input"
                value={form.discountPercentage}
                onChange={(e) => setForm({ ...form, discountPercentage: sanitizeNumericInput(e.target.value) })}
              />
            </div>
            <div className="col-md-4">
              <label className="erp-label">GST (%)</label>
              <input
                type="text"
                inputMode="decimal"
                className="erp-input"
                value={form.gstPercentage}
                onChange={(e) => setForm({ ...form, gstPercentage: sanitizeNumericInput(e.target.value) })}
              />
            </div>

            <div className="col-12">
              <div className="p-2.5 rounded-3 bg-light border d-flex flex-wrap justify-content-between gap-2 small">
                <span>Discount Amount: <strong>{formatINR(liveCalc.discAmt)}</strong></span>
                <span>Selling Price (Net Excl. GST): <strong>{formatINR(liveCalc.selling)}</strong></span>
                <span className="text-primary">Final Unit Price (Incl. GST): <strong>{formatINR(liveCalc.finalUnit)}</strong></span>
              </div>
            </div>
          </div>
        </form>
      </Modal>

      {/* Product Detail & Price History Modal */}
      <Modal
        show={showDetailModal}
        onClose={() => setShowDetailModal(false)}
        title={`Product Details — ${detailData?.product?.productCode || ''}`}
        icon={Package}
        size="lg"
      >
        {detailData?.product && (
          <div>
            <div className="d-flex justify-content-between align-items-start mb-3">
              <div>
                <h5 className="fw-bold mb-1">{detailData.product.productName}</h5>
                <div className="small text-muted">
                  Brand: <strong>{detailData.product.brandName || '—'}</strong> • Category: <strong>{detailData.product.categoryName}</strong> • Cat No: <strong>{detailData.product.catalogueNumber || '—'}</strong> • HSN: <strong>{detailData.product.hsnCode || '—'}</strong>
                </div>
                {detailData.product.sourceWorksheet && (
                  <div className="small text-muted mt-1">
                    Traceability: Workbook <strong>{detailData.product.sourceWorkbook}</strong> → Sheet <strong>{detailData.product.sourceWorksheet}</strong> ({detailData.product.sourcePriceListName})
                  </div>
                )}
              </div>
              <StatusBadge status={detailData.product.status} />
            </div>

            <div className="row g-2 mb-3">
              <div className="col-3"><div className="p-2 rounded border bg-light small"><div className="text-muted">List Price</div><strong>{formatINR(detailData.product.listPrice)}</strong></div></div>
              <div className="col-3"><div className="p-2 rounded border bg-light small"><div className="text-muted">Discount</div><strong>{detailData.product.discountPercentage}% ({formatINR(detailData.product.discountAmount)})</strong></div></div>
              <div className="col-3"><div className="p-2 rounded border bg-light small"><div className="text-muted">Selling Price</div><strong>{formatINR(detailData.product.sellingPrice)}</strong></div></div>
              <div className="col-3"><div className="p-2 rounded border bg-light small"><div className="text-muted">Final (GST {detailData.product.gstPercentage}%)</div><strong className="text-primary">{formatINR(detailData.product.finalUnitPrice)}</strong></div></div>
            </div>

            <h6 className="fw-bold small text-uppercase text-muted mb-2">Price History</h6>
            {(detailData.priceHistory || []).length === 0 ? (
              <div className="small text-muted mb-3">No price changes recorded.</div>
            ) : (
              <div className="table-responsive mb-3">
                <table className="erp-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Price List</th>
                      <th>Reason</th>
                      <th className="text-end">List Price</th>
                      <th className="text-end">Disc %</th>
                      <th className="text-end">Final Price</th>
                      <th>By</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detailData.priceHistory.map((h) => (
                      <tr key={h._id}>
                        <td className="small">{formatShortDate(h.effectiveDate || h.createdAt)}</td>
                        <td className="small">{h.priceListName || '—'}</td>
                        <td className="small">{h.changeReason}</td>
                        <td className="small text-end">{formatINR(h.newListPrice)}</td>
                        <td className="small text-end">{h.newDiscountPercentage}%</td>
                        <td className="small text-end fw-bold">{formatINR(h.newFinalUnitPrice)}</td>
                        <td className="small">{h.changedByName || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Bulk Price Update Modal */}
      <Modal
        show={showBulkModal}
        onClose={() => setShowBulkModal(false)}
        title={`Bulk Price Update (${selectedIds.length} Products)`}
        icon={TrendingUp}
        footer={
          <>
            <button type="button" className="erp-btn erp-btn-secondary erp-btn-sm" onClick={() => setShowBulkModal(false)}>Cancel</button>
            <button type="submit" form="bulk-price-form" className="erp-btn erp-btn-primary erp-btn-sm">Apply Update</button>
          </>
        }
      >
        <form id="bulk-price-form" onSubmit={handleBulkUpdate}>
          <div className="mb-3">
            <label className="erp-label">Update Mode</label>
            <select
              className="erp-select"
              value={bulkForm.mode}
              onChange={(e) => setBulkForm({ ...bulkForm, mode: e.target.value })}
            >
              <option value="PERCENTAGE_ADJUST">Adjust List Price by Percentage (+/- %)</option>
              <option value="SET_DISCOUNT">Set Discount Percentage (%)</option>
              <option value="FIXED_ADD">Add/Subtract Fixed Amount to List Price (₹)</option>
            </select>
          </div>
          <div className="mb-3">
            <label className="erp-label">Value</label>
            <input
              type="text"
              inputMode="decimal"
              className="erp-input"
              value={bulkForm.value}
              onChange={(e) => setBulkForm({ ...bulkForm, value: sanitizeNumericInput(e.target.value, { allowNegative: true }) })}
              required
            />
          </div>
          <div>
            <label className="erp-label">Reason (Logged in Price History)</label>
            <input
              type="text"
              className="erp-input"
              value={bulkForm.changeReason}
              onChange={(e) => setBulkForm({ ...bulkForm, changeReason: e.target.value })}
              required
            />
          </div>
        </form>
      </Modal>

      <BulkEditProductsModal
        show={showExcelEditModal}
        onClose={() => setShowExcelEditModal(false)}
        initialCategory={filterCategory}
        initialBrand={filterBrand}
        onSaved={(message) => {
          setMsg(message);
          resetAndFetchProducts();
        }}
      />
    </div>
  );
};

export default BillingProductsPage;
