import React, { useState, useEffect, useCallback } from 'react';
import { Tags, Plus, Eye, Power } from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import StatusBadge from '../../components/common/StatusBadge';
import EmptyState from '../../components/common/EmptyState';
import Modal from '../../components/common/Modal';
import { billingApi } from '../../api/billingApi';
import BillingNavTabs, { formatINR, formatShortDate, sanitizeNumericInput } from './components/BillingNavTabs';

const BillingPriceListsPage = () => {
  const [priceLists, setPriceLists] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({
    name: '',
    brand: '',
    sourceWorksheet: '',
    pricingRuleType: 'STANDARD',
    effectiveDate: new Date().toISOString().split('T')[0],
    description: '',
    isActive: true,
    isDefault: false,
  });

  const [selectedListData, setSelectedListData] = useState(null);
  const [showItemsModal, setShowItemsModal] = useState(false);
  const [itemForm, setItemForm] = useState({
    productId: '',
    listPrice: 0,
    discountPercentage: 0,
    gstPercentage: 18,
    changeReason: 'Price List Revision',
  });

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const [plRes, prodRes] = await Promise.all([
        billingApi.getPriceLists(),
        billingApi.getProducts({ limit: 200 }),
      ]);
      setPriceLists(plRes.data || []);
      setProducts(prodRes.data?.products || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load price lists');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      await billingApi.createPriceList(form);
      setMsg('Price list created.');
      setShowCreate(false);
      setForm({
        name: '',
        brand: '',
        sourceWorksheet: '',
        pricingRuleType: 'STANDARD',
        effectiveDate: new Date().toISOString().split('T')[0],
        description: '',
        isActive: true,
        isDefault: false,
      });
      fetchAll();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to create price list');
    }
  };

  const toggleActive = async (pl) => {
    try {
      await billingApi.updatePriceList(pl._id, { isActive: !pl.isActive });
      setMsg(`Price list "${pl.name}" ${!pl.isActive ? 'activated' : 'deactivated'}.`);
      fetchAll();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to update status');
    }
  };

  const openItems = async (pl) => {
    try {
      const res = await billingApi.getPriceListItems(pl._id);
      setSelectedListData(res.data);
      setShowItemsModal(true);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load items');
    }
  };

  const handleAddOrUpdateItem = async (e) => {
    e.preventDefault();
    if (!selectedListData?.priceList?._id || !itemForm.productId) return;
    try {
      await billingApi.upsertPriceListItem(selectedListData.priceList._id, itemForm);
      setMsg('Price updated for price list (historical price preserved).');
      openItems(selectedListData.priceList);
      fetchAll();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to save price list entry');
    }
  };

  return (
    <div className="erp-fade-in pb-4">
      <PageHeader
        title="Price List Management"
        subtitle="Maintain multiple brand-wise & sheet-wise price lists with effective dates and non-destructive price history"
        breadcrumbs={[{ label: 'Billing' }, { label: 'Price Lists' }]}
        actions={
          <button type="button" className="erp-btn erp-btn-primary erp-btn-sm" onClick={() => setShowCreate(true)}>
            <Plus size={14} /> New Price List
          </button>
        }
      />

      <BillingNavTabs />

      {msg && <div className="alert alert-success small py-2 mb-3">{msg}</div>}
      {error && <div className="alert alert-danger small py-2 mb-3">{error}</div>}

      <div className="erp-table-container">
        {loading ? (
          <div className="p-4 text-center text-muted small">Loading price lists...</div>
        ) : priceLists.length === 0 ? (
          <EmptyState
            icon={Tags}
            title="No price lists yet"
            description="Create a price list manually or import worksheets from the Excel Import Center."
            actionLabel="New Price List"
            onAction={() => setShowCreate(true)}
          />
        ) : (
          <div className="table-responsive">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Price List Name</th>
                  <th>Brand / Worksheet</th>
                  <th>Pricing Rule</th>
                  <th>Effective Date</th>
                  <th className="text-end">Products</th>
                  <th>Status</th>
                  <th className="text-end">Actions</th>
                </tr>
              </thead>
              <tbody>
                {priceLists.map((pl) => (
                  <tr key={pl._id}>
                    <td className="font-monospace fw-bold small text-primary">{pl.priceListCode}</td>
                    <td>
                      <div className="fw-semibold">{pl.name}</div>
                      {pl.sourceWorkbook && <small className="text-muted">Workbook: {pl.sourceWorkbook}</small>}
                    </td>
                    <td className="small">
                      <div>{pl.brand || 'All Brands'}</div>
                      {pl.sourceWorksheet && <small className="text-muted">Sheet: {pl.sourceWorksheet}</small>}
                    </td>
                    <td><StatusBadge status={pl.pricingRuleType} size="sm" /></td>
                    <td className="small">{formatShortDate(pl.effectiveDate)}</td>
                    <td className="small text-end fw-bold">{pl.itemCount || 0}</td>
                    <td><StatusBadge status={pl.isActive ? 'Active' : 'Inactive'} size="sm" /></td>
                    <td className="text-end">
                      <div className="d-inline-flex gap-1">
                        <button type="button" className="erp-btn erp-btn-secondary erp-btn-sm" onClick={() => openItems(pl)}>
                          <Eye size={13} /> Prices
                        </button>
                        <button type="button" className="erp-btn erp-btn-ghost erp-btn-sm" onClick={() => toggleActive(pl)} title="Toggle Active">
                          <Power size={13} />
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

      {/* Create Price List Modal */}
      <Modal
        show={showCreate}
        onClose={() => setShowCreate(false)}
        title="Create Price List"
        icon={Tags}
        footer={
          <>
            <button type="button" className="erp-btn erp-btn-secondary erp-btn-sm" onClick={() => setShowCreate(false)}>Cancel</button>
            <button type="submit" form="pl-create-form" className="erp-btn erp-btn-primary erp-btn-sm">Create Price List</button>
          </>
        }
      >
        <form id="pl-create-form" onSubmit={handleCreate}>
          <div className="row g-3">
            <div className="col-12">
              <label className="erp-label">Price List Name *</label>
              <input type="text" className="erp-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            </div>
            <div className="col-md-6">
              <label className="erp-label">Brand</label>
              <input type="text" className="erp-input" value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} />
            </div>
            <div className="col-md-6">
              <label className="erp-label">Pricing Rule Type</label>
              <select className="erp-select" value={form.pricingRuleType} onChange={(e) => setForm({ ...form, pricingRuleType: e.target.value })}>
                <option value="STANDARD">Standard</option>
                <option value="BOM">BOM Pricing</option>
                <option value="CABLE">Cable Pricing</option>
                <option value="MOTOR_DISCOUNT">Motor Discount (Frame-based)</option>
                <option value="QUOTATION_HP">Quotation HP-wise</option>
              </select>
            </div>
            <div className="col-md-6">
              <label className="erp-label">Effective Date</label>
              <input type="date" className="erp-input" value={form.effectiveDate} onChange={(e) => setForm({ ...form, effectiveDate: e.target.value })} required />
            </div>
            <div className="col-md-6">
              <label className="erp-label">Source Worksheet Tag</label>
              <input type="text" className="erp-input" value={form.sourceWorksheet} onChange={(e) => setForm({ ...form, sourceWorksheet: e.target.value })} />
            </div>
            <div className="col-12">
              <label className="erp-label">Description</label>
              <input type="text" className="erp-input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </div>
          </div>
        </form>
      </Modal>

      {/* Price List Items Modal */}
      <Modal
        show={showItemsModal}
        onClose={() => setShowItemsModal(false)}
        title={`Price List Entries — ${selectedListData?.priceList?.name || ''}`}
        icon={Tags}
        size="xl"
      >
        {selectedListData && (
          <div>
            <form onSubmit={handleAddOrUpdateItem} className="p-3 rounded-3 bg-light border mb-3">
              <div className="fw-bold small mb-2">Assign / Revise Product Price in this Price List</div>
              <div className="row g-2 align-items-end">
                <div className="col-md-4">
                  <label className="erp-label">Product</label>
                  <select
                    className="erp-select"
                    value={itemForm.productId}
                    onChange={(e) => {
                      const prod = products.find((p) => p._id === e.target.value);
                      setItemForm({
                        ...itemForm,
                        productId: e.target.value,
                        listPrice: prod?.listPrice || 0,
                        discountPercentage: prod?.discountPercentage || 0,
                        gstPercentage: prod?.gstPercentage ?? 18,
                      });
                    }}
                    required
                  >
                    <option value="">Select Product...</option>
                    {products.map((p) => (
                      <option key={p._id} value={p._id}>{p.productCode} — {p.productName} ({p.brandName || 'No Brand'})</option>
                    ))}
                  </select>
                </div>
                <div className="col-md-2">
                  <label className="erp-label">List Price</label>
                  <input type="text" inputMode="decimal" className="erp-input" value={itemForm.listPrice} onChange={(e) => setItemForm({ ...itemForm, listPrice: sanitizeNumericInput(e.target.value) })} required />
                </div>
                <div className="col-md-2">
                  <label className="erp-label">Disc %</label>
                  <input type="text" inputMode="decimal" className="erp-input" value={itemForm.discountPercentage} onChange={(e) => setItemForm({ ...itemForm, discountPercentage: sanitizeNumericInput(e.target.value) })} />
                </div>
                <div className="col-md-2">
                  <label className="erp-label">GST %</label>
                  <input type="text" inputMode="decimal" className="erp-input" value={itemForm.gstPercentage} onChange={(e) => setItemForm({ ...itemForm, gstPercentage: sanitizeNumericInput(e.target.value) })} />
                </div>
                <div className="col-md-2">
                  <button type="submit" className="erp-btn erp-btn-primary w-100">Save Price</button>
                </div>
              </div>
            </form>

            <div className="table-responsive">
              <table className="erp-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Product Name</th>
                    <th>Cat. No.</th>
                    <th className="text-end">List Price</th>
                    <th className="text-end">Disc %</th>
                    <th className="text-end">Net Rate</th>
                    <th className="text-end">Final (Incl. GST)</th>
                  </tr>
                </thead>
                <tbody>
                  {(selectedListData.items || []).length === 0 ? (
                    <tr><td colSpan={7} className="text-center text-muted small py-3">No items assigned to this price list yet.</td></tr>
                  ) : (
                    selectedListData.items.map((it) => (
                      <tr key={it._id}>
                        <td className="font-monospace small">{it.productId?.productCode}</td>
                        <td className="small fw-semibold">{it.productId?.productName}</td>
                        <td className="small text-muted">{it.productId?.catalogueNumber || '—'}</td>
                        <td className="small text-end">{formatINR(it.listPrice)}</td>
                        <td className="small text-end">{it.discountPercentage}%</td>
                        <td className="small text-end fw-semibold">{formatINR(it.sellingPrice)}</td>
                        <td className="small text-end fw-bold text-primary">{formatINR(it.finalUnitPrice)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

export default BillingPriceListsPage;
