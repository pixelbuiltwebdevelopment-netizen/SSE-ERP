import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Plus, Minus, Trash2, Search, UserPlus, FileText, ChevronDown, X, SlidersHorizontal } from 'lucide-react';
import Modal from '../../../components/common/Modal';
import StatusBadge from '../../../components/common/StatusBadge';
import { billingApi } from '../../../api/billingApi';
import { formatINR, sanitizeNumericInput } from './BillingNavTabs';
import { calculateLiveDocSummary } from '../../../utils/billingSummaryUtils';
import CustomerFormModal from './CustomerFormModal';

const FIXED_DOCUMENT_BILLING_ADDRESS = [
  'H.NO 17-1-382/N/13',
  'Nagarjuna Colony, Hyderabad',
  'Hyderabad, TELANGANA, 500059',
].join('\n');

const DEFAULT_VISIBLE_COLUMNS = {
  brandCat: true,
  hsn: true,
  qty: true,
  unit: true,
  lp: true,
  disc: false,
  rate: true,
  gst: true,
  lineTotal: true,
};

const CommercialDocBuilderModal = ({
  show,
  onClose,
  mode = 'QUOTATION', // 'QUOTATION' | 'PROFORMA' | 'INVOICE'
  initialDoc = null,
  onSaved,
}) => {
  const isInvoice = mode === 'INVOICE';
  const isProforma = mode === 'PROFORMA';
  const targetPartyType = isProforma ? 'Buyer' : 'Customer';
  const docLabel = isInvoice ? 'Invoice' : isProforma ? 'Proforma Invoice' : 'Quotation';
  const [customers, setCustomers] = useState([]);
  const [priceLists, setPriceLists] = useState([]);
  const [products, setProducts] = useState([]);
  const [settings, setSettings] = useState({});
  const [priceListMap, setPriceListMap] = useState(new Map());

  const [customerId, setCustomerId] = useState('');
  const [billingAddress, setBillingAddress] = useState('');
  const [docDate, setDocDate] = useState(new Date().toISOString().split('T')[0]);
  const [secondaryDate, setSecondaryDate] = useState(
    new Date(Date.now() + (isInvoice ? 30 : 15) * 86400000).toISOString().split('T')[0]
  );
  // Proforma / Buyer Order & Dispatch details
  const [buyerPoNumber, setBuyerPoNumber] = useState('');
  const [buyerPoDate, setBuyerPoDate] = useState('');
  const [paymentTerms, setPaymentTerms] = useState('100% Advance / Against PI');
  const [deliveryTerms, setDeliveryTerms] = useState('Ex-Works');
  const [dispatchMode, setDispatchMode] = useState('');
  const [showConsignee, setShowConsignee] = useState(false);
  const [consigneeName, setConsigneeName] = useState('');
  const [consigneeAddress, setConsigneeAddress] = useState('');
  const [consigneeGstin, setConsigneeGstin] = useState('');

  const [priceListId, setPriceListId] = useState('');
  const [pricingMode, setPricingMode] = useState('TAX_EXCLUSIVE');
  const [billType, setBillType] = useState('WITH_GST');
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
  const [reference, setReference] = useState('');
  const [showRefBox, setShowRefBox] = useState(false);
  const [showStamp, setShowStamp] = useState(true);
  const [showSignature, setShowSignature] = useState(true);
  const [amendmentReason, setAmendmentReason] = useState('');

  const [productSearch, setProductSearch] = useState('');
  const [categories, setCategories] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState('');
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [totalActiveProducts, setTotalActiveProducts] = useState(0);
  const [selectedCatalogueIds, setSelectedCatalogueIds] = useState([]);
  const productMapRef = useRef(new Map());
  const productFetchIdRef = useRef(0);
  const didInitProductSearchRef = useRef(false);
  const [partySearch, setPartySearch] = useState('');
  const [partyDropdownOpen, setPartyDropdownOpen] = useState(false);
  const partyPickerRef = useRef(null);
  const [enableItemDiscount, setEnableItemDiscount] = useState(false);
  const [visibleColumns, setVisibleColumns] = useState(DEFAULT_VISIBLE_COLUMNS);
  const [showInlineCustomer, setShowInlineCustomer] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const handleOutside = (e) => {
      if (partyPickerRef.current && !partyPickerRef.current.contains(e.target)) {
        setPartyDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const cacheProducts = useCallback((list) => {
    (list || []).forEach((p) => {
      if (p?._id) productMapRef.current.set(p._id, p);
    });
  }, []);

  const fetchCatalogueProducts = useCallback(
    async ({ category = '', search = '' } = {}) => {
      const fetchId = ++productFetchIdRef.current;
      setLoadingProducts(true);
      try {
        const trimmedSearch = search.trim();
        const res = await billingApi.getProducts({
          limit: category ? 2000 : 200,
          status: 'Active',
          ...(category ? { category } : {}),
          ...(trimmedSearch && !category ? { search: trimmedSearch } : {}),
        });
        if (fetchId !== productFetchIdRef.current) return;
        const fetched = res.data?.products || [];
        cacheProducts(fetched);
        setProducts(fetched);
        if (res.data?.filters?.categories) {
          setCategories(res.data.filters.categories);
        }
      } catch {
        // silent: keep previously loaded products if a filter fetch fails
      } finally {
        if (fetchId === productFetchIdRef.current) {
          setLoadingProducts(false);
        }
      }
    },
    [cacheProducts]
  );

  useEffect(() => {
    if (!show) return;
    setError('');
    setPartySearch('');
    setPartyDropdownOpen(false);
    setProductSearch('');
    setSelectedCategory('');
    setSelectedCatalogueIds([]);
    setLoadingProducts(false);
    didInitProductSearchRef.current = false;
    const initialFetchId = ++productFetchIdRef.current;
    const load = async () => {
      try {
        const [custRes, prodRes, setRes] = await Promise.all([
          billingApi.getCustomers({ limit: 200, partyType: targetPartyType }),
          billingApi.getProducts({ limit: 200, status: 'Active' }),
          billingApi.getSettings(),
        ]);
        let loadedParties = custRes.data?.customers || [];
        if (
          initialDoc?.customerId &&
          typeof initialDoc.customerId === 'object' &&
          initialDoc.customerId._id &&
          !loadedParties.some((c) => c._id === initialDoc.customerId._id)
        ) {
          loadedParties = [initialDoc.customerId, ...loadedParties];
        }
        setCustomers(loadedParties);
        if (initialFetchId === productFetchIdRef.current) {
          const initialProducts = prodRes.data?.products || [];
          cacheProducts(initialProducts);
          setProducts(initialProducts);
          setCategories(prodRes.data?.filters?.categories || []);
          setTotalActiveProducts(prodRes.data?.pagination?.total || initialProducts.length);
        }
        const s = setRes.data || {};
        setSettings(s);

        if (initialDoc) {
          setCustomerId(initialDoc.customerId?._id || initialDoc.customerId || '');
          setBillingAddress(
            initialDoc.customerSnapshot?.billingAddress ||
              initialDoc.customerId?.billingAddress ||
              ''
          );
          const d1 = isInvoice
            ? initialDoc.invoiceDate
            : isProforma
            ? initialDoc.proformaDate
            : initialDoc.quotationDate;
          const d2 = isInvoice ? initialDoc.dueDate : initialDoc.validUntil;
          setDocDate(d1 ? new Date(d1).toISOString().split('T')[0] : new Date().toISOString().split('T')[0]);
          setSecondaryDate(d2 ? new Date(d2).toISOString().split('T')[0] : new Date().toISOString().split('T')[0]);
          setBuyerPoNumber(initialDoc.buyerPoNumber || '');
          setBuyerPoDate(initialDoc.buyerPoDate ? new Date(initialDoc.buyerPoDate).toISOString().split('T')[0] : '');
          setPaymentTerms(initialDoc.paymentTerms || '100% Advance / Against PI');
          setDeliveryTerms(initialDoc.deliveryTerms || 'Ex-Works');
          setDispatchMode(initialDoc.dispatchMode || '');
          setConsigneeName(initialDoc.consigneeName || '');
          setConsigneeAddress(initialDoc.consigneeAddress || '');
          setConsigneeGstin(initialDoc.consigneeGstin || '');
          setShowConsignee(
            Boolean(initialDoc.consigneeName || initialDoc.consigneeAddress || initialDoc.consigneeGstin)
          );
          setPriceListId(initialDoc.priceListId?._id || initialDoc.priceListId || '');
          setPricingMode(initialDoc.pricingMode || 'TAX_EXCLUSIVE');
          setBillType(initialDoc.billType === 'WITHOUT_GST' ? 'WITHOUT_GST' : 'WITH_GST');
          const loadedItemDisc = (initialDoc.items || []).some((it) => Number(it.discountPercentage) > 0);
          const rawVc = initialDoc.visibleColumns || {};
          setVisibleColumns({
            ...DEFAULT_VISIBLE_COLUMNS,
            ...rawVc,
            ...(rawVc.lp === undefined && rawVc.rate !== undefined ? { lp: Boolean(rawVc.rate) } : {}),
            ...(loadedItemDisc && !initialDoc.visibleColumns ? { disc: true } : {}),
          });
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
              receivedQuantity: it.receivedQuantity || 0,
              stockRemarks: it.stockRemarks || '',
            }))
          );
          setAdditionalDiscountPercentage(initialDoc.additionalDiscountPercentage || 0);
          setEnableItemDiscount(loadedItemDisc);
          setAdditionalCharges(
            initialDoc.additionalCharges || { transportation: 0, labour: 0, packaging: 0, other: 0, description: '', gstPercentage: 0 }
          );
          setTermsAndConditions(initialDoc.termsAndConditions || '');
          setNotes(initialDoc.notes || '');
          const loadedRef = initialDoc.reference || '';
          setReference(loadedRef);
          setShowRefBox(
            initialDoc.showRefBox !== undefined ? Boolean(initialDoc.showRefBox) : Boolean(loadedRef)
          );
          setShowStamp(initialDoc.showStamp !== undefined ? Boolean(initialDoc.showStamp) : true);
          setShowSignature(initialDoc.showSignature !== undefined ? Boolean(initialDoc.showSignature) : true);
          setAmendmentReason('');
        } else {
          setCustomerId('');
          setBillingAddress('');
          setDocDate(new Date().toISOString().split('T')[0]);
          setSecondaryDate(new Date(Date.now() + (isInvoice ? 30 : 15) * 86400000).toISOString().split('T')[0]);
          setBuyerPoNumber('');
          setBuyerPoDate('');
          setPaymentTerms('100% Advance / Against PI');
          setDeliveryTerms('Ex-Works');
          setDispatchMode('');
          setConsigneeName('');
          setConsigneeAddress('');
          setConsigneeGstin('');
          setShowConsignee(false);
          setVisibleColumns(DEFAULT_VISIBLE_COLUMNS);
          setPriceListId('');
          setPricingMode('TAX_EXCLUSIVE');
          setBillType('WITH_GST');
          setItems([]);
          setEnableItemDiscount(false);
          setAdditionalDiscountPercentage(0);
          setAdditionalCharges({ transportation: 0, labour: 0, packaging: 0, other: 0, description: '', gstPercentage: 0 });
          setTermsAndConditions(
            isInvoice
              ? s.defaultInvoiceTerms || ''
              : isProforma
              ? s.defaultProformaTerms || ''
              : s.defaultQuotationTerms || ''
          );
          setNotes('');
          setReference('');
          setShowRefBox(false);
          setShowStamp(true);
          setShowSignature(true);
          setAmendmentReason('');
        }
      } catch (err) {
        setError(err.response?.data?.message || 'Failed to load builder data');
      }
    };
    load();
  }, [show, initialDoc, isInvoice, isProforma, targetPartyType]);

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

  const filteredParties = useMemo(() => {
    const q = partySearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.customerName?.toLowerCase().includes(q) ||
        c.customerCode?.toLowerCase().includes(q) ||
        c.mobile?.toLowerCase().includes(q) ||
        c.gstin?.toLowerCase().includes(q) ||
        c.state?.toLowerCase().includes(q) ||
        c.contactPerson?.toLowerCase().includes(q)
    );
  }, [customers, partySearch]);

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

  useEffect(() => {
    if (!show) return;
    if (!didInitProductSearchRef.current) {
      didInitProductSearchRef.current = true;
      return;
    }
    if (selectedCategory || totalActiveProducts <= 200) return;
    const timer = setTimeout(() => {
      fetchCatalogueProducts({ category: '', search: productSearch });
    }, 250);
    return () => clearTimeout(timer);
  }, [show, productSearch, selectedCategory, totalActiveProducts, fetchCatalogueProducts]);

  const handleCategoryChange = (nextCategory) => {
    setSelectedCategory(nextCategory);
    setSelectedCatalogueIds([]);
    fetchCatalogueProducts({ category: nextCategory, search: productSearch });
  };

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    let list = products;
    if (selectedCategory) {
      const catNorm = selectedCategory.trim().toLowerCase();
      list = list.filter((p) => (p.categoryName || '').trim().toLowerCase() === catNorm);
    }
    if (!q) {
      return selectedCategory ? list : list.slice(0, 12);
    }
    const matched = list.filter(
      (p) =>
        p.productName?.toLowerCase().includes(q) ||
        p.catalogueNumber?.toLowerCase().includes(q) ||
        p.brandName?.toLowerCase().includes(q) ||
        p.productCode?.toLowerCase().includes(q)
    );
    return selectedCategory ? matched : matched.slice(0, 15);
  }, [products, selectedCategory, productSearch]);

  const addedProductQtyMap = useMemo(() => {
    const qtyMap = new Map();
    items.forEach((it) => {
      if (it.productId) {
        const key = String(it.productId?._id || it.productId);
        qtyMap.set(key, (qtyMap.get(key) || 0) + (Number(it.quantity) || 0));
      }
    });
    return qtyMap;
  }, [items]);

  const buildLineItemFromProduct = useCallback(
    (prod) => {
      const plItem = priceListMap.get(prod._id);
      const listPrice = plItem ? plItem.listPrice : prod.listPrice;
      const prodDisc = plItem ? (plItem.discountPercentage || 0) : (prod.discountPercentage || 0);
      const gstPct = plItem ? plItem.gstPercentage : prod.gstPercentage;

      return {
        productId: prod._id,
        productCode: prod.productCode,
        productName: prod.productName,
        description: prod.description || '',
        hsnCode: prod.hsnCode || '',
        brand: prod.brandName || '',
        catalogueNumber: prod.catalogueNumber || '',
        quantity: 1,
        unit: prod.unit || 'Nos',
        unitPrice: listPrice ?? prod.sellingPrice ?? 0,
        originalListPrice: listPrice ?? prod.sellingPrice ?? 0,
        catalogueDiscountPercentage: prodDisc,
        isPriceOverridden: false,
        discountPercentage: enableItemDiscount ? prodDisc : 0,
        gstPercentage: gstPct ?? (settings.defaultGstPercentage ?? 18),
      };
    },
    [priceListMap, enableItemDiscount, settings.defaultGstPercentage]
  );

  const mergeProductsIntoItems = useCallback(
    (prevItems, productsToAdd) => {
      const next = [...prevItems];
      productsToAdd.forEach((prod) => {
        const prodId = String(prod._id);
        const existingIdx = next.findIndex(
          (it) => it.productId && String(it.productId?._id || it.productId) === prodId
        );
        if (existingIdx !== -1) {
          const currentQty = Number(next[existingIdx].quantity) || 0;
          next[existingIdx] = {
            ...next[existingIdx],
            quantity: currentQty + 1,
          };
        } else {
          next.push(buildLineItemFromProduct(prod));
        }
      });
      return next;
    },
    [buildLineItemFromProduct]
  );

  const addProductItem = (prod) => {
    setItems((prev) => mergeProductsIntoItems(prev, [prod]));
  };

  const decrementProductItem = (prod) => {
    const prodId = String(prod._id);
    setItems((prev) => {
      let targetIdx = -1;
      for (let i = prev.length - 1; i >= 0; i--) {
        if (prev[i].productId && String(prev[i].productId?._id || prev[i].productId) === prodId) {
          targetIdx = i;
          break;
        }
      }
      if (targetIdx === -1) return prev;
      const currentQty = Number(prev[targetIdx].quantity) || 0;
      if (currentQty <= 1) {
        return prev.filter((_, i) => i !== targetIdx);
      }
      return prev.map((it, i) =>
        i === targetIdx ? { ...it, quantity: currentQty - 1 } : it
      );
    });
  };

  const addSelectedCatalogueItems = () => {
    if (selectedCatalogueIds.length === 0) return;
    const selectedSet = new Set(selectedCatalogueIds);
    const toAdd = filteredProducts.filter((p) => selectedSet.has(p._id));
    if (toAdd.length > 0) {
      setItems((prev) => mergeProductsIntoItems(prev, toAdd));
    }
    setSelectedCatalogueIds([]);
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
        catalogueDiscountPercentage: 0,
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

  const handleToggleItemDiscount = (checked) => {
    setEnableItemDiscount(checked);
    if (!checked) {
      setItems((prev) => prev.map((it) => ({ ...it, discountPercentage: 0 })));
    } else {
      setItems((prev) =>
        prev.map((it) => {
          if (Number(it.discountPercentage) > 0) return it;
          const prod = it.productId
            ? productMapRef.current.get(it.productId) || products.find((p) => p._id === it.productId)
            : null;
          const restoredDisc = it.catalogueDiscountPercentage ?? prod?.discountPercentage ?? 0;
          return { ...it, discountPercentage: restoredDisc };
        })
      );
    }
  };

  const handleToggleColumn = (colKey, checked) => {
    setVisibleColumns((prev) => ({ ...prev, [colKey]: checked }));
  };

  const applyProformaPreset = (preset) => {
    if (preset === 'WANTING') {
      setVisibleColumns({
        brandCat: true,
        hsn: true,
        qty: true,
        unit: true,
        lp: false,
        disc: false,
        rate: false,
        gst: false,
        lineTotal: false,
      });
    } else {
      setVisibleColumns((prev) => ({
        brandCat: true,
        hsn: true,
        qty: true,
        unit: true,
        lp: true,
        disc: prev.disc,
        rate: true,
        gst: billType === 'WITH_GST',
        lineTotal: true,
      }));
    }
  };

  const isWithoutGst = billType === 'WITHOUT_GST';
  const hasProformaPricing =
    !isProforma ||
    visibleColumns.lp ||
    visibleColumns.rate ||
    visibleColumns.disc ||
    (!isWithoutGst && visibleColumns.gst) ||
    visibleColumns.lineTotal;

  // Live preview totals (authoritative recalculation also runs on backend)
  const totals = useMemo(
    () =>
      calculateLiveDocSummary({
        items,
        pricingMode,
        additionalDiscountPercentage,
        additionalCharges,
      }),
    [items, pricingMode, additionalDiscountPercentage, additionalCharges]
  );

  const handleSave = async (targetStatus) => {
    setError('');
    if (!customerId) return setError('Please select or create a Buyer / Customer first.');
    if (items.length === 0) return setError('Add at least one line item.');
    if (items.some((i) => !i.productName.trim() || Number(i.quantity) <= 0)) {
      return setError('Every line item requires a product name and positive quantity.');
    }
    if (isInvoice && initialDoc && initialDoc.status !== 'Draft' && !amendmentReason.trim()) {
      return setError('An amendment reason is required when modifying an issued invoice.');
    }

    setSaving(true);
    try {
      const dateField = isInvoice ? 'invoiceDate' : isProforma ? 'proformaDate' : 'quotationDate';
      const secondaryField = isInvoice ? 'dueDate' : 'validUntil';
      const payload = {
        customerId,
        customerBillingAddress: billingAddress.trim(),
        [dateField]: docDate,
        [secondaryField]: secondaryDate,
        visibleColumns: isWithoutGst ? { ...visibleColumns, gst: false } : visibleColumns,
        ...(isProforma
          ? {
              buyerPoNumber,
              buyerPoDate: buyerPoDate || null,
              paymentTerms,
              deliveryTerms,
              dispatchMode,
              consigneeName,
              consigneeAddress,
              consigneeGstin,
            }
          : {}),
        priceListId: priceListId || null,
        pricingMode,
        billType,
        taxType,
        items,
        additionalDiscountPercentage: Number(additionalDiscountPercentage) || 0,
        additionalCharges,
        termsAndConditions,
        notes,
        reference: reference.trim(),
        showRefBox: Boolean(showRefBox),
        showStamp: Boolean(showStamp),
        showSignature: Boolean(showSignature),
        status: targetStatus,
        ...(amendmentReason ? { amendmentReason } : {}),
      };

      let res;
      if (isInvoice) {
        res = initialDoc?._id
          ? await billingApi.updateInvoice(initialDoc._id, payload)
          : await billingApi.createInvoice(payload);
      } else if (isProforma) {
        res = initialDoc?._id
          ? await billingApi.updateProformaInvoice(initialDoc._id, payload)
          : await billingApi.createProformaInvoice(payload);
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
            ? `Edit ${docLabel} — ${
                isInvoice
                  ? initialDoc.invoiceNumber
                  : isProforma
                  ? initialDoc.proformaNumber
                  : initialDoc.quotationNumber
              }`
            : `Create New ${isInvoice ? 'Tax Invoice' : docLabel}`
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
              onClick={() => handleSave(isInvoice || isProforma ? 'Issued' : 'Sent')}
            >
              {saving
                ? 'Saving...'
                : isInvoice
                ? 'Generate & Issue Invoice'
                : isProforma
                ? 'Generate & Issue Proforma'
                : 'Generate Quotation'}
            </button>
          </>
        }
      >
        {error && <div className="alert alert-danger small py-2 mb-3">{error}</div>}

        {/* Step 1: Buyer / Customer First & Top Header Fields */}
        <div className="row g-3 mb-3">
          <div className="col-md-4" ref={partyPickerRef}>
            <div className="d-flex justify-content-between align-items-center">
              <label className="erp-label mb-1">
                {isProforma ? '1. Select Buyer *' : 'Customer *'}
              </label>
              <button
                type="button"
                className="btn btn-link btn-sm p-0 text-decoration-none fw-semibold"
                onClick={() => setShowInlineCustomer(true)}
              >
                <UserPlus size={13} /> {isProforma ? 'New Buyer' : 'New Customer'}
              </button>
            </div>
            <div className="position-relative">
              <div className="position-relative d-flex align-items-center">
                <Search
                  size={14}
                  className="text-muted position-absolute"
                  style={{ left: '10px', pointerEvents: 'none' }}
                />
                <input
                  type="text"
                  className="erp-input"
                  style={{ paddingLeft: '30px', paddingRight: customerId ? '50px' : '28px' }}
                  placeholder={`Search & select ${targetPartyType}...`}
                  value={
                    partyDropdownOpen
                      ? partySearch
                      : selectedCustomer
                      ? `${selectedCustomer.customerCode} — ${selectedCustomer.customerName}${selectedCustomer.state ? ` (${selectedCustomer.state})` : ''}`
                      : ''
                  }
                  onFocus={() => {
                    setPartySearch('');
                    setPartyDropdownOpen(true);
                  }}
                  onClick={() => {
                    if (!partyDropdownOpen) {
                      setPartySearch('');
                      setPartyDropdownOpen(true);
                    }
                  }}
                  onChange={(e) => {
                    setPartySearch(e.target.value);
                    if (!partyDropdownOpen) setPartyDropdownOpen(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setPartyDropdownOpen(false);
                  }}
                />
                {customerId && (
                  <button
                    type="button"
                    className="btn btn-link btn-sm p-0 text-muted position-absolute"
                    style={{ right: '26px', lineHeight: 1 }}
                    title={`Clear ${targetPartyType}`}
                    onClick={() => {
                      setCustomerId('');
                      setBillingAddress('');
                      setPartySearch('');
                      setPartyDropdownOpen(true);
                    }}
                  >
                    <X size={14} />
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-link btn-sm p-0 text-muted position-absolute"
                  style={{ right: '8px', lineHeight: 1 }}
                  onClick={() => setPartyDropdownOpen((open) => !open)}
                  tabIndex={-1}
                >
                  <ChevronDown size={14} />
                </button>
              </div>

              {partyDropdownOpen && (
                <div
                  className="position-absolute w-100 bg-white border rounded-3 shadow-lg mt-1"
                  style={{ zIndex: 1060, maxHeight: '260px', overflowY: 'auto' }}
                >
                  {filteredParties.length === 0 ? (
                    <div className="p-3 text-center small text-muted">
                      <div>No matching {targetPartyType.toLowerCase()}s found.</div>
                      <button
                        type="button"
                        className="btn btn-link btn-sm p-0 mt-1 fw-semibold text-decoration-none"
                        onClick={() => {
                          setPartyDropdownOpen(false);
                          setShowInlineCustomer(true);
                        }}
                      >
                        + Register New {targetPartyType}
                      </button>
                    </div>
                  ) : (
                    filteredParties.map((c) => {
                      const isSelected = c._id === customerId;
                      return (
                        <button
                          key={c._id}
                          type="button"
                          className={`w-100 text-start px-3 py-2 border-0 border-bottom bg-transparent ${
                            isSelected ? 'bg-primary bg-opacity-10' : ''
                          }`}
                          style={{ cursor: 'pointer' }}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            setCustomerId(c._id);
                            setBillingAddress(c.billingAddress || '');
                            setPartySearch('');
                            setPartyDropdownOpen(false);
                          }}
                        >
                          <div className="d-flex justify-content-between align-items-center gap-2">
                            <span className="fw-semibold small text-dark text-truncate">
                              {c.customerName}
                            </span>
                            <span className="badge bg-light text-primary border font-monospace" style={{ fontSize: '0.68rem' }}>
                              {c.customerCode}
                            </span>
                          </div>
                          <div className="text-muted text-truncate" style={{ fontSize: '0.73rem' }}>
                            {[c.mobile, c.state, c.gstin ? `GSTIN: ${c.gstin}` : 'Unregistered']
                              .filter(Boolean)
                              .join(' • ')}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          </div>
          <div className="col-md-2">
            <label className="erp-label">
              {isInvoice ? 'Invoice Date' : isProforma ? 'Proforma Date' : 'Quotation Date'}
            </label>
            <input type="date" className="erp-input" value={docDate} onChange={(e) => setDocDate(e.target.value)} />
          </div>
          <div className="col-md-2">
            <label className="erp-label">{isInvoice ? 'Due Date' : 'Valid Until'}</label>
            <input type="date" className="erp-input" value={secondaryDate} onChange={(e) => setSecondaryDate(e.target.value)} />
          </div>
          {/* Hidden for now: Price List selector */}
          <div className="col-md-2">
            <label className="erp-label">Bill Type</label>
            <select className="erp-select" value={billType} onChange={(e) => setBillType(e.target.value)}>
              <option value="WITH_GST">With GST Bill</option>
              <option value="WITHOUT_GST">Without GST Bill</option>
            </select>
          </div>
          <div className="col-md-2">
            <label className="erp-label">Pricing / Tax</label>
            <select className="erp-select" value={pricingMode} onChange={(e) => setPricingMode(e.target.value)}>
              <option value="TAX_EXCLUSIVE">Tax Exclusive</option>
              <option value="TAX_INCLUSIVE">Tax Inclusive</option>
            </select>
            {!isWithoutGst && (
              <small className="text-muted d-block mt-0.5">
                Regime: <strong>{taxType === 'IGST' ? 'IGST' : 'CGST+SGST'}</strong>
              </small>
            )}
          </div>
        </div>

        {/* Reference (Ref Box) & Stamp / Signature Display Options */}
        <div className="p-2.5 rounded-3 bg-light border mb-3">
          <div className="row g-2 align-items-end">
            <div className="col-lg-5 col-md-6">
              <div className="d-flex justify-content-between align-items-center mb-1">
                <label className="erp-label mb-0">Ref / Reference</label>
                <label
                  className="d-inline-flex align-items-center gap-1.5 small text-muted mb-0"
                  style={{ cursor: 'pointer', fontSize: '0.75rem' }}
                >
                  <input
                    type="checkbox"
                    className="form-check-input m-0"
                    checked={showRefBox}
                    onChange={(e) => setShowRefBox(e.target.checked)}
                  />
                  <span>Show Ref Box on PDF</span>
                </label>
              </div>
              <input
                type="text"
                className="erp-input"
                placeholder="e.g. Enquiry / PO / Verbal Ref (shown in box below Dispatch From)"
                value={reference}
                onChange={(e) => {
                  const val = e.target.value;
                  setReference(val);
                  setShowRefBox(Boolean(val.trim()));
                }}
              />
            </div>
            <div className="col-lg-7 col-md-6">
              <label className="erp-label mb-1">
                PDF Stamp &amp; Signature{' '}
                <span className="text-muted fw-normal">(Only enabled items display on PDF)</span>
              </label>
              <div className="d-flex flex-wrap align-items-center gap-2">
                <label
                  className={`form-check form-switch d-inline-flex align-items-center gap-2 mb-0 px-2.5 py-1.5 rounded-2 border ${
                    showStamp ? 'bg-primary bg-opacity-10 border-primary' : 'bg-white'
                  }`}
                  style={{ cursor: 'pointer', fontSize: '0.82rem', whiteSpace: 'nowrap' }}
                >
                  <input
                    type="checkbox"
                    className="form-check-input m-0"
                    role="switch"
                    checked={showStamp}
                    onChange={(e) => setShowStamp(e.target.checked)}
                  />
                  <span className="fw-semibold text-dark">Enable Stamp</span>
                </label>
                <label
                  className={`form-check form-switch d-inline-flex align-items-center gap-2 mb-0 px-2.5 py-1.5 rounded-2 border ${
                    showSignature ? 'bg-primary bg-opacity-10 border-primary' : 'bg-white'
                  }`}
                  style={{ cursor: 'pointer', fontSize: '0.82rem', whiteSpace: 'nowrap' }}
                >
                  <input
                    type="checkbox"
                    className="form-check-input m-0"
                    role="switch"
                    checked={showSignature}
                    onChange={(e) => setShowSignature(e.target.checked)}
                  />
                  <span className="fw-semibold text-dark">Enable Signature</span>
                </label>
              </div>
            </div>
          </div>
        </div>

        {/* Selected Buyer / Customer Snapshot & Proforma Order Details */}
        {(selectedCustomer || isProforma) && (
          <div className="p-2.5 rounded-3 bg-light border mb-3">
            {selectedCustomer ? (
              <div className="row g-2 align-items-center small">
                <div className="col-md-5">
                  <div className="fw-bold text-dark">{selectedCustomer.customerName}</div>
                  <div className="text-muted">
                    {selectedCustomer.gstin ? `GSTIN: ${selectedCustomer.gstin}` : `Unregistered ${targetPartyType}`}
                    {selectedCustomer.pan ? ` • PAN: ${selectedCustomer.pan}` : ''}
                    {selectedCustomer.mobile ? ` • Ph: ${selectedCustomer.mobile}` : ''}
                  </div>
                  {(selectedCustomer.state || selectedCustomer.pinCode) && (
                    <div className="text-muted">
                      {[selectedCustomer.state, selectedCustomer.pinCode].filter(Boolean).join(', ')}
                    </div>
                  )}
                </div>
                <div className="col-md-7">
                  <label className="erp-label mb-1">
                    Billing Address <span className="text-muted fw-normal">(Shown on PDF)</span>
                  </label>
                  <textarea
                    className="erp-textarea bg-white"
                    rows={3}
                    value={FIXED_DOCUMENT_BILLING_ADDRESS}
                    readOnly
                  />
                </div>
              </div>
            ) : (
              <div className="small text-muted">
                <strong>Buyer First:</strong> Select an existing Buyer or click <strong>+ New Buyer</strong> above before adding items.
              </div>
            )}

            {isProforma && (
              <div className="row g-2 mt-2 pt-2 border-top">
                <div className="col-md-2">
                  <label className="erp-label">Buyer PO No.</label>
                  <input
                    type="text"
                    className="erp-input"
                    placeholder="e.g. PO-2026-014"
                    value={buyerPoNumber}
                    onChange={(e) => setBuyerPoNumber(e.target.value)}
                  />
                </div>
                <div className="col-md-2">
                  <label className="erp-label">Buyer PO Date</label>
                  <input
                    type="date"
                    className="erp-input"
                    value={buyerPoDate}
                    onChange={(e) => setBuyerPoDate(e.target.value)}
                  />
                </div>
                <div className="col-md-3">
                  <label className="erp-label">Payment Terms</label>
                  <input
                    type="text"
                    className="erp-input"
                    placeholder="100% Advance / Against PI"
                    value={paymentTerms}
                    onChange={(e) => setPaymentTerms(e.target.value)}
                  />
                </div>
                <div className="col-md-2">
                  <label className="erp-label">Delivery Terms</label>
                  <input
                    type="text"
                    className="erp-input"
                    placeholder="Ex-Works"
                    value={deliveryTerms}
                    onChange={(e) => setDeliveryTerms(e.target.value)}
                  />
                </div>
                <div className="col-md-3">
                  <div className="d-flex justify-content-between align-items-center">
                    <label className="erp-label mb-1">Dispatch Mode</label>
                    <button
                      type="button"
                      className="btn btn-link btn-sm p-0 text-decoration-none"
                      style={{ fontSize: '0.72rem' }}
                      onClick={() => setShowConsignee((v) => !v)}
                    >
                      {showConsignee ? 'Hide Ship-To' : '+ Consignee / Ship-To'}
                    </button>
                  </div>
                  <input
                    type="text"
                    className="erp-input"
                    placeholder="Transport / Courier / Self"
                    value={dispatchMode}
                    onChange={(e) => setDispatchMode(e.target.value)}
                  />
                </div>

                {showConsignee && (
                  <>
                    <div className="col-md-4">
                      <label className="erp-label">Consignee / Ship-To Name</label>
                      <input
                        type="text"
                        className="erp-input"
                        placeholder="Project Site / Receiver Name"
                        value={consigneeName}
                        onChange={(e) => setConsigneeName(e.target.value)}
                      />
                    </div>
                    <div className="col-md-5">
                      <label className="erp-label">Consignee Address</label>
                      <input
                        type="text"
                        className="erp-input"
                        placeholder="Delivery address if different from buyer billing address"
                        value={consigneeAddress}
                        onChange={(e) => setConsigneeAddress(e.target.value)}
                      />
                    </div>
                    <div className="col-md-3">
                      <label className="erp-label">Consignee GSTIN</label>
                      <input
                        type="text"
                        className="erp-input text-uppercase"
                        placeholder="Optional GSTIN"
                        value={consigneeGstin}
                        onChange={(e) => setConsigneeGstin(e.target.value.toUpperCase())}
                      />
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {/* Product Selector Bar */}
        <div className="p-3 rounded-3 bg-light border mb-3">
          <div className="row g-2 align-items-center mb-2">
            <div className="col-lg-5 col-md-7">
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
            <div className="col-lg-3 col-md-5">
              <select
                className="erp-select"
                value={selectedCategory}
                onChange={(e) => handleCategoryChange(e.target.value)}
                aria-label="Select product category"
              >
                <option value="">All Categories</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-lg-4 col-md-12 d-flex flex-wrap justify-content-lg-end align-items-center gap-2">
              <label
                className="form-check form-switch d-inline-flex align-items-center gap-2 mb-0 px-2.5 py-1.5 rounded-2 border bg-white"
                style={{ cursor: 'pointer', fontSize: '0.8rem', whiteSpace: 'nowrap' }}
              >
                <input
                  type="checkbox"
                  className="form-check-input m-0"
                  role="switch"
                  checked={enableItemDiscount}
                  onChange={(e) => handleToggleItemDiscount(e.target.checked)}
                />
                <span className="fw-semibold text-dark">Enable Item Discount</span>
              </label>
              <button
                type="button"
                className="erp-btn erp-btn-secondary erp-btn-sm"
                style={{ whiteSpace: 'nowrap' }}
                onClick={addCustomRow}
              >
                <Plus size={14} /> Add Custom Line Item
              </button>
            </div>
          </div>

          {(selectedCategory || selectedCatalogueIds.length > 0 || productSearch.trim()) && !loadingProducts && (
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
              <div className="text-muted" style={{ fontSize: '0.75rem' }}>
                Showing <strong>{filteredProducts.length}</strong> product{filteredProducts.length === 1 ? '' : 's'}
                {selectedCategory ? (
                  <>
                    {' '}in <strong>{selectedCategory}</strong>
                  </>
                ) : null}
              </div>
              {selectedCatalogueIds.length > 0 && (
                <div className="d-flex align-items-center gap-2">
                  <button
                    type="button"
                    className="erp-btn erp-btn-primary erp-btn-sm"
                    onClick={addSelectedCatalogueItems}
                  >
                    <Plus size={13} /> Add Selected ({selectedCatalogueIds.length})
                  </button>
                  <button
                    type="button"
                    className="erp-btn erp-btn-ghost erp-btn-sm"
                    onClick={() => setSelectedCatalogueIds([])}
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>
          )}

          {loadingProducts ? (
            <div className="p-3 text-center text-muted small bg-white rounded-3 border">
              Loading product catalogue...
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="p-3 text-center text-muted small bg-white rounded-3 border">
              {selectedCategory
                ? `No active products found in "${selectedCategory}"${productSearch.trim() ? ` matching "${productSearch.trim()}"` : ''}.`
                : 'No matching active products found.'}
            </div>
          ) : (
            <div className="erp-table-container">
              <div className="table-responsive" style={{ maxHeight: '260px', overflowY: 'auto' }}>
                <table className="erp-table">
                  <thead style={{ position: 'sticky', top: 0, zIndex: 2 }}>
                    <tr>
                      <th style={{ width: 32 }}>
                        <input
                          type="checkbox"
                          aria-label="Select all visible products"
                          checked={
                            filteredProducts.length > 0 &&
                            filteredProducts.every((p) => selectedCatalogueIds.includes(p._id))
                          }
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedCatalogueIds(filteredProducts.map((p) => p._id));
                            } else {
                              const visibleSet = new Set(filteredProducts.map((p) => p._id));
                              setSelectedCatalogueIds((prev) => prev.filter((id) => !visibleSet.has(id)));
                            }
                          }}
                        />
                      </th>
                      <th>Code</th>
                      <th>Product / Cat. No.</th>
                      <th>Brand / Category</th>
                      <th className="text-end">List Price</th>
                      <th className="text-end">Disc %</th>
                      <th className="text-end">Net (Excl. GST)</th>
                      <th className="text-end">Final (Incl. GST)</th>
                      <th>Status</th>
                      <th className="text-end">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredProducts.map((p) => {
                      const isChecked = selectedCatalogueIds.includes(p._id);
                      const prodId = String(p._id);
                      const isInItems = addedProductQtyMap.has(prodId);
                      const addedQty = addedProductQtyMap.get(prodId) || 0;
                      return (
                        <tr key={p._id}>
                          <td>
                            <input
                              type="checkbox"
                              aria-label={`Select ${p.productName}`}
                              checked={isChecked}
                              onChange={(e) =>
                                setSelectedCatalogueIds((prev) =>
                                  e.target.checked
                                    ? [...prev, p._id]
                                    : prev.filter((id) => id !== p._id)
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
                          <td>
                            <StatusBadge status={p.status} size="sm" />
                          </td>
                          <td className="text-end">
                            {isInItems ? (
                              <div className="d-inline-flex align-items-center border rounded-2 bg-white overflow-hidden">
                                <button
                                  type="button"
                                  className="btn btn-sm btn-light border-0 px-2 py-1 text-danger"
                                  title="Decrease quantity"
                                  aria-label={`Decrease ${p.productName} quantity`}
                                  onClick={() => decrementProductItem(p)}
                                >
                                  <Minus size={13} />
                                </button>
                                <span
                                  className="px-2 fw-bold small text-dark text-center"
                                  style={{ minWidth: '28px' }}
                                >
                                  {addedQty}
                                </span>
                                <button
                                  type="button"
                                  className="btn btn-sm btn-light border-0 px-2 py-1 text-primary"
                                  title="Increase quantity"
                                  aria-label={`Increase ${p.productName} quantity`}
                                  onClick={() => addProductItem(p)}
                                >
                                  <Plus size={13} />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                className="erp-btn erp-btn-primary erp-btn-sm"
                                style={{ whiteSpace: 'nowrap' }}
                                onClick={() => addProductItem(p)}
                              >
                                <Plus size={13} /> Add
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Column Visibility Customization Bar (Table & PDF) */}
        <div className="p-2.5 rounded-3 bg-white border mb-3">
          <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
            <div className="d-flex align-items-center gap-2 small fw-bold text-dark">
              <SlidersHorizontal size={14} className="text-primary" />
              <span>{isProforma ? 'Customize Proforma Columns (Table & PDF)' : 'Customize Columns (Table & PDF)'}</span>
            </div>
            {isProforma && (
              <div className="d-flex gap-1.5">
                <button
                  type="button"
                  className="btn btn-xs btn-outline-secondary px-2 py-0.5"
                  style={{ fontSize: '0.73rem' }}
                  onClick={() => applyProformaPreset('WANTING')}
                >
                  Wanting List Only (No Price/Tax)
                </button>
                <button
                  type="button"
                  className="btn btn-xs btn-outline-primary px-2 py-0.5"
                  style={{ fontSize: '0.73rem' }}
                  onClick={() => applyProformaPreset('FULL')}
                >
                  Full Invoice Fields
                </button>
              </div>
            )}
          </div>
          <div className="d-flex flex-wrap gap-2">
            {[
              { key: 'brandCat', label: 'Brand / Cat. No.' },
              { key: 'hsn', label: 'HSN' },
              { key: 'qty', label: isProforma ? 'Wanted Qty' : 'Qty' },
              { key: 'unit', label: 'Unit' },
              { key: 'lp', label: 'LP (₹)' },
              { key: 'disc', label: 'Disc %' },
              { key: 'rate', label: 'Rate (₹)' },
              ...(!isWithoutGst ? [{ key: 'gst', label: 'GST %' }] : []),
              { key: 'lineTotal', label: 'Line Total' },
            ].map((col) => {
              const checked = Boolean(visibleColumns[col.key]);
              return (
                <label
                  key={col.key}
                  className={`d-inline-flex align-items-center gap-1.5 px-2.5 py-1 rounded-2 border small ${
                    checked ? 'bg-primary bg-opacity-10 border-primary text-primary fw-semibold' : 'bg-light text-muted'
                  }`}
                  style={{ cursor: 'pointer', fontSize: '0.77rem' }}
                >
                  <input
                    type="checkbox"
                    className="form-check-input m-0"
                    checked={checked}
                    onChange={(e) => handleToggleColumn(col.key, e.target.checked)}
                  />
                  <span>{col.label}</span>
                </label>
              );
            })}
          </div>
        </div>

        {/* Line Items Table */}
        {(() => {
          const showBrandCatCol = Boolean(visibleColumns.brandCat);
          const showHsnCol = Boolean(visibleColumns.hsn);
          const showQtyCol = Boolean(visibleColumns.qty);
          const showUnitCol = Boolean(visibleColumns.unit);
          const showLpCol = Boolean(visibleColumns.lp);
          const showDiscCol = Boolean(visibleColumns.disc);
          const showNetRateCol = Boolean(visibleColumns.rate);
          const showGstCol = !isWithoutGst && Boolean(visibleColumns.gst);
          const showLineTotalCol = Boolean(visibleColumns.lineTotal);
          const colSpanCount =
            2 +
            (showHsnCol ? 1 : 0) +
            (showQtyCol ? 1 : 0) +
            (showUnitCol ? 1 : 0) +
            (showLpCol ? 1 : 0) +
            (showDiscCol ? 1 : 0) +
            (showNetRateCol ? 1 : 0) +
            (showGstCol ? 1 : 0) +
            (showLineTotalCol ? 1 : 0);

          return (
            <div className="table-responsive border rounded-3 mb-3">
              <table className="erp-table" style={{ minWidth: hasProformaPricing ? '920px' : '560px' }}>
                <thead>
                  <tr>
                    <th style={{ minWidth: '230px', padding: '0.6rem 0.5rem' }}>
                      {showBrandCatCol ? 'Product / Brand / Cat. No.' : 'Product'}
                    </th>
                    {showHsnCol && <th style={{ width: '105px', minWidth: '95px', padding: '0.6rem 0.45rem' }}>HSN</th>}
                    {showQtyCol && (
                      <th style={{ width: '85px', minWidth: '75px', padding: '0.6rem 0.45rem' }}>
                        {isProforma ? 'Wanted Qty' : 'Qty'}
                      </th>
                    )}
                    {showUnitCol && <th style={{ width: '85px', minWidth: '75px', padding: '0.6rem 0.45rem' }}>Unit</th>}
                    {showLpCol && <th style={{ width: '115px', minWidth: '105px', padding: '0.6rem 0.45rem' }}>LP (₹)</th>}
                    {showDiscCol && (
                      <th style={{ width: '85px', minWidth: '75px', padding: '0.6rem 0.45rem' }}>
                        Disc %
                        {!enableItemDiscount && (
                          <span className="d-block text-muted fw-normal" style={{ fontSize: '0.65rem', textTransform: 'none' }}>
                            Disabled
                          </span>
                        )}
                      </th>
                    )}
                    {showNetRateCol && (
                      <th className="text-end" style={{ width: '105px', minWidth: '95px', padding: '0.6rem 0.5rem' }}>Rate (₹)</th>
                    )}
                    {showGstCol && <th style={{ width: '85px', minWidth: '75px', padding: '0.6rem 0.45rem' }}>GST %</th>}
                    {showLineTotalCol && (
                      <th className="text-end" style={{ width: '110px', minWidth: '100px', padding: '0.6rem 0.5rem' }}>Line Total</th>
                    )}
                    <th style={{ width: '42px', padding: '0.6rem 0.3rem' }}></th>
                  </tr>
                </thead>
                <tbody>
                  {items.length === 0 ? (
                    <tr>
                      <td colSpan={colSpanCount} className="text-center text-muted small py-4">
                        Click products above or add a custom line item.
                      </td>
                    </tr>
                  ) : (
                    items.map((it, idx) => {
                      const g = (Number(it.quantity) || 0) * (Number(it.unitPrice) || 0);
                      const d = g * ((Number(it.discountPercentage) || 0) / 100);
                      const effDiscPct = enableItemDiscount
                        ? Math.max(0, Math.min(100, Number(it.discountPercentage) || 0))
                        : 0;
                      const discountedUnitRate = (Number(it.unitPrice) || 0) * (1 - effDiscPct / 100);
                      const taxable = pricingMode === 'TAX_INCLUSIVE' ? (g - d) / (1 + (Number(it.gstPercentage) || 0) / 100) : g - d;
                      const total = pricingMode === 'TAX_INCLUSIVE' ? g - d : taxable * (1 + (Number(it.gstPercentage) || 0) / 100);
                      const compactInputStyle = { padding: '0.42rem 0.55rem', fontSize: '0.84rem' };
                      const compactCellStyle = { padding: '0.55rem 0.4rem' };
                      return (
                        <tr key={idx}>
                          <td style={{ padding: '0.55rem 0.5rem' }}>
                            <input
                              type="text"
                              className={`erp-input ${showBrandCatCol ? 'mb-1' : ''}`}
                              style={compactInputStyle}
                              value={it.productName}
                              placeholder="Item description"
                              onChange={(e) => updateItem(idx, { productName: e.target.value })}
                            />
                            {showBrandCatCol && (
                              <div className="d-flex gap-1">
                                <input
                                  type="text"
                                  className="erp-input"
                                  style={{ fontSize: '0.75rem', padding: '0.25rem 0.45rem' }}
                                  placeholder="Make/Brand"
                                  value={it.brand}
                                  onChange={(e) => updateItem(idx, { brand: e.target.value })}
                                />
                                <input
                                  type="text"
                                  className="erp-input"
                                  style={{ fontSize: '0.75rem', padding: '0.25rem 0.45rem' }}
                                  placeholder="Cat. No."
                                  value={it.catalogueNumber}
                                  onChange={(e) => updateItem(idx, { catalogueNumber: e.target.value })}
                                />
                              </div>
                            )}
                          </td>
                          {showHsnCol && (
                            <td style={compactCellStyle}>
                              <input
                                type="text"
                                className="erp-input"
                                style={{ ...compactInputStyle, minWidth: '82px' }}
                                placeholder="HSN"
                                value={it.hsnCode}
                                onChange={(e) => updateItem(idx, { hsnCode: e.target.value })}
                              />
                            </td>
                          )}
                          {showQtyCol && (
                            <td style={compactCellStyle}>
                              <input
                                type="text"
                                inputMode="decimal"
                                className="erp-input text-end"
                                style={{ ...compactInputStyle, minWidth: '64px' }}
                                value={it.quantity}
                                onChange={(e) => updateItem(idx, { quantity: sanitizeNumericInput(e.target.value) })}
                              />
                            </td>
                          )}
                          {showUnitCol && (
                            <td style={compactCellStyle}>
                              <input
                                type="text"
                                className="erp-input"
                                style={{ ...compactInputStyle, minWidth: '64px' }}
                                value={it.unit}
                                onChange={(e) => updateItem(idx, { unit: e.target.value })}
                              />
                            </td>
                          )}
                          {showLpCol && (
                            <td style={compactCellStyle}>
                              <input
                                type="text"
                                inputMode="decimal"
                                className="erp-input text-end"
                                style={{ ...compactInputStyle, minWidth: '92px' }}
                                value={it.unitPrice}
                                onChange={(e) => updateItem(idx, { unitPrice: sanitizeNumericInput(e.target.value), isPriceOverridden: true })}
                              />
                              {it.isPriceOverridden && <small className="text-warning-emphasis d-block" style={{ fontSize: '0.68rem' }}>Overridden</small>}
                            </td>
                          )}
                          {showDiscCol && (
                            <td style={compactCellStyle}>
                              <input
                                type="text"
                                inputMode="decimal"
                                className="erp-input text-end"
                                style={{ ...compactInputStyle, minWidth: '64px' }}
                                disabled={!enableItemDiscount}
                                title={enableItemDiscount ? 'Item discount %' : 'Turn on "Enable Item Discount" above to edit'}
                                value={enableItemDiscount ? it.discountPercentage : 0}
                                onChange={(e) => updateItem(idx, { discountPercentage: sanitizeNumericInput(e.target.value) })}
                              />
                            </td>
                          )}
                          {showNetRateCol && (
                            <td className="text-end fw-semibold small text-dark" style={{ padding: '0.55rem 0.5rem', whiteSpace: 'nowrap' }}>
                              {formatINR(discountedUnitRate)}
                            </td>
                          )}
                          {showGstCol && (
                            <td style={compactCellStyle}>
                              <input
                                type="text"
                                inputMode="decimal"
                                className="erp-input text-end"
                                style={{ ...compactInputStyle, minWidth: '64px' }}
                                value={it.gstPercentage}
                                onChange={(e) => updateItem(idx, { gstPercentage: sanitizeNumericInput(e.target.value) })}
                              />
                            </td>
                          )}
                          {showLineTotalCol && (
                            <td className="text-end fw-bold small" style={{ padding: '0.55rem 0.5rem', whiteSpace: 'nowrap' }}>{formatINR(total)}</td>
                          )}
                          <td style={{ padding: '0.55rem 0.3rem' }}>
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
          );
        })()}

        {/* Bottom Charges, Terms & Live Summary */}
        <div className="row g-3">
          <div className="col-lg-7">
            {hasProformaPricing && (
              <div className="row g-2 mb-2">
                <div className="col-md-3">
                  <label className="erp-label">Addl. Disc %</label>
                  <input type="text" inputMode="decimal" className="erp-input" value={additionalDiscountPercentage} onChange={(e) => setAdditionalDiscountPercentage(sanitizeNumericInput(e.target.value))} />
                </div>
                <div className="col-md-3">
                  <label className="erp-label">Transport (₹)</label>
                  <input type="text" inputMode="decimal" className="erp-input" value={additionalCharges.transportation} onChange={(e) => setAdditionalCharges({ ...additionalCharges, transportation: sanitizeNumericInput(e.target.value) })} />
                </div>
                <div className="col-md-3">
                  <label className="erp-label">Labour (₹)</label>
                  <input type="text" inputMode="decimal" className="erp-input" value={additionalCharges.labour} onChange={(e) => setAdditionalCharges({ ...additionalCharges, labour: sanitizeNumericInput(e.target.value) })} />
                </div>
                <div className="col-md-3">
                  <label className="erp-label">Other Charges (₹)</label>
                  <input type="text" inputMode="decimal" className="erp-input" value={additionalCharges.other} onChange={(e) => setAdditionalCharges({ ...additionalCharges, other: sanitizeNumericInput(e.target.value) })} />
                </div>
              </div>
            )}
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
            {isProforma && !hasProformaPricing ? (
              <div className="p-3 rounded-3 bg-light border">
                <h6 className="fw-bold mb-2">Wanting Products Summary</h6>
                <div className="d-flex justify-content-between small mb-1">
                  <span>Product Lines Requested</span>
                  <strong>{items.length}</strong>
                </div>
                <div className="d-flex justify-content-between small mb-1">
                  <span>Total Wanted Quantity</span>
                  <strong>{totals.totalWantedQty}</strong>
                </div>
                <div className="d-flex justify-content-between small pt-2 border-top mt-2 text-primary fw-semibold">
                  <span>Stock Arrival Tracking</span>
                  <span>{initialDoc?.stockStatus || 'Pending (Track after sending)'}</span>
                </div>
              </div>
            ) : (
              <div className="p-3 rounded-3 bg-light border">
                <h6 className="fw-bold mb-2">Financial Summary</h6>
                {isWithoutGst ? (
                  <>
                    <div className="d-flex justify-content-between small mb-1"><span>Gross Subtotal</span><strong>{formatINR(totals.grossWithGst)}</strong></div>
                    <div className="d-flex justify-content-between small mb-1"><span>Item Discounts</span><span>- {formatINR(totals.itemDiscWithGst)}</span></div>
                    {totals.addDiscWithGst > 0 && <div className="d-flex justify-content-between small mb-1"><span>Additional Discount</span><span>- {formatINR(totals.addDiscWithGst)}</span></div>}
                    {totals.addChgWithGst > 0 && <div className="d-flex justify-content-between small mb-1"><span>Additional Charges</span><strong>{formatINR(totals.addChgWithGst)}</strong></div>}
                  </>
                ) : (
                  <>
                    <div className="d-flex justify-content-between small mb-1"><span>Gross Subtotal</span><strong>{formatINR(totals.gross)}</strong></div>
                    <div className="d-flex justify-content-between small mb-1"><span>Item Discounts</span><span>- {formatINR(totals.itemDisc)}</span></div>
                    {totals.addDiscAmt > 0 && <div className="d-flex justify-content-between small mb-1"><span>Additional Discount</span><span>- {formatINR(totals.addDiscAmt)}</span></div>}
                    <div className="d-flex justify-content-between small mb-1"><span>Taxable Amount</span><strong>{formatINR(totals.taxable)}</strong></div>
                    <div className="d-flex justify-content-between small mb-1"><span>Total GST ({taxType === 'IGST' ? 'IGST' : 'CGST + SGST'})</span><strong>{formatINR(totals.totalGst)}</strong></div>
                    {totals.addChg > 0 && <div className="d-flex justify-content-between small mb-1"><span>Additional Charges</span><strong>{formatINR(totals.addChg)}</strong></div>}
                  </>
                )}
                <div className="d-flex justify-content-between small mb-2"><span>Round Off</span><span>{totals.roundOff}</span></div>
                <div className="d-flex justify-content-between pt-2 border-top fs-5 fw-bold text-primary">
                  <span>Grand Total</span>
                  <span>{formatINR(totals.grandTotal)}</span>
                </div>
              </div>
            )}
          </div>
        </div>
      </Modal>

      <CustomerFormModal
        show={showInlineCustomer}
        onClose={() => setShowInlineCustomer(false)}
        defaultPartyType={targetPartyType}
        onSaved={(newCust) => {
          const newPartyRole = newCust.partyType || 'Customer';
          if (newPartyRole === targetPartyType) {
            setCustomers((prev) => [newCust, ...prev]);
            setCustomerId(newCust._id);
            setBillingAddress(newCust.billingAddress || '');
          } else {
            setError(
              `Registered as ${newPartyRole}. Select a ${targetPartyType} for ${docLabel}s, or change User Type in Users.`
            );
          }
        }}
      />
    </>
  );
};

export default CommercialDocBuilderModal;
