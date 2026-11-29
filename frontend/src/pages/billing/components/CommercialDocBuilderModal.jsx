import React, { useState, useEffect, useMemo } from 'react';
import { Plus, Trash2, Search, UserPlus, FileText } from 'lucide-react';
import Modal from '../../../components/common/Modal';
import { billingApi } from '../../../api/billingApi';
import { formatINR } from './BillingNavTabs';
import CustomerFormModal from './CustomerFormModal';

const round2 = (n) => Math.round(((Number(n) || 0) + Number.EPSILON) * 100) / 100;

const CommercialDocBuilderModal = ({
  show,
  onClose,
  mode = 'QUOTATION', // 'QUOTATION' | 'INVOICE'
  initialDoc = null,
  onSaved,
}) => {
  const isInvoice = mode === 'INVOICE';
  const [customers, setCustomers] = useState([]);
  const [priceLists, setPriceLists] = useState([]);
  const [products, setProducts] = useState([]);
  const [settings, setSettings] = useState({});
  const [priceListMap, setPriceListMap] = useState(new Map());

  const [customerId, setCustomerId] = useState('');
  const [docDate, setDocDate] = useState(new Date().toISOString().split('T')[0]);
  const [secondaryDate, setSecondaryDate] = useState(
    new Date(Date.now() + (isInvoice ? 30 : 15) * 86400000).toISOString().split('T')[0]
  );
  const [priceListId, setPriceListId] = useState('');
  const [pricingMode, setPricingMode] = useState('TAX_EXCLUSIVE');
  const [items, setItems] = useState([]);
  const [additionalDiscountPercentage, setAdditionalDiscountPercentage] = useState(0);
  const [additionalCharges, setAdditionalCharges] = useState({
    transportation: 0,
    labour: 0,
    packaging: 0,
    other: 0,
    description: '',
    gstPercentage: 0,
  });
  const [termsAndConditions, setTermsAndConditions] = useState('');
  const [notes, setNotes] = useState('');
  const [amendmentReason, setAmendmentReason] = useState('');

  const [productSearch, setProductSearch] = useState('');
  const [showInlineCustomer, setShowInlineCustomer] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!show) return;
    setError('');
    const load = async () => {
      try {
        const [custRes, prodRes, setRes] = await Promise.all([
          billingApi.getCustomers({ limit: 200 }),
          billingApi.getProducts({ limit: 200, status: 'Active' }),
          billingApi.getSettings(),
        ]);
        setCustomers(custRes.data?.customers || []);
        setProducts(prodRes.data?.products || []);
        const s = setRes.data || {};
        setSettings(s);

        if (initialDoc) {
          setCustomerId(initialDoc.customerId?._id || initialDoc.customerId || '');
          const d1 = isInvoice ? initialDoc.invoiceDate : initialDoc.quotationDate;
          const d2 = isInvoice ? initialDoc.dueDate : initialDoc.validUntil;
          setDocDate(d1 ? new Date(d1).toISOString().split('T')[0] : new Date().toISOString().split('T')[0]);
          setSecondaryDate(d2 ? new Date(d2).toISOString().split('T')[0] : new Date().toISOString().split('T')[0]);
          setPriceListId(initialDoc.priceListId?._id || initialDoc.priceListId || '');
          setPricingMode(initialDoc.pricingMode || 'TAX_EXCLUSIVE');
          setItems(
            (initialDoc.items || []).map((it) => ({
              productId: it.productId || null,
              productCode: it.productCode || '',
              productName: it.productName || '',
              description: it.description || '',
              hsnCode: it.hsnCode || '',
              brand: it.brand || '',
              catalogueNumber: it.catalogueNumber || '',
              quantity: it.quantity || 1,
              unit: it.unit || 'Nos',
              unitPrice: it.unitPrice || 0,
              originalListPrice: it.originalListPrice || it.unitPrice || 0,
              isPriceOverridden: Boolean(it.isPriceOverridden),
              discountPercentage: it.discountPercentage || 0,
              gstPercentage: it.gstPercentage ?? (s.defaultGstPercentage ?? 18),
            }))
          );
          setAdditionalDiscountPercentage(initialDoc.additionalDiscountPercentage || 0);
          setAdditionalCharges(
            initialDoc.additionalCharges || { transportation: 0, labour: 0, packaging: 0, other: 0, description: '', gstPercentage: 0 }
          );
          setTermsAndConditions(initialDoc.termsAndConditions || '');
          setNotes(initialDoc.notes || '');
          setAmendmentReason('');
        } else {
          setCustomerId('');
          setDocDate(new Date().toISOString().split('T')[0]);
          setSecondaryDate(new Date(Date.now() + (isInvoice ? 30 : 15) * 86400000).toISOString().split('T')[0]);
          setPriceListId('');
          setPricingMode('TAX_EXCLUSIVE');
          setItems([]);
          setAdditionalDiscountPercentage(0);
          setAdditionalCharges({ transportation: 0, labour: 0, packaging: 0, other: 0, description: '', gstPercentage: 0 });
          setTermsAndConditions(isInvoice ? s.defaultInvoiceTerms || '' : s.defaultQuotationTerms || '');
          setNotes('');
          setAmendmentReason('');
        }
      } catch (err) {
        setError(err.response?.data?.message || 'Failed to load builder data');
      }
    };
    load();
  }, [show, initialDoc, isInvoice]);

  useEffect(() => {
    if (!priceListId) {
      setPriceListMap(new Map());
      return;
    }
    billingApi.getPriceListItems(priceListId).then((res) => {
      const m = new Map();
      (res.data?.items || []).forEach((it) => {
        if (it.productId?._id) m.set(it.productId._id, it);
      });
      setPriceListMap(m);
    }).catch(() => {});
  }, [priceListId]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c._id === customerId) || null,
    [customers, customerId]
  );

  const taxType = useMemo(() => {
    if (settings.stateCode && selectedCustomer?.stateCode) {
      return String(settings.stateCode).trim() === String(selectedCustomer.stateCode).trim()
        ? 'CGST_SGST'
        : 'IGST';
    }
    if (settings.state && selectedCustomer?.state) {
      return String(settings.state).trim().toLowerCase() === String(selectedCustomer.state).trim().toLowerCase()
        ? 'CGST_SGST'
        : 'IGST';
    }
    return 'CGST_SGST';
  }, [settings, selectedCustomer]);

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return products.slice(0, 12);
    return products
      .filter(
        (p) =>
          p.productName?.toLowerCase().includes(q) ||
          p.catalogueNumber?.toLowerCase().includes(q) ||
          p.brandName?.toLowerCase().includes(q) ||
          p.productCode?.toLowerCase().includes(q)
      )
      .slice(0, 15);
  }, [products, productSearch]);

  const addProductItem = (prod) => {
    const plItem = priceListMap.get(prod._id);
    const unitPrice = plItem ? plItem.sellingPrice : prod.sellingPrice;
    const gstPct = plItem ? plItem.gstPercentage : prod.gstPercentage;

    setItems((prev) => [
      ...prev,
      {
        productId: prod._id,
        productCode: prod.productCode,
        productName: prod.productName,
        description: prod.description || '',
        hsnCode: prod.hsnCode || '',
        brand: prod.brandName || '',
        catalogueNumber: prod.catalogueNumber || '',
        quantity: 1,
        unit: prod.unit || 'Nos',
        unitPrice: unitPrice || 0,
        originalListPrice: plItem?.listPrice ?? prod.listPrice ?? unitPrice,
        isPriceOverridden: false,
        discountPercentage: 0,
        gstPercentage: gstPct ?? (settings.defaultGstPercentage ?? 18),
      },
    ]);
  };

  const addCustomRow = () => {
    setItems((prev) => [
      ...prev,
      {
        productId: null,
        productCode: '',
        productName: '',
        description: '',
        hsnCode: '',
        brand: '',
        catalogueNumber: '',
        quantity: 1,
        unit: 'Nos',
        unitPrice: 0,
        originalListPrice: 0,
        isPriceOverridden: true,
        discountPercentage: 0,
        gstPercentage: settings.defaultGstPercentage ?? 18,
      },
    ]);
  };

  const updateItem = (idx, patch) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  };

  const removeItem = (idx) => {
    setItems((prev) => prev.filter((_, i) => i !== idx));
  };

  // Live preview totals (authoritative recalculation also runs on backend)
  const totals = useMemo(() => {
    let gross = 0;
    let itemDisc = 0;
    let baseTaxable = 0;
    const pre = items.map((it) => {
      const q = Number(it.quantity) || 0;
      const p = Number(it.unitPrice) || 0;
      const d = Math.max(0, Math.min(100, Number(it.discountPercentage) || 0));
      const g = Math.max(0, Math.min(100, Number(it.gstPercentage) || 0));
      let gAmt = 0;
      let dAmt = 0;
      let tAmt = 0;
      if (pricingMode === 'TAX_INCLUSIVE') {
        const gi = round2(q * p);
        const di = round2((gi * d) / 100);
        const ni = round2(gi - di);
        tAmt = round2(ni / (1 + g / 100));
        gAmt = round2(gi / (1 + g / 100));
        dAmt = round2(Math.max(0, gAmt - tAmt));
      } else {
        gAmt = round2(q * p);
        dAmt = round2((gAmt * d) / 100);
        tAmt = round2(Math.max(0, gAmt - dAmt));
      }
      gross = round2(gross + gAmt);
      itemDisc = round2(itemDisc + dAmt);
      baseTaxable = round2(baseTaxable + tAmt);
      return { ...it, g, tAmt };
    });

    const addDiscPct = Math.max(0, Math.min(100, Number(additionalDiscountPercentage) || 0));
    const addDiscAmt = round2((baseTaxable * addDiscPct) / 100);
    let taxable = 0;
    let totalGst = 0;
    pre.forEach((it) => {
      const prop = baseTaxable > 0 ? round2((it.tAmt / baseTaxable) * addDiscAmt) : 0;
      const netTax = round2(Math.max(0, it.tAmt - prop));
      const gst = round2((netTax * it.g) / 100);
      taxable = round2(taxable + netTax);
      totalGst = round2(totalGst + gst);
    });

    const addChg = round2(
      (Number(additionalCharges.transportation) || 0) +
        (Number(additionalCharges.labour) || 0) +
        (Number(additionalCharges.packaging) || 0) +
        (Number(additionalCharges.other) || 0)
    );
    const chgGst = round2((addChg * (Number(additionalCharges.gstPercentage) || 0)) / 100);
    totalGst = round2(totalGst + chgGst);

    const raw = round2(taxable + totalGst + addChg);
    const grandTotal = Math.round(raw);
    const roundOff = round2(grandTotal - raw);
    return { gross, itemDisc, addDiscAmt, taxable, totalGst, addChg, roundOff, grandTotal };
  }, [items, pricingMode, additionalDiscountPercentage, additionalCharges]);

  const handleSave = async (targetStatus) => {
    setError('');
    if (!customerId) return setError('Please select or create a customer.');
    if (items.length === 0) return setError('Add at least one line item.');
    if (items.some((i) => !i.productName.trim() || Number(i.quantity) <= 0)) {
      return setError('Every line item requires a product name and positive quantity.');
    }
    if (isInvoice && initialDoc && initialDoc.status !== 'Draft' && !amendmentReason.trim()) {
      return setError('An amendment reason is required when modifying an issued invoice.');
    }

    setSaving(true);
    try {
      const payload = {
        customerId,
        [isInvoice ? 'invoiceDate' : 'quotationDate']: docDate,
        [isInvoice ? 'dueDate' : 'validUntil']: secondaryDate,
        priceListId: priceListId || null,
        pricingMode,
        taxType,
        items,
        additionalDiscountPercentage: Number(additionalDiscountPercentage) || 0,
        additionalCharges,
        termsAndConditions,
        notes,
        status: targetStatus,
        ...(amendmentReason ? { amendmentReason } : {}),
      };

      let res;
      if (isInvoice) {
        res = initialDoc?._id
          ? await billingApi.updateInvoice(initialDoc._id, payload)
          : await billingApi.createInvoice(payload);
      } else {
        res = initialDoc?._id
          ? await billingApi.updateQuotation(initialDoc._id, payload)
          : await billingApi.createQuotation(payload);
      }
      if (onSaved) onSaved(res.data);
      onClose();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to save document');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Modal
        show={show}
        onClose={onClose}
        title={
          initialDoc?._id
            ? `Edit ${isInvoice ? 'Invoice' : 'Quotation'} — ${isInvoice ? initialDoc.invoiceNumber : initialDoc.quotationNumber}`
            : `Create New ${isInvoice ? 'Tax Invoice' : 'Quotation'}`
        }
        icon={FileText}
        size="full"
        footer={
          <>
            <button type="button" className="erp-btn erp-btn-secondary erp-btn-sm" onClick={onClose}>Cancel</button>
            <button
              type="button"
              className="erp-btn erp-btn-secondary erp-btn-sm"
              disabled={saving}
              onClick={() => handleSave('Draft')}
            >
              Save as Draft
            </button>
            <button
              type="button"
              className="erp-btn erp-btn-primary erp-btn-sm"
              disabled={saving}
              onClick={() => handleSave(isInvoice ? 'Issued' : 'Sent')}
            >
              {saving ? 'Saving...' : isInvoice ? 'Generate & Issue Invoice' : 'Generate Quotation'}
            </button>
          </>
        }
      >
        {error && <div className="alert alert-danger small py-2 mb-3">{error}</div>}

        {/* Top Header Fields */}
        <div className="row g-3 mb-3">
          <div className="col-md-4">
            <div className="d-flex justify-content-between align-items-center">
              <label className="erp-label mb-1">Customer *</label>
              <button
                type="button"
                className="btn btn-link btn-sm p-0 text-decoration-none fw-semibold"
                onClick={() => setShowInlineCustomer(true)}
              >
                <UserPlus size={13} /> New Customer
              </button>
            </div>
            <select
              className="erp-select"
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
            >
              <option value="">Select Customer...</option>
              {customers.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.customerCode} — {c.customerName} ({c.state || 'No State'})
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-2">
            <label className="erp-label">{isInvoice ? 'Invoice Date' : 'Quotation Date'}</label>
            <input type="date" className="erp-input" value={docDate} onChange={(e) => setDocDate(e.target.value)} />
          </div>
          <div className="col-md-2">
            <label className="erp-label">{isInvoice ? 'Due Date' : 'Valid Until'}</label>
            <input type="date" className="erp-input" value={secondaryDate} onChange={(e) => setSecondaryDate(e.target.value)} />
          </div>
          {/* Hidden for now: Price List selector */}
          <div className="col-md-4">
            <label className="erp-label">Pricing / Tax</label>
            <select className="erp-select" value={pricingMode} onChange={(e) => setPricingMode(e.target.value)}>
              <option value="TAX_EXCLUSIVE">Tax Exclusive</option>
              <option value="TAX_INCLUSIVE">Tax Inclusive</option>
            </select>
            <small className="text-muted d-block mt-0.5">
              Regime: <strong>{taxType === 'IGST' ? 'IGST' : 'CGST+SGST'}</strong>
            </small>
          </div>
        </div>

        {/* Product Selector Bar */}
        <div className="p-3 rounded-3 bg-light border mb-3">
          <div className="row g-2 align-items-center mb-2">
            <div className="col-md-8">
              <div className="erp-search-group">
                <span className="erp-search-icon"><Search size={14} /></span>
                <input
                  type="text"
                  className="erp-input erp-search-input"
                  placeholder="Search catalogue by product name, catalogue no, brand, or product code..."
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                />
              </div>
            </div>
            <div className="col-md-4 text-end">
              <button type="button" className="erp-btn erp-btn-secondary erp-btn-sm" onClick={addCustomRow}>
                <Plus size={14} /> Add Custom Line Item
              </button>
            </div>
          </div>

          <div className="d-flex flex-wrap gap-1.5">
            {filteredProducts.map((p) => (
              <button
                key={p._id}
                type="button"
                className="btn btn-sm btn-outline-primary bg-white text-start"
                style={{ fontSize: '0.75rem' }}
                onClick={() => addProductItem(p)}
              >
                + <strong>{p.productName}</strong> ({p.brandName || p.productCode}) — {formatINR(priceListMap.get(p._id)?.sellingPrice ?? p.sellingPrice)}
              </button>
            ))}
          </div>
        </div>

        {/* Line Items Table */}
        <div className="table-responsive border rounded-3 mb-3">
          <table className="erp-table">
            <thead>
              <tr>
                <th>Product / Brand / Cat. No.</th>
                <th style={{ width: 90 }}>HSN</th>
                <th style={{ width: 80 }}>Qty</th>
                <th style={{ width: 75 }}>Unit</th>
                <th style={{ width: 110 }}>Rate (₹)</th>
                <th style={{ width: 80 }}>Disc %</th>
                <th style={{ width: 75 }}>GST %</th>
                <th className="text-end" style={{ width: 110 }}>Line Total</th>
                <th style={{ width: 45 }}></th>
              </tr>
            </thead>
            <tbody>
              {items.length === 0 ? (
                <tr><td colSpan={9} className="text-center text-muted small py-4">Click products above or add a custom line item.</td></tr>
              ) : (
                items.map((it, idx) => {
                  const g = (Number(it.quantity) || 0) * (Number(it.unitPrice) || 0);
                  const d = g * ((Number(it.discountPercentage) || 0) / 100);
                  const taxable = pricingMode === 'TAX_INCLUSIVE' ? (g - d) / (1 + (Number(it.gstPercentage) || 0) / 100) : g - d;
                  const total = pricingMode === 'TAX_INCLUSIVE' ? g - d : taxable * (1 + (Number(it.gstPercentage) || 0) / 100);
                  return (
                    <tr key={idx}>
                      <td>
                        <input
                          type="text"
                          className="erp-input mb-1"
                          value={it.productName}
                          placeholder="Item description"
                          onChange={(e) => updateItem(idx, { productName: e.target.value })}
                        />
                        <div className="d-flex gap-1">
                          <input
                            type="text"
                            className="erp-input"
                            style={{ fontSize: '0.75rem', padding: '0.2rem 0.4rem' }}
                            placeholder="Make/Brand"
                            value={it.brand}
                            onChange={(e) => updateItem(idx, { brand: e.target.value })}
                          />
                          <input
                            type="text"
                            className="erp-input"
                            style={{ fontSize: '0.75rem', padding: '0.2rem 0.4rem' }}
                            placeholder="Cat. No."
                            value={it.catalogueNumber}
                            onChange={(e) => updateItem(idx, { catalogueNumber: e.target.value })}
                          />
                        </div>
                      </td>
                      <td><input type="text" className="erp-input" value={it.hsnCode} onChange={(e) => updateItem(idx, { hsnCode: e.target.value })} /></td>
                      <td><input type="number" step="0.01" min="0.01" className="erp-input" value={it.quantity} onChange={(e) => updateItem(idx, { quantity: e.target.value })} /></td>
                      <td><input type="text" className="erp-input" value={it.unit} onChange={(e) => updateItem(idx, { unit: e.target.value })} /></td>
                      <td>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          className="erp-input"
                          value={it.unitPrice}
                          onChange={(e) => updateItem(idx, { unitPrice: e.target.value, isPriceOverridden: true })}
                        />
                        {it.isPriceOverridden && <small className="text-warning-emphasis" style={{ fontSize: '0.68rem' }}>Overridden</small>}
                      </td>
                      <td><input type="number" step="0.01" min="0" max="100" className="erp-input" value={it.discountPercentage} onChange={(e) => updateItem(idx, { discountPercentage: e.target.value })} /></td>
                      <td><input type="number" step="0.01" min="0" max="100" className="erp-input" value={it.gstPercentage} onChange={(e) => updateItem(idx, { gstPercentage: e.target.value })} /></td>
                      <td className="text-end fw-bold small">{formatINR(total)}</td>
                      <td>
                        <button type="button" className="erp-btn erp-btn-ghost erp-btn-sm text-danger" onClick={() => removeItem(idx)}>
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Bottom Charges, Terms & Live Summary */}
        <div className="row g-3">
          <div className="col-lg-7">
            <div className="row g-2 mb-2">
              <div className="col-md-3">
                <label className="erp-label">Addl. Disc %</label>
                <input type="number" step="0.01" min="0" max="100" className="erp-input" value={additionalDiscountPercentage} onChange={(e) => setAdditionalDiscountPercentage(e.target.value)} />
              </div>
              <div className="col-md-3">
                <label className="erp-label">Transport (₹)</label>
                <input type="number" step="0.01" min="0" className="erp-input" value={additionalCharges.transportation} onChange={(e) => setAdditionalCharges({ ...additionalCharges, transportation: e.target.value })} />
              </div>
              <div className="col-md-3">
                <label className="erp-label">Labour (₹)</label>
                <input type="number" step="0.01" min="0" className="erp-input" value={additionalCharges.labour} onChange={(e) => setAdditionalCharges({ ...additionalCharges, labour: e.target.value })} />
              </div>
              <div className="col-md-3">
                <label className="erp-label">Other Charges (₹)</label>
                <input type="number" step="0.01" min="0" className="erp-input" value={additionalCharges.other} onChange={(e) => setAdditionalCharges({ ...additionalCharges, other: e.target.value })} />
              </div>
            </div>
            <div className="mb-2">
              <label className="erp-label">Terms &amp; Conditions</label>
              <textarea className="erp-textarea" rows={3} value={termsAndConditions} onChange={(e) => setTermsAndConditions(e.target.value)} />
            </div>
            {isInvoice && initialDoc && initialDoc.status !== 'Draft' && (
              <div>
                <label className="erp-label text-danger">Authorized Amendment Reason *</label>
                <input type="text" className="erp-input" placeholder="Explain why this issued invoice is being amended..." value={amendmentReason} onChange={(e) => setAmendmentReason(e.target.value)} />
              </div>
            )}
          </div>

          <div className="col-lg-5">
            <div className="p-3 rounded-3 bg-light border">
              <h6 className="fw-bold mb-2">Financial Summary</h6>
              <div className="d-flex justify-content-between small mb-1"><span>Gross Subtotal</span><strong>{formatINR(totals.gross)}</strong></div>
              <div className="d-flex justify-content-between small mb-1"><span>Item Discounts</span><span>- {formatINR(totals.itemDisc)}</span></div>
              {totals.addDiscAmt > 0 && <div className="d-flex justify-content-between small mb-1"><span>Additional Discount</span><span>- {formatINR(totals.addDiscAmt)}</span></div>}
              <div className="d-flex justify-content-between small mb-1"><span>Taxable Amount</span><strong>{formatINR(totals.taxable)}</strong></div>
              <div className="d-flex justify-content-between small mb-1"><span>Total GST ({taxType === 'IGST' ? 'IGST' : 'CGST + SGST'})</span><strong>{formatINR(totals.totalGst)}</strong></div>
              {totals.addChg > 0 && <div className="d-flex justify-content-between small mb-1"><span>Additional Charges</span><strong>{formatINR(totals.addChg)}</strong></div>}
              <div className="d-flex justify-content-between small mb-2"><span>Round Off</span><span>{totals.roundOff}</span></div>
              <div className="d-flex justify-content-between pt-2 border-top fs-5 fw-bold text-primary">
                <span>Grand Total</span>
                <span>{formatINR(totals.grandTotal)}</span>
              </div>
            </div>
          </div>
        </div>
      </Modal>

      <CustomerFormModal
        show={showInlineCustomer}
        onClose={() => setShowInlineCustomer(false)}
        onSaved={(newCust) => {
          setCustomers((prev) => [newCust, ...prev]);
          setCustomerId(newCust._id);
        }}
      />
    </>
  );
};

export default CommercialDocBuilderModal;
