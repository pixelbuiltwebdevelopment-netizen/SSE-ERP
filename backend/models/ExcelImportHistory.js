const mongoose = require('mongoose');

const excelImportHistorySchema = new mongoose.Schema(
  {
    importCode: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    fileName: {
      type: String,
      required: true,
      trim: true,
    },
    fileSize: {
      type: Number,
      default: 0,
    },
    worksheetsDetected: [{ type: String }],
    worksheetsProcessed: [
      {
        worksheetName: { type: String },
        pricingRuleType: { type: String },
        priceListId: { type: mongoose.Schema.Types.ObjectId, ref: 'PriceList' },
        priceListName: { type: String },
        rowsScanned: { type: Number, default: 0 },
        importedCount: { type: Number, default: 0 },
        updatedCount: { type: Number, default: 0 },
        variantCount: { type: Number, default: 0 },
        skippedCount: { type: Number, default: 0 },
        failedCount: { type: Number, default: 0 },
        duplicateCount: { type: Number, default: 0 },
      },
    ],
    effectiveDate: {
      type: Date,
      default: Date.now,
    },
    totalRowsScanned: { type: Number, default: 0 },
    importedCount: { type: Number, default: 0 },
    updatedCount: { type: Number, default: 0 },
    variantCount: { type: Number, default: 0 },
    skippedCount: { type: Number, default: 0 },
    failedCount: { type: Number, default: 0 },
    duplicateCount: { type: Number, default: 0 },
    pricingValidationSummary: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    importErrors: [
      {
        worksheet: String,
        rowNumber: Number,
        message: String,
      },
    ],
    status: {
      type: String,
      enum: ['Previewed', 'Completed', 'Partial', 'Failed'],
      default: 'Completed',
    },
    importedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    importedByName: {
      type: String,
      default: '',
    },
  },
  { timestamps: true }
);

excelImportHistorySchema.index({ createdAt: -1 });

module.exports = mongoose.model('ExcelImportHistory', excelImportHistorySchema);
