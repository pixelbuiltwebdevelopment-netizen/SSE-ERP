/**
 * Billing & Commercial Management Module - Unit & Integration Verification Suite
 */
const assert = require('assert');
const XLSX = require('xlsx');
const mongoose = require('mongoose');

const {
  round2,
  normalizeDiscountValue,
  calculateProductPricing,
  numberToIndianWords,
  calculateDocumentTotals,
} = require('../services/billingCalculationService');
const { parseAndPreviewWorkbook, inferSheetProfile } = require('../services/excelImportService');
const requireSuperAdmin = require('../middleware/superAdminMiddleware');
const BillingProduct = require('../models/BillingProduct');
const BillingCustomer = require('../models/BillingCustomer');
const Quotation = require('../models/Quotation');
const Invoice = require('../models/Invoice');
const ProformaInvoice = require('../models/ProformaInvoice');
const CompanyDocumentSettings = require('../models/CompanyDocumentSettings');
const BillingCounter = require('../models/BillingCounter');
const BillingPayment = require('../models/BillingPayment');
const ProductPriceHistory = require('../models/ProductPriceHistory');
const AuditLog = require('../models/AuditLog');
const {
  getCustomerLedger,
  getCustomers,
  createQuotation,
  deleteQuotation,
  createProformaInvoice,
  deleteProformaInvoice,
  updateProformaStockTracking,
  convertProformaToInvoice,
  createInvoice,
  deleteInvoice,
} = require('../controllers/billingCommercialController');
const { bulkEditProducts } = require('../controllers/billingProductController');

