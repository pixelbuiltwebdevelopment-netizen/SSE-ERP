const mongoose = require('mongoose');

const priceListItemSchema = new mongoose.Schema(
  {
    priceListId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PriceList',
      required: true,
      index: true,
    },
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BillingProduct',
      required: true,
      index: true,
    },
    listPrice: {
      type: Number,
      required: true,
      min: 0,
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
    sourceWorksheet: {
      type: String,
      trim: true,
      default: '',
    },
    effectiveDate: {
      type: Date,
      default: Date.now,
    },
    originalImportedValues: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    isActive: {
      type: Boolean,
      default: true,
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

priceListItemSchema.index({ priceListId: 1, productId: 1 }, { unique: true });

module.exports = mongoose.model('PriceListItem', priceListItemSchema);
