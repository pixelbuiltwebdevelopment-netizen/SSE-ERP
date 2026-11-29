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
const Invoice = require('../models/Invoice');
const BillingPayment = require('../models/BillingPayment');
const { getCustomerLedger } = require('../controllers/billingCommercialController');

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

  console.log('====================================================');
  console.log('ALL BILLING MODULE VERIFICATION CHECKS PASSED!');
  console.log('====================================================');
  process.exit(0);
}

runTests().catch((err) => {
  console.error('[FAIL]:', err);
  process.exit(1);
});
