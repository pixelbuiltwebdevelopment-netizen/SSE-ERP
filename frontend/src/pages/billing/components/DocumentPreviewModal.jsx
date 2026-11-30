import React, { useEffect, useState } from 'react';
import { Download, Printer, FileText } from 'lucide-react';
import Modal from '../../../components/common/Modal';
import { billingApi } from '../../../api/billingApi';
import { buildCommercialDocumentPDF } from '../../../utils/billingPdfUtils';

const DocumentPreviewModal = ({ show, onClose, type = 'QUOTATION', documentData = null }) => {
  const [loading, setLoading] = useState(false);
  const [pdfState, setPdfState] = useState({ doc: null, blobUrl: '', fileName: '' });
  const [error, setError] = useState('');

  useEffect(() => {
    let activeUrl = '';
    const generate = async () => {
      if (!show || !documentData) return;
      setLoading(true);
      setError('');
      try {
        const settingsRes = await billingApi.getSettings();
        const settings = settingsRes?.data || {};
        const result = await buildCommercialDocumentPDF({
          type,
          documentData,
          settings,
        });
        activeUrl = result.blobUrl;
        setPdfState(result);
      } catch (err) {
        setError(err.message || 'Failed to generate A4 PDF preview');
      } finally {
        setLoading(false);
      }
    };
    generate();

    return () => {
      if (activeUrl) URL.revokeObjectURL(activeUrl);
    };
  }, [show, type, documentData]);

  const handleDownload = () => {
    if (pdfState.doc) {
      pdfState.doc.save(pdfState.fileName);
    }
  };

  const handlePrint = () => {
    if (!pdfState.blobUrl) return;
    const win = window.open(pdfState.blobUrl, '_blank');
    if (win) {
      win.onload = () => {
        win.print();
      };
    }
  };

  const docNum =
    type === 'INVOICE'
      ? documentData?.invoiceNumber
      : type === 'PROFORMA'
      ? documentData?.proformaNumber
      : documentData?.quotationNumber;
  const docLabel =
    type === 'INVOICE' ? 'Tax Invoice' : type === 'PROFORMA' ? 'Proforma Invoice' : 'Quotation';

  return (
    <Modal
      show={show}
      onClose={onClose}
      title={`${docLabel} A4 Preview — ${docNum || ''}`}
      icon={FileText}
      size="xl"
      footer={
        <>
          <button type="button" className="erp-btn erp-btn-secondary erp-btn-sm" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="erp-btn erp-btn-secondary erp-btn-sm"
            onClick={handlePrint}
            disabled={loading || !pdfState.blobUrl}
          >
            <Printer size={15} /> Print PDF
          </button>
          <button
            type="button"
            className="erp-btn erp-btn-primary erp-btn-sm"
            onClick={handleDownload}
            disabled={loading || !pdfState.doc}
          >
            <Download size={15} /> Download A4 PDF
          </button>
        </>
      }
    >
      {loading ? (
        <div className="text-center py-5">
          <div className="spinner-border text-primary mb-2" role="status" />
          <div className="small text-muted">Generating A4 PDF with company letterhead...</div>
        </div>
      ) : error ? (
        <div className="alert alert-danger small">{error}</div>
      ) : pdfState.blobUrl ? (
        <div style={{ height: '70vh', border: '1px solid var(--erp-border)', borderRadius: '8px', overflow: 'hidden' }}>
          <iframe
            title="Document PDF Preview"
            src={pdfState.blobUrl}
            style={{ width: '100%', height: '100%', border: 'none' }}
          />
        </div>
      ) : null}
    </Modal>
  );
};

export default DocumentPreviewModal;
