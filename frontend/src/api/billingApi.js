import axiosClient from './axiosClient';

const DOC_UI_PREFS_KEY = 'sse_billing_doc_ui_prefs_v1';

const readAllDocUiPrefs = () => {
  try {
    const raw = localStorage.getItem(DOC_UI_PREFS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
};

const saveDocUiPrefs = (docId, payload = {}) => {
  if (!docId) return;
  try {
    const all = readAllDocUiPrefs();
    all[String(docId)] = {
      ...(payload.visibleColumns ? { visibleColumns: payload.visibleColumns } : {}),
      ...(payload.reference !== undefined ? { reference: payload.reference } : {}),
      ...(payload.showRefBox !== undefined ? { showRefBox: payload.showRefBox } : {}),
      ...(payload.showStamp !== undefined ? { showStamp: payload.showStamp } : {}),
      ...(payload.showSignature !== undefined ? { showSignature: payload.showSignature } : {}),
    };
    localStorage.setItem(DOC_UI_PREFS_KEY, JSON.stringify(all));
  } catch {
    // ignore storage quota errors
  }
};

const copyDocUiPrefs = (sourceId, targetId) => {
  if (!sourceId || !targetId) return;
  try {
    const all = readAllDocUiPrefs();
    if (all[String(sourceId)]) {
      all[String(targetId)] = all[String(sourceId)];
      localStorage.setItem(DOC_UI_PREFS_KEY, JSON.stringify(all));
    }
  } catch {
    // ignore storage quota errors
  }
};

const mergeDocUiPrefs = (doc) => {
  if (!doc || !doc._id) return doc;
  try {
    const saved = readAllDocUiPrefs()[String(doc._id)];
    if (!saved) return doc;
    const hasServerVcWithLp =
      doc.visibleColumns && doc.visibleColumns.lp !== undefined;
    return {
      ...doc,
      ...(!hasServerVcWithLp && saved.visibleColumns
        ? { visibleColumns: { ...(doc.visibleColumns || {}), ...saved.visibleColumns } }
        : {}),
      ...(doc.reference === undefined && saved.reference !== undefined ? { reference: saved.reference } : {}),
      ...(doc.showRefBox === undefined && saved.showRefBox !== undefined ? { showRefBox: saved.showRefBox } : {}),
      ...(doc.showStamp === undefined && saved.showStamp !== undefined ? { showStamp: saved.showStamp } : {}),
      ...(doc.showSignature === undefined && saved.showSignature !== undefined ? { showSignature: saved.showSignature } : {}),
    };
  } catch {
    return doc;
  }
};

export const billingApi = {
  // Dashboard & Reports
  getDashboard: (params = {}) => axiosClient.get('/billing/dashboard', { params }).then((r) => r.data),
  getReports: (params = {}) => axiosClient.get('/billing/reports', { params }).then((r) => r.data),

  // Categories & Brands
  getCategories: () => axiosClient.get('/billing/categories').then((r) => r.data),
  createCategory: (data) => axiosClient.post('/billing/categories', data).then((r) => r.data),
  getBrands: () => axiosClient.get('/billing/brands').then((r) => r.data),
  createBrand: (data) => axiosClient.post('/billing/brands', data).then((r) => r.data),

  // Products
  getProducts: (params = {}) => axiosClient.get('/billing/products', { params }).then((r) => r.data),
  getProductById: (id) => axiosClient.get(`/billing/products/${id}`).then((r) => r.data),
  checkDuplicateProduct: (params = {}) => axiosClient.get('/billing/products/check-duplicate', { params }).then((r) => r.data),
  createProduct: (data) => axiosClient.post('/billing/products', data).then((r) => r.data),
  updateProduct: (id, data) => axiosClient.put(`/billing/products/${id}`, data).then((r) => r.data),
  deleteOrDeactivateProduct: (id) => axiosClient.delete(`/billing/products/${id}`).then((r) => r.data),
  bulkUpdatePrices: (data) => axiosClient.post('/billing/products/bulk-price-update', data).then((r) => r.data),
  bulkEditProducts: (data) => axiosClient.put('/billing/products/bulk-edit', data).then((r) => r.data),
  exportProductsExcel: (params = {}) =>
    axiosClient.get('/billing/products/export', { params, responseType: 'blob' }),
  uploadProductImage: (file) => {
    const fd = new FormData();
    fd.append('file', file);
    return axiosClient.post('/billing/products/upload-image', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }).then((r) => r.data);
  },

  // Price Lists
  getPriceLists: (params = {}) => axiosClient.get('/billing/price-lists', { params }).then((r) => r.data),
  createPriceList: (data) => axiosClient.post('/billing/price-lists', data).then((r) => r.data),
  updatePriceList: (id, data) => axiosClient.put(`/billing/price-lists/${id}`, data).then((r) => r.data),
  getPriceListItems: (id) => axiosClient.get(`/billing/price-lists/${id}/items`).then((r) => r.data),
  upsertPriceListItem: (id, data) => axiosClient.post(`/billing/price-lists/${id}/items`, data).then((r) => r.data),

  // Excel Import Center
  previewExcel: (file, sheetConfigs = {}) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('sheetConfigs', JSON.stringify(sheetConfigs));
    return axiosClient.post('/billing/excel/preview', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }).then((r) => r.data);
  },
  commitExcelImport: (data) => axiosClient.post('/billing/excel/commit', data).then((r) => r.data),
  getExcelImportHistory: () => axiosClient.get('/billing/excel/history').then((r) => r.data),

  // Customers
  getCustomers: (params = {}) => axiosClient.get('/billing/customers', { params }).then((r) => r.data),
  getErpCompaniesForCustomerImport: () => axiosClient.get('/billing/customers/erp-companies').then((r) => r.data),
  getCustomerLedger: (id, params = {}) => axiosClient.get(`/billing/customers/${id}/ledger`, { params }).then((r) => r.data),
  createCustomer: (data) => axiosClient.post('/billing/customers', data).then((r) => r.data),
  updateCustomer: (id, data) => axiosClient.put(`/billing/customers/${id}`, data).then((r) => r.data),

  // Quotations
  getQuotations: (params = {}) => axiosClient.get('/billing/quotations', { params }).then((r) => r.data),
  getQuotationById: (id) =>
    axiosClient.get(`/billing/quotations/${id}`).then((r) => {
      if (r.data?.data) r.data.data = mergeDocUiPrefs(r.data.data);
      return r.data;
    }),
  createQuotation: (data) =>
    axiosClient.post('/billing/quotations', data).then((r) => {
      saveDocUiPrefs(r.data?.data?._id, data);
      if (r.data?.data) r.data.data = mergeDocUiPrefs(r.data.data);
      return r.data;
    }),
  updateQuotation: (id, data) =>
    axiosClient.put(`/billing/quotations/${id}`, data).then((r) => {
      saveDocUiPrefs(id, data);
      if (r.data?.data) r.data.data = mergeDocUiPrefs(r.data.data);
      return r.data;
    }),
  deleteQuotation: (id) => axiosClient.delete(`/billing/quotations/${id}`).then((r) => r.data),
  updateQuotationStatus: (id, data) => axiosClient.patch(`/billing/quotations/${id}/status`, data).then((r) => r.data),
  duplicateQuotation: (id) =>
    axiosClient.post(`/billing/quotations/${id}/duplicate`).then((r) => {
      copyDocUiPrefs(id, r.data?.data?._id);
      return r.data;
    }),
  convertQuotationToInvoice: (id, data = {}) =>
    axiosClient.post(`/billing/quotations/${id}/convert-to-invoice`, data).then((r) => {
      copyDocUiPrefs(id, r.data?.data?._id);
      return r.data;
    }),
  convertQuotationToProforma: (id, data = {}) =>
    axiosClient.post(`/billing/quotations/${id}/convert-to-proforma`, data).then((r) => {
      copyDocUiPrefs(id, r.data?.data?._id);
      return r.data;
    }),

  // Proforma Invoices
  getProformaInvoices: (params = {}) => axiosClient.get('/billing/proforma-invoices', { params }).then((r) => r.data),
  getProformaInvoiceById: (id) =>
    axiosClient.get(`/billing/proforma-invoices/${id}`).then((r) => {
      if (r.data?.data?.proforma) {
        r.data.data.proforma = mergeDocUiPrefs(r.data.data.proforma);
      } else if (r.data?.data) {
        r.data.data = mergeDocUiPrefs(r.data.data);
      }
      return r.data;
    }),
  createProformaInvoice: (data) =>
    axiosClient.post('/billing/proforma-invoices', data).then((r) => {
      saveDocUiPrefs(r.data?.data?._id, data);
      if (r.data?.data) r.data.data = mergeDocUiPrefs(r.data.data);
      return r.data;
    }),
  updateProformaInvoice: (id, data) =>
    axiosClient.put(`/billing/proforma-invoices/${id}`, data).then((r) => {
      saveDocUiPrefs(id, data);
      if (r.data?.data) r.data.data = mergeDocUiPrefs(r.data.data);
      return r.data;
    }),
  deleteProformaInvoice: (id) => axiosClient.delete(`/billing/proforma-invoices/${id}`).then((r) => r.data),
  updateProformaInvoiceStatus: (id, data) =>
    axiosClient.patch(`/billing/proforma-invoices/${id}/status`, data).then((r) => r.data),
  updateProformaStockTracking: (id, data) =>
    axiosClient.patch(`/billing/proforma-invoices/${id}/stock-tracking`, data).then((r) => r.data),
  duplicateProformaInvoice: (id) =>
    axiosClient.post(`/billing/proforma-invoices/${id}/duplicate`).then((r) => {
      copyDocUiPrefs(id, r.data?.data?._id);
      return r.data;
    }),
  convertProformaToInvoice: (id, data = {}) =>
    axiosClient.post(`/billing/proforma-invoices/${id}/convert-to-invoice`, data).then((r) => {
      copyDocUiPrefs(id, r.data?.data?._id);
      return r.data;
    }),

  // Invoices
  getInvoices: (params = {}) => axiosClient.get('/billing/invoices', { params }).then((r) => r.data),
  getInvoiceById: (id) =>
    axiosClient.get(`/billing/invoices/${id}`).then((r) => {
      if (r.data?.data?.invoice) {
        r.data.data.invoice = mergeDocUiPrefs(r.data.data.invoice);
      }
      return r.data;
    }),
  createInvoice: (data) =>
    axiosClient.post('/billing/invoices', data).then((r) => {
      saveDocUiPrefs(r.data?.data?._id, data);
      if (r.data?.data) r.data.data = mergeDocUiPrefs(r.data.data);
      return r.data;
    }),
  updateInvoice: (id, data) =>
    axiosClient.put(`/billing/invoices/${id}`, data).then((r) => {
      saveDocUiPrefs(id, data);
      if (r.data?.data) r.data.data = mergeDocUiPrefs(r.data.data);
      return r.data;
    }),
  deleteInvoice: (id) => axiosClient.delete(`/billing/invoices/${id}`).then((r) => r.data),
  issueInvoice: (id) => axiosClient.post(`/billing/invoices/${id}/issue`).then((r) => r.data),
  cancelInvoice: (id, data) => axiosClient.post(`/billing/invoices/${id}/cancel`, data).then((r) => r.data),

  // Payments
  getPayments: (params = {}) => axiosClient.get('/billing/payments', { params }).then((r) => r.data),
  recordPayment: (data) => axiosClient.post('/billing/payments', data).then((r) => r.data),

  // Company & Document Settings
  getSettings: () => axiosClient.get('/billing/settings').then((r) => r.data),
  updateSettings: (data) => axiosClient.put('/billing/settings', data).then((r) => r.data),
  uploadSettingsAsset: (file, assetType = 'logo') => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('assetType', assetType);
    return axiosClient.post('/billing/settings/upload', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }).then((r) => r.data);
  },
};
