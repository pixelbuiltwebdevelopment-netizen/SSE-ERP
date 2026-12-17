const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const ApiResponse = require('../utils/ApiResponse');
const BillingCounter = require('../models/BillingCounter');
const BillingCustomer = require('../models/BillingCustomer');
const BillingProduct = require('../models/BillingProduct');
const PriceList = require('../models/PriceList');
const PriceListItem = require('../models/PriceListItem');
const Quotation = require('../models/Quotation');
const ProformaInvoice = require('../models/ProformaInvoice');
const Invoice = require('../models/Invoice');
const BillingPayment = require('../models/BillingPayment');
const CompanyDocumentSettings = require('../models/CompanyDocumentSettings');
const Company = require('../models/Company');
const { logActivity } = require('../services/auditService');
const { uploadFile } = require('../services/cloudinaryService');
const { calculateDocumentTotals, round2 } = require('../services/billingCalculationService');

const generateCode = async (counterKey, prefix, pad = 4) => {
  const seq = await BillingCounter.getNextSequence(counterKey);
  return `${prefix}-${String(seq).padStart(pad, '0')}`;
};

const normalizeBillType = (val) => (val === 'WITHOUT_GST' ? 'WITHOUT_GST' : 'WITH_GST');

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

const sanitizeVisibleColumns = (cols = {}) => ({
  brandCat: cols.brandCat !== undefined ? Boolean(cols.brandCat) : DEFAULT_VISIBLE_COLUMNS.brandCat,
  hsn: cols.hsn !== undefined ? Boolean(cols.hsn) : DEFAULT_VISIBLE_COLUMNS.hsn,
  qty: cols.qty !== undefined ? Boolean(cols.qty) : DEFAULT_VISIBLE_COLUMNS.qty,
  unit: cols.unit !== undefined ? Boolean(cols.unit) : DEFAULT_VISIBLE_COLUMNS.unit,
  lp:
    cols.lp !== undefined
      ? Boolean(cols.lp)
      : cols.rate !== undefined
      ? Boolean(cols.rate)
      : DEFAULT_VISIBLE_COLUMNS.lp,
  disc: cols.disc !== undefined ? Boolean(cols.disc) : DEFAULT_VISIBLE_COLUMNS.disc,
  rate: cols.rate !== undefined ? Boolean(cols.rate) : DEFAULT_VISIBLE_COLUMNS.rate,
  gst: cols.gst !== undefined ? Boolean(cols.gst) : DEFAULT_VISIBLE_COLUMNS.gst,
  lineTotal: cols.lineTotal !== undefined ? Boolean(cols.lineTotal) : DEFAULT_VISIBLE_COLUMNS.lineTotal,
});

const normalizeDocumentDisplayOptions = (body = {}, fallback = {}) => {
  const reference =
    body.reference !== undefined
      ? String(body.reference || '').trim()
      : String(fallback.reference || '').trim();
  const showRefBox =
    body.showRefBox !== undefined
      ? Boolean(body.showRefBox)
      : body.reference !== undefined
      ? Boolean(reference)
      : fallback.showRefBox !== undefined
      ? Boolean(fallback.showRefBox)
      : Boolean(reference);
  const showStamp =
    body.showStamp !== undefined
      ? Boolean(body.showStamp)
      : fallback.showStamp !== undefined
      ? Boolean(fallback.showStamp)
      : true;
  const showSignature =
    body.showSignature !== undefined
      ? Boolean(body.showSignature)
      : fallback.showSignature !== undefined
      ? Boolean(fallback.showSignature)
      : true;
  return { reference, showRefBox, showStamp, showSignature };
};

const getOrCreateSettings = async () => {
  let settings = await CompanyDocumentSettings.findOne({ settingsKey: 'PRIMARY' });
  if (!settings) {
    settings = await CompanyDocumentSettings.create({ settingsKey: 'PRIMARY' });
    return settings;
  }

  // Backfill empty company/bank/dispatch defaults on existing PRIMARY settings document
  if (typeof settings.save === 'function') {
    let dirty = false;
    if (!settings.companyLegalName || settings.companyLegalName === 'Satya Sai Electricals') {
      settings.companyLegalName = 'SRI SATYA SAI ELECTRICAL';
      dirty = true;
    }
    if (!settings.logoUrl || settings.logoUrl === '/logo.png') {
      settings.logoUrl = '/sse-logo-orange.png';
      dirty = true;
    }
    if (!settings.authorizedSignatoryName || settings.authorizedSignatoryName === 'Authorized Signatory') {
      settings.authorizedSignatoryName = 'D.VENKATA LAKSHMI';
      dirty = true;
    }
    if (!settings.authorizedSignatoryDesignation) {
      settings.authorizedSignatoryDesignation = 'Authorized Signatory';
      dirty = true;
    }
    if (!settings.stampText) {
      settings.stampText = 'Satya Sai Electricals Miryalaguda';
      dirty = true;
    }
    if (settings.showStampOnQuotation === undefined) {
      settings.showStampOnQuotation = true;
      dirty = true;
    }
    if ((settings.stampDefaultsVersion || 0) < 2) {
      settings.showStampOnQuotation = true;
      settings.showStampOnProforma = true;
      settings.showStampOnInvoice = true;
      settings.stampDefaultsVersion = 2;
      dirty = true;
    }
    const topDefaults = {
      registeredAddress: 'Sy.No.210, Bypass Road, Miryalaguda, Nalgonda, TELANGANA, 508207',
      branchAddress: 'Sy.No.210 Bypass Road, Miryalaguda, Nalgonda, TELANGANA, 508207',
      state: 'Telangana',
      stateCode: '36',
      pinCode: '508207',
      phone: '+91 7382356999, 7382357999',
      email: 'satyasaielectricals@gmail.com',
      gstin: '36CTTPD4652H1ZD',
      pan: 'CTTPD4652H',
    };
    Object.entries(topDefaults).forEach(([k, v]) => {
      if (!settings[k]) {
        settings[k] = v;
        dirty = true;
      }
    });
    const bank = settings.bankDetails || {};
    const bankDefaults = {
      bankName: 'HDFC BANK',
      accountName: 'SRI SATYA SAI ELECTRICAL',
      accountNumber: '50200070191524',
      ifscCode: 'HDFC0002081',
      branch: 'MIRYALGUDA',
    };
    Object.entries(bankDefaults).forEach(([k, v]) => {
      if (!bank[k]) {
        bank[k] = v;
        dirty = true;
      }
    });
    settings.bankDetails = bank;
    if (dirty) {
      await settings.save();
    }
  }
  return settings;
};

const buildCustomerSnapshot = (c, overrideBillingAddress = '') => {
  const trimmedAddr = typeof overrideBillingAddress === 'string' ? overrideBillingAddress.trim() : '';
  const billingAddress = trimmedAddr || c.billingAddress || '';
  return {
    customerCode: c.customerCode || '',
    customerName: c.customerName || '',
    contactPerson: c.contactPerson || '',
    mobile: c.mobile || '',
    email: c.email || '',
    gstin: c.gstin || '',
    pan: c.pan || '',
    billingAddress,
    shippingAddress: c.shippingAddress || billingAddress || '',
    state: c.state || '',
    stateCode: c.stateCode || '',
    pinCode: c.pinCode || '',
    customerType: c.customerType || 'B2B',
  };
};

const syncEmptyCustomerBillingAddress = async (customer, overrideBillingAddress) => {
  const trimmed = typeof overrideBillingAddress === 'string' ? overrideBillingAddress.trim() : '';
  if (trimmed && !customer.billingAddress && customer._id && typeof BillingCustomer.updateOne === 'function') {
    await BillingCustomer.updateOne(
      { _id: customer._id },
      {
        $set: {
          billingAddress: trimmed,
          ...(customer.shippingAddress ? {} : { shippingAddress: trimmed }),
        },
      }
    );
  }
};

// Helper to enrich items from catalogue & price list on backend
const resolveItemsAndPrices = async (rawItems = [], priceListId = null) => {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new Error('At least one line item is required');
  }

  let priceMap = new Map();
  if (priceListId) {
    const plItems = await PriceListItem.find({ priceListId, isActive: true }).lean();
    priceMap = new Map(plItems.map((i) => [String(i.productId), i]));
  }

  const productIds = rawItems.map((i) => i.productId).filter(Boolean);
  const products = productIds.length
    ? await BillingProduct.find({ _id: { $in: productIds } }).lean()
    : [];
  const prodMap = new Map(products.map((p) => [String(p._id), p]));

  return rawItems.map((item) => {
    const prod = item.productId ? prodMap.get(String(item.productId)) : null;
    const plEntry = item.productId && priceMap.has(String(item.productId))
      ? priceMap.get(String(item.productId))
      : null;

    const catalogueListPrice = plEntry ? plEntry.listPrice : (prod ? prod.listPrice : Number(item.unitPrice) || 0);
    const catalogueSellingPrice = plEntry ? plEntry.sellingPrice : (prod ? prod.sellingPrice : Number(item.unitPrice) || 0);
    const unitPrice = item.isPriceOverridden && item.unitPrice !== undefined
      ? Number(item.unitPrice)
      : (item.unitPrice !== undefined ? Number(item.unitPrice) : catalogueListPrice);
    const matchesCataloguePrice =
      Math.abs(unitPrice - catalogueListPrice) <= 0.01 ||
      Math.abs(unitPrice - catalogueSellingPrice) <= 0.01;

    return {
      productId: prod?._id || item.productId || null,
      productCode: item.productCode || prod?.productCode || '',
      productName: item.productName || prod?.productName || 'Item',
      description: item.description ?? prod?.description ?? '',
      hsnCode: item.hsnCode ?? prod?.hsnCode ?? '',
      brand: item.brand ?? prod?.brandName ?? '',
      catalogueNumber: item.catalogueNumber ?? prod?.catalogueNumber ?? '',
      quantity: Number(item.quantity) || 1,
      unit: item.unit || prod?.unit || 'Nos',
      unitPrice,
      originalListPrice: catalogueListPrice,
      isPriceOverridden: Boolean(item.isPriceOverridden || (prod && !matchesCataloguePrice)),
      discountPercentage: Number(item.discountPercentage ?? 0),
      gstPercentage: item.gstPercentage !== undefined ? Number(item.gstPercentage) : (plEntry?.gstPercentage ?? prod?.gstPercentage ?? 18),
    };
  });
};

// ============================================================================
// CUSTOMERS MANAGEMENT
// ============================================================================

const getCustomers = asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const skip = (page - 1) * limit;
  const { search = '', customerType = '', partyType = '', isActive } = req.query;

  const filter = {};
  const andConditions = [];
  if (customerType) filter.customerType = customerType;
  if (partyType === 'Buyer') {
    andConditions.push({ partyType: 'Buyer' });
  } else if (partyType === 'Customer') {
    andConditions.push({
      $or: [
        { partyType: 'Customer' },
        { partyType: { $exists: false } },
        { partyType: null },
      ],
    });
  }
  if (isActive !== undefined && isActive !== '') filter.isActive = isActive === 'true';

  if (search && search.trim()) {
    const regex = new RegExp(search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    andConditions.push({
      $or: [
        { customerCode: regex },
        { customerName: regex },
        { contactPerson: regex },
        { mobile: regex },
        { email: regex },
        { gstin: regex },
      ],
    });
  }

  if (andConditions.length > 0) {
    filter.$and = andConditions;
  }

  const [customers, total] = await Promise.all([
    BillingCustomer.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    BillingCustomer.countDocuments(filter),
  ]);

  res.status(200).json(
    new ApiResponse(200, {
      customers,
      pagination: { total, page, limit, pages: Math.ceil(total / limit) || 1 },
    }, 'Billing users fetched successfully')
  );
});

const getExistingCompaniesForCustomerImport = asyncHandler(async (req, res) => {
  const companies = await Company.find({ status: { $ne: 'Disabled' } })
    .select('company profileCode contactPerson contactNumber contactEmail state city addressLine1 pincode')
    .sort({ company: 1 })
    .lean();
  res.status(200).json(new ApiResponse(200, companies, 'Existing ERP companies retrieved'));
});

