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
      default: 'Satya Sai Electricals',
    },
    tradeName: {
      type: String,
      trim: true,
      default: 'SSE Electricals & Panel Boards',
    },
    logoUrl: {
      type: String,
      trim: true,
      default: '/logo.png',
    },
    logoPublicId: {
      type: String,
      trim: true,
      default: '',
    },
    registeredAddress: {
      type: String,
      trim: true,
      default: '',
    },
    branchAddress: {
      type: String,
      trim: true,
      default: '',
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
      default: '',
    },
    phone: {
      type: String,
      trim: true,
      default: '',
    },
    email: {
      type: String,
      trim: true,
      default: '',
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
      default: '',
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
      default: '',
    },
    bankDetails: {
      bankName: { type: String, trim: true, default: '' },
      accountName: { type: String, trim: true, default: '' },
      accountNumber: { type: String, trim: true, default: '' },
      ifscCode: { type: String, trim: true, uppercase: true, default: '' },
      branch: { type: String, trim: true, default: '' },
      upiId: { type: String, trim: true, default: '' },
    },
    authorizedSignatoryName: {
      type: String,
      trim: true,
      default: 'Authorized Signatory',
    },
    authorizedSignatoryDesignation: {
      type: String,
      trim: true,
      default: 'Managing Director',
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
    headerText: {
      type: String,
      trim: true,
      default: '',
    },
    footerText: {
      type: String,
      trim: true,
      default: 'Subject to jurisdiction of local courts. Thank you for your business.',
    },
    defaultQuotationTerms: {
      type: String,
      default:
        '1. Prices quoted are ex-works unless specified.\n2. GST extra as applicable at the time of dispatch.\n3. Delivery within 2-4 weeks from receipt of confirmed PO and advance.\n4. Quotation validity is strictly as mentioned above.',
    },
    defaultProformaTerms: {
      type: String,
      default:
        '1. This is a Proforma Invoice issued for advance remittance / order confirmation and not a GST Tax Invoice.\n2. Dispatch will be scheduled upon receipt of agreed advance payment.\n3. Final Tax Invoice will be issued at the time of dispatch.',
    },
    defaultInvoiceTerms: {
      type: String,
      default:
        '1. Goods once sold will not be taken back.\n2. Interest @ 18% p.a. will be charged on delayed payments beyond due date.\n3. All disputes subject to local jurisdiction.',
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
