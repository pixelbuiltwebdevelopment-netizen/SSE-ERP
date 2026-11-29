const mongoose = require('mongoose');

const billingPaymentSchema = new mongoose.Schema(
  {
    receiptNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    invoiceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Invoice',
      required: true,
      index: true,
    },
    invoiceNumber: {
      type: String,
      required: true,
      trim: true,
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BillingCustomer',
      required: true,
      index: true,
    },
    customerName: {
      type: String,
      trim: true,
      default: '',
    },
    amount: {
      type: Number,
      required: true,
      min: 0.01,
    },
    paymentDate: {
      type: Date,
      required: true,
      default: Date.now,
      index: true,
    },
    paymentMode: {
      type: String,
      enum: ['Cash', 'UPI', 'NEFT', 'RTGS', 'IMPS', 'Cheque', 'Card', 'Bank Transfer', 'Other'],
      required: true,
      default: 'NEFT',
    },
    transactionReference: {
      type: String,
      trim: true,
      default: '',
    },
    remarks: {
      type: String,
      trim: true,
      default: '',
    },
    recordedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    recordedByName: {
      type: String,
      default: '',
    },
    isReversed: {
      type: Boolean,
      default: false,
    },
    reversedReason: {
      type: String,
      default: '',
    },
    reversedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

billingPaymentSchema.index({ paymentDate: -1, invoiceId: 1 });

module.exports = mongoose.model('BillingPayment', billingPaymentSchema);
