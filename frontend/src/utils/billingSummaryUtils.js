const round2 = (n) => Math.round(((Number(n) || 0) + Number.EPSILON) * 100) / 100;

/**
 * Compute live document summary fields for both:
 * - WITH_GST (standard pre-GST gross, discounts, taxable, totalGst)
 * - WITHOUT_GST (GST folded into Gross Subtotal, discounts, and charges)
 */
export const calculateLiveDocSummary = ({
  items = [],
  pricingMode = 'TAX_EXCLUSIVE',
  additionalDiscountPercentage = 0,
  additionalCharges = {},
}) => {
  let gross = 0;
  let itemDisc = 0;
  let grossWithGst = 0;
  let sumNetBeforeAddDiscIncl = 0;
  let baseTaxable = 0;
  let totalWantedQty = 0;

  const pre = items.map((it) => {
    const q = Number(it.quantity) || 0;
    totalWantedQty += q;
    const p = Number(it.unitPrice) || 0;
    const d = Math.max(0, Math.min(100, Number(it.discountPercentage) || 0));
    const g = Math.max(0, Math.min(100, Number(it.gstPercentage) || 0));

    let gAmt = 0;
    let dAmt = 0;
    let tAmt = 0;
    let gIncl = 0;
    let netBeforeAddDiscIncl = 0;

    if (pricingMode === 'TAX_INCLUSIVE') {
      const gi = round2(q * p);
      const di = round2((gi * d) / 100);
      const ni = round2(gi - di);
      tAmt = round2(ni / (1 + g / 100));
      gAmt = round2(gi / (1 + g / 100));
      dAmt = round2(Math.max(0, gAmt - tAmt));
      gIncl = gi;
      netBeforeAddDiscIncl = ni;
    } else {
      gAmt = round2(q * p);
      dAmt = round2((gAmt * d) / 100);
      tAmt = round2(Math.max(0, gAmt - dAmt));
      gIncl = round2(gAmt + round2((gAmt * g) / 100));
      netBeforeAddDiscIncl = round2(tAmt + round2((tAmt * g) / 100));
    }

    gross = round2(gross + gAmt);
    itemDisc = round2(itemDisc + dAmt);
    grossWithGst = round2(grossWithGst + gIncl);
    sumNetBeforeAddDiscIncl = round2(sumNetBeforeAddDiscIncl + netBeforeAddDiscIncl);
    baseTaxable = round2(baseTaxable + tAmt);
    return { g, tAmt };
  });

  const itemDiscWithGst = round2(Math.max(0, grossWithGst - sumNetBeforeAddDiscIncl));

  const addDiscPct = Math.max(0, Math.min(100, Number(additionalDiscountPercentage) || 0));
  const addDiscAmt = round2((baseTaxable * addDiscPct) / 100);
  let taxable = 0;
  let itemsGst = 0;
  pre.forEach((it) => {
    const prop = baseTaxable > 0 ? round2((it.tAmt / baseTaxable) * addDiscAmt) : 0;
    const netTax = round2(Math.max(0, it.tAmt - prop));
    const gst = round2((netTax * it.g) / 100);
    taxable = round2(taxable + netTax);
    itemsGst = round2(itemsGst + gst);
  });

  const afterAddDiscIncl = round2(taxable + itemsGst);
  const addDiscWithGst = round2(Math.max(0, sumNetBeforeAddDiscIncl - afterAddDiscIncl));

  const addChg = round2(
    (Number(additionalCharges?.transportation) || 0) +
      (Number(additionalCharges?.labour) || 0) +
      (Number(additionalCharges?.packaging) || 0) +
      (Number(additionalCharges?.other) || 0)
  );
  const chgGst = round2((addChg * (Number(additionalCharges?.gstPercentage) || 0)) / 100);
  const totalGst = round2(itemsGst + chgGst);
  const addChgWithGst = round2(addChg + chgGst);

  const raw = round2(taxable + totalGst + addChg);
  const grandTotal = Math.round(raw);
  const roundOff = round2(grandTotal - raw);

  return {
    // WITH_GST fields
    gross,
    itemDisc,
    addDiscAmt,
    taxable,
    totalGst,
    addChg,
    // WITHOUT_GST fields
    grossWithGst,
    itemDiscWithGst,
    addDiscWithGst,
    addChgWithGst,
    // Shared
    roundOff,
    grandTotal,
    totalWantedQty: Math.round((totalWantedQty + Number.EPSILON) * 1000) / 1000,
  };
};

/**
 * Compute GST-inclusive summary figures from a saved Quotation / Proforma / Invoice document.
 */
export const getSavedDocGstInclusiveSummary = (doc = {}) => {
  const items = Array.isArray(doc.items) ? doc.items : [];
  const totalAddChg = Number(doc.totalAdditionalCharges) || 0;
  const chgGstPct = Number(doc.additionalCharges?.gstPercentage) || 0;
  const chargesGst = round2((totalAddChg * chgGstPct) / 100);
  const addChgWithGst = round2(totalAddChg + chargesGst);

  const totalTaxable = Number(doc.totalTaxableAmount) || 0;
  const totalGst = Number(doc.totalGst) || 0;
  const afterItemsIncl = round2(totalTaxable + totalGst - chargesGst);

  const hasDiscounts =
    Number(doc.totalItemDiscount || 0) > 0 || Number(doc.additionalDiscountAmount || 0) > 0;

  let grossWithGst = afterItemsIncl;
  let itemDiscWithGst = 0;
  let addDiscWithGst = 0;

  if (hasDiscounts && items.length > 0) {
    let gSum = 0;
    let netBeforeAddDiscSum = 0;
    items.forEach((it) => {
      const gPct = Number(it.gstPercentage) || 0;
      const grossPre = Number(it.grossAmount) || 0;
      const discPre = Number(it.discountAmount) || 0;
      const netPre = Math.max(0, grossPre - discPre);
      gSum = round2(gSum + grossPre + round2((grossPre * gPct) / 100));
      netBeforeAddDiscSum = round2(netBeforeAddDiscSum + netPre + round2((netPre * gPct) / 100));
    });
    grossWithGst = gSum;
    itemDiscWithGst = round2(Math.max(0, grossWithGst - netBeforeAddDiscSum));
    addDiscWithGst = round2(Math.max(0, netBeforeAddDiscSum - afterItemsIncl));
  }

  return {
    grossWithGst,
    itemDiscWithGst,
    addDiscWithGst,
    addChgWithGst,
    roundOff: Number(doc.roundOff) || 0,
    grandTotal: Number(doc.grandTotal) || 0,
  };
};
