const express = require('express');
const multer = require('multer');
const { authenticate } = require('../middleware/authMiddleware');
const requireSuperAdmin = require('../middleware/superAdminMiddleware');

const {
  getCategories,
  createCategory,
  getBrands,
  createBrand,
  getProducts,
  getProductById,
  checkDuplicateProduct,
  createProduct,
  updateProduct,
  deleteOrDeactivateProduct,
  bulkUpdateProductPrices,
  bulkEditProducts,
  exportProductsExcel,
  uploadProductImage,
  getPriceLists,
  createPriceList,
  updatePriceList,
  getPriceListItems,
  upsertPriceListItem,
  previewExcelWorkbook,
  commitExcelImport,
  getExcelImportHistory,
} = require('../controllers/billingProductController');

const {
  getCustomers,
  getExistingCompaniesForCustomerImport,
  createCustomer,
  updateCustomer,
  getCustomerLedger,
  getQuotations,
  getQuotationById,
  createQuotation,
  updateQuotation,
  deleteQuotation,
  updateQuotationStatus,
  duplicateQuotation,
  convertQuotationToInvoice,
  convertQuotationToProforma,
  getProformaInvoices,
  getProformaInvoiceById,
  createProformaInvoice,
  updateProformaInvoice,
  deleteProformaInvoice,
  updateProformaInvoiceStatus,
  updateProformaStockTracking,
  duplicateProformaInvoice,
  convertProformaToInvoice,
  getInvoices,
  getInvoiceById,
  createInvoice,
  updateInvoice,
  deleteInvoice,
  issueInvoice,
  cancelInvoice,
  getPayments,
  recordPayment,
  getDocumentSettings,
  updateDocumentSettings,
  uploadSettingsAsset,
  getBillingDashboard,
  getBillingReports,
} = require('../controllers/billingCommercialController');

const router = express.Router();

const excelUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 }, // 20MB Excel limit
  fileFilter: (req, file, cb) => {
    if (/\.(xlsx|xls|csv)$/i.test(file.originalname)) {
      cb(null, true);
    } else {
      cb(new Error('Only Excel (.xlsx, .xls) or CSV files are allowed'), false);
    }
  },
});

const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed'), false);
    }
  },
});

// Strict Super Admin Gate for ALL Billing & Commercial Management endpoints
router.use(authenticate, requireSuperAdmin);

// Dashboard & Reports
router.get('/dashboard', getBillingDashboard);
router.get('/reports', getBillingReports);

// Categories & Brands
router.get('/categories', getCategories);
router.post('/categories', createCategory);
router.get('/brands', getBrands);
router.post('/brands', createBrand);

// Products
router.get('/products', getProducts);
router.get('/products/check-duplicate', checkDuplicateProduct);
router.get('/products/export', exportProductsExcel);
router.post('/products/bulk-price-update', bulkUpdateProductPrices);
router.put('/products/bulk-edit', bulkEditProducts);
router.post('/products/upload-image', imageUpload.single('file'), uploadProductImage);
router.get('/products/:id', getProductById);
router.post('/products', createProduct);
router.put('/products/:id', updateProduct);
router.delete('/products/:id', deleteOrDeactivateProduct);

// Hidden for now: Price Lists & Excel Import Center endpoints
// router.get('/price-lists', getPriceLists);
// router.post('/price-lists', createPriceList);
// router.put('/price-lists/:id', updatePriceList);
// router.get('/price-lists/:id/items', getPriceListItems);
// router.post('/price-lists/:id/items', upsertPriceListItem);
//
// router.post('/excel/preview', excelUpload.single('file'), previewExcelWorkbook);
// router.post('/excel/commit', commitExcelImport);
// router.get('/excel/history', getExcelImportHistory);

// Customers
router.get('/customers', getCustomers);
router.get('/customers/erp-companies', getExistingCompaniesForCustomerImport);
router.get('/customers/:id/ledger', getCustomerLedger);
router.post('/customers', createCustomer);
router.put('/customers/:id', updateCustomer);

// Quotations
router.get('/quotations', getQuotations);
router.get('/quotations/:id', getQuotationById);
router.post('/quotations', createQuotation);
router.put('/quotations/:id', updateQuotation);
router.delete('/quotations/:id', deleteQuotation);
router.patch('/quotations/:id/status', updateQuotationStatus);
router.post('/quotations/:id/duplicate', duplicateQuotation);
router.post('/quotations/:id/convert-to-invoice', convertQuotationToInvoice);
router.post('/quotations/:id/convert-to-proforma', convertQuotationToProforma);

// Proforma Invoices
router.get('/proforma-invoices', getProformaInvoices);
router.get('/proforma-invoices/:id', getProformaInvoiceById);
router.post('/proforma-invoices', createProformaInvoice);
router.put('/proforma-invoices/:id', updateProformaInvoice);
router.delete('/proforma-invoices/:id', deleteProformaInvoice);
router.patch('/proforma-invoices/:id/status', updateProformaInvoiceStatus);
router.patch('/proforma-invoices/:id/stock-tracking', updateProformaStockTracking);
router.post('/proforma-invoices/:id/duplicate', duplicateProformaInvoice);
router.post('/proforma-invoices/:id/convert-to-invoice', convertProformaToInvoice);

// Invoices
router.get('/invoices', getInvoices);
router.get('/invoices/:id', getInvoiceById);
router.post('/invoices', createInvoice);
router.put('/invoices/:id', updateInvoice);
router.delete('/invoices/:id', deleteInvoice);
router.post('/invoices/:id/issue', issueInvoice);
router.post('/invoices/:id/cancel', cancelInvoice);

// Payments
router.get('/payments', getPayments);
router.post('/payments', recordPayment);

// Company & Document Settings
router.get('/settings', getDocumentSettings);
router.put('/settings', updateDocumentSettings);
router.post('/settings/upload', imageUpload.single('file'), uploadSettingsAsset);

module.exports = router;
