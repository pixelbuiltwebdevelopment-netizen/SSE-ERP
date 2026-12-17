const mongoose = require('mongoose');

const proformaLineItemSchema = new mongoose.Schema(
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
    // Stock arrival / wanting fulfillment tracking per item
    receivedQuantity: { type: Number, min: 0, default: 0 },
    lastStockReceivedAt: { type: Date, default: null },
    stockRemarks: { type: String, trim: true, default: '' },
  },
  { _id: true }
);

const proformaInvoiceSchema = new mongoose.Schema(
  {
    proformaNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    proformaDate: {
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
    // Buyer Purchase Order & Consignee / Dispatch Info
    buyerPoNumber: { type: String, trim: true, default: '' },
    buyerPoDate: { type: Date, default: null },
    paymentTerms: { type: String, trim: true, default: '100% Advance / Against PI' },
    deliveryTerms: { type: String, trim: true, default: 'Ex-Works' },
    dispatchMode: { type: String, trim: true, default: '' },
    consigneeName: { type: String, trim: true, default: '' },
    consigneeAddress: { type: String, trim: true, default: '' },
    consigneeGstin: { type: String, trim: true, uppercase: true, default: '' },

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
      type: [proformaLineItemSchema],
      validate: {
        validator: (v) => Array.isArray(v) && v.length > 0,
        message: 'Proforma Invoice must contain at least one line item',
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
    reference: { type: String, trim: true, default: '' },
    showRefBox: { type: Boolean, default: false },
    showStamp: { type: Boolean, default: true },
    showSignature: { type: Boolean, default: true },
    status: {
      type: String,
      enum: ['Draft', 'Issued', 'Approved', 'Cancelled', 'Converted to Invoice'],
      default: 'Draft',
      index: true,
    },
    // Customizable field visibility for Proforma Invoice / Wanting Products table & PDF
    visibleColumns: {
      brandCat: { type: Boolean, default: true },
      hsn: { type: Boolean, default: true },
      qty: { type: Boolean, default: true },
      unit: { type: Boolean, default: true },
      lp: { type: Boolean, default: true },
      disc: { type: Boolean, default: false },
      rate: { type: Boolean, default: true },
      gst: { type: Boolean, default: true },
      lineTotal: { type: Boolean, default: true },
    },
    // Material wanting / stock arrival tracking
    stockStatus: {
      type: String,
      enum: ['Pending', 'Partially Received', 'Stock Received'],
      default: 'Pending',
      index: true,
    },
    totalWantedQty: { type: Number, default: 0 },
    totalReceivedQty: { type: Number, default: 0 },
    stockSentDate: { type: Date, default: null },
    lastStockUpdatedAt: { type: Date, default: null },
    stockArrivalHistory: [
      {
        updatedAt: { type: Date, default: Date.now },
        arrivalDate: { type: Date, default: Date.now },
        challanNumber: { type: String, trim: true, default: '' },
        remarks: { type: String, trim: true, default: '' },
        updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        updatedByName: String,
        receivedItems: [
          {
            productName: String,
            previousQty: Number,
            addedQty: Number,
            newReceivedQty: Number,
            wantedQty: Number,
          },
        ],
      },
    ],
    convertedInvoiceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Invoice',
      default: null,
    },
    convertedInvoiceNumber: {
      type: String,
      trim: true,
      default: '',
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
    issuedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    issuedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

proformaInvoiceSchema.index({ proformaDate: -1, status: 1 });

module.exports = mongoose.model('ProformaInvoice', proformaInvoiceSchema);
