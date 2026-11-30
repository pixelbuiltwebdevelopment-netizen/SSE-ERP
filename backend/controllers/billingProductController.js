const XLSX = require('xlsx');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const ApiResponse = require('../utils/ApiResponse');
const BillingCounter = require('../models/BillingCounter');
const BillingProduct = require('../models/BillingProduct');
const ProductCategory = require('../models/ProductCategory');
const ProductBrand = require('../models/ProductBrand');
const PriceList = require('../models/PriceList');
const PriceListItem = require('../models/PriceListItem');
const ProductPriceHistory = require('../models/ProductPriceHistory');
const ExcelImportHistory = require('../models/ExcelImportHistory');
const Quotation = require('../models/Quotation');
const Invoice = require('../models/Invoice');
const { logActivity } = require('../services/auditService');
const { uploadFile } = require('../services/cloudinaryService');
const { calculateProductPricing, round2 } = require('../services/billingCalculationService');
const { parseAndPreviewWorkbook, inferSheetProfile } = require('../services/excelImportService');

const generateCode = async (counterKey, prefix, pad = 4) => {
  const seq = await BillingCounter.getNextSequence(counterKey);
  return `${prefix}-${String(seq).padStart(pad, '0')}`;
};

// ============================================================================
// CATEGORIES & BRANDS
// ============================================================================

const getCategories = asyncHandler(async (req, res) => {
  const categories = await ProductCategory.find().sort({ name: 1 }).lean();
  res.status(200).json(new ApiResponse(200, categories, 'Categories fetched successfully'));
});

const createCategory = asyncHandler(async (req, res) => {
  const { name, code, subcategories, defaultHsnCode, defaultGstPercentage, description } = req.body;
  if (!name || !name.trim()) throw new ApiError(400, 'Category name is required');

  const existing = await ProductCategory.findOne({ name: new RegExp(`^${name.trim()}$`, 'i') });
  if (existing) throw new ApiError(409, 'Category already exists');

  const category = await ProductCategory.create({
    name: name.trim(),
    code: (code || name.trim().slice(0, 4)).toUpperCase(),
    subcategories: Array.isArray(subcategories) ? subcategories : [],
    defaultHsnCode: defaultHsnCode || '',
    defaultGstPercentage: defaultGstPercentage ?? 18,
    description: description || '',
    createdBy: req.user._id,
  });

  res.status(201).json(new ApiResponse(201, category, 'Category created successfully'));
});

const getBrands = asyncHandler(async (req, res) => {
  const brands = await ProductBrand.find().sort({ name: 1 }).lean();
  res.status(200).json(new ApiResponse(200, brands, 'Brands fetched successfully'));
});

const createBrand = asyncHandler(async (req, res) => {
  const { name, code, defaultDiscountPercentage, description } = req.body;
  if (!name || !name.trim()) throw new ApiError(400, 'Brand name is required');

  const existing = await ProductBrand.findOne({ name: new RegExp(`^${name.trim()}$`, 'i') });
  if (existing) throw new ApiError(409, 'Brand already exists');

  const brand = await ProductBrand.create({
    name: name.trim(),
    code: (code || name.trim().slice(0, 4)).toUpperCase(),
    defaultDiscountPercentage: defaultDiscountPercentage ?? 0,
    description: description || '',
    createdBy: req.user._id,
  });

  res.status(201).json(new ApiResponse(201, brand, 'Brand created successfully'));
});

// ============================================================================
// PRODUCT CATALOGUE CRUD & PRICE HISTORY
// ============================================================================

const getProducts = asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(2000, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const skip = (page - 1) * limit;

  const {
    search = '',
    brand = '',
    category = '',
    priceListId = '',
    status = '',
    sortBy = 'createdAt',
    sortOrder = 'desc',
  } = req.query;

  const filter = {};
  if (status) filter.status = status;
  if (brand) filter.brandName = new RegExp(brand.trim(), 'i');
  if (category) filter.categoryName = new RegExp(category.trim(), 'i');
  if (priceListId) filter.sourcePriceListId = priceListId;

  if (search && search.trim()) {
    const regex = new RegExp(search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [
      { productCode: regex },
      { productName: regex },
      { description: regex },
      { catalogueNumber: regex },
      { brandName: regex },
      { hsnCode: regex },
      { categoryName: regex },
    ];
  }

  const allowedSortFields = ['createdAt', 'productName', 'productCode', 'listPrice', 'sellingPrice', 'finalUnitPrice', 'brandName', 'categoryName'];
  const sortField = allowedSortFields.includes(sortBy) ? sortBy : 'createdAt';
  const sortOptions = { [sortField]: sortOrder === 'asc' ? 1 : -1 };

  const [products, total, distinctBrands, distinctCategories] = await Promise.all([
    BillingProduct.find(filter)
      .populate('sourcePriceListId', 'name priceListCode effectiveDate isActive')
      .sort(sortOptions)
      .skip(skip)
      .limit(limit)
      .lean(),
    BillingProduct.countDocuments(filter),
    BillingProduct.distinct('brandName', { brandName: { $ne: '' } }),
    BillingProduct.distinct('categoryName', { categoryName: { $ne: '' } }),
  ]);

  res.status(200).json(
    new ApiResponse(200, {
      products,
      filters: {
        brands: distinctBrands.sort(),
        categories: distinctCategories.sort(),
      },
      pagination: {
        total,
        page,
        limit,
        pages: Math.ceil(total / limit) || 1,
      },
    }, 'Products retrieved successfully')
  );
});

