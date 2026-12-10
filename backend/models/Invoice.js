const mongoose = require('mongoose');

const invoiceLineItemSchema = new mongoose.Schema(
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

const invoiceSchema = new mongoose.Schema(
  {
    invoiceNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    invoiceDate: {
      type: Date,
      required: true,
      default: Date.now,
      index: true,
    },
    dueDate: {
      type: Date,
      required: true,
      index: true,
    },
    quotationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Quotation',
      default: null,
      index: true,
    },
    quotationNumber: {
      type: String,
      trim: true,
      default: '',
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
      type: [invoiceLineItemSchema],
      validate: {
        validator: (v) => Array.isArray(v) && v.length > 0,
        message: 'Invoice must contain at least one line item',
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

    // Payment tracking (never auto-marked paid on generation)
    totalPaid: { type: Number, min: 0, default: 0 },
    outstandingBalance: { type: Number, min: 0, default: 0 },
    paymentStatus: {
      type: String,
      enum: ['Unpaid', 'Partially Paid', 'Paid'],
      default: 'Unpaid',
      index: true,
    },
    status: {
      type: String,
      enum: ['Draft', 'Issued', 'Partially Paid', 'Paid', 'Overdue', 'Cancelled'],
      default: 'Draft',
      index: true,
    },
    termsAndConditions: { type: String, default: '' },
    notes: { type: String, default: '' },
    amendmentHistory: [
      {
        amendedAt: { type: Date, default: Date.now },
        amendedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        amendedByName: String,
        reason: String,
        previousGrandTotal: Number,
        newGrandTotal: Number,
      },
    ],
    cancellationReason: { type: String, default: '' },
    creditNoteNumber: { type: String, default: '' },
    issuedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    issuedAt: {
      type: Date,
      default: null,
    },
    cancelledBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  { timestamps: true }
);

invoiceSchema.index({ invoiceDate: -1, status: 1 });

module.exports = mongoose.model('Invoice', invoiceSchema);