const createCustomer = asyncHandler(async (req, res) => {
  const {
    customerName = '',
    contactPerson = '',
    mobile = '',
    email = '',
    gstin = '',
    pan = '',
    billingAddress = '',
    shippingAddress = '',
    state = '',
    stateCode = '',
    pinCode = '',
    customerType = 'B2B',
    partyType = 'Customer',
    notes = '',
    linkedCompanyId = null,
  } = req.body;

  const trimmedName = (customerName || '').trim();
  const trimmedMobile = (mobile || '').trim();
  const trimmedEmail = (email || '').trim().toLowerCase();
  const trimmedGstin = (gstin || '').trim().toUpperCase();

  const resolvedPartyType = partyType === 'Buyer' ? 'Buyer' : 'Customer';

  // Avoid duplicate user registrations (check non-empty mobile, GSTIN, or exact name+email)
  const dupConditions = [];
  if (trimmedMobile) {
    dupConditions.push({ mobile: trimmedMobile });
  }
  if (trimmedGstin) {
    dupConditions.push({ gstin: trimmedGstin });
  }
  if (trimmedEmail && trimmedName) {
    dupConditions.push({
      email: trimmedEmail,
      customerName: new RegExp(`^${trimmedName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
    });
  }

  if (dupConditions.length > 0) {
    const existing = await BillingCustomer.findOne({ $or: dupConditions }).lean();
    if (existing) {
      throw new ApiError(
        409,
        `Duplicate billing user detected (${existing.customerCode}: ${existing.customerName}, Mobile: ${existing.mobile})`
      );
    }
  }

  const customerCode = await generateCode('CUSTOMER', 'CUST', 4);
  const customer = await BillingCustomer.create({
    customerCode,
    customerName: trimmedName,
    contactPerson: (contactPerson || '').trim(),
    mobile: trimmedMobile,
    email: trimmedEmail,
    gstin: trimmedGstin,
    pan: (pan || '').trim().toUpperCase(),
    billingAddress: (billingAddress || '').trim(),
    shippingAddress: (shippingAddress || billingAddress || '').trim(),
    state: (state || '').trim(),
    stateCode: (stateCode || '').trim(),
    pinCode: (pinCode || '').trim(),
    customerType,
    partyType: resolvedPartyType,
    notes: (notes || '').trim(),
    linkedCompanyId: linkedCompanyId || null,
    isActive: true,
    createdBy: req.user._id,
    updatedBy: req.user._id,
  });

  await logActivity({
    userId: req.user._id,
    userName: req.user.name,
    userEmail: req.user.email,
    action: 'BILLING_CUSTOMER_CREATED',
    module: 'billing',
    resourceId: customer._id.toString(),
    description: `Registered billing ${resolvedPartyType.toLowerCase()} ${customer.customerCode} (${customer.customerName})`,
    req,
  });

  res.status(201).json(new ApiResponse(201, customer, `${resolvedPartyType} registered successfully`));
});

const updateCustomer = asyncHandler(async (req, res) => {
  const customer = await BillingCustomer.findById(req.params.id);
  if (!customer) throw new ApiError(404, 'Billing user not found');

  const allowed = [
    'customerName', 'contactPerson', 'mobile', 'email', 'gstin', 'pan',
    'billingAddress', 'shippingAddress', 'state', 'stateCode', 'pinCode',
    'customerType', 'partyType', 'notes', 'isActive',
  ];
  for (const field of allowed) {
    if (req.body[field] !== undefined) {
      if (field === 'partyType') {
        customer[field] = req.body[field] === 'Buyer' ? 'Buyer' : 'Customer';
      } else {
        customer[field] = req.body[field];
      }
    }
  }
  customer.updatedBy = req.user._id;
  await customer.save();

  res.status(200).json(new ApiResponse(200, customer, 'Billing user updated successfully'));
});

// ============================================================================
// QUOTATION MANAGEMENT
// ============================================================================

const getQuotations = asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const skip = (page - 1) * limit;
  const { search = '', status = '', startDate = '', endDate = '' } = req.query;

  // Auto-mark expired quotations that are Sent/Draft and past validUntil
  await Quotation.updateMany(
    { status: { $in: ['Draft', 'Sent'] }, validUntil: { $lt: new Date() } },
    { $set: { status: 'Expired' } }
  );

  const filter = {};
  if (status) filter.status = status;
  if (startDate || endDate) {
    filter.quotationDate = {};
    if (startDate) filter.quotationDate.$gte = new Date(startDate);
    if (endDate) {
      const e = new Date(endDate);
      e.setHours(23, 59, 59, 999);
      filter.quotationDate.$lte = e;
    }
  }
  if (search && search.trim()) {
    const regex = new RegExp(search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [
      { quotationNumber: regex },
      { reference: regex },
      { 'customerSnapshot.customerName': regex },
      { 'customerSnapshot.mobile': regex },
      { 'customerSnapshot.gstin': regex },
    ];
  }

  const [quotations, total] = await Promise.all([
    Quotation.find(filter)
      .populate('customerId', 'customerCode customerName mobile gstin state')
      .populate('convertedInvoiceId', 'invoiceNumber status')
      .sort({ quotationDate: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Quotation.countDocuments(filter),
  ]);

  res.status(200).json(
    new ApiResponse(200, {
      quotations,
      pagination: { total, page, limit, pages: Math.ceil(total / limit) || 1 },
    }, 'Quotations fetched successfully')
  );
});

const getQuotationById = asyncHandler(async (req, res) => {
  const quotation = await Quotation.findById(req.params.id)
    .populate('customerId')
    .populate('priceListId', 'name priceListCode effectiveDate')
    .populate('convertedInvoiceId', 'invoiceNumber status grandTotal')
    .populate('createdBy', 'name email')
    .lean();

  if (!quotation) throw new ApiError(404, 'Quotation not found');
  res.status(200).json(new ApiResponse(200, quotation, 'Quotation details retrieved'));
});

const createQuotation = asyncHandler(async (req, res) => {
  const {
    customerId,
    customerBillingAddress = '',
    quotationDate = new Date(),
    validUntil,
    priceListId = null,
    pricingMode = 'TAX_EXCLUSIVE',
    billType = 'WITH_GST',
    taxType = 'CGST_SGST',
    items = [],
    additionalDiscountPercentage = 0,
    additionalCharges = {},
    termsAndConditions,
    notes = '',
    status = 'Draft',
  } = req.body;

  const customer = await BillingCustomer.findById(customerId).lean();
  if (!customer) throw new ApiError(404, 'Selected customer not found');

  const settings = await getOrCreateSettings();
  const priceList = priceListId ? await PriceList.findById(priceListId).lean() : null;

  const resolvedItems = await resolveItemsAndPrices(items, priceListId);
  const totals = calculateDocumentTotals({
    items: resolvedItems,
    pricingMode,
    taxType,
    supplierStateCode: settings.stateCode,
    supplierState: settings.state,
    placeOfSupplyStateCode: customer.stateCode,
    placeOfSupplyState: customer.state,
    additionalDiscountPercentage,
    additionalCharges,
  });

  const year = new Date(quotationDate).getFullYear();
  const prefix = `${settings.quotationPrefix || 'QTN'}-${year}`;
  const quotationNumber = await generateCode(`QTN_${year}`, prefix, 4);

  const qtnStatus = status === 'Sent' ? 'Sent' : 'Draft';
  const displayOpts = normalizeDocumentDisplayOptions(req.body);

  await syncEmptyCustomerBillingAddress(customer, customerBillingAddress);

  const quotation = await Quotation.create({
    quotationNumber,
    quotationDate: new Date(quotationDate),
    validUntil: validUntil ? new Date(validUntil) : new Date(Date.now() + 15 * 86400000),
    customerId: customer._id,
    customerSnapshot: buildCustomerSnapshot(customer, customerBillingAddress),
    priceListId: priceList?._id || null,
    priceListName: priceList?.name || '',
    pricingMode,
    billType: normalizeBillType(billType),
    taxType: totals.taxType,
    supplierState: settings.state,
    supplierStateCode: settings.stateCode,
    placeOfSupplyState: customer.state,
    placeOfSupplyStateCode: customer.stateCode,
    items: totals.items,
    additionalDiscountPercentage: totals.additionalDiscountPercentage,
    additionalDiscountAmount: totals.additionalDiscountAmount,
    additionalCharges: totals.additionalCharges,
    subtotalGross: totals.subtotalGross,
    totalItemDiscount: totals.totalItemDiscount,
    totalTaxableAmount: totals.totalTaxableAmount,
    totalCgst: totals.totalCgst,
    totalSgst: totals.totalSgst,
    totalIgst: totals.totalIgst,
    totalGst: totals.totalGst,
    totalAdditionalCharges: totals.totalAdditionalCharges,
    roundOff: totals.roundOff,
    grandTotal: totals.grandTotal,
    amountInWords: totals.amountInWords,
    termsAndConditions: termsAndConditions ?? settings.defaultQuotationTerms,
    notes,
    visibleColumns: sanitizeVisibleColumns(req.body.visibleColumns),
    ...displayOpts,
    status: qtnStatus,
    statusHistory: [
      {
        status: qtnStatus,
        changedBy: req.user._id,
        changedByName: req.user.name,
        remarks: 'Quotation created',
      },
    ],
    createdBy: req.user._id,
    updatedBy: req.user._id,
    finalizedBy: qtnStatus === 'Sent' ? req.user._id : null,
    finalizedAt: qtnStatus === 'Sent' ? new Date() : null,
  });

  await logActivity({
    userId: req.user._id,
    userName: req.user.name,
    userEmail: req.user.email,
    action: 'QUOTATION_CREATED',
    module: 'billing',
    resourceId: quotation._id.toString(),
    description: `Created quotation ${quotation.quotationNumber} for ${customer.customerName} (₹${quotation.grandTotal})`,
    req,
  });

  res.status(201).json(new ApiResponse(201, quotation, 'Quotation created successfully'));
});

const updateQuotation = asyncHandler(async (req, res) => {
  const quotation = await Quotation.findById(req.params.id);
  if (!quotation) throw new ApiError(404, 'Quotation not found');

  if (quotation.status === 'Converted to Invoice') {
    throw new ApiError(400, 'Converted quotations cannot be modified. Duplicate it to create a revision.');
  }

  const {
    customerId,
    customerBillingAddress,
    quotationDate,
    validUntil,
    priceListId,
    pricingMode,
    billType,
    taxType,
    items,
    additionalDiscountPercentage,
    additionalCharges,
    termsAndConditions,
    notes,
    status,
  } = req.body;

  const customer = customerId
    ? await BillingCustomer.findById(customerId).lean()
    : await BillingCustomer.findById(quotation.customerId).lean();
  if (!customer) throw new ApiError(404, 'Customer not found');

  const settings = await getOrCreateSettings();
  const effPriceListId = priceListId !== undefined ? priceListId : quotation.priceListId;
  const priceList = effPriceListId ? await PriceList.findById(effPriceListId).lean() : null;

  const resolvedItems = await resolveItemsAndPrices(items || quotation.items, effPriceListId);
  const totals = calculateDocumentTotals({
    items: resolvedItems,
    pricingMode: pricingMode || quotation.pricingMode,
    taxType: taxType || quotation.taxType,
    supplierStateCode: settings.stateCode,
    supplierState: settings.state,
    placeOfSupplyStateCode: customer.stateCode,
    placeOfSupplyState: customer.state,
    additionalDiscountPercentage: additionalDiscountPercentage ?? quotation.additionalDiscountPercentage,
    additionalCharges: additionalCharges ?? quotation.additionalCharges,
  });

  await syncEmptyCustomerBillingAddress(customer, customerBillingAddress);
  quotation.customerId = customer._id;
  quotation.customerSnapshot = buildCustomerSnapshot(
    customer,
    customerBillingAddress !== undefined ? customerBillingAddress : quotation.customerSnapshot?.billingAddress
  );
  if (quotationDate) quotation.quotationDate = new Date(quotationDate);
  if (validUntil) quotation.validUntil = new Date(validUntil);
  quotation.priceListId = priceList?._id || null;
  quotation.priceListName = priceList?.name || '';
  quotation.pricingMode = pricingMode || quotation.pricingMode;
  if (billType !== undefined) quotation.billType = normalizeBillType(billType);
  quotation.taxType = totals.taxType;
  quotation.placeOfSupplyState = customer.state;
  quotation.placeOfSupplyStateCode = customer.stateCode;
  quotation.items = totals.items;
  quotation.additionalDiscountPercentage = totals.additionalDiscountPercentage;
  quotation.additionalDiscountAmount = totals.additionalDiscountAmount;
  quotation.additionalCharges = totals.additionalCharges;
  quotation.subtotalGross = totals.subtotalGross;
  quotation.totalItemDiscount = totals.totalItemDiscount;
  quotation.totalTaxableAmount = totals.totalTaxableAmount;
  quotation.totalCgst = totals.totalCgst;
  quotation.totalSgst = totals.totalSgst;
  quotation.totalIgst = totals.totalIgst;
  quotation.totalGst = totals.totalGst;
  quotation.totalAdditionalCharges = totals.totalAdditionalCharges;
  quotation.roundOff = totals.roundOff;
  quotation.grandTotal = totals.grandTotal;
  quotation.amountInWords = totals.amountInWords;
  if (termsAndConditions !== undefined) quotation.termsAndConditions = termsAndConditions;
  if (notes !== undefined) quotation.notes = notes;
  if (req.body.visibleColumns) quotation.visibleColumns = sanitizeVisibleColumns(req.body.visibleColumns);
  const displayOpts = normalizeDocumentDisplayOptions(req.body, quotation);
  quotation.reference = displayOpts.reference;
  quotation.showRefBox = displayOpts.showRefBox;
  quotation.showStamp = displayOpts.showStamp;
  quotation.showSignature = displayOpts.showSignature;
  if (status && ['Draft', 'Sent', 'Accepted', 'Rejected', 'Expired'].includes(status) && status !== quotation.status) {
    quotation.status = status;
    quotation.statusHistory.push({
      status,
      changedBy: req.user._id,
      changedByName: req.user.name,
      remarks: 'Updated quotation',
    });
  }
  quotation.updatedBy = req.user._id;
  await quotation.save();

  res.status(200).json(new ApiResponse(200, quotation, 'Quotation updated successfully'));
});

const deleteQuotation = asyncHandler(async (req, res) => {
  const quotation = await Quotation.findById(req.params.id);
  if (!quotation) throw new ApiError(404, 'Quotation not found');

  await Promise.all([
    ProformaInvoice.updateMany({ quotationId: quotation._id }, { $set: { quotationId: null } }),
    Invoice.updateMany({ quotationId: quotation._id }, { $set: { quotationId: null } }),
  ]);

  await quotation.deleteOne();

  await logActivity({
    userId: req.user._id,
    userName: req.user.name,
    userEmail: req.user.email,
    action: 'QUOTATION_DELETED',
    module: 'billing',
    resourceId: quotation._id.toString(),
    description: `Deleted quotation ${quotation.quotationNumber}`,
    req,
  });

  res.status(200).json(new ApiResponse(200, { _id: quotation._id }, `Quotation ${quotation.quotationNumber} deleted successfully`));
});

const updateQuotationStatus = asyncHandler(async (req, res) => {
  const { status, remarks = '' } = req.body;
  const allowedStatuses = ['Draft', 'Sent', 'Accepted', 'Rejected', 'Expired'];
  if (!allowedStatuses.includes(status)) {
    throw new ApiError(400, 'Invalid quotation status');
  }

  const quotation = await Quotation.findById(req.params.id);
  if (!quotation) throw new ApiError(404, 'Quotation not found');
  if (quotation.status === 'Converted to Invoice') {
    throw new ApiError(400, 'Quotation is already converted to an invoice');
  }

  quotation.status = status;
  if (status !== 'Draft' && !quotation.finalizedAt) {
    quotation.finalizedBy = req.user._id;
    quotation.finalizedAt = new Date();
  }
  quotation.statusHistory.push({
    status,
    changedBy: req.user._id,
    changedByName: req.user.name,
    remarks: remarks || `Status changed to ${status}`,
  });
  quotation.updatedBy = req.user._id;
  await quotation.save();

  await logActivity({
    userId: req.user._id,
    userName: req.user.name,
    userEmail: req.user.email,
    action: 'QUOTATION_STATUS_UPDATED',
    module: 'billing',
    resourceId: quotation._id.toString(),
    description: `Changed quotation ${quotation.quotationNumber} status to ${status}`,
    req,
  });

  res.status(200).json(new ApiResponse(200, quotation, `Quotation marked as ${status}`));
});

const duplicateQuotation = asyncHandler(async (req, res) => {
  const source = await Quotation.findById(req.params.id).lean();
  if (!source) throw new ApiError(404, 'Source quotation not found');

  const settings = await getOrCreateSettings();
  const year = new Date().getFullYear();
  const prefix = `${settings.quotationPrefix || 'QTN'}-${year}`;
  const quotationNumber = await generateCode(`QTN_${year}`, prefix, 4);

  const copy = await Quotation.create({
    quotationNumber,
    quotationDate: new Date(),
    validUntil: new Date(Date.now() + 15 * 86400000),
    customerId: source.customerId,
    customerSnapshot: source.customerSnapshot,
    priceListId: source.priceListId,
    priceListName: source.priceListName,
    pricingMode: source.pricingMode,
    billType: normalizeBillType(source.billType),
    taxType: source.taxType,
    supplierState: source.supplierState,
    supplierStateCode: source.supplierStateCode,
    placeOfSupplyState: source.placeOfSupplyState,
    placeOfSupplyStateCode: source.placeOfSupplyStateCode,
    items: source.items.map(({ _id, ...rest }) => rest),
    additionalDiscountPercentage: source.additionalDiscountPercentage,
    additionalDiscountAmount: source.additionalDiscountAmount,
    additionalCharges: source.additionalCharges,
    subtotalGross: source.subtotalGross,
    totalItemDiscount: source.totalItemDiscount,
    totalTaxableAmount: source.totalTaxableAmount,
    totalCgst: source.totalCgst,
    totalSgst: source.totalSgst,
    totalIgst: source.totalIgst,
    totalGst: source.totalGst,
    totalAdditionalCharges: source.totalAdditionalCharges,
    roundOff: source.roundOff,
    grandTotal: source.grandTotal,
    amountInWords: source.amountInWords,
    termsAndConditions: source.termsAndConditions,
    notes: source.notes,
    visibleColumns: sanitizeVisibleColumns(source.visibleColumns),
    ...normalizeDocumentDisplayOptions({}, source),
    status: 'Draft',
    copiedFromQuotationId: source._id,
    statusHistory: [
      {
        status: 'Draft',
        changedBy: req.user._id,
        changedByName: req.user.name,
        remarks: `Duplicated from ${source.quotationNumber}`,
      },
    ],
    createdBy: req.user._id,
    updatedBy: req.user._id,
  });

  res.status(201).json(new ApiResponse(201, copy, `Quotation duplicated as ${copy.quotationNumber}`));
});

const convertQuotationToInvoice = asyncHandler(async (req, res) => {
  const quotation = await Quotation.findById(req.params.id);
  if (!quotation) throw new ApiError(404, 'Quotation not found');

  if (quotation.status === 'Converted to Invoice' && quotation.convertedInvoiceId) {
    throw new ApiError(400, 'This quotation has already been converted to an invoice');
  }
  if (quotation.status !== 'Accepted') {
    throw new ApiError(400, 'Only Accepted quotations can be converted into an invoice');
  }

  const { invoiceDate = new Date(), dueDate, issueImmediately = false } = req.body;
  const settings = await getOrCreateSettings();
  const year = new Date(invoiceDate).getFullYear();
  const prefix = `${settings.invoicePrefix || 'INV'}-${year}`;
  const invoiceNumber = await generateCode(`INV_${year}`, prefix, 4);

  const initialStatus = issueImmediately ? 'Issued' : 'Draft';

  const invoice = await Invoice.create({
    invoiceNumber,
    invoiceDate: new Date(invoiceDate),
    dueDate: dueDate ? new Date(dueDate) : new Date(Date.now() + 30 * 86400000),
    quotationId: quotation._id,
    quotationNumber: quotation.quotationNumber,
    customerId: quotation.customerId,
    customerSnapshot: quotation.customerSnapshot,
    priceListId: quotation.priceListId,
    priceListName: quotation.priceListName,
    pricingMode: quotation.pricingMode,
    billType: normalizeBillType(quotation.billType),
    taxType: quotation.taxType,
    supplierState: quotation.supplierState,
    supplierStateCode: quotation.supplierStateCode,
    placeOfSupplyState: quotation.placeOfSupplyState,
    placeOfSupplyStateCode: quotation.placeOfSupplyStateCode,
    items: quotation.items.map((item) => {
      const obj = item.toObject ? item.toObject() : { ...item };
      delete obj._id;
      return obj;
    }),
    additionalDiscountPercentage: quotation.additionalDiscountPercentage,
    additionalDiscountAmount: quotation.additionalDiscountAmount,
    additionalCharges: quotation.additionalCharges,
    subtotalGross: quotation.subtotalGross,
    totalItemDiscount: quotation.totalItemDiscount,
    totalTaxableAmount: quotation.totalTaxableAmount,
    totalCgst: quotation.totalCgst,
    totalSgst: quotation.totalSgst,
    totalIgst: quotation.totalIgst,
    totalGst: quotation.totalGst,
    totalAdditionalCharges: quotation.totalAdditionalCharges,
    roundOff: quotation.roundOff,
    grandTotal: quotation.grandTotal,
    amountInWords: quotation.amountInWords,
    totalPaid: 0,
    outstandingBalance: quotation.grandTotal,
    paymentStatus: 'Unpaid', // Never automatically mark as paid
    status: initialStatus,
    termsAndConditions: settings.defaultInvoiceTerms || quotation.termsAndConditions,
    notes: quotation.notes,
    visibleColumns: sanitizeVisibleColumns(quotation.visibleColumns),
    ...normalizeDocumentDisplayOptions(req.body, quotation),
    issuedBy: issueImmediately ? req.user._id : null,
    issuedAt: issueImmediately ? new Date() : null,
    createdBy: req.user._id,
    updatedBy: req.user._id,
  });

  quotation.status = 'Converted to Invoice';
  quotation.convertedInvoiceId = invoice._id;
  quotation.statusHistory.push({
    status: 'Converted to Invoice',
    changedBy: req.user._id,
    changedByName: req.user.name,
    remarks: `Converted to Invoice ${invoice.invoiceNumber}`,
  });
  quotation.updatedBy = req.user._id;
  await quotation.save();

  await logActivity({
    userId: req.user._id,
    userName: req.user.name,
    userEmail: req.user.email,
    action: 'QUOTATION_CONVERTED_TO_INVOICE',
    module: 'billing',
    resourceId: invoice._id.toString(),
    description: `Converted quotation ${quotation.quotationNumber} into invoice ${invoice.invoiceNumber}`,
    req,
  });

  res.status(201).json(new ApiResponse(201, invoice, `Converted to Invoice ${invoice.invoiceNumber}`));
});

/**
 * Convert an Accepted Quotation into a Proforma Invoice
 * POST /api/billing/quotations/:id/convert-to-proforma
 */
const convertQuotationToProforma = asyncHandler(async (req, res) => {
  const quotation = await Quotation.findById(req.params.id);
  if (!quotation) throw new ApiError(404, 'Quotation not found');
  if (quotation.status === 'Rejected' || quotation.status === 'Expired') {
    throw new ApiError(400, `Cannot convert a ${quotation.status} quotation to Proforma Invoice`);
  }

  const {
    proformaDate = new Date(),
    validUntil,
    buyerPoNumber = '',
    buyerPoDate = null,
    paymentTerms = '100% Advance / Against PI',
    deliveryTerms = 'Ex-Works',
    issueImmediately = false,
  } = req.body;

  const settings = await getOrCreateSettings();
  const year = new Date(proformaDate).getFullYear();
  const prefix = `${settings.proformaPrefix || 'PI'}-${year}`;
  const proformaNumber = await generateCode(`PI_${year}`, prefix, 4);
  const initialStatus = issueImmediately ? 'Issued' : 'Draft';

  const pi = await ProformaInvoice.create({
    proformaNumber,
    proformaDate: new Date(proformaDate),
    validUntil: validUntil ? new Date(validUntil) : new Date(Date.now() + 15 * 86400000),
    customerId: quotation.customerId,
    customerSnapshot: quotation.customerSnapshot,
    buyerPoNumber: String(buyerPoNumber || '').trim(),
    buyerPoDate: buyerPoDate ? new Date(buyerPoDate) : null,
    paymentTerms,
    deliveryTerms,
    quotationId: quotation._id,
    quotationNumber: quotation.quotationNumber,
    priceListId: quotation.priceListId,
    priceListName: quotation.priceListName,
    pricingMode: quotation.pricingMode,
    billType: normalizeBillType(quotation.billType),
    taxType: quotation.taxType,
    supplierState: quotation.supplierState,
    supplierStateCode: quotation.supplierStateCode,
    placeOfSupplyState: quotation.placeOfSupplyState,
    placeOfSupplyStateCode: quotation.placeOfSupplyStateCode,
    items: quotation.items.map((item) => {
      const obj = item.toObject ? item.toObject() : { ...item };
      delete obj._id;
      return obj;
    }),
    additionalDiscountPercentage: quotation.additionalDiscountPercentage,
    additionalDiscountAmount: quotation.additionalDiscountAmount,
    additionalCharges: quotation.additionalCharges,
    subtotalGross: quotation.subtotalGross,
    totalItemDiscount: quotation.totalItemDiscount,
    totalTaxableAmount: quotation.totalTaxableAmount,
    totalCgst: quotation.totalCgst,
    totalSgst: quotation.totalSgst,
    totalIgst: quotation.totalIgst,
    totalGst: quotation.totalGst,
    totalAdditionalCharges: quotation.totalAdditionalCharges,
    roundOff: quotation.roundOff,
    grandTotal: quotation.grandTotal,
    amountInWords: quotation.amountInWords,
    termsAndConditions: settings.defaultProformaTerms || quotation.termsAndConditions,
    notes: quotation.notes,
    visibleColumns: sanitizeVisibleColumns(quotation.visibleColumns),
    ...normalizeDocumentDisplayOptions(req.body, quotation),
    status: initialStatus,
    issuedBy: issueImmediately ? req.user._id : null,
    issuedAt: issueImmediately ? new Date() : null,
    statusHistory: [
      {
        status: initialStatus,
        changedBy: req.user._id,
        changedByName: req.user.name,
        remarks: `Created from Quotation ${quotation.quotationNumber}`,
      },
    ],
    createdBy: req.user._id,
    updatedBy: req.user._id,
  });

  await logActivity({
    userId: req.user._id,
    userName: req.user.name,
    userEmail: req.user.email,
    action: 'QUOTATION_CONVERTED_TO_PROFORMA',
    module: 'billing',
    resourceId: pi._id.toString(),
    description: `Generated Proforma Invoice ${pi.proformaNumber} from Quotation ${quotation.quotationNumber}`,
    req,
  });

  res.status(201).json(new ApiResponse(201, pi, `Created Proforma Invoice ${pi.proformaNumber}`));
});

// ============================================================================
// PROFORMA INVOICE MANAGEMENT (WANTING PRODUCTS / STOCK TRACKING, NON-LEDGER)
// ============================================================================

const computeProformaStockSummary = (items = []) => {
  let totalWantedQty = 0;
  let totalReceivedQty = 0;
  let allReceived = items.length > 0;
  let anyReceived = false;

  items.forEach((it) => {
    const wanted = Math.max(0, Number(it.quantity) || 0);
    const rec = Math.max(0, Number(it.receivedQuantity) || 0);
    totalWantedQty += wanted;
    totalReceivedQty += rec;
    if (rec > 0) anyReceived = true;
    if (rec < wanted) allReceived = false;
  });

  const stockStatus = !anyReceived
    ? 'Pending'
    : allReceived
    ? 'Stock Received'
    : 'Partially Received';

  return {
    totalWantedQty: Math.round((totalWantedQty + Number.EPSILON) * 1000) / 1000,
    totalReceivedQty: Math.round((totalReceivedQty + Number.EPSILON) * 1000) / 1000,
    stockStatus,
  };
};

const getProformaInvoices = asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const skip = (page - 1) * limit;
  const { search = '', status = '', stockStatus = '', startDate = '', endDate = '' } = req.query;

  const filter = {};
  const andConditions = [];
  if (status) filter.status = status;
  if (stockStatus) {
    if (stockStatus === 'Pending') {
      andConditions.push({
        $or: [{ stockStatus: 'Pending' }, { stockStatus: { $exists: false } }, { stockStatus: null }],
      });
    } else {
      filter.stockStatus = stockStatus;
    }
  }
  if (startDate || endDate) {
    filter.proformaDate = {};
    if (startDate) filter.proformaDate.$gte = new Date(startDate);
    if (endDate) {
      const e = new Date(endDate);
      e.setHours(23, 59, 59, 999);
      filter.proformaDate.$lte = e;
    }
  }
  if (search && search.trim()) {
    const regex = new RegExp(search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    andConditions.push({
      $or: [
        { proformaNumber: regex },
        { buyerPoNumber: regex },
        { quotationNumber: regex },
        { reference: regex },
        { 'customerSnapshot.customerName': regex },
        { 'customerSnapshot.mobile': regex },
        { 'customerSnapshot.gstin': regex },
      ],
    });
  }
  if (andConditions.length > 0) {
    filter.$and = andConditions;
  }

  const [proformaInvoices, total] = await Promise.all([
    ProformaInvoice.find(filter)
      .populate('customerId', 'customerCode customerName mobile gstin state')
      .populate('convertedInvoiceId', 'invoiceNumber status')
      .sort({ proformaDate: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    ProformaInvoice.countDocuments(filter),
  ]);

  res.status(200).json(
    new ApiResponse(200, {
      proformaInvoices,
      pagination: { total, page, limit, pages: Math.ceil(total / limit) || 1 },
    }, 'Proforma Invoices fetched successfully')
  );
});

const getProformaInvoiceById = asyncHandler(async (req, res) => {
  const proforma = await ProformaInvoice.findById(req.params.id)
    .populate('customerId')
    .populate('quotationId', 'quotationNumber quotationDate')
    .populate('convertedInvoiceId', 'invoiceNumber status grandTotal')
    .populate('createdBy', 'name email')
    .lean();

  if (!proforma) throw new ApiError(404, 'Proforma Invoice not found');
  res.status(200).json(new ApiResponse(200, proforma, 'Proforma Invoice details retrieved'));
});

const createProformaInvoice = asyncHandler(async (req, res) => {
  const {
    customerId,
    customerBillingAddress = '',
    proformaDate = new Date(),
    validUntil,
    priceListId = null,
    pricingMode = 'TAX_EXCLUSIVE',
    billType = 'WITH_GST',
    taxType = 'CGST_SGST',
    items = [],
    additionalDiscountPercentage = 0,
    additionalCharges = {},
    termsAndConditions,
    notes = '',
    status = 'Draft',
    visibleColumns,
    buyerPoNumber = '',
    buyerPoDate = null,
    paymentTerms = '100% Advance / Against PI',
    deliveryTerms = 'Ex-Works',
    dispatchMode = '',
    consigneeName = '',
    consigneeAddress = '',
    consigneeGstin = '',
  } = req.body;

  const customer = await BillingCustomer.findById(customerId).lean();
  if (!customer) throw new ApiError(404, 'Selected buyer/customer not found');

  const settings = await getOrCreateSettings();
  const priceList = priceListId ? await PriceList.findById(priceListId).lean() : null;

  const resolvedItems = await resolveItemsAndPrices(items, priceListId);
  const totals = calculateDocumentTotals({
    items: resolvedItems,
    pricingMode,
    taxType,
    supplierStateCode: settings.stateCode,
    supplierState: settings.state,
    placeOfSupplyStateCode: customer.stateCode,
    placeOfSupplyState: customer.state,
    additionalDiscountPercentage,
    additionalCharges,
  });

  const normalizedItems = totals.items.map((it, idx) => ({
    ...it,
    receivedQuantity: Math.max(0, Number(items[idx]?.receivedQuantity) || 0),
    stockRemarks: String(items[idx]?.stockRemarks || '').trim(),
  }));
  const stockSummary = computeProformaStockSummary(normalizedItems);

  const year = new Date(proformaDate).getFullYear();
  const prefix = `${settings.proformaPrefix || 'PI'}-${year}`;
  const proformaNumber = await generateCode(`PI_${year}`, prefix, 4);
  const piStatus = status === 'Issued' ? 'Issued' : 'Draft';

  await syncEmptyCustomerBillingAddress(customer, customerBillingAddress);

  const pi = await ProformaInvoice.create({
    proformaNumber,
    proformaDate: new Date(proformaDate),
    validUntil: validUntil ? new Date(validUntil) : new Date(Date.now() + 15 * 86400000),
    customerId: customer._id,
    customerSnapshot: buildCustomerSnapshot(customer, customerBillingAddress),
    buyerPoNumber: String(buyerPoNumber || '').trim(),
    buyerPoDate: buyerPoDate ? new Date(buyerPoDate) : null,
    paymentTerms: String(paymentTerms || '100% Advance / Against PI').trim(),
    deliveryTerms: String(deliveryTerms || 'Ex-Works').trim(),
    dispatchMode: String(dispatchMode || '').trim(),
    consigneeName: String(consigneeName || '').trim(),
    consigneeAddress: String(consigneeAddress || '').trim(),
    consigneeGstin: String(consigneeGstin || '').trim().toUpperCase(),
    priceListId: priceList?._id || null,
    priceListName: priceList?.name || '',
    pricingMode,
    billType: normalizeBillType(billType),
    taxType: totals.taxType,
    supplierState: settings.state,
    supplierStateCode: settings.stateCode,
    placeOfSupplyState: customer.state,
    placeOfSupplyStateCode: customer.stateCode,
    visibleColumns: sanitizeVisibleColumns(visibleColumns),
    items: normalizedItems,
    ...stockSummary,
    stockSentDate: piStatus === 'Issued' ? new Date() : null,
    additionalDiscountPercentage: totals.additionalDiscountPercentage,
    additionalDiscountAmount: totals.additionalDiscountAmount,
    additionalCharges: totals.additionalCharges,
    subtotalGross: totals.subtotalGross,
    totalItemDiscount: totals.totalItemDiscount,
    totalTaxableAmount: totals.totalTaxableAmount,
    totalCgst: totals.totalCgst,
    totalSgst: totals.totalSgst,
    totalIgst: totals.totalIgst,
    totalGst: totals.totalGst,
    totalAdditionalCharges: totals.totalAdditionalCharges,
    roundOff: totals.roundOff,
    grandTotal: totals.grandTotal,
    amountInWords: totals.amountInWords,
    termsAndConditions: termsAndConditions ?? settings.defaultProformaTerms,
    notes,
    ...normalizeDocumentDisplayOptions(req.body),
    status: piStatus,
    issuedBy: piStatus === 'Issued' ? req.user._id : null,
    issuedAt: piStatus === 'Issued' ? new Date() : null,
    statusHistory: [
      {
        status: piStatus,
        changedBy: req.user._id,
        changedByName: req.user.name,
        remarks: piStatus === 'Issued' ? 'Wanting products Proforma sent/issued' : 'Proforma Invoice drafted',
      },
    ],
    createdBy: req.user._id,
    updatedBy: req.user._id,
  });

  await logActivity({
    userId: req.user._id,
    userName: req.user.name,
    userEmail: req.user.email,
    action: 'PROFORMA_INVOICE_CREATED',
    module: 'billing',
    resourceId: pi._id.toString(),
    description: `Created Proforma Invoice ${pi.proformaNumber} for buyer ${customer.customerName} (${stockSummary.totalWantedQty} qty wanted)`,
    req,
  });

  res.status(201).json(new ApiResponse(201, pi, 'Proforma Invoice created successfully'));
});

const updateProformaInvoice = asyncHandler(async (req, res) => {
  const pi = await ProformaInvoice.findById(req.params.id);
  if (!pi) throw new ApiError(404, 'Proforma Invoice not found');

  if (pi.status === 'Converted to Invoice') {
    throw new ApiError(400, 'Converted Proforma Invoices cannot be edited. Duplicate it to create a new revision.');
  }
  if (pi.status === 'Cancelled') {
    throw new ApiError(400, 'Cancelled Proforma Invoices cannot be edited.');
  }

  const customer = req.body.customerId
    ? await BillingCustomer.findById(req.body.customerId).lean()
    : await BillingCustomer.findById(pi.customerId).lean();
  if (!customer) throw new ApiError(404, 'Buyer/Customer not found');

  const settings = await getOrCreateSettings();
  const effPriceListId = req.body.priceListId !== undefined ? req.body.priceListId : pi.priceListId;
  const priceList = effPriceListId ? await PriceList.findById(effPriceListId).lean() : null;

  const incomingItems = req.body.items || pi.items;
  const resolvedItems = await resolveItemsAndPrices(incomingItems, effPriceListId);
  const totals = calculateDocumentTotals({
    items: resolvedItems,
    pricingMode: req.body.pricingMode || pi.pricingMode,
    taxType: req.body.taxType || pi.taxType,
    supplierStateCode: settings.stateCode,
    supplierState: settings.state,
    placeOfSupplyStateCode: customer.stateCode,
    placeOfSupplyState: customer.state,
    additionalDiscountPercentage: req.body.additionalDiscountPercentage ?? pi.additionalDiscountPercentage,
    additionalCharges: req.body.additionalCharges ?? pi.additionalCharges,
  });

  // Preserve stock arrival tracking counts across edits
  const prevById = new Map((pi.items || []).map((old) => [String(old._id), old]));
  const updatedItems = totals.items.map((it, idx) => {
    const src = incomingItems[idx] || {};
    const prev = (src._id && prevById.get(String(src._id))) || pi.items[idx] || null;
    return {
      ...it,
      receivedQuantity:
        src.receivedQuantity !== undefined
          ? Math.max(0, Number(src.receivedQuantity) || 0)
          : Math.max(0, Number(prev?.receivedQuantity) || 0),
      lastStockReceivedAt: prev?.lastStockReceivedAt || null,
      stockRemarks: src.stockRemarks !== undefined ? String(src.stockRemarks || '').trim() : (prev?.stockRemarks || ''),
    };
  });
  const stockSummary = computeProformaStockSummary(updatedItems);

  await syncEmptyCustomerBillingAddress(customer, req.body.customerBillingAddress);
  pi.customerId = customer._id;
  pi.customerSnapshot = buildCustomerSnapshot(
    customer,
    req.body.customerBillingAddress !== undefined ? req.body.customerBillingAddress : pi.customerSnapshot?.billingAddress
  );
  if (req.body.proformaDate) pi.proformaDate = new Date(req.body.proformaDate);
  if (req.body.validUntil) pi.validUntil = new Date(req.body.validUntil);
  if (req.body.visibleColumns) pi.visibleColumns = sanitizeVisibleColumns(req.body.visibleColumns);
  if (req.body.buyerPoNumber !== undefined) pi.buyerPoNumber = String(req.body.buyerPoNumber || '').trim();
  if (req.body.buyerPoDate !== undefined) pi.buyerPoDate = req.body.buyerPoDate ? new Date(req.body.buyerPoDate) : null;
  if (req.body.paymentTerms !== undefined) pi.paymentTerms = String(req.body.paymentTerms || '').trim();
  if (req.body.deliveryTerms !== undefined) pi.deliveryTerms = String(req.body.deliveryTerms || '').trim();
  if (req.body.dispatchMode !== undefined) pi.dispatchMode = String(req.body.dispatchMode || '').trim();
  if (req.body.consigneeName !== undefined) pi.consigneeName = String(req.body.consigneeName || '').trim();
  if (req.body.consigneeAddress !== undefined) pi.consigneeAddress = String(req.body.consigneeAddress || '').trim();
  if (req.body.consigneeGstin !== undefined) pi.consigneeGstin = String(req.body.consigneeGstin || '').trim().toUpperCase();

  pi.priceListId = priceList?._id || null;
  pi.priceListName = priceList?.name || '';
  pi.pricingMode = req.body.pricingMode || pi.pricingMode;
  if (req.body.billType !== undefined) pi.billType = normalizeBillType(req.body.billType);
  pi.taxType = totals.taxType;
  pi.placeOfSupplyState = customer.state;
  pi.placeOfSupplyStateCode = customer.stateCode;
  pi.items = updatedItems;
  pi.totalWantedQty = stockSummary.totalWantedQty;
  pi.totalReceivedQty = stockSummary.totalReceivedQty;
  pi.stockStatus = stockSummary.stockStatus;
  pi.additionalDiscountPercentage = totals.additionalDiscountPercentage;
  pi.additionalDiscountAmount = totals.additionalDiscountAmount;
  pi.additionalCharges = totals.additionalCharges;
  pi.subtotalGross = totals.subtotalGross;
  pi.totalItemDiscount = totals.totalItemDiscount;
  pi.totalTaxableAmount = totals.totalTaxableAmount;
  pi.totalCgst = totals.totalCgst;
  pi.totalSgst = totals.totalSgst;
  pi.totalIgst = totals.totalIgst;
  pi.totalGst = totals.totalGst;
  pi.totalAdditionalCharges = totals.totalAdditionalCharges;
  pi.roundOff = totals.roundOff;
  pi.grandTotal = totals.grandTotal;
  pi.amountInWords = totals.amountInWords;
  if (req.body.termsAndConditions !== undefined) pi.termsAndConditions = req.body.termsAndConditions;
  if (req.body.notes !== undefined) pi.notes = req.body.notes;
  const displayOpts = normalizeDocumentDisplayOptions(req.body, pi);
  pi.reference = displayOpts.reference;
  pi.showRefBox = displayOpts.showRefBox;
  pi.showStamp = displayOpts.showStamp;
  pi.showSignature = displayOpts.showSignature;

  const nextStatus = req.body.status;
  if (nextStatus && ['Draft', 'Issued', 'Approved', 'Cancelled'].includes(nextStatus) && nextStatus !== pi.status) {
    pi.status = nextStatus;
    if (nextStatus === 'Issued') {
      if (!pi.issuedAt) {
        pi.issuedBy = req.user._id;
        pi.issuedAt = new Date();
      }
      if (!pi.stockSentDate) pi.stockSentDate = new Date();
    }
    pi.statusHistory.push({
      status: nextStatus,
      changedBy: req.user._id,
      changedByName: req.user.name,
      remarks: 'Updated Proforma Invoice',
    });
  }
  pi.updatedBy = req.user._id;
  await pi.save();

  res.status(200).json(new ApiResponse(200, pi, 'Proforma Invoice updated successfully'));
});

const deleteProformaInvoice = asyncHandler(async (req, res) => {
  const pi = await ProformaInvoice.findById(req.params.id);
  if (!pi) throw new ApiError(404, 'Proforma Invoice not found');

  await pi.deleteOne();

  await logActivity({
    userId: req.user._id,
    userName: req.user.name,
    userEmail: req.user.email,
    action: 'PROFORMA_INVOICE_DELETED',
    module: 'billing',
    resourceId: pi._id.toString(),
    description: `Deleted Proforma Invoice ${pi.proformaNumber}`,
    req,
  });

  res.status(200).json(new ApiResponse(200, { _id: pi._id }, `Proforma Invoice ${pi.proformaNumber} deleted successfully`));
});

const updateProformaInvoiceStatus = asyncHandler(async (req, res) => {
  const { status, remarks = '' } = req.body;
  if (!['Draft', 'Issued', 'Approved', 'Cancelled'].includes(status)) {
    throw new ApiError(400, 'Invalid Proforma Invoice status');
  }

  const pi = await ProformaInvoice.findById(req.params.id);
  if (!pi) throw new ApiError(404, 'Proforma Invoice not found');
  if (pi.status === 'Converted to Invoice') {
    throw new ApiError(400, 'Proforma Invoice has already been converted to a Tax Invoice');
  }

  pi.status = status;
  if (status === 'Issued') {
    if (!pi.issuedAt) {
      pi.issuedBy = req.user._id;
      pi.issuedAt = new Date();
    }
    if (!pi.stockSentDate) pi.stockSentDate = new Date();
  }
  pi.statusHistory.push({
    status,
    changedBy: req.user._id,
    changedByName: req.user.name,
    remarks: remarks || `Status changed to ${status}`,
  });
  pi.updatedBy = req.user._id;
  await pi.save();

  await logActivity({
    userId: req.user._id,
    userName: req.user.name,
    userEmail: req.user.email,
    action: 'PROFORMA_INVOICE_STATUS_UPDATED',
    module: 'billing',
    resourceId: pi._id.toString(),
    description: `Changed Proforma Invoice ${pi.proformaNumber} status to ${status}`,
    req,
  });

  res.status(200).json(new ApiResponse(200, pi, `Proforma Invoice marked as ${status}`));
});

const updateProformaStockTracking = asyncHandler(async (req, res) => {
  const pi = await ProformaInvoice.findById(req.params.id);
  if (!pi) throw new ApiError(404, 'Proforma Invoice not found');
  if (pi.status === 'Cancelled') {
    throw new ApiError(400, 'Cannot track stock arrivals on a cancelled Proforma Invoice');
  }

  const {
    items: updates = [],
    challanNumber = '',
    arrivalDate = new Date(),
    remarks = '',
  } = req.body;

  if (!Array.isArray(updates) || updates.length === 0) {
    throw new ApiError(400, 'Provide at least one product stock arrival update');
  }

  const parsedArrivalDate = arrivalDate ? new Date(arrivalDate) : new Date();
  const receivedItemsLog = [];

  updates.forEach((upd) => {
    const item = upd.itemId
      ? pi.items.find((it) => String(it._id) === String(upd.itemId))
      : typeof upd.index === 'number'
      ? pi.items[upd.index]
      : null;

    if (!item) return;

    const prevQty = Math.max(0, Number(item.receivedQuantity) || 0);
    let nextQty = prevQty;
    if (upd.receivedQuantity !== undefined && upd.receivedQuantity !== null && upd.receivedQuantity !== '') {
      nextQty = Math.max(0, Number(upd.receivedQuantity) || 0);
    } else if (upd.addQuantity !== undefined && upd.addQuantity !== null && upd.addQuantity !== '') {
      nextQty = Math.max(0, prevQty + (Number(upd.addQuantity) || 0));
    }

    const delta = Math.round(((nextQty - prevQty) + Number.EPSILON) * 1000) / 1000;
    item.receivedQuantity = Math.round((nextQty + Number.EPSILON) * 1000) / 1000;
    if (delta !== 0) {
      item.lastStockReceivedAt = parsedArrivalDate;
    }
    if (upd.stockRemarks !== undefined) {
      item.stockRemarks = String(upd.stockRemarks || '').trim();
    }

    if (delta !== 0) {
      receivedItemsLog.push({
        productName: item.productName,
        previousQty: prevQty,
        addedQty: delta,
        newReceivedQty: item.receivedQuantity,
        wantedQty: item.quantity,
      });
    }
  });

  const summary = computeProformaStockSummary(pi.items);
  pi.totalWantedQty = summary.totalWantedQty;
  pi.totalReceivedQty = summary.totalReceivedQty;
  pi.stockStatus = summary.stockStatus;
  pi.lastStockUpdatedAt = new Date();

  if (receivedItemsLog.length > 0 || remarks.trim() || challanNumber.trim()) {
    pi.stockArrivalHistory.push({
      updatedAt: new Date(),
      arrivalDate: parsedArrivalDate,
      challanNumber: String(challanNumber || '').trim(),
      remarks: String(remarks || '').trim() || `Updated stock receipt (${summary.stockStatus})`,
      updatedBy: req.user._id,
      updatedByName: req.user.name,
      receivedItems: receivedItemsLog,
    });
  }

  pi.updatedBy = req.user._id;
  await pi.save();

  await logActivity({
    userId: req.user._id,
    userName: req.user.name,
    userEmail: req.user.email,
    action: 'PROFORMA_STOCK_UPDATED',
    module: 'billing',
    resourceId: pi._id.toString(),
    description: `Updated stock arrival for ${pi.proformaNumber}: ${summary.totalReceivedQty}/${summary.totalWantedQty} received (${summary.stockStatus})`,
    req,
  });

  res.status(200).json(new ApiResponse(200, pi, `Stock tracking updated (${summary.stockStatus})`));
});

const duplicateProformaInvoice = asyncHandler(async (req, res) => {
  const source = await ProformaInvoice.findById(req.params.id).lean();
  if (!source) throw new ApiError(404, 'Source Proforma Invoice not found');

  const settings = await getOrCreateSettings();
  const year = new Date().getFullYear();
  const prefix = `${settings.proformaPrefix || 'PI'}-${year}`;
  const proformaNumber = await generateCode(`PI_${year}`, prefix, 4);

  const clonedItems = source.items.map(({ _id, receivedQuantity, lastStockReceivedAt, stockRemarks, ...rest }) => ({
    ...rest,
    receivedQuantity: 0,
    lastStockReceivedAt: null,
    stockRemarks: '',
  }));
  const stockSummary = computeProformaStockSummary(clonedItems);

  const copy = await ProformaInvoice.create({
    proformaNumber,
    proformaDate: new Date(),
    validUntil: new Date(Date.now() + 15 * 86400000),
    customerId: source.customerId,
    customerSnapshot: source.customerSnapshot,
    buyerPoNumber: source.buyerPoNumber,
    buyerPoDate: source.buyerPoDate,
    paymentTerms: source.paymentTerms,
    deliveryTerms: source.deliveryTerms,
    dispatchMode: source.dispatchMode,
    consigneeName: source.consigneeName,
    consigneeAddress: source.consigneeAddress,
    consigneeGstin: source.consigneeGstin,
    priceListId: source.priceListId,
    priceListName: source.priceListName,
    pricingMode: source.pricingMode,
    billType: normalizeBillType(source.billType),
    taxType: source.taxType,
    supplierState: source.supplierState,
    supplierStateCode: source.supplierStateCode,
    placeOfSupplyState: source.placeOfSupplyState,
    placeOfSupplyStateCode: source.placeOfSupplyStateCode,
    visibleColumns: sanitizeVisibleColumns(source.visibleColumns),
    items: clonedItems,
    ...stockSummary,
    additionalDiscountPercentage: source.additionalDiscountPercentage,
    additionalDiscountAmount: source.additionalDiscountAmount,
    additionalCharges: source.additionalCharges,
    subtotalGross: source.subtotalGross,
    totalItemDiscount: source.totalItemDiscount,
    totalTaxableAmount: source.totalTaxableAmount,
    totalCgst: source.totalCgst,
    totalSgst: source.totalSgst,
    totalIgst: source.totalIgst,
    totalGst: source.totalGst,
    totalAdditionalCharges: source.totalAdditionalCharges,
    roundOff: source.roundOff,
    grandTotal: source.grandTotal,
    amountInWords: source.amountInWords,
    termsAndConditions: source.termsAndConditions,
    notes: source.notes,
    ...normalizeDocumentDisplayOptions({}, source),
    status: 'Draft',
    statusHistory: [
      {
        status: 'Draft',
        changedBy: req.user._id,
        changedByName: req.user.name,
        remarks: `Duplicated from ${source.proformaNumber}`,
      },
    ],
    createdBy: req.user._id,
    updatedBy: req.user._id,
  });

  res.status(201).json(new ApiResponse(201, copy, `Proforma Invoice duplicated as ${copy.proformaNumber}`));
});

const convertProformaToInvoice = asyncHandler(async (req, res) => {
  const pi = await ProformaInvoice.findById(req.params.id);
  if (!pi) throw new ApiError(404, 'Proforma Invoice not found');

  if (pi.status === 'Converted to Invoice' && pi.convertedInvoiceId) {
    throw new ApiError(400, 'This Proforma Invoice has already been converted to a Tax Invoice');
  }
  if (pi.status === 'Cancelled') {
    throw new ApiError(400, 'Cancelled Proforma Invoices cannot be converted to Tax Invoice');
  }

  const { invoiceDate = new Date(), dueDate, issueImmediately = false } = req.body;
  const settings = await getOrCreateSettings();
  const year = new Date(invoiceDate).getFullYear();
  const prefix = `${settings.invoicePrefix || 'INV'}-${year}`;
  const invoiceNumber = await generateCode(`INV_${year}`, prefix, 4);
  const initialStatus = issueImmediately ? 'Issued' : 'Draft';

  const invoice = await Invoice.create({
    invoiceNumber,
    invoiceDate: new Date(invoiceDate),
    dueDate: dueDate ? new Date(dueDate) : new Date(Date.now() + 30 * 86400000),
    quotationId: pi.quotationId || null,
    quotationNumber: pi.quotationNumber || '',
    customerId: pi.customerId,
    customerSnapshot: pi.customerSnapshot,
    priceListId: pi.priceListId,
    priceListName: pi.priceListName,
    pricingMode: pi.pricingMode,
    billType: normalizeBillType(pi.billType),
    taxType: pi.taxType,
    supplierState: pi.supplierState,
    supplierStateCode: pi.supplierStateCode,
    placeOfSupplyState: pi.placeOfSupplyState,
    placeOfSupplyStateCode: pi.placeOfSupplyStateCode,
    items: pi.items.map((item) => {
      const obj = item.toObject ? item.toObject() : { ...item };
      delete obj._id;
      return obj;
    }),
    additionalDiscountPercentage: pi.additionalDiscountPercentage,
    additionalDiscountAmount: pi.additionalDiscountAmount,
    additionalCharges: pi.additionalCharges,
    subtotalGross: pi.subtotalGross,
    totalItemDiscount: pi.totalItemDiscount,
    totalTaxableAmount: pi.totalTaxableAmount,
    totalCgst: pi.totalCgst,
    totalSgst: pi.totalSgst,
    totalIgst: pi.totalIgst,
    totalGst: pi.totalGst,
    totalAdditionalCharges: pi.totalAdditionalCharges,
    roundOff: pi.roundOff,
    grandTotal: pi.grandTotal,
    amountInWords: pi.amountInWords,
    totalPaid: 0,
    outstandingBalance: pi.grandTotal,
    paymentStatus: 'Unpaid',
    status: initialStatus,
    termsAndConditions: settings.defaultInvoiceTerms || pi.termsAndConditions,
    notes: [pi.buyerPoNumber ? `Buyer PO: ${pi.buyerPoNumber}` : '', pi.notes].filter(Boolean).join(' | '),
    visibleColumns: sanitizeVisibleColumns(pi.visibleColumns),
    ...normalizeDocumentDisplayOptions(req.body, pi),
    issuedBy: issueImmediately ? req.user._id : null,
    issuedAt: issueImmediately ? new Date() : null,
    createdBy: req.user._id,
    updatedBy: req.user._id,
  });

  pi.status = 'Converted to Invoice';
  pi.convertedInvoiceId = invoice._id;
  pi.convertedInvoiceNumber = invoice.invoiceNumber;
  pi.statusHistory.push({
    status: 'Converted to Invoice',
    changedBy: req.user._id,
    changedByName: req.user.name,
    remarks: `Converted to Tax Invoice ${invoice.invoiceNumber}`,
  });
  pi.updatedBy = req.user._id;
  await pi.save();

  await logActivity({
    userId: req.user._id,
    userName: req.user.name,
    userEmail: req.user.email,
    action: 'PROFORMA_CONVERTED_TO_INVOICE',
    module: 'billing',
    resourceId: invoice._id.toString(),
    description: `Converted Proforma Invoice ${pi.proformaNumber} into Tax Invoice ${invoice.invoiceNumber}`,
    req,
  });

  res.status(201).json(new ApiResponse(201, invoice, `Converted to Tax Invoice ${invoice.invoiceNumber}`));
});

// ============================================================================
// INVOICE MANAGEMENT
// ============================================================================

const getInvoices = asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const skip = (page - 1) * limit;
  const { search = '', status = '', paymentStatus = '', startDate = '', endDate = '' } = req.query;

  // Flag overdue invoices whose dueDate passed and still unpaid/partially paid
  await Invoice.updateMany(
    {
      status: { $in: ['Issued', 'Partially Paid'] },
      dueDate: { $lt: new Date() },
      outstandingBalance: { $gt: 0 },
    },
    { $set: { status: 'Overdue' } }
  );

  const filter = {};
  if (status === 'Pending') {
    filter.status = { $in: ['Issued', 'Partially Paid', 'Overdue'] };
  } else if (status) {
    filter.status = status;
  }
  if (paymentStatus) filter.paymentStatus = paymentStatus;
  if (startDate || endDate) {
    filter.invoiceDate = {};
    if (startDate) filter.invoiceDate.$gte = new Date(startDate);
    if (endDate) {
      const e = new Date(endDate);
      e.setHours(23, 59, 59, 999);
      filter.invoiceDate.$lte = e;
    }
  }
  if (search && search.trim()) {
    const regex = new RegExp(search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [
      { invoiceNumber: regex },
      { quotationNumber: regex },
      { reference: regex },
      { 'customerSnapshot.customerName': regex },
      { 'customerSnapshot.mobile': regex },
      { 'customerSnapshot.gstin': regex },
    ];
  }

  const [invoices, total] = await Promise.all([
    Invoice.find(filter)
      .populate('customerId', 'customerCode customerName mobile gstin state')
      .sort({ invoiceDate: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Invoice.countDocuments(filter),
  ]);

  res.status(200).json(
    new ApiResponse(200, {
      invoices,
      pagination: { total, page, limit, pages: Math.ceil(total / limit) || 1 },
    }, 'Invoices fetched successfully')
  );
});

const getInvoiceById = asyncHandler(async (req, res) => {
  const invoice = await Invoice.findById(req.params.id)
    .populate('customerId')
    .populate('quotationId', 'quotationNumber quotationDate')
    .populate('createdBy', 'name email')
    .populate('issuedBy', 'name email')
    .lean();

  if (!invoice) throw new ApiError(404, 'Invoice not found');

  const payments = await BillingPayment.find({ invoiceId: invoice._id })
    .sort({ paymentDate: -1, createdAt: -1 })
    .lean();

  res.status(200).json(new ApiResponse(200, { invoice, payments }, 'Invoice details retrieved'));
});

const createInvoice = asyncHandler(async (req, res) => {
  const {
    customerId,
    customerBillingAddress = '',
    invoiceDate = new Date(),
    dueDate,
    priceListId = null,
    pricingMode = 'TAX_EXCLUSIVE',
    billType = 'WITH_GST',
    taxType = 'CGST_SGST',
    items = [],
    additionalDiscountPercentage = 0,
    additionalCharges = {},
    termsAndConditions,
    notes = '',
    status = 'Draft',
  } = req.body;

  const customer = await BillingCustomer.findById(customerId).lean();
  if (!customer) throw new ApiError(404, 'Selected customer not found');

  const settings = await getOrCreateSettings();
  const priceList = priceListId ? await PriceList.findById(priceListId).lean() : null;

  const resolvedItems = await resolveItemsAndPrices(items, priceListId);
  const totals = calculateDocumentTotals({
    items: resolvedItems,
    pricingMode,
    taxType,
    supplierStateCode: settings.stateCode,
    supplierState: settings.state,
    placeOfSupplyStateCode: customer.stateCode,
    placeOfSupplyState: customer.state,
    additionalDiscountPercentage,
    additionalCharges,
  });

  const year = new Date(invoiceDate).getFullYear();
  const prefix = `${settings.invoicePrefix || 'INV'}-${year}`;
  const invoiceNumber = await generateCode(`INV_${year}`, prefix, 4);

  const initialStatus = status === 'Issued' ? 'Issued' : 'Draft';

  await syncEmptyCustomerBillingAddress(customer, customerBillingAddress);

  const invoice = await Invoice.create({
    invoiceNumber,
    invoiceDate: new Date(invoiceDate),
    dueDate: dueDate ? new Date(dueDate) : new Date(Date.now() + 30 * 86400000),
    customerId: customer._id,
    customerSnapshot: buildCustomerSnapshot(customer, customerBillingAddress),
    priceListId: priceList?._id || null,
    priceListName: priceList?.name || '',
    pricingMode,
    billType: normalizeBillType(billType),
    taxType: totals.taxType,
    supplierState: settings.state,
    supplierStateCode: settings.stateCode,
    placeOfSupplyState: customer.state,
    placeOfSupplyStateCode: customer.stateCode,
    items: totals.items,
    additionalDiscountPercentage: totals.additionalDiscountPercentage,
    additionalDiscountAmount: totals.additionalDiscountAmount,
    additionalCharges: totals.additionalCharges,
    subtotalGross: totals.subtotalGross,
    totalItemDiscount: totals.totalItemDiscount,
    totalTaxableAmount: totals.totalTaxableAmount,
    totalCgst: totals.totalCgst,
    totalSgst: totals.totalSgst,
    totalIgst: totals.totalIgst,
    totalGst: totals.totalGst,
    totalAdditionalCharges: totals.totalAdditionalCharges,
    roundOff: totals.roundOff,
    grandTotal: totals.grandTotal,
    amountInWords: totals.amountInWords,
    totalPaid: 0,
    outstandingBalance: totals.grandTotal,
    paymentStatus: 'Unpaid', // Never auto-mark as paid
    status: initialStatus,
    termsAndConditions: termsAndConditions ?? settings.defaultInvoiceTerms,
    notes,
    visibleColumns: sanitizeVisibleColumns(req.body.visibleColumns),
    ...normalizeDocumentDisplayOptions(req.body),
    issuedBy: initialStatus === 'Issued' ? req.user._id : null,
    issuedAt: initialStatus === 'Issued' ? new Date() : null,
    createdBy: req.user._id,
    updatedBy: req.user._id,
  });

  await logActivity({
    userId: req.user._id,
    userName: req.user.name,
    userEmail: req.user.email,
    action: 'INVOICE_CREATED',
    module: 'billing',
    resourceId: invoice._id.toString(),
    description: `Created invoice ${invoice.invoiceNumber} (${initialStatus}) for ${customer.customerName} (₹${invoice.grandTotal})`,
    req,
  });

  res.status(201).json(new ApiResponse(201, invoice, 'Invoice created successfully'));
});

const updateInvoice = asyncHandler(async (req, res) => {
  const invoice = await Invoice.findById(req.params.id);
  if (!invoice) throw new ApiError(404, 'Invoice not found');

  // Protect issued/paid/cancelled invoices against silent editing
  if (invoice.status !== 'Draft' && !req.body.amendmentReason) {
    throw new ApiError(
      403,
      `Invoice ${invoice.invoiceNumber} is '${invoice.status}' and protected against silent editing. Provide an amendmentReason to record an authorized amendment.`
    );
  }
  if (invoice.status === 'Cancelled' || invoice.status === 'Paid') {
    throw new ApiError(400, `Cannot modify a ${invoice.status} invoice`);
  }

  const prevGrandTotal = invoice.grandTotal;
  const customer = req.body.customerId
    ? await BillingCustomer.findById(req.body.customerId).lean()
    : await BillingCustomer.findById(invoice.customerId).lean();
  if (!customer) throw new ApiError(404, 'Customer not found');

  const settings = await getOrCreateSettings();
  const effPriceListId = req.body.priceListId !== undefined ? req.body.priceListId : invoice.priceListId;

  const resolvedItems = await resolveItemsAndPrices(req.body.items || invoice.items, effPriceListId);
  const totals = calculateDocumentTotals({
    items: resolvedItems,
    pricingMode: req.body.pricingMode || invoice.pricingMode,
    taxType: req.body.taxType || invoice.taxType,
    supplierStateCode: settings.stateCode,
    supplierState: settings.state,
    placeOfSupplyStateCode: customer.stateCode,
    placeOfSupplyState: customer.state,
    additionalDiscountPercentage: req.body.additionalDiscountPercentage ?? invoice.additionalDiscountPercentage,
    additionalCharges: req.body.additionalCharges ?? invoice.additionalCharges,
  });

  if (invoice.status !== 'Draft') {
    invoice.amendmentHistory.push({
      amendedBy: req.user._id,
      amendedByName: req.user.name,
      reason: req.body.amendmentReason,
      previousGrandTotal: prevGrandTotal,
      newGrandTotal: totals.grandTotal,
    });
  }

  await syncEmptyCustomerBillingAddress(customer, req.body.customerBillingAddress);
  invoice.customerId = customer._id;
  invoice.customerSnapshot = buildCustomerSnapshot(
    customer,
    req.body.customerBillingAddress !== undefined
      ? req.body.customerBillingAddress
      : invoice.customerSnapshot?.billingAddress
  );
  if (req.body.invoiceDate) invoice.invoiceDate = new Date(req.body.invoiceDate);
  if (req.body.dueDate) invoice.dueDate = new Date(req.body.dueDate);
  invoice.pricingMode = req.body.pricingMode || invoice.pricingMode;
  if (req.body.billType !== undefined) invoice.billType = normalizeBillType(req.body.billType);
  invoice.taxType = totals.taxType;
  invoice.items = totals.items;
  invoice.additionalDiscountPercentage = totals.additionalDiscountPercentage;
  invoice.additionalDiscountAmount = totals.additionalDiscountAmount;
  invoice.additionalCharges = totals.additionalCharges;
  invoice.subtotalGross = totals.subtotalGross;
  invoice.totalItemDiscount = totals.totalItemDiscount;
  invoice.totalTaxableAmount = totals.totalTaxableAmount;
  invoice.totalCgst = totals.totalCgst;
  invoice.totalSgst = totals.totalSgst;
  invoice.totalIgst = totals.totalIgst;
  invoice.totalGst = totals.totalGst;
  invoice.totalAdditionalCharges = totals.totalAdditionalCharges;
  invoice.roundOff = totals.roundOff;
  invoice.grandTotal = totals.grandTotal;
  invoice.amountInWords = totals.amountInWords;
  invoice.outstandingBalance = round2(Math.max(0, totals.grandTotal - invoice.totalPaid));
  if (req.body.termsAndConditions !== undefined) invoice.termsAndConditions = req.body.termsAndConditions;
  if (req.body.notes !== undefined) invoice.notes = req.body.notes;
  if (req.body.visibleColumns) invoice.visibleColumns = sanitizeVisibleColumns(req.body.visibleColumns);
  const displayOpts = normalizeDocumentDisplayOptions(req.body, invoice);
  invoice.reference = displayOpts.reference;
  invoice.showRefBox = displayOpts.showRefBox;
  invoice.showStamp = displayOpts.showStamp;
  invoice.showSignature = displayOpts.showSignature;
  invoice.updatedBy = req.user._id;

  await invoice.save();

  await logActivity({
    userId: req.user._id,
    userName: req.user.name,
    userEmail: req.user.email,
    action: 'INVOICE_UPDATED',
    module: 'billing',
    resourceId: invoice._id.toString(),
    description: `Updated invoice ${invoice.invoiceNumber}${req.body.amendmentReason ? ` (Amendment: ${req.body.amendmentReason})` : ''}`,
    req,
  });

  res.status(200).json(new ApiResponse(200, invoice, 'Invoice updated successfully'));
});

const deleteInvoice = asyncHandler(async (req, res) => {
  const invoice = await Invoice.findById(req.params.id);
  if (!invoice) throw new ApiError(404, 'Invoice not found');

  const activePaymentCount = await BillingPayment.countDocuments({
    invoiceId: invoice._id,
    isReversed: false,
  });
  if (Number(invoice.totalPaid || 0) > 0 || activePaymentCount > 0) {
    throw new ApiError(
      400,
      'Cannot delete an invoice with recorded payments. Only unpaid invoices without payments can be deleted.'
    );
  }

  await Promise.all([
    Quotation.updateMany(
      { convertedInvoiceId: invoice._id },
      { $set: { convertedInvoiceId: null, status: 'Accepted' } }
    ),
    ProformaInvoice.updateMany(
      { convertedInvoiceId: invoice._id },
      { $set: { convertedInvoiceId: null, convertedInvoiceNumber: '', status: 'Issued' } }
    ),
    BillingPayment.deleteMany({ invoiceId: invoice._id }),
  ]);

  await invoice.deleteOne();

  await logActivity({
    userId: req.user._id,
    userName: req.user.name,
    userEmail: req.user.email,
    action: 'INVOICE_DELETED',
    module: 'billing',
    resourceId: invoice._id.toString(),
    description: `Deleted invoice ${invoice.invoiceNumber}`,
    req,
  });

  res.status(200).json(new ApiResponse(200, { _id: invoice._id }, `Invoice ${invoice.invoiceNumber} deleted successfully`));
});

const issueInvoice = asyncHandler(async (req, res) => {
  const invoice = await Invoice.findById(req.params.id);
  if (!invoice) throw new ApiError(404, 'Invoice not found');
  if (invoice.status !== 'Draft') {
    throw new ApiError(400, `Only Draft invoices can be issued (current status: ${invoice.status})`);
  }

  invoice.status = 'Issued';
  invoice.issuedBy = req.user._id;
  invoice.issuedAt = new Date();
  invoice.updatedBy = req.user._id;
  await invoice.save();

  await logActivity({
    userId: req.user._id,
    userName: req.user.name,
    userEmail: req.user.email,
    action: 'INVOICE_ISSUED',
    module: 'billing',
    resourceId: invoice._id.toString(),
    description: `Issued invoice ${invoice.invoiceNumber} (₹${invoice.grandTotal})`,
    req,
  });

  res.status(200).json(new ApiResponse(200, invoice, `Invoice ${invoice.invoiceNumber} issued`));
});

const cancelInvoice = asyncHandler(async (req, res) => {
  const { reason = '' } = req.body;
  if (!reason || !reason.trim()) {
    throw new ApiError(400, 'Cancellation reason is required');
  }

  const invoice = await Invoice.findById(req.params.id);
  if (!invoice) throw new ApiError(404, 'Invoice not found');
  if (invoice.status === 'Cancelled') throw new ApiError(400, 'Invoice is already cancelled');
  if (invoice.totalPaid > 0) {
    throw new ApiError(400, 'Cannot cancel an invoice with recorded payments. Reverse payments first.');
  }

  const creditNoteNumber = invoice.status !== 'Draft' ? await generateCode('CREDIT_NOTE', 'CN', 4) : '';

  invoice.status = 'Cancelled';
  invoice.cancellationReason = reason.trim();
  invoice.creditNoteNumber = creditNoteNumber;
  invoice.cancelledBy = req.user._id;
  invoice.cancelledAt = new Date();
  invoice.outstandingBalance = 0;
  invoice.updatedBy = req.user._id;
  await invoice.save();

  await logActivity({
    userId: req.user._id,
    userName: req.user.name,
    userEmail: req.user.email,
    action: 'INVOICE_CANCELLED',
    module: 'billing',
    resourceId: invoice._id.toString(),
    description: `Cancelled invoice ${invoice.invoiceNumber}. Reason: ${reason}${creditNoteNumber ? ` (Credit Note: ${creditNoteNumber})` : ''}`,
    req,
  });

  res.status(200).json(new ApiResponse(200, invoice, 'Invoice cancelled successfully'));
});

// ============================================================================
// PAYMENTS MANAGEMENT
// ============================================================================

const getPayments = asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const skip = (page - 1) * limit;
  const { invoiceId = '', customerId = '', paymentMode = '', startDate = '', endDate = '', search = '' } = req.query;

  const filter = { isReversed: false };
  if (invoiceId) filter.invoiceId = invoiceId;
  if (customerId) filter.customerId = customerId;
  if (paymentMode) filter.paymentMode = paymentMode;
  if (startDate || endDate) {
    filter.paymentDate = {};
    if (startDate) filter.paymentDate.$gte = new Date(startDate);
    if (endDate) {
      const e = new Date(endDate);
      e.setHours(23, 59, 59, 999);
      filter.paymentDate.$lte = e;
    }
  }
  if (search && search.trim()) {
    const regex = new RegExp(search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [
      { receiptNumber: regex },
      { invoiceNumber: regex },
      { customerName: regex },
      { transactionReference: regex },
    ];
  }

  const [payments, total] = await Promise.all([
    BillingPayment.find(filter)
      .populate('invoiceId', 'invoiceNumber grandTotal totalPaid outstandingBalance status')
      .populate('customerId', 'customerCode customerName mobile')
      .sort({ paymentDate: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    BillingPayment.countDocuments(filter),
  ]);

  res.status(200).json(
    new ApiResponse(200, {
      payments,
      pagination: { total, page, limit, pages: Math.ceil(total / limit) || 1 },
    }, 'Payments fetched successfully')
  );
});

const recordPayment = asyncHandler(async (req, res) => {
  const {
    invoiceId,
    amount,
    paymentDate = new Date(),
    paymentMode = 'NEFT',
    transactionReference = '',
    remarks = '',
  } = req.body;

  const payAmount = round2(Number(amount));
  if (!payAmount || payAmount <= 0) {
    throw new ApiError(400, 'Payment amount must be greater than zero');
  }

  const invoice = await Invoice.findById(invoiceId);
  if (!invoice) throw new ApiError(404, 'Invoice not found');
  if (invoice.status === 'Draft') {
    throw new ApiError(400, 'Issue the invoice before recording payments');
  }
  if (invoice.status === 'Cancelled') {
    throw new ApiError(400, 'Cannot record payment against a cancelled invoice');
  }
  if (invoice.outstandingBalance <= 0) {
    throw new ApiError(400, 'Invoice is already fully paid');
  }
  if (payAmount > round2(invoice.outstandingBalance + 0.01)) {
    throw new ApiError(
      400,
      `Payment amount (₹${payAmount}) exceeds outstanding balance (₹${invoice.outstandingBalance})`
    );
  }

  const year = new Date(paymentDate).getFullYear();
  const receiptNumber = await generateCode(`PAY_${year}`, `RCPT-${year}`, 4);

  const payment = await BillingPayment.create({
    receiptNumber,
    invoiceId: invoice._id,
    invoiceNumber: invoice.invoiceNumber,
    customerId: invoice.customerId,
    customerName: invoice.customerSnapshot?.customerName || '',
    amount: payAmount,
    paymentDate: new Date(paymentDate),
    paymentMode,
    transactionReference: transactionReference.trim(),
    remarks: remarks.trim(),
    recordedBy: req.user._id,
    recordedByName: req.user.name,
  });

  const nextTotalPaid = round2(invoice.totalPaid + payAmount);
  const nextOutstanding = round2(Math.max(0, invoice.grandTotal - nextTotalPaid));

  invoice.totalPaid = nextTotalPaid;
  invoice.outstandingBalance = nextOutstanding;

  if (nextOutstanding <= 0.01) {
    invoice.outstandingBalance = 0;
    invoice.paymentStatus = 'Paid';
    invoice.status = 'Paid';
  } else {
    invoice.paymentStatus = 'Partially Paid';
    invoice.status = new Date(invoice.dueDate) < new Date() ? 'Overdue' : 'Partially Paid';
  }
  invoice.updatedBy = req.user._id;
  await invoice.save();

  await logActivity({
    userId: req.user._id,
    userName: req.user.name,
    userEmail: req.user.email,
    action: 'INVOICE_PAYMENT_RECORDED',
    module: 'billing',
    resourceId: payment._id.toString(),
    description: `Recorded ${paymentMode} payment of ₹${payAmount} (${receiptNumber}) for ${invoice.invoiceNumber}. Remaining: ₹${invoice.outstandingBalance}`,
    req,
  });

  res.status(201).json(
    new ApiResponse(201, { payment, invoice }, `Payment ${receiptNumber} recorded successfully`)
  );
});

// ============================================================================
// COMPANY DOCUMENT & LETTERHEAD SETTINGS
// ============================================================================

const getDocumentSettings = asyncHandler(async (req, res) => {
  const settings = await getOrCreateSettings();
  res.status(200).json(new ApiResponse(200, settings, 'Company document settings retrieved'));
});

const updateDocumentSettings = asyncHandler(async (req, res) => {
  const settings = await getOrCreateSettings();
  const allowed = [
    'companyLegalName', 'tradeName', 'logoUrl', 'logoPublicId',
    'registeredAddress', 'branchAddress', 'state', 'stateCode', 'pinCode',
    'phone', 'email', 'website', 'gstin', 'cin', 'pan', 'bankDetails',
    'authorizedSignatoryName', 'authorizedSignatoryDesignation',
    'signatureUrl', 'signaturePublicId',
    'stampText', 'stampUrl', 'stampPublicId',
    'showStampOnQuotation', 'showStampOnProforma', 'showStampOnInvoice',
    'headerText', 'footerText',
    'defaultQuotationTerms', 'defaultProformaTerms', 'defaultInvoiceTerms', 'paymentInstructions',
    'quotationPrefix', 'proformaPrefix', 'invoicePrefix', 'defaultGstPercentage',
  ];

  for (const field of allowed) {
    if (req.body[field] !== undefined) {
      settings[field] = req.body[field];
    }
  }
  settings.stampDefaultsVersion = 2;
  settings.updatedBy = req.user._id;
  await settings.save();

  await logActivity({
    userId: req.user._id,
    userName: req.user.name,
    userEmail: req.user.email,
    action: 'BILLING_SETTINGS_UPDATED',
    module: 'billing',
    resourceId: settings._id.toString(),
    description: `Updated company letterhead & document settings for '${settings.companyLegalName}'`,
    req,
  });

  res.status(200).json(new ApiResponse(200, settings, 'Company document settings saved successfully'));
});

const uploadSettingsAsset = asyncHandler(async (req, res) => {
  if (!req.file) throw new ApiError(400, 'Image file is required');
  const assetType = req.body.assetType || 'logo';

  if (process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY) {
    const uploaded = await uploadFile(req.file, 'billing', assetType);
    return res.status(200).json(new ApiResponse(200, uploaded, 'Asset uploaded to Cloudinary'));
  }

  // Fallback to inline base64 data URI if Cloudinary is not configured in local dev
  const base64 = `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`;
  res.status(200).json(new ApiResponse(200, { url: base64, publicId: '' }, 'Asset encoded successfully'));
});

// ============================================================================
// BILLING DASHBOARD & REPORTS (LIVE AGGREGATIONS ONLY)
// ============================================================================

const getBillingDashboard = asyncHandler(async (req, res) => {
  const { startDate = '', endDate = '' } = req.query;

  const dateFilterQtn = {};
  const dateFilterInv = {};
  const dateFilterPay = { isReversed: false };

  if (startDate || endDate) {
    const range = {};
    if (startDate) range.$gte = new Date(startDate);
    if (endDate) {
      const e = new Date(endDate);
      e.setHours(23, 59, 59, 999);
      range.$lte = e;
    }
    dateFilterQtn.quotationDate = range;
    dateFilterInv.invoiceDate = range;
    dateFilterPay.paymentDate = range;
  }

  // Auto-refresh overdue status before KPI count
  await Invoice.updateMany(
    {
      status: { $in: ['Issued', 'Partially Paid'] },
      dueDate: { $lt: new Date() },
      outstandingBalance: { $gt: 0 },
    },
    { $set: { status: 'Overdue' } }
  );

  const [
    totalProducts,
    activeProducts,
    totalCustomers,
    totalQuotations,
    pendingQuotations,
    acceptedQuotations,
    totalProformaInvoices,
    openProformaInvoices,
    totalInvoices,
    paidInvoices,
    overdueInvoices,
    invoiceFinancials,
    recentQuotations,
    recentInvoices,
    topSellingProducts,
    monthlyInvoices,
    monthlyQuotations,
    paymentSummary,
  ] = await Promise.all([
    BillingProduct.countDocuments(),
    BillingProduct.countDocuments({ status: 'Active' }),
    BillingCustomer.countDocuments({ isActive: true }),
    Quotation.countDocuments(dateFilterQtn),
    Quotation.countDocuments({ ...dateFilterQtn, status: { $in: ['Draft', 'Sent'] } }),
    Quotation.countDocuments({ ...dateFilterQtn, status: { $in: ['Accepted', 'Converted to Invoice'] } }),
    ProformaInvoice.countDocuments({ status: { $ne: 'Cancelled' } }),
    ProformaInvoice.countDocuments({ status: { $in: ['Draft', 'Issued', 'Approved'] } }),
    Invoice.countDocuments({ ...dateFilterInv, status: { $ne: 'Cancelled' } }),
    Invoice.countDocuments({ ...dateFilterInv, status: 'Paid' }),
    Invoice.countDocuments({ ...dateFilterInv, status: 'Overdue' }),
    Invoice.aggregate([
      { $match: { ...dateFilterInv, status: { $nin: ['Draft', 'Cancelled'] } } },
      {
        $group: {
          _id: null,
          totalBilled: { $sum: '$grandTotal' },
          totalCollected: { $sum: '$totalPaid' },
          totalOutstanding: { $sum: '$outstandingBalance' },
        },
      },
    ]),
    Quotation.find(dateFilterQtn)
      .select('quotationNumber quotationDate validUntil customerSnapshot.customerName grandTotal status')
      .sort({ quotationDate: -1, createdAt: -1 })
      .limit(6)
      .lean(),
    Invoice.find(dateFilterInv)
      .select('invoiceNumber invoiceDate dueDate customerSnapshot.customerName grandTotal totalPaid outstandingBalance status paymentStatus')
      .sort({ invoiceDate: -1, createdAt: -1 })
      .limit(6)
      .lean(),
    Invoice.aggregate([
      { $match: { ...dateFilterInv, status: { $nin: ['Draft', 'Cancelled'] } } },
      { $unwind: '$items' },
      {
        $group: {
          _id: {
            productId: '$items.productId',
            productName: '$items.productName',
            productCode: '$items.productCode',
            brand: '$items.brand',
          },
          totalQty: { $sum: '$items.quantity' },
          totalRevenue: { $sum: '$items.lineTotal' },
          invoiceCount: { $sum: 1 },
        },
      },
      { $sort: { totalRevenue: -1 } },
      { $limit: 8 },
    ]),
    Invoice.aggregate([
      { $match: { ...dateFilterInv, status: { $ne: 'Cancelled' } } },
      {
        $group: {
          _id: {
            year: { $year: '$invoiceDate' },
            month: { $month: '$invoiceDate' },
          },
          totalAmount: { $sum: '$grandTotal' },
          paidAmount: { $sum: '$totalPaid' },
          count: { $sum: 1 },
        },
      },
      { $sort: { '_id.year': 1, '_id.month': 1 } },
      { $limit: 12 },
    ]),
    Quotation.aggregate([
      { $match: dateFilterQtn },
      {
        $group: {
          _id: {
            year: { $year: '$quotationDate' },
            month: { $month: '$quotationDate' },
          },
          totalAmount: { $sum: '$grandTotal' },
          count: { $sum: 1 },
        },
      },
      { $sort: { '_id.year': 1, '_id.month': 1 } },
      { $limit: 12 },
    ]),
    BillingPayment.aggregate([
      { $match: dateFilterPay },
      {
        $group: {
          _id: '$paymentMode',
          totalAmount: { $sum: '$amount' },
          count: { $sum: 1 },
        },
      },
      { $sort: { totalAmount: -1 } },
    ]),
  ]);

  const fin = invoiceFinancials[0] || { totalBilled: 0, totalCollected: 0, totalOutstanding: 0 };

  res.status(200).json(
    new ApiResponse(200, {
      kpis: {
        totalProducts,
        activeProducts,
        totalCustomers,
        totalQuotations,
        pendingQuotations,
        acceptedQuotations,
        totalProformaInvoices,
        openProformaInvoices,
        totalInvoices,
        paidInvoices,
        overdueInvoices,
        totalBilled: round2(fin.totalBilled),
        totalCollected: round2(fin.totalCollected),
        outstandingAmount: round2(fin.totalOutstanding),
      },
      recentQuotations,
      recentInvoices,
      topSellingProducts: topSellingProducts.map((p) => ({
        productId: p._id.productId,
        productName: p._id.productName,
        productCode: p._id.productCode,
        brand: p._id.brand,
        totalQty: round2(p.totalQty),
        totalRevenue: round2(p.totalRevenue),
        invoiceCount: p.invoiceCount,
      })),
      monthlyInvoices,
      monthlyQuotations,
      paymentSummary,
    }, 'Billing dashboard analytics retrieved')
  );
});

const getBillingReports = asyncHandler(async (req, res) => {
  const { startDate = '', endDate = '', customerId = '' } = req.query;
  const invMatch = { status: { $ne: 'Cancelled' } };
  const qtnMatch = {};

  if (customerId) {
    invMatch.customerId = customerId;
    qtnMatch.customerId = customerId;
  }
  if (startDate || endDate) {
    const range = {};
    if (startDate) range.$gte = new Date(startDate);
    if (endDate) {
      const e = new Date(endDate);
      e.setHours(23, 59, 59, 999);
      range.$lte = e;
    }
    invMatch.invoiceDate = range;
    qtnMatch.quotationDate = range;
  }

  const [customerReceivables, gstSummary, quotationStatusBreakdown] = await Promise.all([
    Invoice.aggregate([
      { $match: { ...invMatch, status: { $nin: ['Draft', 'Cancelled'] } } },
      {
        $group: {
          _id: '$customerId',
          customerName: { $first: '$customerSnapshot.customerName' },
          gstin: { $first: '$customerSnapshot.gstin' },
          invoiceCount: { $sum: 1 },
          totalBilled: { $sum: '$grandTotal' },
          totalPaid: { $sum: '$totalPaid' },
          outstandingBalance: { $sum: '$outstandingBalance' },
        },
      },
      { $sort: { outstandingBalance: -1, totalBilled: -1 } },
    ]),
    Invoice.aggregate([
      { $match: { ...invMatch, status: { $nin: ['Draft', 'Cancelled'] } } },
      {
        $group: {
          _id: null,
          totalTaxable: { $sum: '$totalTaxableAmount' },
          totalCgst: { $sum: '$totalCgst' },
          totalSgst: { $sum: '$totalSgst' },
          totalIgst: { $sum: '$totalIgst' },
          totalGst: { $sum: '$totalGst' },
          grandTotal: { $sum: '$grandTotal' },
        },
      },
    ]),
    Quotation.aggregate([
      { $match: qtnMatch },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
          totalAmount: { $sum: '$grandTotal' },
        },
      },
    ]),
  ]);

  res.status(200).json(
    new ApiResponse(200, {
      customerReceivables,
      gstSummary: gstSummary[0] || {
        totalTaxable: 0,
        totalCgst: 0,
        totalSgst: 0,
        totalIgst: 0,
        totalGst: 0,
        grandTotal: 0,
      },
      quotationStatusBreakdown,
    }, 'Billing reports generated')
  );
});

/**
 * @desc Chronological Customer Ledger Statement (Invoices, Credit Notes & Payments with Running Balance)
 * @route GET /api/billing/customers/:id/ledger
 */
const getCustomerLedger = asyncHandler(async (req, res) => {
  const customer = await BillingCustomer.findById(req.params.id).lean();
  if (!customer) throw new ApiError(404, 'Customer not found');

  const { startDate = '', endDate = '' } = req.query;
  const start = startDate ? new Date(startDate) : null;
  const end = endDate ? new Date(endDate) : null;
  if (end) end.setHours(23, 59, 59, 999);

  // Fetch all non-draft invoices (issued or cancelled-after-issue with credit note) and non-reversed payments
  const [invoices, payments] = await Promise.all([
    Invoice.find({
      customerId: customer._id,
      $or: [
        { status: { $nin: ['Draft', 'Cancelled'] } },
        { status: 'Cancelled', creditNoteNumber: { $ne: '' } },
      ],
    })
      .select('invoiceNumber invoiceDate dueDate grandTotal status creditNoteNumber cancelledAt cancellationReason quotationNumber createdAt')
      .lean(),
    BillingPayment.find({
      customerId: customer._id,
      isReversed: false,
    })
      .select('receiptNumber paymentDate paymentMode transactionReference remarks amount invoiceNumber createdAt')
      .lean(),
  ]);

  // Build unified chronological ledger entries
  const allEntries = [];

  for (const inv of invoices) {
    allEntries.push({
      date: new Date(inv.invoiceDate),
      createdAt: new Date(inv.createdAt || inv.invoiceDate),
      sortPriority: 1, // Debits before Credits on identical timestamp
      entryType: 'INVOICE',
      referenceNumber: inv.invoiceNumber,
      description: inv.quotationNumber
        ? `Tax Invoice (Ref Qtn: ${inv.quotationNumber})`
        : 'Tax Invoice Issued',
      status: inv.status,
      debit: round2(inv.grandTotal),
      credit: 0,
    });

    if (inv.status === 'Cancelled' && inv.creditNoteNumber) {
      allEntries.push({
        date: new Date(inv.cancelledAt || inv.invoiceDate),
        createdAt: new Date(inv.cancelledAt || inv.createdAt || inv.invoiceDate),
        sortPriority: 2,
        entryType: 'CREDIT_NOTE',
        referenceNumber: inv.creditNoteNumber,
        description: `Credit Note against ${inv.invoiceNumber}${inv.cancellationReason ? ` — ${inv.cancellationReason}` : ''}`,
        status: 'Cancelled',
        debit: 0,
        credit: round2(inv.grandTotal),
      });
    }
  }

  for (const pay of payments) {
    allEntries.push({
      date: new Date(pay.paymentDate),
      createdAt: new Date(pay.createdAt || pay.paymentDate),
      sortPriority: 2,
      entryType: 'PAYMENT',
      referenceNumber: pay.receiptNumber,
      description: `Payment (${pay.paymentMode}) for ${pay.invoiceNumber}${pay.transactionReference ? ` • Ref: ${pay.transactionReference}` : ''}${pay.remarks ? ` — ${pay.remarks}` : ''}`,
      status: pay.paymentMode,
      debit: 0,
      credit: round2(pay.amount),
    });
  }

  allEntries.sort((a, b) => {
    const tDiff = a.date.getTime() - b.date.getTime();
    if (tDiff !== 0) return tDiff;
    if (a.sortPriority !== b.sortPriority) return a.sortPriority - b.sortPriority;
    return a.createdAt.getTime() - b.createdAt.getTime();
  });

  let openingBalance = 0;
  let runningBalance = 0;
  let periodDebits = 0;
  let periodCredits = 0;
  const statement = [];

  for (const entry of allEntries) {
    if (start && entry.date < start) {
      openingBalance = round2(openingBalance + entry.debit - entry.credit);
      runningBalance = openingBalance;
      continue;
    }
    if (end && entry.date > end) {
      continue;
    }

    runningBalance = round2(runningBalance + entry.debit - entry.credit);
    periodDebits = round2(periodDebits + entry.debit);
    periodCredits = round2(periodCredits + entry.credit);

    statement.push({
      date: entry.date,
      entryType: entry.entryType,
      referenceNumber: entry.referenceNumber,
      description: entry.description,
      status: entry.status,
      debit: entry.debit,
      credit: entry.credit,
      runningBalance,
    });
  }

  const closingBalance = statement.length > 0 ? runningBalance : openingBalance;

  res.status(200).json(
    new ApiResponse(200, {
      customer,
      period: {
        startDate: startDate || null,
        endDate: endDate || null,
      },
      summary: {
        openingBalance,
        totalDebits: periodDebits,
        totalCredits: periodCredits,
        closingBalance,
        transactionCount: statement.length,
      },
      statement,
    }, 'Customer ledger statement generated')
  );
});

module.exports = {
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
};
