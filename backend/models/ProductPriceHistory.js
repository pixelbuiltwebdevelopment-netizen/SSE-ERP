const mongoose = require('mongoose');

const productPriceHistorySchema = new mongoose.Schema(
  {
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BillingProduct',
      required: true,
      index: true,
    },
    priceListId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PriceList',
      default: null,
      index: true,
    },
    priceListName: {
      type: String,
      trim: true,
      default: '',
    },
    previousListPrice: { type: Number, default: 0 },
    newListPrice: { type: Number, required: true },
    previousDiscountPercentage: { type: Number, default: 0 },
    newDiscountPercentage: { type: Number, default: 0 },
    previousSellingPrice: { type: Number, default: 0 },
    newSellingPrice: { type: Number, required: true },
    previousFinalUnitPrice: { type: Number, default: 0 },
    newFinalUnitPrice: { type: Number, required: true },
    effectiveDate: {
      type: Date,
      default: Date.now,
      index: true,
    },
    changeReason: {
      type: String,
      trim: true,
      default: 'Manual Update',
    },
    sourceImportId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ExcelImportHistory',
      default: null,
    },
    changedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    changedByName: {
      type: String,
      default: '',
    },
  },
  { timestamps: true }
);

productPriceHistorySchema.index({ productId: 1, createdAt: -1 });

module.exports = mongoose.model('ProductPriceHistory', productPriceHistorySchema);
