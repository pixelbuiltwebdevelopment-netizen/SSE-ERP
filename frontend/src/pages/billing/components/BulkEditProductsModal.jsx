import React, { useState, useEffect, useMemo } from 'react';
import { Table2, Search, Save, RotateCcw } from 'lucide-react';
import Modal from '../../../components/common/Modal';
import { billingApi } from '../../../api/billingApi';
import { formatINR, sanitizeNumericInput } from './BillingNavTabs';

const round2 = (n) => Math.round(((Number(n) || 0) + Number.EPSILON) * 100) / 100;

const BulkEditProductsModal = ({
  show,
  onClose,
  initialCategory = '',
  initialBrand = '',
  onSaved,
}) => {
  const [rows, setRows] = useState([]);
  const [originals, setOriginals] = useState({});
  const [brands, setBrands] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Top Excel-view filters
  const [search, setSearch] = useState('');
  const [filterCategory, setFilterCategory] = useState('');
  const [filterBrand, setFilterBrand] = useState('');
  const [showChangedOnly, setShowChangedOnly] = useState(false);

  useEffect(() => {
    if (!show) return;
    setError('');
    setSearch('');
    setFilterCategory(initialCategory || '');
    setFilterBrand(initialBrand || '');
    setShowChangedOnly(false);

    const loadAllProducts = async () => {
      setLoading(true);
      try {
        const res = await billingApi.getProducts({
          page: 1,
          limit: 2000,
          sortBy: 'categoryName',
          sortOrder: 'asc',
        });
        const list = res.data?.products || [];
        const origMap = {};
        const formatted = list.map((p) => {
          const item = {
            _id: p._id,
            productCode: p.productCode || '',
            categoryName: p.categoryName || 'General',
            brandName: p.brandName || '',
            status: p.status || 'Active',
            gstPercentage: p.gstPercentage ?? 18,
            productName: p.productName || '',
            catalogueNumber: p.catalogueNumber || '',
            listPrice: String(p.listPrice ?? 0),
            discountPercentage: String(p.discountPercentage ?? 0),
          };
          origMap[p._id] = { ...item };
          return item;
        });
        setRows(formatted);
        setOriginals(origMap);
        setBrands(res.data?.filters?.brands || []);
        setCategories(res.data?.filters?.categories || []);
      } catch (err) {
        setError(err.response?.data?.message || 'Failed to load products for Excel view');
      } finally {
        setLoading(false);
      }
    };

    loadAllProducts();
  }, [show, initialCategory, initialBrand]);

  const isRowDirty = (row) => {
    const orig = originals[row._id];
    if (!orig) return false;
    return (
      row.productName.trim() !== orig.productName.trim() ||
      row.catalogueNumber.trim() !== orig.catalogueNumber.trim() ||
      Number(row.listPrice || 0) !== Number(orig.listPrice || 0) ||
      Number(row.discountPercentage || 0) !== Number(orig.discountPercentage || 0)
    );
  };

  const dirtyRows = useMemo(() => rows.filter(isRowDirty), [rows, originals]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (filterCategory && r.categoryName !== filterCategory) return false;
      if (filterBrand && r.brandName !== filterBrand) return false;
      if (showChangedOnly && !isRowDirty(r)) return false;
      if (q) {
        const hit =
          r.productName.toLowerCase().includes(q) ||
          r.catalogueNumber.toLowerCase().includes(q) ||
          r.productCode.toLowerCase().includes(q) ||
          r.brandName.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [rows, search, filterCategory, filterBrand, showChangedOnly, originals]);

  const updateCell = (id, field, value) => {
    setRows((prev) =>
      prev.map((r) => (r._id === id ? { ...r, [field]: value } : r))
    );
  };

  const revertRow = (id) => {
    const orig = originals[id];
    if (!orig) return;
    setRows((prev) => prev.map((r) => (r._id === id ? { ...orig } : r)));
  };

  const handleSaveAll = async () => {
    if (dirtyRows.length === 0) {
      onClose();
      return;
    }

    for (const r of dirtyRows) {
      if (!r.productName.trim()) {
        setError(`Product Name cannot be empty (${r.productCode})`);
        return;
      }
      const lp = Number(r.listPrice);
      const disc = Number(r.discountPercentage);
      if (Number.isNaN(lp) || lp < 0) {
        setError(`Invalid List Price on ${r.productCode} (${r.productName})`);
        return;
      }
      if (Number.isNaN(disc) || disc < 0 || disc > 100) {
        setError(`Discount % must be between 0 and 100 on ${r.productCode}`);
        return;
      }
    }

    setSaving(true);
    setError('');
    try {
      const payload = {
        changeReason: filterCategory
          ? `Excel Grid Bulk Edit (${filterCategory})`
          : 'Excel Grid Bulk Edit',
        items: dirtyRows.map((r) => ({
          _id: r._id,
          productName: r.productName.trim(),
          catalogueNumber: r.catalogueNumber.trim(),
          listPrice: Number(r.listPrice) || 0,
          discountPercentage: Number(r.discountPercentage) || 0,
        })),
      };
      const res = await billingApi.bulkEditProducts(payload);
      if (onSaved) onSaved(res.message || `Updated ${dirtyRows.length} product(s).`);
      onClose();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to save Excel changes');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      show={show}
      onClose={onClose}
      title="Edit All Products — Excel Sheet View"
      icon={Table2}
      size="full"
      footer={
        <div className="d-flex w-100 justify-content-between align-items-center flex-wrap gap-2">
          <div className="small text-muted">
            Showing <strong>{filteredRows.length}</strong> of <strong>{rows.length}</strong> products
            {dirtyRows.length > 0 && (
              <span className="ms-2 badge bg-primary">
                {dirtyRows.length} row(s) modified
              </span>
            )}
          </div>
          <div className="d-flex gap-2">
            <button type="button" className="erp-btn erp-btn-secondary erp-btn-sm" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="erp-btn erp-btn-primary erp-btn-sm"
              disabled={saving || dirtyRows.length === 0}
              onClick={handleSaveAll}
            >
              <Save size={14} /> {saving ? 'Saving...' : `Save Changes (${dirtyRows.length})`}
            </button>
          </div>
        </div>
      }
    >
      {error && <div className="alert alert-danger small py-2 mb-3">{error}</div>}

      {/* Top Filters */}
      <div className="p-3 rounded-3 bg-light border mb-3">
        <div className="row g-2 align-items-end">
          <div className="col-md-6">
            <label className="erp-label">Search</label>
            <div className="erp-search-group">
              <span className="erp-search-icon"><Search size={14} /></span>
              <input
                type="text"
                className="erp-input erp-search-input"
                placeholder="Product name, cat. no, code..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>
          <div className="col-md-3">
            <label className="erp-label">Category Filter</label>
            <select
              className="erp-select"
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
            >
              <option value="">All Categories</option>
              {categories.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div className="col-md-3">
            <label className="erp-label">Brand Filter</label>
            <select
              className="erp-select"
              value={filterBrand}
              onChange={(e) => setFilterBrand(e.target.value)}
            >
              <option value="">All Brands</option>
              {brands.map((b) => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="d-flex justify-content-between align-items-center mt-2 pt-2 border-top small">
          <span className="text-muted">
            Click any cell to edit directly like an Excel spreadsheet. Press <strong>Tab</strong> to move across cells.
          </span>
          <label className="d-flex align-items-center gap-1.5 fw-semibold" style={{ cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={showChangedOnly}
              onChange={(e) => setShowChangedOnly(e.target.checked)}
            />
            Show modified rows only ({dirtyRows.length})
          </label>
        </div>
      </div>

      {/* Excel Spreadsheet Grid */}
      {loading ? (
        <div className="text-center py-5 text-muted small">Loading products into Excel grid...</div>
      ) : filteredRows.length === 0 ? (
        <div className="text-center py-5 text-muted small">No products match the selected filters.</div>
      ) : (
        <div
          className="table-responsive border rounded-2"
          style={{ maxHeight: '58vh', overflowY: 'auto', backgroundColor: '#ffffff' }}
        >
          <table
            className="w-100"
            style={{ borderCollapse: 'collapse', minWidth: '920px', fontSize: '0.84rem' }}
          >
            <thead style={{ position: 'sticky', top: 0, zIndex: 5, backgroundColor: '#e2e8f0' }}>
              <tr>
                <th style={{ width: '48px', padding: '8px 6px', border: '1px solid #cbd5e1', textAlign: 'center', fontSize: '0.72rem', fontWeight: 700, color: '#334155' }}>SNO</th>
                <th style={{ width: '150px', padding: '8px', border: '1px solid #cbd5e1', fontSize: '0.72rem', fontWeight: 700, color: '#334155' }}>CODE / CATEGORY</th>
                <th style={{ minWidth: '240px', padding: '8px', border: '1px solid #cbd5e1', fontSize: '0.72rem', fontWeight: 700, color: '#334155' }}>PRODUCT NAME *</th>
                <th style={{ width: '180px', padding: '8px', border: '1px solid #cbd5e1', fontSize: '0.72rem', fontWeight: 700, color: '#334155' }}>CATALOGUE / PART NO.</th>
                <th style={{ width: '130px', padding: '8px', border: '1px solid #cbd5e1', textAlign: 'right', fontSize: '0.72rem', fontWeight: 700, color: '#334155' }}>LIST PRICE (₹) *</th>
                <th style={{ width: '110px', padding: '8px', border: '1px solid #cbd5e1', textAlign: 'right', fontSize: '0.72rem', fontWeight: 700, color: '#334155' }}>DISCOUNT (%)</th>
                <th style={{ width: '115px', padding: '8px', border: '1px solid #cbd5e1', textAlign: 'right', fontSize: '0.72rem', fontWeight: 700, color: '#334155' }}>NET RATE</th>
                <th style={{ width: '120px', padding: '8px', border: '1px solid #cbd5e1', textAlign: 'right', fontSize: '0.72rem', fontWeight: 700, color: '#334155' }}>FINAL (GST)</th>
                <th style={{ width: '42px', padding: '8px 4px', border: '1px solid #cbd5e1', textAlign: 'center' }}></th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.map((row, idx) => {
                const dirty = isRowDirty(row);
                const lp = Math.max(0, Number(row.listPrice) || 0);
                const disc = Math.max(0, Math.min(100, Number(row.discountPercentage) || 0));
                const net = round2(lp - (lp * disc) / 100);
                const finalP = round2(net * (1 + (Number(row.gstPercentage) || 0) / 100));
                const rowBg = dirty ? '#eff6ff' : idx % 2 === 1 ? '#f8fafc' : '#ffffff';

                return (
                  <tr key={row._id} style={{ backgroundColor: rowBg }}>
                    <td
                      style={{
                        border: '1px solid #cbd5e1',
                        textAlign: 'center',
                        backgroundColor: '#f1f5f9',
                        color: '#64748b',
                        fontSize: '0.75rem',
                        fontWeight: 600,
                      }}
                    >
                      {idx + 1}
                    </td>
                    <td style={{ border: '1px solid #cbd5e1', padding: '4px 8px' }}>
                      <div className="font-monospace fw-bold text-primary" style={{ fontSize: '0.75rem' }}>
                        {row.productCode}
                      </div>
                      <div className="text-muted text-truncate" style={{ fontSize: '0.7rem', maxWidth: '138px' }}>
                        {row.categoryName}{row.brandName ? ` • ${row.brandName}` : ''}
                      </div>
                    </td>
                    <td style={{ border: '1px solid #cbd5e1', padding: 0 }}>
                      <input
                        type="text"
                        value={row.productName}
                        onChange={(e) => updateCell(row._id, 'productName', e.target.value)}
                        style={{
                          width: '100%',
                          border: 'none',
                          outline: 'none',
                          background: 'transparent',
                          padding: '7px 8px',
                          fontSize: '0.84rem',
                          fontWeight: 500,
                        }}
                      />
                    </td>
                    <td style={{ border: '1px solid #cbd5e1', padding: 0 }}>
                      <input
                        type="text"
                        value={row.catalogueNumber}
                        onChange={(e) => updateCell(row._id, 'catalogueNumber', e.target.value)}
                        placeholder="—"
                        style={{
                          width: '100%',
                          border: 'none',
                          outline: 'none',
                          background: 'transparent',
                          padding: '7px 8px',
                          fontSize: '0.84rem',
                        }}
                      />
                    </td>
                    <td style={{ border: '1px solid #cbd5e1', padding: 0 }}>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={row.listPrice}
                        onChange={(e) => updateCell(row._id, 'listPrice', sanitizeNumericInput(e.target.value))}
                        style={{
                          width: '100%',
                          border: 'none',
                          outline: 'none',
                          background: 'transparent',
                          padding: '7px 8px',
                          textAlign: 'right',
                          fontSize: '0.84rem',
                          fontWeight: 600,
                        }}
                      />
                    </td>
                    <td style={{ border: '1px solid #cbd5e1', padding: 0 }}>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={row.discountPercentage}
                        onChange={(e) => updateCell(row._id, 'discountPercentage', sanitizeNumericInput(e.target.value))}
                        style={{
                          width: '100%',
                          border: 'none',
                          outline: 'none',
                          background: 'transparent',
                          padding: '7px 8px',
                          textAlign: 'right',
                          fontSize: '0.84rem',
                        }}
                      />
                    </td>
                    <td style={{ border: '1px solid #cbd5e1', padding: '6px 8px', textAlign: 'right', color: '#334155', fontWeight: 600 }}>
                      {formatINR(net)}
                    </td>
                    <td style={{ border: '1px solid #cbd5e1', padding: '6px 8px', textAlign: 'right', color: '#0284c7', fontWeight: 700 }}>
                      {formatINR(finalP)}
                    </td>
                    <td style={{ border: '1px solid #cbd5e1', textAlign: 'center', padding: '2px' }}>
                      {dirty && (
                        <button
                          type="button"
                          className="btn btn-sm p-1 text-secondary border-0 bg-transparent"
                          title="Revert row changes"
                          onClick={() => revertRow(row._id)}
                        >
                          <RotateCcw size={13} />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
};

export default BulkEditProductsModal;
