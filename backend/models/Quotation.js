const mongoose = require('mongoose');

const lineItemSchema = new mongoose.Schema(
  {
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BillingProduct',
      default: null,
    },
    productCode: { type: String, trim: true, default: '' },
    productName: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: '' },
    hsnCode: { type: String, trim: true, default: '' },
    brand: { type: String, trim: true, default: '' },
    catalogueNumber: { type: String, trim: true, default: '' },
    quantity: { type: Number, required: true, min: 0.001 },
    unit: { type: String, trim: true, default: 'Nos' },
    unitPrice: { type: Number, required: true, min: 0 },
    originalListPrice: { type: Number, default: 0 },
    isPriceOverridden: { type: Boolean, default: false },
    discountPercentage: { type: Number, min: 0, max: 100, default: 0 },
    discountAmount: { type: Number, min: 0, default: 0 },
    grossAmount: { type: Number, min: 0, default: 0 },
    taxableAmount: { type: Number, min: 0, default: 0 },
    gstPercentage: { type: Number, min: 0, max: 100, default: 18 },
    cgstPercentage: { type: Number, min: 0, default: 0 },
    sgstPercentage: { type: Number, min: 0, default: 0 },
    igstPercentage: { type: Number, min: 0, default: 0 },
    cgstAmount: { type: Number, min: 0, default: 0 },
    sgstAmount: { type: Number, min: 0, default: 0 },
    igstAmount: { type: Number, min: 0, default: 0 },
    gstAmount: { type: Number, min: 0, default: 0 },
    lineTotal: { type: Number, min: 0, default: 0 },
  },
  { _id: true }
);

const quotationSchema = new mongoose.Schema(
  {
    quotationNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    quotationDate: {
      type: Date,
      required: true,
      default: Date.now,
      index: true,
    },
    validUntil: {
      type: Date,
      required: true,
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BillingCustomer',
      required: true,
      index: true,
    },
    customerSnapshot: {
      customerCode: String,
      customerName: String,
      contactPerson: String,
      mobile: String,
      email: String,
      gstin: String,
      pan: String,
      billingAddress: String,
      shippingAddress: String,
      state: String,
      stateCode: String,
      pinCode: String,
      customerType: String,
    },
    priceListId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PriceList',
      default: null,
    },
    priceListName: {
      type: String,
      trim: true,
      default: '',
    },
    pricingMode: {
      type: String,
      enum: ['TAX_EXCLUSIVE', 'TAX_INCLUSIVE'],
      default: 'TAX_EXCLUSIVE',
    },
    billType: {
      type: String,
      enum: ['WITH_GST', 'WITHOUT_GST'],
      default: 'WITH_GST',
    },
    taxType: {
      type: String,
      enum: ['CGST_SGST', 'IGST'],
      default: 'CGST_SGST',
    },
    supplierState: { type: String, trim: true, default: '' },
    supplierStateCode: { type: String, trim: true, default: '' },
    placeOfSupplyState: { type: String, trim: true, default: '' },
    placeOfSupplyStateCode: { type: String, trim: true, default: '' },
    items: {
      type: [lineItemSchema],
      validate: {
        validator: (v) => Array.isArray(v) && v.length > 0,
        message: 'Quotation must contain at least one line item',
      },
    },
    additionalDiscountPercentage: { type: Number, min: 0, max: 100, default: 0 },
    additionalDiscountAmount: { type: Number, min: 0, default: 0 },
    additionalCharges: {
      transportation: { type: Number, min: 0, default: 0 },
      labour: { type: Number, min: 0, default: 0 },
      packaging: { type: Number, min: 0, default: 0 },
      other: { type: Number, min: 0, default: 0 },
      description: { type: String, trim: true, default: '' },
      gstPercentage: { type: Number, min: 0, max: 100, default: 0 },
    },
    subtotalGross: { type: Number, default: 0 },
    totalItemDiscount: { type: Number, default: 0 },
    totalTaxableAmount: { type: Number, default: 0 },
    totalCgst: { type: Number, default: 0 },
    totalSgst: { type: Number, default: 0 },
    totalIgst: { type: Number, default: 0 },
    totalGst: { type: Number, default: 0 },
    totalAdditionalCharges: { type: Number, default: 0 },
    roundOff: { type: Number, default: 0 },
    grandTotal: { type: Number, default: 0 },
    amountInWords: { type: String, default: '' },
    termsAndConditions: { type: String, default: '' },
    notes: { type: String, default: '' },
    status: {
      type: String,
      enum: ['Draft', 'Sent', 'Accepted', 'Rejected', 'Expired', 'Converted to Invoice'],
      default: 'Draft',
      index: true,
    },
    convertedInvoiceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Invoice',
      default: null,
    },
    copiedFromQuotationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Quotation',
      default: null,
    },
    statusHistory: [
      {
        status: String,
        changedAt: { type: Date, default: Date.now },
        changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        changedByName: String,
        remarks: String,
      },
    ],
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    finalizedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    finalizedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

quotationSchema.index({ quotationDate: -1, status: 1 });

module.exports = mongoose.model('Quotation', quotationSchema);