const getProductById = asyncHandler(async (req, res) => {
  const product = await BillingProduct.findById(req.params.id)
    .populate('sourcePriceListId', 'name priceListCode effectiveDate pricingRuleType isActive')
    .lean();

  if (!product) throw new ApiError(404, 'Product not found');

  const [priceHistory, priceListEntries] = await Promise.all([
    ProductPriceHistory.find({ productId: product._id }).sort({ createdAt: -1 }).limit(50).lean(),
    PriceListItem.find({ productId: product._id })
      .populate('priceListId', 'name priceListCode brand sourceWorksheet effectiveDate isActive')
      .sort({ effectiveDate: -1 })
      .lean(),
  ]);

  res.status(200).json(
    new ApiResponse(200, { product, priceHistory, priceListEntries }, 'Product details retrieved')
  );
});

const checkDuplicateProduct = asyncHandler(async (req, res) => {
  const { productName = '', catalogueNumber = '', brandName = '', excludeId = '' } = req.query;
  const conditions = [];

  if (catalogueNumber && catalogueNumber.trim()) {
    conditions.push({ catalogueNumber: new RegExp(`^${catalogueNumber.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') });
  }
  if (productName && productName.trim()) {
    const nameMatch = { productName: new RegExp(`^${productName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') };
    if (brandName && brandName.trim()) {
      nameMatch.brandName = new RegExp(`^${brandName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
    }
    conditions.push(nameMatch);
  }

  if (conditions.length === 0) {
    return res.status(200).json(new ApiResponse(200, { duplicates: [] }, 'No criteria provided'));
  }

  const query = { $or: conditions };
  if (excludeId) query._id = { $ne: excludeId };

  const duplicates = await BillingProduct.find(query)
    .select('productCode productName catalogueNumber brandName listPrice finalUnitPrice status')
    .limit(10)
    .lean();

  res.status(200).json(new ApiResponse(200, { duplicates }, 'Duplicate check complete'));
});

const createProduct = asyncHandler(async (req, res) => {
  const {
    productName,
    description = '',
    categoryName = 'General',
    subcategory = '',
    brandName = '',
    catalogueNumber = '',
    hsnCode = '',
    unit = 'Nos',
    listPrice = 0,
    purchasePrice = 0,
    discountPercentage = 0,
    gstPercentage = 18,
    pricingRuleType = 'STANDARD',
    pricingMetadata = {},
    productImage = {},
    sourcePriceListId = null,
    effectiveDate = new Date(),
    variantLabel = '',
    status = 'Active',
    confirmDuplicate = false,
  } = req.body;

  if (!productName || !productName.trim()) {
    throw new ApiError(400, 'Product name is required');
  }

  // Prevent accidental duplicate registration unless explicitly confirmed as variant
  if (!confirmDuplicate && (catalogueNumber || productName)) {
    const dupConditions = [];
    if (catalogueNumber && catalogueNumber.trim()) {
      dupConditions.push({ catalogueNumber: new RegExp(`^${catalogueNumber.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') });
    }
    dupConditions.push({
      productName: new RegExp(`^${productName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
      brandName: new RegExp(`^${(brandName || '').trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
    });

    const existing = await BillingProduct.findOne({ $or: dupConditions }).lean();
    if (existing) {
      throw new ApiError(
        409,
        `Potential duplicate product found (${existing.productCode}: ${existing.productName}). Confirm variant creation if intentional.`
      );
    }
  }

  let priceListDoc = null;
  if (sourcePriceListId) {
    priceListDoc = await PriceList.findById(sourcePriceListId).lean();
  }

  const calc = calculateProductPricing({
    pricingRuleType,
    listPrice: Number(listPrice) || 0,
    purchasePrice: Number(purchasePrice) || 0,
    discountPercentage: Number(discountPercentage) || 0,
    gstPercentage: Number(gstPercentage) ?? 18,
    pricingConfig: priceListDoc?.pricingConfig || {},
    metadata: pricingMetadata,
  });

  // Upsert category and brand references cleanly
  let categoryDoc = null;
  if (categoryName && categoryName.trim()) {
    categoryDoc = await ProductCategory.findOneAndUpdate(
      { name: categoryName.trim() },
      { $setOnInsert: { name: categoryName.trim(), defaultGstPercentage: calc.gstPercentage, createdBy: req.user._id } },
      { upsert: true, new: true }
    );
  }

  let brandDoc = null;
  if (brandName && brandName.trim()) {
    brandDoc = await ProductBrand.findOneAndUpdate(
      { name: brandName.trim() },
      { $setOnInsert: { name: brandName.trim(), createdBy: req.user._id } },
      { upsert: true, new: true }
    );
  }

  const productCode = await generateCode('PRODUCT', 'PRD', 5);

  const product = await BillingProduct.create({
    productCode,
    productName: productName.trim(),
    description: description.trim(),
    categoryId: categoryDoc?._id || null,
    categoryName: categoryName.trim() || 'General',
    subcategory: subcategory.trim(),
    brandId: brandDoc?._id || null,
    brandName: brandName.trim(),
    catalogueNumber: catalogueNumber.trim(),
    hsnCode: hsnCode.trim(),
    unit: unit.trim() || 'Nos',
    listPrice: calc.listPrice,
    purchasePrice: calc.purchasePrice,
    sellingPrice: calc.sellingPrice,
    discountPercentage: calc.discountPercentage,
    discountAmount: calc.discountAmount,
    gstPercentage: calc.gstPercentage,
    finalUnitPrice: calc.finalUnitPrice,
    pricingRuleType,
    pricingMetadata,
    productImage: {
      url: productImage?.url || '',
      publicId: productImage?.publicId || '',
    },
    sourcePriceListId: priceListDoc?._id || null,
    sourcePriceListName: priceListDoc?.name || 'Manual Entry',
    effectiveDate: effectiveDate ? new Date(effectiveDate) : new Date(),
    variantLabel: variantLabel.trim(),
    status,
    createdBy: req.user._id,
    updatedBy: req.user._id,
  });

  if (priceListDoc) {
    await PriceListItem.findOneAndUpdate(
      { priceListId: priceListDoc._id, productId: product._id },
      {
        listPrice: calc.listPrice,
        purchasePrice: calc.purchasePrice,
        sellingPrice: calc.sellingPrice,
        discountPercentage: calc.discountPercentage,
        discountAmount: calc.discountAmount,
        gstPercentage: calc.gstPercentage,
        finalUnitPrice: calc.finalUnitPrice,
        pricingRuleType,
        pricingMetadata,
        effectiveDate: product.effectiveDate,
        isActive: true,
        createdBy: req.user._id,
        updatedBy: req.user._id,
      },
      { upsert: true, new: true }
    );
  }

  await ProductPriceHistory.create({
    productId: product._id,
    priceListId: priceListDoc?._id || null,
    priceListName: product.sourcePriceListName,
    previousListPrice: 0,
    newListPrice: calc.listPrice,
    previousDiscountPercentage: 0,
    newDiscountPercentage: calc.discountPercentage,
    previousSellingPrice: 0,
    newSellingPrice: calc.sellingPrice,
    previousFinalUnitPrice: 0,
    newFinalUnitPrice: calc.finalUnitPrice,
    effectiveDate: product.effectiveDate,
    changeReason: 'Initial Product Registration',
    changedBy: req.user._id,
    changedByName: req.user.name,
  });

  await logActivity({
    userId: req.user._id,
    userName: req.user.name,
    userEmail: req.user.email,
    action: 'BILLING_PRODUCT_CREATED',
    module: 'billing',
    resourceId: product._id.toString(),
    description: `Registered product ${product.productCode} (${product.productName}) at ₹${product.finalUnitPrice}`,
    req,
  });

  res.status(201).json(new ApiResponse(201, product, 'Product registered successfully'));
});

const updateProduct = asyncHandler(async (req, res) => {
  const existing = await BillingProduct.findById(req.params.id);
  if (!existing) throw new ApiError(404, 'Product not found');

  const {
    productName,
    description,
    categoryName,
    subcategory,
    brandName,
    catalogueNumber,
    hsnCode,
    unit,
    listPrice,
    purchasePrice,
    discountPercentage,
    gstPercentage,
    pricingRuleType,
    pricingMetadata,
    productImage,
    effectiveDate,
    variantLabel,
    status,
    changeReason,
  } = req.body;

  const nextRuleType = pricingRuleType || existing.pricingRuleType;
  const nextLp = listPrice !== undefined ? Number(listPrice) : existing.listPrice;
  const nextPp = purchasePrice !== undefined ? Number(purchasePrice) : existing.purchasePrice;
  const nextDisc = discountPercentage !== undefined ? Number(discountPercentage) : existing.discountPercentage;
  const nextGst = gstPercentage !== undefined ? Number(gstPercentage) : existing.gstPercentage;

  const calc = calculateProductPricing({
    pricingRuleType: nextRuleType,
    listPrice: nextLp,
    purchasePrice: nextPp,
    discountPercentage: nextDisc,
    gstPercentage: nextGst,
    metadata: pricingMetadata || existing.pricingMetadata,
  });

  const priceChanged =
    calc.listPrice !== existing.listPrice ||
    calc.discountPercentage !== existing.discountPercentage ||
    calc.finalUnitPrice !== existing.finalUnitPrice;

  if (priceChanged) {
    await ProductPriceHistory.create({
      productId: existing._id,
      priceListId: existing.sourcePriceListId,
      priceListName: existing.sourcePriceListName,
      previousListPrice: existing.listPrice,
      newListPrice: calc.listPrice,
      previousDiscountPercentage: existing.discountPercentage,
      newDiscountPercentage: calc.discountPercentage,
      previousSellingPrice: existing.sellingPrice,
      newSellingPrice: calc.sellingPrice,
      previousFinalUnitPrice: existing.finalUnitPrice,
      newFinalUnitPrice: calc.finalUnitPrice,
      effectiveDate: effectiveDate ? new Date(effectiveDate) : new Date(),
      changeReason: changeReason || 'Product Price Update',
      changedBy: req.user._id,
      changedByName: req.user.name,
    });
  }

  if (productName !== undefined) existing.productName = productName.trim();
  if (description !== undefined) existing.description = description.trim();
  if (categoryName !== undefined) existing.categoryName = categoryName.trim();
  if (subcategory !== undefined) existing.subcategory = subcategory.trim();
  if (brandName !== undefined) existing.brandName = brandName.trim();
  if (catalogueNumber !== undefined) existing.catalogueNumber = catalogueNumber.trim();
  if (hsnCode !== undefined) existing.hsnCode = hsnCode.trim();
  if (unit !== undefined) existing.unit = unit.trim();
  if (productImage !== undefined) existing.productImage = productImage;
  if (variantLabel !== undefined) existing.variantLabel = variantLabel.trim();
  if (status !== undefined) existing.status = status;
  if (effectiveDate !== undefined) existing.effectiveDate = new Date(effectiveDate);
  if (pricingMetadata !== undefined) existing.pricingMetadata = pricingMetadata;

  existing.pricingRuleType = nextRuleType;
  existing.listPrice = calc.listPrice;
  existing.purchasePrice = calc.purchasePrice;
  existing.sellingPrice = calc.sellingPrice;
  existing.discountPercentage = calc.discountPercentage;
  existing.discountAmount = calc.discountAmount;
  existing.gstPercentage = calc.gstPercentage;
  existing.finalUnitPrice = calc.finalUnitPrice;
  existing.updatedBy = req.user._id;

  await existing.save();

  await logActivity({
    userId: req.user._id,
    userName: req.user.name,
    userEmail: req.user.email,
    action: 'BILLING_PRODUCT_UPDATED',
    module: 'billing',
    resourceId: existing._id.toString(),
    description: `Updated product ${existing.productCode} (${existing.productName})`,
    req,
  });

  res.status(200).json(new ApiResponse(200, existing, 'Product updated successfully'));
});

const deleteOrDeactivateProduct = asyncHandler(async (req, res) => {
  const product = await BillingProduct.findById(req.params.id);
  if (!product) throw new ApiError(404, 'Product not found');

  const [inQuotation, inInvoice] = await Promise.all([
    Quotation.exists({ 'items.productId': product._id }),
    Invoice.exists({ 'items.productId': product._id }),
  ]);

  if (inQuotation || inInvoice) {
    product.status = 'Inactive';
    product.updatedBy = req.user._id;
    await product.save();
    return res.status(200).json(
      new ApiResponse(
        200,
        { product, action: 'deactivated' },
        'Product is referenced in quotations/invoices and was safely deactivated instead of deleted.'
      )
    );
  }

  await BillingProduct.findByIdAndDelete(product._id);
  await PriceListItem.deleteMany({ productId: product._id });

  await logActivity({
    userId: req.user._id,
    userName: req.user.name,
    userEmail: req.user.email,
    action: 'BILLING_PRODUCT_DELETED',
    module: 'billing',
    resourceId: product._id.toString(),
    description: `Deleted unused product ${product.productCode} (${product.productName})`,
    req,
  });

  res.status(200).json(new ApiResponse(200, { action: 'deleted' }, 'Product deleted permanently'));
});

const bulkUpdateProductPrices = asyncHandler(async (req, res) => {
  const { productIds = [], mode = 'PERCENTAGE_ADJUST', value = 0, changeReason = 'Bulk Price Update' } = req.body;
  if (!Array.isArray(productIds) || productIds.length === 0) {
    throw new ApiError(400, 'Select at least one product for bulk price update');
  }

  const numVal = Number(value);
  if (Number.isNaN(numVal)) throw new ApiError(400, 'Invalid adjustment value');

  const products = await BillingProduct.find({ _id: { $in: productIds } });
  let updatedCount = 0;

  for (const prod of products) {
    const prevLp = prod.listPrice;
    const prevDisc = prod.discountPercentage;
    const prevSelling = prod.sellingPrice;
    const prevFinal = prod.finalUnitPrice;

    let nextLp = prevLp;
    let nextDisc = prevDisc;

    if (mode === 'PERCENTAGE_ADJUST') {
      nextLp = round2(Math.max(0, prevLp * (1 + numVal / 100)));
    } else if (mode === 'SET_DISCOUNT') {
      nextDisc = Math.max(0, Math.min(100, numVal));
    } else if (mode === 'FIXED_ADD') {
      nextLp = round2(Math.max(0, prevLp + numVal));
    }

    const calc = calculateProductPricing({
      pricingRuleType: prod.pricingRuleType,
      listPrice: nextLp,
      purchasePrice: prod.purchasePrice,
      discountPercentage: nextDisc,
      gstPercentage: prod.gstPercentage,
      metadata: prod.pricingMetadata,
    });

    prod.listPrice = calc.listPrice;
    prod.discountPercentage = calc.discountPercentage;
    prod.discountAmount = calc.discountAmount;
    prod.sellingPrice = calc.sellingPrice;
    prod.finalUnitPrice = calc.finalUnitPrice;
    prod.updatedBy = req.user._id;
    await prod.save();

    await ProductPriceHistory.create({
      productId: prod._id,
      priceListId: prod.sourcePriceListId,
      priceListName: prod.sourcePriceListName,
      previousListPrice: prevLp,
      newListPrice: calc.listPrice,
      previousDiscountPercentage: prevDisc,
      newDiscountPercentage: calc.discountPercentage,
      previousSellingPrice: prevSelling,
      newSellingPrice: calc.sellingPrice,
      previousFinalUnitPrice: prevFinal,
      newFinalUnitPrice: calc.finalUnitPrice,
      effectiveDate: new Date(),
      changeReason,
      changedBy: req.user._id,
      changedByName: req.user.name,
    });

    updatedCount++;
  }

  await logActivity({
    userId: req.user._id,
    userName: req.user.name,
    userEmail: req.user.email,
    action: 'BILLING_BULK_PRICE_UPDATE',
    module: 'billing',
    description: `Bulk updated prices for ${updatedCount} products (${mode}: ${numVal})`,
    req,
  });

  res.status(200).json(new ApiResponse(200, { updatedCount }, `Updated prices for ${updatedCount} products`));
});

/**
 * Bulk edit product fields (Product Name, Catalogue No, List Price, Discount %) from Excel Grid View
 * PUT /api/billing/products/bulk-edit
 */
const bulkEditProducts = asyncHandler(async (req, res) => {
  const { items = [], changeReason = 'Excel Grid Bulk Edit' } = req.body;
  if (!Array.isArray(items) || items.length === 0) {
    throw new ApiError(400, 'No edited product rows submitted');
  }

  let updatedCount = 0;
  for (const row of items) {
    if (!row._id) continue;
    const prod = await BillingProduct.findById(row._id);
    if (!prod) continue;

    const nextName = row.productName !== undefined ? String(row.productName).trim() : prod.productName;
    if (!nextName) {
      throw new ApiError(400, `Product name cannot be empty (${prod.productCode})`);
    }
    const nextCatNo = row.catalogueNumber !== undefined ? String(row.catalogueNumber).trim() : prod.catalogueNumber;
    const nextLp = row.listPrice !== undefined ? Number(row.listPrice) : prod.listPrice;
    const nextDisc = row.discountPercentage !== undefined ? Number(row.discountPercentage) : prod.discountPercentage;

    if (Number.isNaN(nextLp) || nextLp < 0) {
      throw new ApiError(400, `Invalid List Price for ${prod.productCode}`);
    }
    if (Number.isNaN(nextDisc) || nextDisc < 0 || nextDisc > 100) {
      throw new ApiError(400, `Invalid Discount % for ${prod.productCode}`);
    }

    const calc = calculateProductPricing({
      pricingRuleType: prod.pricingRuleType,
      listPrice: nextLp,
      purchasePrice: prod.purchasePrice,
      discountPercentage: nextDisc,
      gstPercentage: prod.gstPercentage,
      metadata: prod.pricingMetadata,
    });

    const priceChanged =
      calc.listPrice !== prod.listPrice ||
      calc.discountPercentage !== prod.discountPercentage ||
      calc.finalUnitPrice !== prod.finalUnitPrice;

    if (priceChanged) {
      await ProductPriceHistory.create({
        productId: prod._id,
        priceListId: prod.sourcePriceListId,
        priceListName: prod.sourcePriceListName,
        previousListPrice: prod.listPrice,
        newListPrice: calc.listPrice,
        previousDiscountPercentage: prod.discountPercentage,
        newDiscountPercentage: calc.discountPercentage,
        previousSellingPrice: prod.sellingPrice,
        newSellingPrice: calc.sellingPrice,
        previousFinalUnitPrice: prod.finalUnitPrice,
        newFinalUnitPrice: calc.finalUnitPrice,
        effectiveDate: new Date(),
        changeReason,
        changedBy: req.user._id,
        changedByName: req.user.name,
      });
    }

    prod.productName = nextName;
    prod.catalogueNumber = nextCatNo;
    prod.listPrice = calc.listPrice;
    prod.discountPercentage = calc.discountPercentage;
    prod.discountAmount = calc.discountAmount;
    prod.sellingPrice = calc.sellingPrice;
    prod.finalUnitPrice = calc.finalUnitPrice;
    prod.updatedBy = req.user._id;
    await prod.save();
    updatedCount++;
  }

  await logActivity({
    userId: req.user._id,
    userName: req.user.name,
    userEmail: req.user.email,
    action: 'BILLING_PRODUCTS_BULK_EDITED',
    module: 'billing',
    description: `Bulk edited ${updatedCount} product(s) via Excel Grid Editor`,
    req,
  });

  res.status(200).json(new ApiResponse(200, { updatedCount }, `Saved changes for ${updatedCount} product(s)`));
});

const exportProductsExcel = asyncHandler(async (req, res) => {
  const { brand = '', category = '', status = '' } = req.query;
  const filter = {};
  if (brand) filter.brandName = new RegExp(brand, 'i');
  if (category) filter.categoryName = new RegExp(category, 'i');
  if (status) filter.status = status;

  const products = await BillingProduct.find(filter).sort({ productCode: 1 }).lean();

  const rows = products.map((p) => ({
    'Product Code': p.productCode,
    'Product Name': p.productName,
    'Description': p.description,
    'Category': p.categoryName,
    'Subcategory': p.subcategory,
    'Brand': p.brandName,
    'Catalogue No': p.catalogueNumber,
    'HSN Code': p.hsnCode,
    'Unit': p.unit,
    'List Price': p.listPrice,
    'Discount %': p.discountPercentage,
    'Discount Amt': p.discountAmount,
    'Selling Price (Net)': p.sellingPrice,
    'GST %': p.gstPercentage,
    'Final Unit Price': p.finalUnitPrice,
    'Price List': p.sourcePriceListName,
    'Source Worksheet': p.sourceWorksheet,
    'Effective Date': p.effectiveDate ? new Date(p.effectiveDate).toISOString().split('T')[0] : '',
    'Status': p.status,
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'Product Catalogue');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="Billing_Product_Catalogue.xlsx"');
  res.send(buf);
});

const uploadProductImage = asyncHandler(async (req, res) => {
  if (!req.file) throw new ApiError(400, 'Image file is required');
  if (process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY) {
    const uploaded = await uploadFile(req.file, 'billing', 'products');
    return res.status(200).json(new ApiResponse(200, uploaded, 'Product image uploaded'));
  }
  const base64 = `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`;
  res.status(200).json(new ApiResponse(200, { url: base64, publicId: '' }, 'Product image encoded'));
});

// ============================================================================
// PRICE LIST MANAGEMENT
// ============================================================================

const getPriceLists = asyncHandler(async (req, res) => {
  const { brand, isActive } = req.query;
  const filter = {};
  if (brand) filter.brand = new RegExp(brand, 'i');
  if (isActive !== undefined && isActive !== '') filter.isActive = isActive === 'true';

  const priceLists = await PriceList.find(filter).sort({ effectiveDate: -1, createdAt: -1 }).lean();

  // Attach item counts
  const counts = await PriceListItem.aggregate([
    { $group: { _id: '$priceListId', count: { $sum: 1 } } },
  ]);
  const countMap = new Map(counts.map((c) => [String(c._id), c.count]));

  const enriched = priceLists.map((pl) => ({
    ...pl,
    itemCount: countMap.get(String(pl._id)) || 0,
  }));

  res.status(200).json(new ApiResponse(200, enriched, 'Price lists fetched successfully'));
});

const createPriceList = asyncHandler(async (req, res) => {
  const {
    name,
    brand = '',
    sourceWorkbook = '',
    sourceWorksheet = '',
    pricingRuleType = 'STANDARD',
    pricingConfig = {},
    effectiveDate = new Date(),
    expiryDate = null,
    isActive = true,
    isDefault = false,
    description = '',
  } = req.body;

  if (!name || !name.trim()) throw new ApiError(400, 'Price list name is required');

  if (isDefault) {
    await PriceList.updateMany({}, { isDefault: false });
  }

  const priceListCode = await generateCode('PRICELIST', 'PL', 4);
  const priceList = await PriceList.create({
    priceListCode,
    name: name.trim(),
    brand: brand.trim(),
    sourceWorkbook,
    sourceWorksheet,
    pricingRuleType,
    pricingConfig,
    effectiveDate: new Date(effectiveDate),
    expiryDate: expiryDate ? new Date(expiryDate) : null,
    isActive,
    isDefault,
    description,
    createdBy: req.user._id,
    updatedBy: req.user._id,
  });

  res.status(201).json(new ApiResponse(201, priceList, 'Price list created successfully'));
});

const updatePriceList = asyncHandler(async (req, res) => {
  const priceList = await PriceList.findById(req.params.id);
  if (!priceList) throw new ApiError(404, 'Price list not found');

  const fields = ['name', 'brand', 'sourceWorksheet', 'pricingRuleType', 'pricingConfig', 'effectiveDate', 'expiryDate', 'isActive', 'isDefault', 'description'];
  if (req.body.isDefault === true) {
    await PriceList.updateMany({ _id: { $ne: priceList._id } }, { isDefault: false });
  }

  for (const f of fields) {
    if (req.body[f] !== undefined) {
      priceList[f] = req.body[f];
    }
  }
  priceList.updatedBy = req.user._id;
  await priceList.save();

  res.status(200).json(new ApiResponse(200, priceList, 'Price list updated successfully'));
});

const getPriceListItems = asyncHandler(async (req, res) => {
  const priceList = await PriceList.findById(req.params.id).lean();
  if (!priceList) throw new ApiError(404, 'Price list not found');

  const items = await PriceListItem.find({ priceListId: priceList._id })
    .populate('productId', 'productCode productName catalogueNumber brandName categoryName unit hsnCode status')
    .sort({ createdAt: -1 })
    .lean();

  res.status(200).json(new ApiResponse(200, { priceList, items }, 'Price list items retrieved'));
});

const upsertPriceListItem = asyncHandler(async (req, res) => {
  const priceList = await PriceList.findById(req.params.id);
  if (!priceList) throw new ApiError(404, 'Price list not found');

  const { productId, listPrice, purchasePrice = 0, discountPercentage = 0, gstPercentage = 18, effectiveDate = new Date(), changeReason = 'Price List Entry Update' } = req.body;
  const product = await BillingProduct.findById(productId);
  if (!product) throw new ApiError(404, 'Product not found');

  const calc = calculateProductPricing({
    pricingRuleType: priceList.pricingRuleType,
    listPrice: Number(listPrice) || 0,
    purchasePrice: Number(purchasePrice) || 0,
    discountPercentage: Number(discountPercentage) || 0,
    gstPercentage: Number(gstPercentage) ?? 18,
    pricingConfig: priceList.pricingConfig || {},
    metadata: product.pricingMetadata,
  });

  const existingItem = await PriceListItem.findOne({ priceListId: priceList._id, productId: product._id });

  await ProductPriceHistory.create({
    productId: product._id,
    priceListId: priceList._id,
    priceListName: priceList.name,
    previousListPrice: existingItem?.listPrice ?? product.listPrice,
    newListPrice: calc.listPrice,
    previousDiscountPercentage: existingItem?.discountPercentage ?? product.discountPercentage,
    newDiscountPercentage: calc.discountPercentage,
    previousSellingPrice: existingItem?.sellingPrice ?? product.sellingPrice,
    newSellingPrice: calc.sellingPrice,
    previousFinalUnitPrice: existingItem?.finalUnitPrice ?? product.finalUnitPrice,
    newFinalUnitPrice: calc.finalUnitPrice,
    effectiveDate: new Date(effectiveDate),
    changeReason,
    changedBy: req.user._id,
    changedByName: req.user.name,
  });

  const item = await PriceListItem.findOneAndUpdate(
    { priceListId: priceList._id, productId: product._id },
    {
      listPrice: calc.listPrice,
      purchasePrice: calc.purchasePrice,
      sellingPrice: calc.sellingPrice,
      discountPercentage: calc.discountPercentage,
      discountAmount: calc.discountAmount,
      gstPercentage: calc.gstPercentage,
      finalUnitPrice: calc.finalUnitPrice,
      pricingRuleType: priceList.pricingRuleType,
      effectiveDate: new Date(effectiveDate),
      isActive: true,
      updatedBy: req.user._id,
      $setOnInsert: { createdBy: req.user._id },
    },
    { upsert: true, new: true }
  );

  res.status(200).json(new ApiResponse(200, item, 'Price list item saved without overwriting historical records'));
});

// ============================================================================
// EXCEL IMPORT CENTER
// ============================================================================

const previewExcelWorkbook = asyncHandler(async (req, res) => {
  if (!req.file) {
    throw new ApiError(400, 'Please upload an Excel workbook (.xlsx, .xls, or .csv)');
  }

  let sheetConfigs = {};
  if (req.body.sheetConfigs) {
    try {
      sheetConfigs = typeof req.body.sheetConfigs === 'string'
        ? JSON.parse(req.body.sheetConfigs)
        : req.body.sheetConfigs;
    } catch {
      throw new ApiError(400, 'Invalid sheetConfigs JSON format');
    }
  }

  const preview = await parseAndPreviewWorkbook(req.file.buffer, req.file.originalname, { sheetConfigs });

  res.status(200).json(new ApiResponse(200, preview, 'Excel workbook analysed successfully'));
});

const commitExcelImport = asyncHandler(async (req, res) => {
  const {
    fileName = 'Uploaded_Workbook.xlsx',
    fileSize = 0,
    effectiveDate = new Date(),
    worksheets = [],
    ambiguousRulesConfirmed = false,
  } = req.body;

  if (!Array.isArray(worksheets) || worksheets.length === 0) {
    throw new ApiError(400, 'No worksheet data provided to import');
  }

  // Enforce validation of ambiguous pricing rules before committing
  let hasUnresolvedAmbiguity = false;
  for (const ws of worksheets) {
    if (!ws.selected) continue;
    for (const row of ws.rows || []) {
      if (row.rowType === 'PRODUCT' && row.includeInImport && row.ambiguousDiscount) {
        hasUnresolvedAmbiguity = true;
        break;
      }
    }
  }

  if (hasUnresolvedAmbiguity && !ambiguousRulesConfirmed) {
    throw new ApiError(
      400,
      'Ambiguous discount formatting detected (e.g. 0.67 vs 67%). Please select the discount format rule and confirm before importing.'
    );
  }

  const importCode = await generateCode('IMPORT', 'IMP', 5);
  const effDate = new Date(effectiveDate);

  const importHistory = new ExcelImportHistory({
    importCode,
    fileName,
    fileSize,
    worksheetsDetected: worksheets.map((w) => w.worksheetName),
    effectiveDate: effDate,
    importedBy: req.user._id,
    importedByName: req.user.name,
  });

  let totalRowsScanned = 0;
  let importedCount = 0;
  let updatedCount = 0;
  let variantCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  let duplicateCount = 0;
  const errors = [];
  const worksheetsProcessed = [];

  for (const ws of worksheets) {
    if (!ws.selected) continue;

    const wsName = ws.worksheetName;
    const profile = inferSheetProfile(wsName);
    const pricingRuleType = ws.pricingRuleType || profile.pricingRuleType;
    const priceListName = (ws.priceListName || `${fileName.replace(/\.[^.]+$/, '')} - ${wsName}`).trim();

    // Create or reuse Price List for this worksheet + effective date
    const priceListCode = await generateCode('PRICELIST', 'PL', 4);
    const priceList = await PriceList.create({
      priceListCode,
      name: priceListName,
      brand: ws.defaultBrand || profile.defaultBrand || '',
      sourceWorkbook: fileName,
      sourceWorksheet: wsName,
      pricingRuleType,
      pricingConfig: ws.pricingConfig || {
        discountFormat: ws.discountFormat || 'AUTO',
        cableAdditionalChargePct: ws.cableAdditionalChargePct || 0,
        motorFrameDiscounts: ws.motorFrameDiscounts || [],
        defaultGstPercentage: ws.defaultGstPercentage ?? 18,
      },
      effectiveDate: effDate,
      isActive: true,
      createdBy: req.user._id,
      updatedBy: req.user._id,
    });

    const wsStats = {
      worksheetName: wsName,
      pricingRuleType,
      priceListId: priceList._id,
      priceListName: priceList.name,
      rowsScanned: (ws.rows || []).length,
      importedCount: 0,
      updatedCount: 0,
      variantCount: 0,
      skippedCount: 0,
      failedCount: 0,
      duplicateCount: 0,
    };

    for (const row of ws.rows || []) {
      totalRowsScanned++;

      if (row.rowType !== 'PRODUCT' || !row.includeInImport) {
        skippedCount++;
        wsStats.skippedCount++;
        continue;
      }

      try {
        const resolution = row.duplicateResolution || (row.duplicateMatch ? 'SKIP' : 'CREATE_NEW');
        if (row.duplicateMatch) {
          duplicateCount++;
          wsStats.duplicateCount++;
        }

        if (resolution === 'SKIP') {
          skippedCount++;
          wsStats.skippedCount++;
          continue;
        }

        const calc = calculateProductPricing({
          pricingRuleType,
          listPrice: Number(row.listPrice) || 0,
          quantity: Number(row.quantity) || 1,
          discountPercentage: Number(row.discountPercentage) || 0,
          gstPercentage: Number(row.gstPercentage) ?? 18,
          pricingConfig: priceList.pricingConfig || {},
          metadata: row.pricingMetadata || {},
        });

        const categoryName = (row.categoryName || profile.defaultCategory || 'General').trim();
        const brandName = (row.brandName || profile.defaultBrand || '').trim();

        const categoryDoc = await ProductCategory.findOneAndUpdate(
          { name: categoryName },
          { $setOnInsert: { name: categoryName, defaultGstPercentage: calc.gstPercentage, createdBy: req.user._id } },
          { upsert: true, new: true }
        );

        let brandDoc = null;
        if (brandName) {
          brandDoc = await ProductBrand.findOneAndUpdate(
            { name: brandName },
            { $setOnInsert: { name: brandName, createdBy: req.user._id } },
            { upsert: true, new: true }
          );
        }

        if (resolution === 'UPDATE_PRICE' && row.duplicateMatch?.existingProduct?._id) {
          const existingProd = await BillingProduct.findById(row.duplicateMatch.existingProduct._id);
          if (existingProd) {
            await ProductPriceHistory.create({
              productId: existingProd._id,
              priceListId: priceList._id,
              priceListName: priceList.name,
              previousListPrice: existingProd.listPrice,
              newListPrice: calc.listPrice,
              previousDiscountPercentage: existingProd.discountPercentage,
              newDiscountPercentage: calc.discountPercentage,
              previousSellingPrice: existingProd.sellingPrice,
              newSellingPrice: calc.sellingPrice,
              previousFinalUnitPrice: existingProd.finalUnitPrice,
              newFinalUnitPrice: calc.finalUnitPrice,
              effectiveDate: effDate,
              changeReason: `Excel Import Update (${wsName})`,
              sourceImportId: importHistory._id,
              changedBy: req.user._id,
              changedByName: req.user.name,
            });

            existingProd.listPrice = calc.listPrice;
            existingProd.discountPercentage = calc.discountPercentage;
            existingProd.discountAmount = calc.discountAmount;
            existingProd.sellingPrice = calc.sellingPrice;
            existingProd.gstPercentage = calc.gstPercentage;
            existingProd.finalUnitPrice = calc.finalUnitPrice;
            existingProd.sourcePriceListId = priceList._id;
            existingProd.sourcePriceListName = priceList.name;
            existingProd.sourceWorkbook = fileName;
            existingProd.sourceWorksheet = wsName;
            existingProd.effectiveDate = effDate;
            existingProd.originalImportedValues = row.excelValues || row.rawCells;
            existingProd.updatedBy = req.user._id;
            await existingProd.save();

            await PriceListItem.findOneAndUpdate(
              { priceListId: priceList._id, productId: existingProd._id },
              {
                listPrice: calc.listPrice,
                sellingPrice: calc.sellingPrice,
                discountPercentage: calc.discountPercentage,
                discountAmount: calc.discountAmount,
                gstPercentage: calc.gstPercentage,
                finalUnitPrice: calc.finalUnitPrice,
                pricingRuleType,
                pricingMetadata: row.pricingMetadata || {},
                sourceWorksheet: wsName,
                effectiveDate: effDate,
                originalImportedValues: row.excelValues || row.rawCells,
                isActive: true,
                updatedBy: req.user._id,
                $setOnInsert: { createdBy: req.user._id },
              },
              { upsert: true, new: true }
            );

            updatedCount++;
            wsStats.updatedCount++;
            continue;
          }
        }

        // CREATE_NEW or CREATE_VARIANT
        const productCode = await generateCode('PRODUCT', 'PRD', 5);
        const variantLabel = resolution === 'CREATE_VARIANT' ? `${wsName} Variant` : (row.variantLabel || '');

        const newProduct = await BillingProduct.create({
          productCode,
          productName: String(row.productName || '').trim(),
          description: String(row.description || row.productName || '').trim(),
          categoryId: categoryDoc._id,
          categoryName,
          subcategory: String(row.subcategory || '').trim(),
          brandId: brandDoc?._id || null,
          brandName,
          catalogueNumber: String(row.catalogueNumber || '').trim(),
          hsnCode: String(row.hsnCode || '').trim(),
          unit: String(row.unit || 'Nos').trim(),
          listPrice: calc.listPrice,
          purchasePrice: calc.purchasePrice,
          sellingPrice: calc.sellingPrice,
          discountPercentage: calc.discountPercentage,
          discountAmount: calc.discountAmount,
          gstPercentage: calc.gstPercentage,
          finalUnitPrice: calc.finalUnitPrice,
          pricingRuleType,
          pricingMetadata: row.pricingMetadata || {},
          sourcePriceListId: priceList._id,
          sourcePriceListName: priceList.name,
          sourceWorkbook: fileName,
          sourceWorksheet: wsName,
          effectiveDate: effDate,
          variantLabel,
          originalImportedValues: row.excelValues || row.rawCells,
          status: 'Active',
          createdBy: req.user._id,
          updatedBy: req.user._id,
        });

        await PriceListItem.create({
          priceListId: priceList._id,
          productId: newProduct._id,
          listPrice: calc.listPrice,
          sellingPrice: calc.sellingPrice,
          discountPercentage: calc.discountPercentage,
          discountAmount: calc.discountAmount,
          gstPercentage: calc.gstPercentage,
          finalUnitPrice: calc.finalUnitPrice,
          pricingRuleType,
          pricingMetadata: row.pricingMetadata || {},
          sourceWorksheet: wsName,
          effectiveDate: effDate,
          originalImportedValues: row.excelValues || row.rawCells,
          isActive: true,
          createdBy: req.user._id,
          updatedBy: req.user._id,
        });

        await ProductPriceHistory.create({
          productId: newProduct._id,
          priceListId: priceList._id,
          priceListName: priceList.name,
          previousListPrice: 0,
          newListPrice: calc.listPrice,
          previousDiscountPercentage: 0,
          newDiscountPercentage: calc.discountPercentage,
          previousSellingPrice: 0,
          newSellingPrice: calc.sellingPrice,
          previousFinalUnitPrice: 0,
          newFinalUnitPrice: calc.finalUnitPrice,
          effectiveDate: effDate,
          changeReason: `Excel Import (${wsName})`,
          sourceImportId: importHistory._id,
          changedBy: req.user._id,
          changedByName: req.user.name,
        });

        if (resolution === 'CREATE_VARIANT') {
          variantCount++;
          wsStats.variantCount++;
        } else {
          importedCount++;
          wsStats.importedCount++;
        }
      } catch (err) {
        failedCount++;
        wsStats.failedCount++;
        errors.push({
          worksheet: wsName,
          rowNumber: row.excelRowNumber || 0,
          message: err.message || 'Row import error',
        });
      }
    }

    worksheetsProcessed.push(wsStats);
  }

  importHistory.worksheetsProcessed = worksheetsProcessed;
  importHistory.totalRowsScanned = totalRowsScanned;
  importHistory.importedCount = importedCount;
  importHistory.updatedCount = updatedCount;
  importHistory.variantCount = variantCount;
  importHistory.skippedCount = skippedCount;
  importHistory.failedCount = failedCount;
  importHistory.duplicateCount = duplicateCount;
  importHistory.importErrors = errors.slice(0, 100);
  importHistory.status =
    failedCount > 0 && importedCount + updatedCount + variantCount === 0
      ? 'Failed'
      : failedCount > 0
      ? 'Partial'
      : 'Completed';

  await importHistory.save();

  await logActivity({
    userId: req.user._id,
    userName: req.user.name,
    userEmail: req.user.email,
    action: 'BILLING_EXCEL_IMPORTED',
    module: 'billing',
    resourceId: importHistory._id.toString(),
    description: `Imported Excel "${fileName}": ${importedCount} created, ${updatedCount} updated, ${variantCount} variants, ${skippedCount} skipped, ${failedCount} failed`,
    req,
  });

  res.status(200).json(new ApiResponse(200, importHistory, 'Excel import committed successfully'));
});

const getExcelImportHistory = asyncHandler(async (req, res) => {
  const history = await ExcelImportHistory.find().sort({ createdAt: -1 }).limit(30).lean();
  res.status(200).json(new ApiResponse(200, history, 'Excel import history retrieved'));
});

module.exports = {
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
};
