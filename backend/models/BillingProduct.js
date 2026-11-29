const mongoose = require('mongoose');

const billingProductSchema = new mongoose.Schema(
  {
    productCode: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    productName: {
      type: String,
      required: [true, 'Product name is required'],
      trim: true,
      index: true,
    },
    description: {
      type: String,
      trim: true,
      default: '',
    },
    categoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ProductCategory',
      default: null,
      index: true,
    },
    categoryName: {
      type: String,
      trim: true,
      default: 'General',
      index: true,
    },
    subcategory: {
      type: String,
      trim: true,
      default: '',
    },
    brandId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ProductBrand',
      default: null,
      index: true,
    },
    brandName: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },
    catalogueNumber: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },
    hsnCode: {
      type: String,
      trim: true,
      default: '',
    },
    unit: {
      type: String,
      trim: true,
      default: 'Nos',
    },
    listPrice: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    purchasePrice: {
      type: Number,
      min: 0,
      default: 0,
    },
    sellingPrice: {
      type: Number,
      min: 0,
      default: 0,
    },
    discountPercentage: {
      type: Number,
      min: 0,
      max: 100,
      default: 0,
    },
    discountAmount: {
      type: Number,
      min: 0,
      default: 0,
    },
    gstPercentage: {
      type: Number,
      min: 0,
      max: 100,
      default: 18,
    },
    finalUnitPrice: {
      type: Number,
      min: 0,
      default: 0,
    },
    pricingRuleType: {
      type: String,
      enum: ['STANDARD', 'BOM', 'CABLE', 'MOTOR_DISCOUNT', 'QUOTATION_HP'],
      default: 'STANDARD',
    },
    pricingMetadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    productImage: {
      url: { type: String, default: '' },
      publicId: { type: String, default: '' },
    },
    sourcePriceListId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PriceList',
      default: null,
      index: true,
    },
    sourcePriceListName: {
      type: String,
      trim: true,
      default: '',
    },
    sourceWorkbook: {
      type: String,
      trim: true,
      default: '',
    },
    sourceWorksheet: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },
    effectiveDate: {
      type: Date,
      default: Date.now,
    },
    variantLabel: {
      type: String,
      trim: true,
      default: '',
    },
    originalImportedValues: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    status: {
      type: String,
      enum: ['Active', 'Inactive'],
      default: 'Active',
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  { timestamps: true }
);

billingProductSchema.index({
  productName: 'text',
  description: 'text',
  catalogueNumber: 'text',
  productCode: 'text',
  brandName: 'text',
});

module.exports = mongoose.model('BillingProduct', billingProductSchema);
