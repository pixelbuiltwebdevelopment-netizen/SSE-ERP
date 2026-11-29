/**
 * Billing & Commercial Management - Calculation & Pricing Rules Engine
 * Handles decimal precision, Indian GST (CGST+SGST / IGST), tax-inclusive/exclusive modes,
 * configurable workbook pricing rules (BOM, Cable, Motor Discount, Quotation HP), and amount-in-words.
 */

const round2 = (num) => {
  const n = Number(num) || 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
};

const round4 = (num) => {
  const n = Number(num) || 0;
  return Math.round((n + Number.EPSILON) * 10000) / 10000;
};

const clampPct = (val) => {
  const n = Number(val);
  if (Number.isNaN(n) || n < 0) return 0;
  if (n > 100) return 100;
  return round4(n);
};

/**
 * Normalize discount percentage from Excel cell values.
 * E.g. 0.67 -> 67% when DECIMAL or formatted with %, whereas 67 -> 67%.
 */
const normalizeDiscountValue = (rawVal, { discountFormat = 'AUTO', hasPercentFormat = false } = {}) => {
  if (rawVal === null || rawVal === undefined || rawVal === '') {
    return { discountPercentage: 0, ambiguous: false, interpretation: 'Zero' };
  }

  let str = String(rawVal).trim();
  const hasPctSymbol = str.endsWith('%');
  str = str.replace(/[%,\s]/g, '');
  const num = Number(str);

  if (Number.isNaN(num) || num < 0) {
    return { discountPercentage: 0, ambiguous: false, invalid: true, interpretation: 'Invalid' };
  }

  if (num === 0) {
    return { discountPercentage: 0, ambiguous: false, interpretation: '0%' };
  }

  if (hasPctSymbol || hasPercentFormat) {
    // In Excel, a cell formatted as 67% stores numeric value 0.67
    if (num > 0 && num <= 1 && !hasPctSymbol) {
      return {
        discountPercentage: round4(num * 100),
        ambiguous: false,
        interpretation: `${round4(num * 100)}% (from Excel % format)`,
      };
    }
    return {
      discountPercentage: clampPct(num),
      ambiguous: false,
      interpretation: `${clampPct(num)}%`,
    };
  }

  if (discountFormat === 'DECIMAL') {
    const pct = num <= 1 ? round4(num * 100) : clampPct(num);
    return { discountPercentage: pct, ambiguous: false, interpretation: `${pct}% (Decimal rule)` };
  }

  if (discountFormat === 'PERCENTAGE') {
    return { discountPercentage: clampPct(num), ambiguous: false, interpretation: `${clampPct(num)}% (Percentage rule)` };
  }

  // AUTO mode: 0 < num <= 1 without % formatting is ambiguous (could be 0.67% or 67%)
  if (num > 0 && num <= 1) {
    const suggested = round4(num * 100);
    return {
      discountPercentage: suggested,
      ambiguous: true,
      interpretation: `Raw ${num} interpreted as ${suggested}% (Confirm Decimal vs Percentage)`,
    };
  }

  return {
    discountPercentage: clampPct(num),
    ambiguous: false,
    interpretation: `${clampPct(num)}%`,
  };
};

/**
 * Application-side pricing calculation for a product row based on configurable rule type.
 */
const calculateProductPricing = ({
  pricingRuleType = 'STANDARD',
  listPrice = 0,
  quantity = 1,
  discountPercentage = 0,
  gstPercentage = 18,
  purchasePrice = 0,
  pricingConfig = {},
  metadata = {},
}) => {
  const lp = Math.max(0, Number(listPrice) || 0);
  const qty = Math.max(0, Number(quantity) || 1);
  const gstPct = clampPct(gstPercentage ?? pricingConfig?.defaultGstPercentage ?? 18);
  let effDiscountPct = clampPct(discountPercentage);

  // Motor frame-size-based discount rule lookup
  if (pricingRuleType === 'MOTOR_DISCOUNT' && metadata?.frameSize && Array.isArray(pricingConfig?.motorFrameDiscounts)) {
    const frameKey = String(metadata.frameSize).trim().toLowerCase();
    const matchedRule = pricingConfig.motorFrameDiscounts.find(
      (r) => String(r.frameSize || '').trim().toLowerCase() === frameKey
    );
    if (matchedRule && matchedRule.discountPercentage !== undefined) {
      effDiscountPct = clampPct(matchedRule.discountPercentage);
    }
  }

  const discountAmount = round2((lp * effDiscountPct) / 100);
  const afterDiscount = round2(Math.max(0, lp - discountAmount));

  let additionalChargePct = 0;
  let additionalChargeAmount = 0;
  let netRate = afterDiscount;

  if (pricingRuleType === 'CABLE') {
    additionalChargePct = Number(
      metadata?.additionalChargePct ?? pricingConfig?.cableAdditionalChargePct ?? 0
    ) || 0;
    additionalChargeAmount = round2((afterDiscount * additionalChargePct) / 100);
    netRate = round2(afterDiscount + additionalChargeAmount);
  }

  const sellingPrice = round2(netRate);
  const gstAmountPerUnit = round2((sellingPrice * gstPct) / 100);
  const finalUnitPrice = round2(sellingPrice + gstAmountPerUnit);
  const lineTotalBeforeGst = round2(sellingPrice * qty);
  const lineTotalWithGst = round2(finalUnitPrice * qty);

  return {
    pricingRuleType,
    listPrice: round2(lp),
    purchasePrice: round2(Math.max(0, Number(purchasePrice) || 0)),
    discountPercentage: effDiscountPct,
    discountAmount,
    afterDiscount,
    additionalChargePct,
    additionalChargeAmount,
    netRate,
    sellingPrice,
    gstPercentage: gstPct,
    gstAmountPerUnit,
    finalUnitPrice,
    lineTotalBeforeGst,
    lineTotalWithGst,
  };
};