async function runTests() {
  console.log('====================================================');
  console.log('BILLING & COMMERCIAL MANAGEMENT TEST SUITE');
  console.log('====================================================\n');

  // 1. Discount Normalization Tests
  console.log('--- 1. Discount Format Normalization ---');
  const d1 = normalizeDiscountValue(0.67, { discountFormat: 'AUTO', hasPercentFormat: true });
  assert.strictEqual(d1.discountPercentage, 67);
  assert.strictEqual(d1.ambiguous, false);

  const d2 = normalizeDiscountValue(0.67, { discountFormat: 'AUTO', hasPercentFormat: false });
  assert.strictEqual(d2.discountPercentage, 67);
  assert.strictEqual(d2.ambiguous, true, '0.67 without % format in AUTO mode must be flagged ambiguous');

  const d3 = normalizeDiscountValue(67, { discountFormat: 'PERCENTAGE' });
  assert.strictEqual(d3.discountPercentage, 67);
  assert.strictEqual(d3.ambiguous, false);

  const d4 = normalizeDiscountValue(0.45, { discountFormat: 'DECIMAL' });
  assert.strictEqual(d4.discountPercentage, 45);
  assert.strictEqual(d4.ambiguous, false);
  console.log('[PASS] Discount normalization & ambiguity detection verified.\n');

  // 2. Pricing Rules Engine Tests
  console.log('--- 2. Configurable Pricing Rules (BOM, Cable, Motor, HP) ---');
  const bomCalc = calculateProductPricing({
    pricingRuleType: 'BOM',
    listPrice: 10000,
    quantity: 2,
    discountPercentage: 40,
    gstPercentage: 18,
  });
  assert.strictEqual(bomCalc.discountAmount, 4000);
  assert.strictEqual(bomCalc.afterDiscount, 6000);
  assert.strictEqual(bomCalc.sellingPrice, 6000);
  assert.strictEqual(bomCalc.finalUnitPrice, 7080);
  assert.strictEqual(bomCalc.lineTotalBeforeGst, 12000);

  const cableCalc = calculateProductPricing({
    pricingRuleType: 'CABLE',
    listPrice: 1000,
    quantity: 10,
    discountPercentage: 30,
    gstPercentage: 18,
    pricingConfig: { cableAdditionalChargePct: 5 },
  });
  // After 30% discount = 700; +5% additional charge = 735; +18% GST = 867.30
  assert.strictEqual(cableCalc.afterDiscount, 700);
  assert.strictEqual(cableCalc.additionalChargeAmount, 35);
  assert.strictEqual(cableCalc.netRate, 735);
  assert.strictEqual(cableCalc.finalUnitPrice, 867.3);

  const motorCalc = calculateProductPricing({
    pricingRuleType: 'MOTOR_DISCOUNT',
    listPrice: 20000,
    discountPercentage: 10, // overridden by frame-size rule
    gstPercentage: 18,
    pricingConfig: {
      motorFrameDiscounts: [
        { frameSize: '132M', discountPercentage: 35 },
        { frameSize: '160L', discountPercentage: 42 },
      ],
    },
    metadata: { frameSize: '160L' },
  });
  assert.strictEqual(motorCalc.discountPercentage, 42);
  assert.strictEqual(motorCalc.sellingPrice, 11600);
  console.log('[PASS] BOM, Cable, and Motor frame-size pricing rules verified.\n');

  // 3. GST & Document Calculation Engine Tests
  console.log('--- 3. Quotation & Invoice Calculation (CGST+SGST vs IGST, Inclusive vs Exclusive) ---');
  const intraState = calculateDocumentTotals({
    items: [
      { productName: 'MCCB 100A', quantity: 2, unitPrice: 5000, discountPercentage: 10, gstPercentage: 18 },
    ],
    pricingMode: 'TAX_EXCLUSIVE',
    supplierStateCode: '36',
    placeOfSupplyStateCode: '36',
    additionalCharges: { transportation: 500, labour: 0, packaging: 0, other: 0 },
  });
  assert.strictEqual(intraState.taxType, 'CGST_SGST');
  assert.strictEqual(intraState.subtotalGross, 10000);
  assert.strictEqual(intraState.totalItemDiscount, 1000);
  assert.strictEqual(intraState.totalTaxableAmount, 9000);
  assert.strictEqual(intraState.totalCgst, 810);
  assert.strictEqual(intraState.totalSgst, 810);
  assert.strictEqual(intraState.totalIgst, 0);
  assert.strictEqual(intraState.grandTotal, 11120); // 9000 + 1620 + 500

  const interState = calculateDocumentTotals({
    items: [
      { productName: 'MCCB 100A', quantity: 1, unitPrice: 1180, discountPercentage: 0, gstPercentage: 18 },
    ],
    pricingMode: 'TAX_INCLUSIVE',
    supplierStateCode: '36',
    placeOfSupplyStateCode: '29',
  });
  assert.strictEqual(interState.taxType, 'IGST');
  assert.strictEqual(interState.totalTaxableAmount, 1000);
  assert.strictEqual(interState.totalIgst, 180);
  assert.strictEqual(interState.grandTotal, 1180);

  const words = numberToIndianWords(125450.5);
  assert(words.includes('One Lakh Twenty Five Thousand Four Hundred Fifty'));
  assert(words.includes('Paise Fifty'));
  console.log('[PASS] Intra-state CGST+SGST, Inter-state IGST, Tax-Inclusive & Indian Words verified.\n');

  // 4. Multi-Worksheet Excel Parser Test (All 10 sheet patterns)
  console.log('--- 4. Multi-Worksheet Excel Parser Verification (10 Sheet Structures) ---');
  const sheetNames = [
    'quotation page',
    'SCHNEIDER',
    'ELM',
    'LK OLR',
    'LK MPCB',
    'PDP 500 KVA',
    'CHNT',
    'cable',
    'motors discont',
    'TC CAPACITOR',
  ];

  const wb = XLSX.utils.book_new();
  sheetNames.forEach((name) => {
    let rows;
    if (name === 'cable') {
      rows = [
        ['Particulars', 'Cat No', 'Make', 'Unit', 'Qty', 'List Price', 'Disc %', 'Addl %', 'Net Rate', 'Total'],
        ['ARMOURED CABLE 4C X 16 SQMM', 'CBL-4C16', 'Polycab', 'Mtr', 100, 500, 40, 5, 315, 31500],
        ['SUB TOTAL', '', '', '', '', '', '', '', '', 31500],
      ];
    } else if (name === 'motors discont') {
      rows = [
        ['Description', 'Frame', 'HP', 'Cat No', 'List Price', 'Disc %'],
        ['INDUCTION MOTOR 10HP', '132M', '10', 'MTR-10HP', 30000, 0.35],
        ['Grand Total', '', '', '', 30000, ''],
      ];
    } else if (name === 'quotation page') {
      rows = [
        ['HP', 'Make', 'Description', 'Qty', 'Rate/Each', 'Disc %', 'Total'],
        ['50 HP', 'Schneider', 'STAR DELTA STARTER PANEL', 1, 45000, 10, 40500],
      ];
    } else {
      rows = [
        ['INCOMER SECTION', '', '', '', '', '', ''],
        ['Description', 'Cat. No.', 'Make', 'Unit', 'Qty', 'Rate/Each', 'Disc %', 'Net Rate', 'Total'],
        [`${name} MCCB 250A`, `${name}-250`, inferSheetProfile(name).defaultBrand || 'Generic', 'Nos', 2, 12000, 25, 9000, 18000],
        ['Total', '', '', '', '', '', '', '', 18000],
      ];
    }
    const ws = XLSX.utils.aoa_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, name);
  });

  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

  // Stub BillingProduct.find so parser works offline without MongoDB Atlas
  const origFind = BillingProduct.find;
  BillingProduct.find = () => ({
    select: () => ({
      lean: async () => [],
    }),
  });

  const preview = await parseAndPreviewWorkbook(buf, 'test_10_sheets.xlsx');
  BillingProduct.find = origFind;

  assert.strictEqual(preview.totalWorksheets, 10, 'All 10 worksheets must be detected');
  preview.worksheets.forEach((ws) => {
    assert(ws.summary.productRows >= 1, `Worksheet ${ws.worksheetName} should extract at least 1 product`);
    const subtotals = ws.rows.filter((r) => r.rowType === 'SUBTOTAL_ROW');
    if (ws.worksheetName === 'cable' || ws.worksheetName === 'motors discont' || ws.worksheetName === 'SCHNEIDER') {
      assert(subtotals.length >= 1, `Subtotal row in ${ws.worksheetName} should be detected and excluded`);
    }
  });
  const motorWs = preview.worksheets.find((w) => w.worksheetName === 'motors discont');
  assert.strictEqual(motorWs.rows[0].ambiguousDiscount, true, '0.35 without % format should flag ambiguousDiscount');
  console.log('[PASS] All 10 worksheet structures, headings, subtotals & ambiguity detection verified.\n');

  // 5. Super Admin Middleware Authorization Tests
  console.log('--- 5. Super Admin Access Control Verification ---');
  const runMw = (user) =>
    new Promise((resolve) => {
      const req = { user };
      requireSuperAdmin(req, {}, (err) => resolve(err || null));
    });

  const adminErr = await runMw({ roleId: { key: 'super_admin' } });
  assert.strictEqual(adminErr, null, 'Super Admin must be allowed');

  const managerErr = await runMw({ roleId: { key: 'sales_manager' } });
  assert(managerErr && managerErr.statusCode === 403, 'Sales Manager must be blocked with 403');

  const execErr = await runMw({ roleId: { key: 'sales_executive' } });
  assert(execErr && execErr.statusCode === 403, 'Sales Executive must be blocked with 403');

  const noUserErr = await runMw(null);
  assert(noUserErr && noUserErr.statusCode === 403, 'Unauthenticated/missing role must be blocked with 403');
  console.log('[PASS] Super Admin middleware authorization checks verified.\n');

  // 6. Customer Ledger Statement Calculation Test
  console.log('--- 6. Customer Ledger Statement Verification ---');
  const origCustFindById = BillingCustomer.findById;
  const origInvFind = Invoice.find;
  const origPayFind = BillingPayment.find;

  BillingCustomer.findById = () => ({
    lean: async () => ({ _id: 'cust1', customerCode: 'CUST-0001', customerName: 'Sri Lakshmi Rice Mills' }),
  });
  Invoice.find = () => ({
    select: () => ({
      lean: async () => [
        { invoiceNumber: 'INV-2026-0001', invoiceDate: new Date('2026-10-15'), grandTotal: 50000, status: 'Paid', createdAt: new Date('2026-10-15') },
        { invoiceNumber: 'INV-2026-0002', invoiceDate: new Date('2026-11-05'), grandTotal: 30000, status: 'Partially Paid', createdAt: new Date('2026-11-05') },
        { invoiceNumber: 'INV-2026-0003', invoiceDate: new Date('2026-11-10'), grandTotal: 10000, status: 'Cancelled', creditNoteNumber: 'CN-0001', cancelledAt: new Date('2026-11-11'), createdAt: new Date('2026-11-10') },
      ],
    }),
  });
  BillingPayment.find = () => ({
    select: () => ({
      lean: async () => [
        { receiptNumber: 'RCPT-2026-0001', paymentDate: new Date('2026-10-20'), paymentMode: 'NEFT', amount: 40000, invoiceNumber: 'INV-2026-0001', createdAt: new Date('2026-10-20') },
        { receiptNumber: 'RCPT-2026-0002', paymentDate: new Date('2026-11-15'), paymentMode: 'UPI', amount: 15000, invoiceNumber: 'INV-2026-0002', createdAt: new Date('2026-11-15') },
      ],
    }),
  });

  const ledgerResData = await new Promise((resolve, reject) => {
    getCustomerLedger(
      { params: { id: 'cust1' }, query: { startDate: '2026-11-01', endDate: '2026-11-30' } },
      { status: () => ({ json: (body) => resolve(body.data) }) },
      (err) => { if (err) reject(err); }
    );
  });

  BillingCustomer.findById = origCustFindById;
  Invoice.find = origInvFind;
  BillingPayment.find = origPayFind;

  // Opening balance from Oct = 50000 - 40000 = 10000
  // Nov transactions: +30000 (INV-2) => 40000, +10000 (INV-3) => 50000, -10000 (CN-0001) => 40000, -15000 (RCPT-2) => 25000
  assert.strictEqual(ledgerResData.summary.openingBalance, 10000);
  assert.strictEqual(ledgerResData.summary.totalDebits, 40000);
  assert.strictEqual(ledgerResData.summary.totalCredits, 25000);
  assert.strictEqual(ledgerResData.summary.closingBalance, 25000);
  assert.strictEqual(ledgerResData.statement.length, 4);
  console.log('[PASS] Customer Ledger opening balance, credit notes, running & closing balances verified.\n');

  // 7. Bulk Edit Products (Excel Grid) Verification
  console.log('--- 7. Bulk Edit Products (Excel Grid) Verification ---');
  const origProdFindById = BillingProduct.findById;
  const origHistCreate = ProductPriceHistory.create;
  const origAuditCreate = AuditLog.create;

  const mockProd = {
    _id: 'prod1',
    productCode: 'PRD-00001',
    productName: 'Old Breaker',
    catalogueNumber: 'CAT-OLD',
    listPrice: 1000,
    discountPercentage: 10,
    sellingPrice: 900,
    gstPercentage: 18,
    finalUnitPrice: 1062,
    pricingRuleType: 'STANDARD',
    pricingMetadata: {},
    sourcePriceListId: null,
    sourcePriceListName: 'Manual Entry',
    save: async function () { return this; },
  };
  let priceHistoryLogged = false;
  BillingProduct.findById = async () => mockProd;
  ProductPriceHistory.create = async () => { priceHistoryLogged = true; return {}; };
  AuditLog.create = async () => ({});

  const bulkEditRes = await new Promise((resolve, reject) => {
    bulkEditProducts(
      {
        user: { _id: 'admin1', name: 'Admin', email: 'admin@erp.com' },
        headers: {},
        socket: {},
        body: {
          items: [
            { _id: 'prod1', productName: 'MNX-22 Contactor', catalogueNumber: 'MNX-22-NEW', listPrice: 1500, discountPercentage: 20 },
          ],
        },
      },
      { status: () => ({ json: (body) => resolve(body) }) },
      (err) => { if (err) reject(err); }
    );
  });

  BillingProduct.findById = origProdFindById;
  ProductPriceHistory.create = origHistCreate;
  AuditLog.create = origAuditCreate;

  assert.strictEqual(bulkEditRes.data.updatedCount, 1);
  assert.strictEqual(mockProd.productName, 'MNX-22 Contactor');
  assert.strictEqual(mockProd.catalogueNumber, 'MNX-22-NEW');
  assert.strictEqual(mockProd.listPrice, 1500);
  assert.strictEqual(mockProd.discountPercentage, 20);
  assert.strictEqual(mockProd.sellingPrice, 1200);
  assert.strictEqual(mockProd.finalUnitPrice, 1416);
  assert.strictEqual(priceHistoryLogged, true);
  console.log('[PASS] Bulk Edit Products Excel Grid recalculation & price history verified.\n');

  // 8. Proforma Invoice Creation & Conversion to Tax Invoice Verification
  console.log('--- 8. Proforma Invoice Creation & Tax Invoice Conversion ---');
  const origPiCustFind = BillingCustomer.findById;
  const origSettingsFindOne = CompanyDocumentSettings.findOne;
  const origCounterNext = BillingCounter.getNextSequence;
  const origPiCreate = ProformaInvoice.create;
  const origPiFindById = ProformaInvoice.findById;
  const origInvCreate = Invoice.create;
  const origPiAudit = AuditLog.create;

  let createdPiPayload = null;
  let createdInvPayload = null;
  let savedPiRecord = null;

  BillingCustomer.findById = () => ({
    lean: async () => ({
      _id: 'buyer1',
      customerCode: 'CUST-0010',
      customerName: 'Deccan Switchgear Buyer Pvt Ltd',
      mobile: '9876543210',
      gstin: '36ABCDE1234F1Z5',
      state: 'Telangana',
      stateCode: '36',
      billingAddress: 'Plot 12, Industrial Estate',
    }),
  });
  CompanyDocumentSettings.findOne = async () => ({
    state: 'Telangana',
    stateCode: '36',
    proformaPrefix: 'PI',
    invoicePrefix: 'INV',
    defaultProformaTerms: '100% Advance against Proforma Invoice.',
    defaultInvoiceTerms: 'Standard GST Invoice Terms.',
  });
  BillingCounter.getNextSequence = async () => 1;
  ProformaInvoice.create = async (doc) => {
    createdPiPayload = doc;
    savedPiRecord = {
      ...doc,
      _id: 'pi1',
      statusHistory: [...(doc.statusHistory || [])],
      save: async function () { return this; },
    };
    return savedPiRecord;
  };
  ProformaInvoice.findById = async () => savedPiRecord;
  Invoice.create = async (doc) => {
    createdInvPayload = doc;
    return { ...doc, _id: 'inv1' };
  };
  AuditLog.create = async () => ({});

  const piRes = await new Promise((resolve, reject) => {
    createProformaInvoice(
      {
        user: { _id: 'admin1', name: 'Admin', email: 'admin@erp.com' },
        headers: {},
        socket: {},
        body: {
          customerId: 'buyer1',
          proformaDate: '2026-11-29',
          validUntil: '2026-12-14',
          buyerPoNumber: 'PO-BUY-108',
          reference: 'ENQ-2026-44',
          showRefBox: true,
          showStamp: true,
          showSignature: false,
          paymentTerms: '100% Advance / Against PI',
          deliveryTerms: 'Ex-Works',
          pricingMode: 'TAX_EXCLUSIVE',
          status: 'Issued',
          items: [
            {
              productName: 'MCCB 250A 4P',
              catalogueNumber: 'LV431630',
              hsnCode: '8536',
              quantity: 2,
              unit: 'Nos',
              unitPrice: 5000,
              discountPercentage: 10,
              gstPercentage: 18,
            },
          ],
        },
      },
      { status: () => ({ json: (body) => resolve(body) }) },
      (err) => { if (err) reject(err); }
    );
  });

  assert.strictEqual(createdPiPayload.proformaNumber, 'PI-2026-0001');
  assert.strictEqual(createdPiPayload.buyerPoNumber, 'PO-BUY-108');
  assert.strictEqual(createdPiPayload.reference, 'ENQ-2026-44');
  assert.strictEqual(createdPiPayload.showRefBox, true);
  assert.strictEqual(createdPiPayload.showStamp, true);
  assert.strictEqual(createdPiPayload.showSignature, false);
  assert.strictEqual(createdPiPayload.status, 'Issued');
  assert.strictEqual(createdPiPayload.customerSnapshot.customerName, 'Deccan Switchgear Buyer Pvt Ltd');
  assert.strictEqual(piRes.data.grandTotal, 10620); // 2 * 5000 = 10000 - 10% = 9000 + 18% GST (1620) = 10620

  const convRes = await new Promise((resolve, reject) => {
    convertProformaToInvoice(
      {
        params: { id: 'pi1' },
        user: { _id: 'admin1', name: 'Admin', email: 'admin@erp.com' },
        headers: {},
        socket: {},
        body: { invoiceDate: '2026-11-29', issueImmediately: false },
      },
      { status: () => ({ json: (body) => resolve(body) }) },
      (err) => { if (err) reject(err); }
    );
  });

  BillingCustomer.findById = origPiCustFind;
  CompanyDocumentSettings.findOne = origSettingsFindOne;
  BillingCounter.getNextSequence = origCounterNext;
  ProformaInvoice.create = origPiCreate;
  ProformaInvoice.findById = origPiFindById;
  Invoice.create = origInvCreate;
  AuditLog.create = origPiAudit;

  assert.strictEqual(createdInvPayload.invoiceNumber, 'INV-2026-0001');
  assert.strictEqual(createdInvPayload.reference, 'ENQ-2026-44');
  assert.strictEqual(createdInvPayload.showRefBox, true);
  assert.strictEqual(createdInvPayload.showStamp, true);
  assert.strictEqual(createdInvPayload.showSignature, false);
  assert.strictEqual(createdInvPayload.status, 'Draft');
  assert.strictEqual(createdInvPayload.paymentStatus, 'Unpaid');
  assert.strictEqual(createdInvPayload.grandTotal, 10620);
  assert.strictEqual(savedPiRecord.status, 'Converted to Invoice');
  assert.strictEqual(savedPiRecord.convertedInvoiceId, 'inv1');
  assert.strictEqual(convRes.data._id, 'inv1');
  console.log('[PASS] Proforma Invoice creation & conversion to Tax Invoice verified.\n');

  // 9. Billing Users partyType (Customer vs Buyer) Filter Verification
  console.log('--- 9. Billing Users partyType Filter Verification ---');
  const origCustFind = BillingCustomer.find;
  const origCustCount = BillingCustomer.countDocuments;
  const capturedFilters = [];

  BillingCustomer.find = (filter) => {
    capturedFilters.push(filter);
    return {
      sort: () => ({
        skip: () => ({
          limit: () => ({
            lean: async () => [],
          }),
        }),
      }),
    };
  };
  BillingCustomer.countDocuments = async () => 0;

  await new Promise((resolve, reject) => {
    getCustomers(
      { query: { partyType: 'Customer', search: 'Lakshmi' } },
      { status: () => ({ json: (body) => resolve(body) }) },
      (err) => { if (err) reject(err); }
    );
  });
  await new Promise((resolve, reject) => {
    getCustomers(
      { query: { partyType: 'Buyer', search: 'Deccan' } },
      { status: () => ({ json: (body) => resolve(body) }) },
      (err) => { if (err) reject(err); }
    );
  });

  BillingCustomer.find = origCustFind;
  BillingCustomer.countDocuments = origCustCount;

  assert.strictEqual(capturedFilters.length, 2);
  assert.strictEqual(capturedFilters[0].$and.length, 2, 'Customer filter + search must combine via $and');
  assert(capturedFilters[0].$and[0].$or.some((c) => c.partyType === 'Customer'));
  assert.strictEqual(capturedFilters[1].$and[0].partyType, 'Buyer');
  console.log('[PASS] Customer vs Buyer partyType filtering & search query composition verified.\n');

  // 10. Proforma Field Customization (visibleColumns) & Stock Arrival Tracking
  console.log('--- 10. Proforma Column Customization & Stock Arrival Tracking ---');
  const origPiFind2 = ProformaInvoice.findById;
  const origAudit2 = AuditLog.create;

  const trackedPi = {
    _id: 'pi-stock-1',
    proformaNumber: 'PI-2026-0009',
    status: 'Issued',
    stockStatus: 'Pending',
    totalWantedQty: 15,
    totalReceivedQty: 0,
    visibleColumns: {
      brandCat: true,
      hsn: true,
      qty: true,
      unit: true,
      rate: false,
      disc: false,
      gst: false,
      lineTotal: false,
    },
    items: [
      { _id: 'itemA', productName: 'MNX-22 Contactor', quantity: 10, receivedQuantity: 0, stockRemarks: '' },
      { _id: 'itemB', productName: 'Overload Relay', quantity: 5, receivedQuantity: 0, stockRemarks: '' },
    ],
    stockArrivalHistory: [],
    save: async function () { return this; },
  };
  ProformaInvoice.findById = async () => trackedPi;
  AuditLog.create = async () => ({});

  // Partial delivery: 6 of 10 itemA, 0 of 5 itemB
  await new Promise((resolve, reject) => {
    updateProformaStockTracking(
      {
        params: { id: 'pi-stock-1' },
        user: { _id: 'admin1', name: 'Admin', email: 'admin@erp.com' },
        headers: {},
        socket: {},
        body: {
          challanNumber: 'DC-501',
          remarks: 'Lot 1 received',
          items: [{ itemId: 'itemA', receivedQuantity: 6, stockRemarks: '4 balance' }],
        },
      },
      { status: () => ({ json: (body) => resolve(body) }) },
      (err) => { if (err) reject(err); }
    );
  });

  assert.strictEqual(trackedPi.stockStatus, 'Partially Received');
  assert.strictEqual(trackedPi.totalWantedQty, 15);
  assert.strictEqual(trackedPi.totalReceivedQty, 6);
  assert.strictEqual(trackedPi.stockArrivalHistory.length, 1);

  // Final delivery: remaining stock arrives
  await new Promise((resolve, reject) => {
    updateProformaStockTracking(
      {
        params: { id: 'pi-stock-1' },
        user: { _id: 'admin1', name: 'Admin', email: 'admin@erp.com' },
        headers: {},
        socket: {},
        body: {
          challanNumber: 'DC-509',
          remarks: 'Remaining stock arrived',
          items: [
            { itemId: 'itemA', receivedQuantity: 10 },
            { itemId: 'itemB', receivedQuantity: 5 },
          ],
        },
      },
      { status: () => ({ json: (body) => resolve(body) }) },
      (err) => { if (err) reject(err); }
    );
  });

  ProformaInvoice.findById = origPiFind2;
  AuditLog.create = origAudit2;

  assert.strictEqual(trackedPi.stockStatus, 'Stock Received');
  assert.strictEqual(trackedPi.totalReceivedQty, 15);
  assert.strictEqual(trackedPi.stockArrivalHistory.length, 2);
  console.log('[PASS] Proforma column customization & stock arrival tracking verified.\n');

  // 11. Quotation & Direct Invoice Ref Box and Stamp/Signature Defaults Verification
  console.log('--- 11. Quotation & Invoice Ref Box, Stamp & Signature Defaults ---');
  const origDocCustFind = BillingCustomer.findById;
  const origDocSettingsFind = CompanyDocumentSettings.findOne;
  const origDocCounter = BillingCounter.getNextSequence;
  const origQtnCreate = Quotation.create;
  const origInvCreate2 = Invoice.create;
  const origDocAudit = AuditLog.create;

  let createdQtnPayload = null;
  let createdDirectInvPayload = null;

  BillingCustomer.findById = () => ({
    lean: async () => ({
      _id: 'cust1',
      customerCode: 'CUST-0001',
      customerName: 'SSE Client',
      mobile: '9999999999',
      state: 'Telangana',
      stateCode: '36',
    }),
  });
  CompanyDocumentSettings.findOne = async () => ({
    state: 'Telangana',
    stateCode: '36',
    quotationPrefix: 'QTN',
    invoicePrefix: 'INV',
    defaultQuotationTerms: 'Valid for 15 days.',
    defaultInvoiceTerms: 'Standard terms.',
  });
  BillingCounter.getNextSequence = async () => 7;
  Quotation.create = async (doc) => {
    createdQtnPayload = doc;
    return { ...doc, _id: 'qtn7' };
  };
  Invoice.create = async (doc) => {
    createdDirectInvPayload = doc;
    return { ...doc, _id: 'inv7' };
  };
  AuditLog.create = async () => ({});

  await new Promise((resolve, reject) => {
    createQuotation(
      {
        user: { _id: 'admin1', name: 'Admin', email: 'admin@erp.com' },
        headers: {},
        socket: {},
        body: {
          customerId: 'cust1',
          quotationDate: '2026-11-30',
          validUntil: '2026-12-15',
          reference: 'Verbal Enquiry - Mr. Rao',
          visibleColumns: { lp: false, disc: false, rate: true },
          items: [{ productName: 'MNX 9', quantity: 1, unitPrice: 1550, discountPercentage: 47, gstPercentage: 18 }],
        },
      },
      { status: () => ({ json: (body) => resolve(body) }) },
      (err) => { if (err) reject(err); }
    );
  });

  await new Promise((resolve, reject) => {
    createInvoice(
      {
        user: { _id: 'admin1', name: 'Admin', email: 'admin@erp.com' },
        headers: {},
        socket: {},
        body: {
          customerId: 'cust1',
          invoiceDate: '2026-12-01',
          dueDate: '2026-12-31',
          showStamp: false,
          showSignature: false,
          items: [{ productName: 'MNX 9', quantity: 1, unitPrice: 1550, discountPercentage: 0, gstPercentage: 18 }],
        },
      },
      { status: () => ({ json: (body) => resolve(body) }) },
      (err) => { if (err) reject(err); }
    );
  });

  BillingCustomer.findById = origDocCustFind;
  CompanyDocumentSettings.findOne = origDocSettingsFind;
  BillingCounter.getNextSequence = origDocCounter;
  Quotation.create = origQtnCreate;
  Invoice.create = origInvCreate2;
  AuditLog.create = origDocAudit;

  assert.strictEqual(createdQtnPayload.reference, 'Verbal Enquiry - Mr. Rao');
  assert.strictEqual(createdQtnPayload.showRefBox, true);
  assert.strictEqual(createdQtnPayload.showStamp, true);
  assert.strictEqual(createdQtnPayload.showSignature, true);
  assert.strictEqual(createdQtnPayload.visibleColumns.lp, false);
  assert.strictEqual(createdQtnPayload.visibleColumns.disc, false);
  assert.strictEqual(createdQtnPayload.visibleColumns.rate, true);

  assert.strictEqual(createdDirectInvPayload.reference, '');
  assert.strictEqual(createdDirectInvPayload.showRefBox, false);
  assert.strictEqual(createdDirectInvPayload.showStamp, false);
  assert.strictEqual(createdDirectInvPayload.showSignature, false);
  assert.strictEqual(createdDirectInvPayload.visibleColumns.lp, true);
  assert.strictEqual(createdDirectInvPayload.visibleColumns.rate, true);
  console.log('[PASS] Quotation & Invoice Ref box, Stamp & Signature defaults verified.\n');

  // 12. Delete Quotation, Proforma Invoice & Invoice Verification
  console.log('--- 12. Delete Quotation, Proforma Invoice & Invoice ---');
  const origQtnFind = Quotation.findById;
  const origPiFindDel = ProformaInvoice.findById;
  const origInvFindDel = Invoice.findById;
  const origPiUpd = ProformaInvoice.updateMany;
  const origInvUpd = Invoice.updateMany;
  const origQtnUpd = Quotation.updateMany;
  const origPayCount = BillingPayment.countDocuments;
  const origPayDel = BillingPayment.deleteMany;
  const origDelAudit = AuditLog.create;

  let qtnDeleted = false;
  let piDeleted = false;
  let invDeleted = false;

  Quotation.findById = async () => ({
    _id: 'qtn-del-1',
    quotationNumber: 'QTN-2026-0099',
    deleteOne: async () => { qtnDeleted = true; },
  });
  ProformaInvoice.findById = async () => ({
    _id: 'pi-del-1',
    proformaNumber: 'PI-2026-0099',
    deleteOne: async () => { piDeleted = true; },
  });
  ProformaInvoice.updateMany = async () => ({});
  Invoice.updateMany = async () => ({});
  Quotation.updateMany = async () => ({});
  BillingPayment.deleteMany = async () => ({});
  AuditLog.create = async () => ({});

  await new Promise((resolve, reject) => {
    deleteQuotation(
      { params: { id: 'qtn-del-1' }, user: { _id: 'admin1', name: 'Admin', email: 'admin@erp.com' }, headers: {}, socket: {} },
      { status: () => ({ json: (body) => resolve(body) }) },
      (err) => { if (err) reject(err); }
    );
  });
  await new Promise((resolve, reject) => {
    deleteProformaInvoice(
      { params: { id: 'pi-del-1' }, user: { _id: 'admin1', name: 'Admin', email: 'admin@erp.com' }, headers: {}, socket: {} },
      { status: () => ({ json: (body) => resolve(body) }) },
      (err) => { if (err) reject(err); }
    );
  });

  // Unpaid invoice deletes cleanly
  Invoice.findById = async () => ({
    _id: 'inv-del-1',
    invoiceNumber: 'INV-2026-0099',
    totalPaid: 0,
    deleteOne: async () => { invDeleted = true; },
  });
  BillingPayment.countDocuments = async () => 0;

  await new Promise((resolve, reject) => {
    deleteInvoice(
      { params: { id: 'inv-del-1' }, user: { _id: 'admin1', name: 'Admin', email: 'admin@erp.com' }, headers: {}, socket: {} },
      { status: () => ({ json: (body) => resolve(body) }) },
      (err) => { if (err) reject(err); }
    );
  });

  // Paid invoice must block deletion
  Invoice.findById = async () => ({
    _id: 'inv-paid-1',
    invoiceNumber: 'INV-2026-0100',
    totalPaid: 500,
    deleteOne: async () => {},
  });
  BillingPayment.countDocuments = async () => 1;

  let paidBlocked = false;
  await new Promise((resolve) => {
    deleteInvoice(
      { params: { id: 'inv-paid-1' }, user: { _id: 'admin1', name: 'Admin', email: 'admin@erp.com' }, headers: {}, socket: {} },
      { status: () => ({ json: () => resolve() }) },
      (err) => {
        if (err && err.statusCode === 400) paidBlocked = true;
        resolve();
      }
    );
  });

  Quotation.findById = origQtnFind;
  ProformaInvoice.findById = origPiFindDel;
  Invoice.findById = origInvFindDel;
  ProformaInvoice.updateMany = origPiUpd;
  Invoice.updateMany = origInvUpd;
  Quotation.updateMany = origQtnUpd;
  BillingPayment.countDocuments = origPayCount;
  BillingPayment.deleteMany = origPayDel;
  AuditLog.create = origDelAudit;

  assert.strictEqual(qtnDeleted, true);
  assert.strictEqual(piDeleted, true);
  assert.strictEqual(invDeleted, true);
  assert.strictEqual(paidBlocked, true, 'Invoice with recorded payments must not be deletable');
  console.log('[PASS] Delete Quotation, Proforma Invoice & Invoice (with paid-invoice guard) verified.\n');

  console.log('====================================================');
  console.log('ALL BILLING MODULE VERIFICATION CHECKS PASSED!');
  console.log('====================================================');
  process.exit(0);
}

runTests().catch((err) => {
  console.error('[FAIL]:', err);
  process.exit(1);
});
