const mongoose = require('mongoose');

const companyDocumentSettingsSchema = new mongoose.Schema(
  {
    settingsKey: {
      type: String,
      default: 'PRIMARY',
      unique: true,
    },
    companyLegalName: {
      type: String,
      trim: true,
      default: 'SRI SATYA SAI ELECTRICAL',
    },
    tradeName: {
      type: String,
      trim: true,
      default: 'SRI SATYA SAI ELECTRICAL',
    },
    logoUrl: {
      type: String,
      trim: true,
      default: '/sse-logo-orange.png',
    },
    logoPublicId: {
      type: String,
      trim: true,
      default: '',
    },
    registeredAddress: {
      type: String,
      trim: true,
      default: 'Sy.No.210, Bypass Road, Miryalaguda, Nalgonda, TELANGANA, 508207',
    },
    branchAddress: {
      type: String,
      trim: true,
      default: 'Sy.No.210 Bypass Road, Miryalaguda, Nalgonda, TELANGANA, 508207',
    },
    state: {
      type: String,
      trim: true,
      default: 'Telangana',
    },
    stateCode: {
      type: String,
      trim: true,
      default: '36',
    },
    pinCode: {
      type: String,
      trim: true,
      default: '508207',
    },
    phone: {
      type: String,
      trim: true,
      default: '+91 7382356999, 7382357999',
    },
    email: {
      type: String,
      trim: true,
      default: 'satyasaielectricals@gmail.com',
    },
    website: {
      type: String,
      trim: true,
      default: '',
    },
    gstin: {
      type: String,
      trim: true,
      uppercase: true,
      default: '36CTTPD4652H1ZD',
    },
    cin: {
      type: String,
      trim: true,
      uppercase: true,
      default: '',
    },
    pan: {
      type: String,
      trim: true,
      uppercase: true,
      default: 'CTTPD4652H',
    },
    bankDetails: {
      bankName: { type: String, trim: true, default: 'HDFC BANK' },
      accountName: { type: String, trim: true, default: 'SRI SATYA SAI ELECTRICAL' },
      accountNumber: { type: String, trim: true, default: '50200070191524' },
      ifscCode: { type: String, trim: true, uppercase: true, default: 'HDFC0002081' },
      branch: { type: String, trim: true, default: 'MIRYALGUDA' },
      upiId: { type: String, trim: true, default: '' },
    },
    authorizedSignatoryName: {
      type: String,
      trim: true,
      default: 'D.VENKATA LAKSHMI',
    },
    authorizedSignatoryDesignation: {
      type: String,
      trim: true,
      default: 'Authorized Signatory',
    },
    signatureUrl: {
      type: String,
      trim: true,
      default: '',
    },
    signaturePublicId: {
      type: String,
      trim: true,
      default: '',
    },
    stampText: {
      type: String,
      trim: true,
      default: 'Satya Sai Electricals Miryalaguda',
    },
    stampUrl: {
      type: String,
      trim: true,
      default: '',
    },
    stampPublicId: {
      type: String,
      trim: true,
      default: '',
    },
    showStampOnQuotation: {
      type: Boolean,
      default: true,
    },
    showStampOnProforma: {
      type: Boolean,
      default: true,
    },
    showStampOnInvoice: {
      type: Boolean,
      default: true,
    },
    stampDefaultsVersion: {
      type: Number,
      default: 0,
    },
    headerText: {
      type: String,
      trim: true,
      default: '',
    },
    footerText: {
      type: String,
      trim: true,
      default: 'This is a computer generated document and requires no signature.',
    },
    defaultQuotationTerms: {
      type: String,
      default:
        "Thanks for doing business with us! We cannot spell success without 'U'\n1. All Disputes are Subject to Home Jurisdiction Only.\n2. Prices quoted are ex-works unless specified.\n3. GST extra as applicable at the time of dispatch.\n4. Quotation validity is strictly as mentioned above.",
    },
    defaultProformaTerms: {
      type: String,
      default:
        "Thanks for doing business with us! We cannot spell success without 'U'\n1. All Disputes are Subject to Home Jurisdiction Only.\n2. Any complaint regarding this invoice to be made within 7 days.\n3. Goods once sold will not be taken back.\n4. No warranty for physically damage goods.\n5. Interest @ 18% will be applicable post 14 days from the due date of the invoice.",
    },
    defaultInvoiceTerms: {
      type: String,
      default:
        "Thanks for doing business with us! We cannot spell success without 'U'\n1. All Disputes are Subject to Home Jurisdiction Only.\n2. Any complaint regarding this invoice to be made within 7 days.\n3. Goods once sold will not be taken back.\n4. No warranty for physically damage goods.\n5. Interest @ 18% will be applicable post 14 days from the due date of the invoice.",
    },
    paymentInstructions: {
      type: String,
      default: 'Please make payment via NEFT/RTGS/UPI in favor of the bank account mentioned above and share UTR reference.',
    },
    quotationPrefix: {
      type: String,
      trim: true,
      uppercase: true,
      default: 'QTN',
    },
    proformaPrefix: {
      type: String,
      trim: true,
      uppercase: true,
      default: 'PI',
    },
    invoicePrefix: {
      type: String,
      trim: true,
      uppercase: true,
      default: 'INV',
    },
    defaultGstPercentage: {
      type: Number,
      min: 0,
      max: 100,
      default: 18,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('CompanyDocumentSettings', companyDocumentSettingsSchema);
