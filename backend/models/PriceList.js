const mongoose = require('mongoose');

const priceListSchema = new mongoose.Schema(
  {
    priceListCode: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    name: {
      type: String,
      required: [true, 'Price list name is required'],
      trim: true,
      index: true,
    },
    brand: {
      type: String,
      trim: true,
      default: '',
      index: true,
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
    pricingRuleType: {
      type: String,
      enum: ['STANDARD', 'BOM', 'CABLE', 'MOTOR_DISCOUNT', 'QUOTATION_HP'],
      default: 'STANDARD',
    },
    pricingConfig: {
      // Configurable rule parameters (no hardcoded business constants)
      discountFormat: {
        type: String,
        enum: ['AUTO', 'DECIMAL', 'PERCENTAGE'],
        default: 'AUTO',
      },
      cableAdditionalChargePct: { type: Number, default: 0 },
      motorFrameDiscounts: [
        {
          frameSize: { type: String, trim: true },
          discountPercentage: { type: Number, min: 0, max: 100 },
        },
      ],
      defaultGstPercentage: { type: Number, min: 0, max: 100, default: 18 },
      notes: { type: String, default: '' },
    },
    effectiveDate: {
      type: Date,
      required: true,
      default: Date.now,
      index: true,
    },
    expiryDate: {
      type: Date,
      default: null,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    isDefault: {
      type: Boolean,
      default: false,
    },
    description: {
      type: String,
      trim: true,
      default: '',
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

priceListSchema.index({ name: 1, sourceWorksheet: 1, effectiveDate: -1 });

module.exports = mongoose.model('PriceList', priceListSchema);