/**
 * Convert a numeric amount to Indian Rupees in Words (Lakhs / Crores).
 */
const numberToIndianWords = (amount) => {
  const num = round2(amount);
  if (num === 0) return 'Rupees Zero Only';

  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const twoDigits = (n) => {
    if (n < 20) return ones[n];
    return tens[Math.floor(n / 10)] + (n % 10 ? ' ' + ones[n % 10] : '');
  };

  const threeDigits = (n) => {
    if (n === 0) return '';
    if (n < 100) return twoDigits(n);
    return ones[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' + twoDigits(n % 100) : '');
  };

  const convertWhole = (n) => {
    if (n === 0) return '';
    let result = '';
    const crore = Math.floor(n / 10000000);
    n %= 10000000;
    const lakh = Math.floor(n / 100000);
    n %= 100000;
    const thousand = Math.floor(n / 1000);
    n %= 1000;

    if (crore) result += convertWhole(crore) + ' Crore ';
    if (lakh) result += twoDigits(lakh) + ' Lakh ';
    if (thousand) result += twoDigits(thousand) + ' Thousand ';
    if (n) result += threeDigits(n);
    return result.trim();
  };

  const wholePart = Math.floor(num);
  const paisePart = Math.round((num - wholePart) * 100);

  let words = `Rupees ${convertWhole(wholePart) || 'Zero'}`;
  if (paisePart > 0) {
    words += ` and Paise ${twoDigits(paisePart)}`;
  }
  return `${words} Only`;
};

/**
 * Determine GST split type (CGST+SGST for intra-state vs IGST for inter-state).
 */
const resolveTaxType = ({ supplierStateCode, supplierState, placeOfSupplyStateCode, placeOfSupplyState, requestedTaxType }) => {
  if (supplierStateCode && placeOfSupplyStateCode) {
    return String(supplierStateCode).trim() === String(placeOfSupplyStateCode).trim()
      ? 'CGST_SGST'
      : 'IGST';
  }
  if (supplierState && placeOfSupplyState) {
    return String(supplierState).trim().toLowerCase() === String(placeOfSupplyState).trim().toLowerCase()
      ? 'CGST_SGST'
      : 'IGST';
  }
  return requestedTaxType === 'IGST' ? 'IGST' : 'CGST_SGST';
};

/**
 * Authoritative backend calculation for Quotation and Invoice totals.
 */
const calculateDocumentTotals = ({
  items = [],
  pricingMode = 'TAX_EXCLUSIVE',
  taxType = 'CGST_SGST',
  supplierStateCode = '',
  supplierState = '',
  placeOfSupplyStateCode = '',
  placeOfSupplyState = '',
  additionalDiscountPercentage = 0,
  additionalCharges = {},
  applyRoundOff = true,
}) => {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('At least one line item is required');
  }

  const effectiveTaxType = resolveTaxType({
    supplierStateCode,
    supplierState,
    placeOfSupplyStateCode,
    placeOfSupplyState,
    requestedTaxType: taxType,
  });

  const addDiscPct = clampPct(additionalDiscountPercentage);

  let subtotalGross = 0;
  let totalItemDiscount = 0;
  let itemsTaxableSum = 0;

  const preCalculated = items.map((item) => {
    const qty = Number(item.quantity);
    const unitPrice = Number(item.unitPrice);
    if (Number.isNaN(qty) || qty <= 0) {
      throw new Error(`Invalid quantity for item "${item.productName || 'Unknown'}"`);
    }
    if (Number.isNaN(unitPrice) || unitPrice < 0) {
      throw new Error(`Invalid unit price for item "${item.productName || 'Unknown'}"`);
    }

    const discPct = clampPct(item.discountPercentage || 0);
    const gstPct = clampPct(item.gstPercentage ?? 18);

    let grossAmount = 0;
    let discountAmount = 0;
    let taxableAmount = 0;

    if (pricingMode === 'TAX_INCLUSIVE') {
      const grossIncl = round2(qty * unitPrice);
      const discIncl = round2((grossIncl * discPct) / 100);
      const netIncl = round2(grossIncl - discIncl);
      taxableAmount = round2(netIncl / (1 + gstPct / 100));
      grossAmount = round2(grossIncl / (1 + gstPct / 100));
      discountAmount = round2(Math.max(0, grossAmount - taxableAmount));
    } else {
      grossAmount = round2(qty * unitPrice);
      discountAmount = round2((grossAmount * discPct) / 100);
      taxableAmount = round2(Math.max(0, grossAmount - discountAmount));
    }

    subtotalGross = round2(subtotalGross + grossAmount);
    totalItemDiscount = round2(totalItemDiscount + discountAmount);
    itemsTaxableSum = round2(itemsTaxableSum + taxableAmount);

    return {
      ...item,
      quantity: round4(qty),
      unitPrice: round2(unitPrice),
      discountPercentage: discPct,
      gstPercentage: gstPct,
      grossAmount,
      discountAmount,
      baseTaxableAmount: taxableAmount,
    };
  });

  // Apply authorized document-level additional discount proportionally before GST
  const additionalDiscountAmount = round2((itemsTaxableSum * addDiscPct) / 100);

  let totalTaxableAmount = 0;
  let totalCgst = 0;
  let totalSgst = 0;
  let totalIgst = 0;
  let totalGst = 0;

  const calculatedItems = preCalculated.map((item) => {
    const proportionalAddDisc =
      itemsTaxableSum > 0
        ? round2((item.baseTaxableAmount / itemsTaxableSum) * additionalDiscountAmount)
        : 0;
    const taxableAmount = round2(Math.max(0, item.baseTaxableAmount - proportionalAddDisc));
    const gstAmount = round2((taxableAmount * item.gstPercentage) / 100);

    let cgstPercentage = 0;
    let sgstPercentage = 0;
    let igstPercentage = 0;
    let cgstAmount = 0;
    let sgstAmount = 0;
    let igstAmount = 0;

    if (effectiveTaxType === 'CGST_SGST') {
      cgstPercentage = round4(item.gstPercentage / 2);
      sgstPercentage = round4(item.gstPercentage / 2);
      cgstAmount = round2(gstAmount / 2);
      sgstAmount = round2(gstAmount - cgstAmount);
    } else {
      igstPercentage = item.gstPercentage;
      igstAmount = gstAmount;
    }

    const lineTotal = round2(taxableAmount + gstAmount);

    totalTaxableAmount = round2(totalTaxableAmount + taxableAmount);
    totalCgst = round2(totalCgst + cgstAmount);
    totalSgst = round2(totalSgst + sgstAmount);
    totalIgst = round2(totalIgst + igstAmount);
    totalGst = round2(totalGst + gstAmount);

    const { baseTaxableAmount, ...cleanItem } = item;
    return {
      ...cleanItem,
      taxableAmount,
      cgstPercentage,
      sgstPercentage,
      igstPercentage,
      cgstAmount,
      sgstAmount,
      igstAmount,
      gstAmount,
      lineTotal,
    };
  });

  // Additional Charges (Transportation, Labour, Packaging, Other)
  const transport = round2(Math.max(0, Number(additionalCharges?.transportation) || 0));
  const labour = round2(Math.max(0, Number(additionalCharges?.labour) || 0));
  const packaging = round2(Math.max(0, Number(additionalCharges?.packaging) || 0));
  const other = round2(Math.max(0, Number(additionalCharges?.other) || 0));
  const chargesGstPct = clampPct(additionalCharges?.gstPercentage || 0);
  const totalAdditionalCharges = round2(transport + labour + packaging + other);
  const chargesGst = round2((totalAdditionalCharges * chargesGstPct) / 100);

  if (chargesGst > 0) {
    if (effectiveTaxType === 'CGST_SGST') {
      const cCgst = round2(chargesGst / 2);
      const cSgst = round2(chargesGst - cCgst);
      totalCgst = round2(totalCgst + cCgst);
      totalSgst = round2(totalSgst + cSgst);
    } else {
      totalIgst = round2(totalIgst + chargesGst);
    }
    totalGst = round2(totalGst + chargesGst);
  }

  const rawGrandTotal = round2(totalTaxableAmount + totalGst + totalAdditionalCharges);
  const finalTotal = applyRoundOff ? Math.round(rawGrandTotal) : rawGrandTotal;
  const roundOff = round2(finalTotal - rawGrandTotal);
  const amountInWords = numberToIndianWords(finalTotal);

  return {
    taxType: effectiveTaxType,
    items: calculatedItems,
    additionalDiscountPercentage: addDiscPct,
    additionalDiscountAmount,
    additionalCharges: {
      transportation: transport,
      labour,
      packaging,
      other,
      description: String(additionalCharges?.description || '').trim(),
      gstPercentage: chargesGstPct,
    },
    subtotalGross,
    totalItemDiscount,
    totalTaxableAmount,
    totalCgst,
    totalSgst,
    totalIgst,
    totalGst,
    totalAdditionalCharges,
    roundOff,
    grandTotal: finalTotal,
    amountInWords,
  };
};

module.exports = {
  round2,
  round4,
  clampPct,
  normalizeDiscountValue,
  calculateProductPricing,
  numberToIndianWords,
  resolveTaxType,
  calculateDocumentTotals,
};
