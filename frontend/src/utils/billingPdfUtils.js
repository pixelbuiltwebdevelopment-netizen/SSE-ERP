import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

const formatINR = (num) => {
  const n = Number(num) || 0;
  return `Rs. ${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const formatNumIN = (num) => {
  const n = Number(num) || 0;
  return n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

const numberToIndianWords = (amount) => {
  const num = Math.round((Math.abs(Number(amount) || 0) + Number.EPSILON) * 100) / 100;
  if (num === 0) return 'Rupees Zero Only';
  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const twoDigits = (n) => (n < 20 ? ones[n] : tens[Math.floor(n / 10)] + (n % 10 ? ' ' + ones[n % 10] : ''));
  const threeDigits = (n) => (n === 0 ? '' : n < 100 ? twoDigits(n) : ones[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' + twoDigits(n % 100) : ''));
  const convertWhole = (n) => {
    if (n === 0) return '';
    let res = '';
    const crore = Math.floor(n / 10000000);
    n %= 10000000;
    const lakh = Math.floor(n / 100000);
    n %= 100000;
    const thousand = Math.floor(n / 1000);
    n %= 1000;
    if (crore) res += convertWhole(crore) + ' Crore ';
    if (lakh) res += twoDigits(lakh) + ' Lakh ';
    if (thousand) res += twoDigits(thousand) + ' Thousand ';
    if (n) res += threeDigits(n);
    return res.trim();
  };
  const whole = Math.floor(num);
  const paise = Math.round((num - whole) * 100);
  let words = `Rupees ${convertWhole(whole) || 'Zero'}`;
  if (paise > 0) words += ` and Paise ${twoDigits(paise)}`;
  return `${words} Only`;
};

const formatDate = (d) => {
  if (!d) return '—';
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

/**
 * Load an image URL or data URI safely into a base64 DataURL for jsPDF.
 */
const loadImageAsDataUrl = (url) => {
  return new Promise((resolve) => {
    if (!url) return resolve(null);
    if (url.startsWith('data:image/')) return resolve(url);

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || img.width;
        canvas.height = img.naturalHeight || img.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
};

/**
 * Generate a professional A4 Portrait PDF for Quotation or Tax Invoice
 * using configured CompanyDocumentSettings.
 * Returns { doc, blobUrl, fileName }.
 */
export const buildCommercialDocumentPDF = async ({
  type = 'QUOTATION', // 'QUOTATION' | 'PROFORMA' | 'INVOICE'
  documentData = {},
  settings = {},
}) => {
  const doc = new jsPDF('portrait', 'pt', 'a4');
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 34;
  const contentWidth = pageWidth - marginX * 2;

  const isInvoice = type === 'INVOICE';
  const isProforma = type === 'PROFORMA';
  const docTitle = isInvoice ? 'TAX INVOICE' : isProforma ? 'PROFORMA INVOICE' : 'QUOTATION';
  const docNumber = isInvoice
    ? documentData.invoiceNumber
    : isProforma
    ? documentData.proformaNumber
    : documentData.quotationNumber;
  const docDate = isInvoice
    ? documentData.invoiceDate
    : isProforma
    ? documentData.proformaDate
    : documentData.quotationDate;
  const secondaryDateLabel = isInvoice ? 'Due Date' : 'Valid Until';
  const secondaryDateVal = isInvoice ? documentData.dueDate : documentData.validUntil;

  // Load company logo & signature
  const [logoDataUrl, sigDataUrl] = await Promise.all([
    loadImageAsDataUrl(settings.logoUrl || '/logo.png'),
    loadImageAsDataUrl(settings.signatureUrl || ''),
  ]);

  // ── 1. LETTERHEAD HEADER ──
  doc.setFillColor(11, 19, 43); // Deep Enterprise Navy #0b132b
  doc.rect(0, 0, pageWidth, 16, 'F');

  let headerTop = 28;
  let textStartX = marginX;

  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, 'PNG', marginX, headerTop, 52, 52);
      textStartX = marginX + 64;
    } catch {
      textStartX = marginX;
    }
  }

  // Company Legal Name & Info
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  doc.text(settings.companyLegalName || 'Satya Sai Electricals', textStartX, headerTop + 14);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(71, 85, 105);

  const addrLines = [];
  if (settings.registeredAddress) addrLines.push(settings.registeredAddress);
  if (settings.branchAddress) addrLines.push(`Branch: ${settings.branchAddress}`);
  const contactParts = [];
  if (settings.phone) contactParts.push(`Ph: ${settings.phone}`);
  if (settings.email) contactParts.push(`Email: ${settings.email}`);
  if (settings.website) contactParts.push(`Web: ${settings.website}`);
  if (contactParts.length) addrLines.push(contactParts.join('  |  '));

  const taxParts = [];
  if (settings.gstin) taxParts.push(`GSTIN: ${settings.gstin}`);
  if (settings.pan) taxParts.push(`PAN: ${settings.pan}`);
  if (settings.cin) taxParts.push(`CIN: ${settings.cin}`);
  if (settings.state) taxParts.push(`State: ${settings.state}${settings.stateCode ? ` (${settings.stateCode})` : ''}`);
  if (taxParts.length) addrLines.push(taxParts.join('  |  '));

  let infoY = headerTop + 26;
  addrLines.forEach((line) => {
    const wrapped = doc.splitTextToSize(line, contentWidth - (textStartX - marginX) - 145);
    doc.text(wrapped, textStartX, infoY);
    infoY += wrapped.length * 10;
  });

  // Document Type & Number Badge (Right side)
  doc.setFillColor(2, 132, 199); // Primary Blue
  doc.roundedRect(pageWidth - marginX - 148, headerTop, 148, 24, 4, 4, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(255, 255, 255);
  doc.text(docTitle, pageWidth - marginX - 74, headerTop + 16, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`No: ${docNumber || 'DRAFT'}`, pageWidth - marginX, headerTop + 38, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Date: ${formatDate(docDate)}`, pageWidth - marginX, headerTop + 51, { align: 'right' });
  doc.text(`${secondaryDateLabel}: ${formatDate(secondaryDateVal)}`, pageWidth - marginX, headerTop + 63, { align: 'right' });
  if ((isInvoice || isProforma) && documentData.quotationNumber) {
    doc.text(`Ref Qtn: ${documentData.quotationNumber}`, pageWidth - marginX, headerTop + 75, { align: 'right' });
  }
  if (isProforma && documentData.buyerPoNumber) {
    doc.text(
      `Buyer PO: ${documentData.buyerPoNumber}${documentData.buyerPoDate ? ` (${formatDate(documentData.buyerPoDate)})` : ''}`,
      pageWidth - marginX,
      headerTop + (documentData.quotationNumber ? 87 : 75),
      { align: 'right' }
    );
  }
  if (isProforma && documentData.stockStatus) {
    const stockY =
      headerTop +
      75 +
      (documentData.quotationNumber ? 12 : 0) +
      (documentData.buyerPoNumber ? 12 : 0);
    doc.text(
      `Stock: ${documentData.stockStatus}${
        documentData.totalWantedQty ? ` (${documentData.totalReceivedQty || 0}/${documentData.totalWantedQty})` : ''
      }`,
      pageWidth - marginX,
      stockY,
      { align: 'right' }
    );
  }

  let cursorY = Math.max(infoY + 10, headerTop + (isProforma ? 104 : 86));
  if (settings.headerText) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(settings.headerText, marginX, cursorY);
    cursorY += 12;
  }

  // Divider line
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.8);
  doc.line(marginX, cursorY, pageWidth - marginX, cursorY);
  cursorY += 10;

  // ── 2. CUSTOMER & SUPPLY DETAILS BOX ──
  const cust = documentData.customerSnapshot || {};
  const halfW = (contentWidth - 10) / 2;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(marginX, cursorY, halfW, 74, 4, 4, 'FD');
  doc.roundedRect(marginX + halfW + 10, cursorY, halfW, 74, 4, 4, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(2, 132, 199);
  doc.text(isProforma ? 'BUYER / BILL TO DETAILS' : 'BILL TO / CUSTOMER DETAILS', marginX + 8, cursorY + 13);
  doc.text(isProforma ? 'CONSIGNEE / DISPATCH & SUPPLY' : 'SHIP TO / PLACE OF SUPPLY', marginX + halfW + 18, cursorY + 13);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  doc.setTextColor(15, 23, 42);
  doc.text(cust.customerName || 'Customer', marginX + 8, cursorY + 26);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);
  const billText = [
    cust.contactPerson ? `Attn: ${cust.contactPerson}` : '',
    cust.billingAddress || '',
    `${cust.state || ''}${cust.stateCode ? ` (${cust.stateCode})` : ''}${cust.pinCode ? ` - ${cust.pinCode}` : ''}`,
    `Ph: ${cust.mobile || '—'}${cust.gstin ? `  |  GSTIN: ${cust.gstin}` : ''}`,
  ]
    .filter(Boolean)
    .join('\n');
  doc.text(doc.splitTextToSize(billText, halfW - 16), marginX + 8, cursorY + 37);

  const shipLines = [
    isProforma && documentData.consigneeName ? `Consignee: ${documentData.consigneeName}` : '',
    (isProforma && documentData.consigneeAddress) || cust.shippingAddress || cust.billingAddress || 'Same as Billing Address',
    isProforma && documentData.consigneeGstin ? `Consignee GSTIN: ${documentData.consigneeGstin}` : '',
    `Place of Supply: ${documentData.placeOfSupplyState || cust.state || '—'}${documentData.placeOfSupplyStateCode ? ` (${documentData.placeOfSupplyStateCode})` : ''}`,
    isProforma && documentData.paymentTerms ? `Payment: ${documentData.paymentTerms}  |  Delivery: ${documentData.deliveryTerms || 'Ex-Works'}` : '',
    !isProforma ? `Tax Regime: ${documentData.taxType === 'IGST' ? 'Inter-State (IGST)' : 'Intra-State (CGST + SGST)'}  |  ${documentData.pricingMode === 'TAX_INCLUSIVE' ? 'Tax Inclusive' : 'Tax Exclusive'}` : '',
  ]
    .filter(Boolean)
    .join('\n');
  doc.text(doc.splitTextToSize(shipLines, halfW - 16), marginX + halfW + 18, cursorY + 26);

  cursorY += 84;

  // ── 3. LINE ITEMS TABLE (with customizable columns on Proforma & repeated headers) ──
  const items = documentData.items || [];
  const hasItemDiscount =
    items.some((it) => Number(it.discountPercentage || 0) > 0 || Number(it.discountAmount || 0) > 0) ||
    Number(documentData.totalItemDiscount || 0) > 0;

  const vc = (isProforma && documentData.visibleColumns) || {};
  const showBrandCat = !isProforma || vc.brandCat !== false;
  const showHsn = !isProforma || vc.hsn !== false;
  const showQty = !isProforma || vc.qty !== false;
  const showUnit = !isProforma || vc.unit !== false;
  const showQtyUnit = showQty || showUnit;
  const showRate = !isProforma || vc.rate !== false;
  const showDisc = isProforma ? vc.disc === true : hasItemDiscount;
  const showGst = !isProforma || vc.gst !== false;
  const showTotal = !isProforma || vc.lineTotal !== false;
  const showTaxable = showRate && showGst;
  const hasAnyPricing = showRate || showDisc || showGst || showTotal;

  const colDefs = [
    { key: 'sno', label: 'SNO', weight: 28, halign: 'center' },
    {
      key: 'desc',
      label: showBrandCat ? 'Description / Make / Cat. No.' : 'Product Description',
      weight: 185,
      halign: 'left',
    },
  ];
  if (showHsn) colDefs.push({ key: 'hsn', label: 'HSN', weight: 46, halign: 'center' });
  if (showQtyUnit) {
    const qtyLabel = showQty && showUnit ? 'Qty / Unit' : showQty ? 'Wanted Qty' : 'Unit';
    colDefs.push({ key: 'qtyUnit', label: qtyLabel, weight: 54, halign: 'center' });
  }
  if (showRate) colDefs.push({ key: 'rate', label: 'Rate', weight: 50, halign: 'right' });
  if (showDisc) colDefs.push({ key: 'disc', label: 'Disc', weight: 36, halign: 'right' });
  if (showTaxable) colDefs.push({ key: 'taxable', label: 'Taxable', weight: 54, halign: 'right' });
  if (showGst) colDefs.push({ key: 'gst', label: 'GST', weight: 52, halign: 'right' });
  if (showTotal) colDefs.push({ key: 'total', label: 'Total', weight: 58, halign: 'right', fontStyle: 'bold' });

  const totalWeight = colDefs.reduce((s, c) => s + c.weight, 0) || 1;
  const tableHead = [colDefs.map((c) => c.label)];
  const tableColumnStyles = {};
  let usedW = 0;
  colDefs.forEach((col, idx) => {
    let w = idx === colDefs.length - 1
      ? Math.max(30, Number((contentWidth - usedW).toFixed(2)))
      : Number(((col.weight / totalWeight) * contentWidth).toFixed(2));
    usedW += w;
    tableColumnStyles[idx] = {
      cellWidth: w,
      halign: col.halign,
      ...(col.fontStyle ? { fontStyle: col.fontStyle } : {}),
    };
  });

  const tableRows = items.map((item, idx) => {
    const descParts = [item.productName];
    if (showBrandCat) {
      if (item.catalogueNumber) descParts.push(`Cat: ${item.catalogueNumber}`);
      if (item.brand) descParts.push(`Make: ${item.brand}`);
    }
    if (isProforma && Number(item.receivedQuantity || 0) > 0) {
      descParts.push(`Stock Recd: ${item.receivedQuantity} / ${item.quantity} ${item.unit || 'Nos'}`);
    }

    return colDefs.map((col) => {
      switch (col.key) {
        case 'sno':
          return idx + 1;
        case 'desc':
          return descParts.join('\n');
        case 'hsn':
          return item.hsnCode || '—';
        case 'qtyUnit':
          if (showQty && showUnit) return `${item.quantity} ${item.unit || 'Nos'}`;
          return showQty ? `${item.quantity}` : `${item.unit || 'Nos'}`;
        case 'rate':
          return Number(item.unitPrice || 0).toFixed(2);
        case 'disc':
          return `${Number(item.discountPercentage || 0).toFixed(1)}%`;
        case 'taxable':
          return Number(item.taxableAmount || 0).toFixed(2);
        case 'gst':
          return `${Number(item.gstPercentage || 0).toFixed(0)}%\n(${Number(item.gstAmount || 0).toFixed(2)})`;
        case 'total':
          return Number(item.lineTotal || 0).toFixed(2);
        default:
          return '';
      }
    });
  });

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX, bottom: 50 },
    head: tableHead,
    body: tableRows,
    theme: 'grid',
    showHead: 'everyPage',
    headStyles: {
      fillColor: [11, 19, 43],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.5,
      halign: 'center',
      cellPadding: 4,
    },
    styles: {
      fontSize: 7.5,
      cellPadding: 4,
      textColor: [30, 41, 59],
      lineColor: [203, 213, 225],
      lineWidth: 0.4,
      overflow: 'linebreak',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: tableColumnStyles,
  });

  let afterTableY = (doc.lastAutoTable?.finalY || cursorY + 40) + 12;

  // Ensure enough space for totals + bank + terms + signature (~230pt)
  if (afterTableY + 230 > pageHeight - 40) {
    doc.addPage();
    afterTableY = 40;
  }

  // ── 4. TOTALS SUMMARY & AMOUNT IN WORDS (or MATERIAL REQUEST SUMMARY if pricing columns hidden) ──
  const leftBoxW = contentWidth * 0.54;
  const rightBoxX = marginX + leftBoxW + 12;
  const rightBoxW = contentWidth - leftBoxW - 12;

  let bottomY = afterTableY + 138;

  if (isProforma && !hasAnyPricing) {
    const wantedTotal = items.reduce((s, it) => s + (Number(it.quantity) || 0), 0);
    const recTotal = items.reduce((s, it) => s + (Number(it.receivedQuantity) || 0), 0);

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(marginX, afterTableY, leftBoxW, 84, 4, 4, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text('PROFORMA / WANTING LIST NOTES:', marginX + 8, afterTableY + 14);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(30, 41, 59);
    const noteTxt = documentData.notes || 'Material requisition / wanted product schedule. Track arrivals once stock reaches store.';
    doc.text(doc.splitTextToSize(noteTxt, leftBoxW - 16), marginX + 8, afterTableY + 28);

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(rightBoxX, afterTableY, rightBoxW, 84, 4, 4, 'FD');
    const matRows = [
      ['Total Product Lines', `${items.length}`],
      ['Total Wanted Qty', `${wantedTotal}`],
      ['Stock Arrived Qty', `${recTotal}`],
      ['Stock Status', `${documentData.stockStatus || 'Pending'}`],
    ];
    let sy = afterTableY + 18;
    matRows.forEach(([label, val]) => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      doc.setTextColor(71, 85, 105);
      doc.text(label, rightBoxX + 8, sy);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(val, rightBoxX + rightBoxW - 8, sy, { align: 'right' });
      sy += 16;
    });
    bottomY = afterTableY + 96;
  } else {
    // Left: Amount in Words + Bank Details
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(marginX, afterTableY, leftBoxW, 108, 4, 4, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(71, 85, 105);
    doc.text('AMOUNT IN WORDS:', marginX + 8, afterTableY + 13);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(15, 23, 42);
    const wordsLines = doc.splitTextToSize(documentData.amountInWords || '', leftBoxW - 16);
    doc.text(wordsLines, marginX + 8, afterTableY + 25);

    const bank = settings.bankDetails || {};
    if (bank.bankName || bank.accountNumber) {
      const bankY = afterTableY + 52;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(2, 132, 199);
      doc.text('BANK DETAILS FOR PAYMENT:', marginX + 8, bankY);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.6);
      doc.setTextColor(51, 65, 85);
      const bankInfo = [
        `Bank: ${bank.bankName || '—'}  |  Branch: ${bank.branch || '—'}`,
        `A/C Name: ${bank.accountName || settings.companyLegalName || '—'}`,
        `A/C No: ${bank.accountNumber || '—'}  |  IFSC: ${bank.ifscCode || '—'}${bank.upiId ? `  |  UPI: ${bank.upiId}` : ''}`,
      ].join('\n');
      doc.text(doc.splitTextToSize(bankInfo, leftBoxW - 16), marginX + 8, bankY + 11);
    }

    // Right: Tax & Grand Total Summary Box
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(rightBoxX, afterTableY, rightBoxW, 128, 4, 4, 'FD');

    const summaryRows = [
      ['Gross Subtotal', formatINR(documentData.subtotalGross)],
    ];
    if (hasItemDiscount) {
      summaryRows.push(['Item Discounts', `- ${formatINR(documentData.totalItemDiscount)}`]);
    }
    if (Number(documentData.additionalDiscountAmount) > 0) {
      summaryRows.push([`Addl. Discount (${documentData.additionalDiscountPercentage}%)`, `- ${formatINR(documentData.additionalDiscountAmount)}`]);
    }
    summaryRows.push(['Taxable Value', formatINR(documentData.totalTaxableAmount)]);
    if (showGst) {
      if (documentData.taxType === 'IGST') {
        summaryRows.push(['IGST', formatINR(documentData.totalIgst)]);
      } else {
        summaryRows.push(['CGST', formatINR(documentData.totalCgst)]);
        summaryRows.push(['SGST', formatINR(documentData.totalSgst)]);
      }
    }
    if (Number(documentData.totalAdditionalCharges) > 0) {
      summaryRows.push(['Transport / Labour / Other', formatINR(documentData.totalAdditionalCharges)]);
    }
    if (Number(documentData.roundOff) !== 0) {
      summaryRows.push(['Round Off', `${Number(documentData.roundOff) >= 0 ? '+' : ''}${Number(documentData.roundOff).toFixed(2)}`]);
    }

    let sy = afterTableY + 14;
    summaryRows.forEach(([label, val]) => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(71, 85, 105);
      doc.text(label, rightBoxX + 8, sy);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(val, rightBoxX + rightBoxW - 8, sy, { align: 'right' });
      sy += 12.5;
    });

    // Grand Total Strip
    doc.setFillColor(11, 19, 43);
    doc.roundedRect(rightBoxX, afterTableY + 104, rightBoxW, 24, 3, 3, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(255, 255, 255);
    doc.text('GRAND TOTAL', rightBoxX + 8, afterTableY + 119);
    doc.text(formatINR(documentData.grandTotal), rightBoxX + rightBoxW - 8, afterTableY + 119, { align: 'right' });

    // Payment Status strip for Invoice
    if (isInvoice) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(51, 65, 85);
      doc.text(
        `Paid: ${formatINR(documentData.totalPaid)}   |   Balance Due: ${formatINR(documentData.outstandingBalance)}   |   Status: ${documentData.status}`,
        rightBoxX + rightBoxW,
        bottomY,
        { align: 'right' }
      );
      bottomY += 12;
    }
  }

  // ── 5. TERMS & CONDITIONS + AUTHORIZED SIGNATORY ──
  const termsStartY = Math.max(afterTableY + 120, bottomY + 6);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text('TERMS & CONDITIONS:', marginX, termsStartY);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  const termsText =
    documentData.termsAndConditions ||
    (isInvoice ? settings.defaultInvoiceTerms : isProforma ? settings.defaultProformaTerms : settings.defaultQuotationTerms) ||
    '';
  const termsLines = doc.splitTextToSize(termsText, contentWidth * 0.62);
  doc.text(termsLines, marginX, termsStartY + 11);

  if (settings.paymentInstructions && (isInvoice || isProforma)) {
    const piY = termsStartY + 14 + termsLines.length * 9.5;
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(7.3);
    doc.text(doc.splitTextToSize(`Payment Instructions: ${settings.paymentInstructions}`, contentWidth * 0.62), marginX, piY);
  }

  // Signatory Box on Right
  const sigBoxX = pageWidth - marginX - 160;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text(`For ${settings.companyLegalName || 'Satya Sai Electricals'}`, sigBoxX + 80, termsStartY, { align: 'center' });

  if (sigDataUrl) {
    try {
      doc.addImage(sigDataUrl, 'PNG', sigBoxX + 35, termsStartY + 8, 90, 34);
    } catch {
      // ignore invalid sig image
    }
  }

  doc.setDrawColor(148, 163, 184);
  doc.line(sigBoxX + 10, termsStartY + 48, sigBoxX + 150, termsStartY + 48);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text(settings.authorizedSignatoryName || 'Authorized Signatory', sigBoxX + 80, termsStartY + 58, { align: 'center' });
  if (settings.authorizedSignatoryDesignation) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text(settings.authorizedSignatoryDesignation, sigBoxX + 80, termsStartY + 68, { align: 'center' });
  }

  // ── 6. FOOTER & PAGE NUMBERS ON EVERY PAGE ──
  const pageCount = doc.internal.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.line(marginX, pageHeight - 28, pageWidth - marginX, pageHeight - 28);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      settings.footerText || 'Computer-generated commercial document.',
      marginX,
      pageHeight - 16
    );
    doc.text(`Page ${i} of ${pageCount}`, pageWidth - marginX, pageHeight - 16, { align: 'right' });
  }

  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);
  const fileName = `${docNumber || docTitle}_${(cust.customerName || 'Client').replace(/[^a-zA-Z0-9]/g, '_')}.pdf`;

  return { doc, blobUrl, fileName };
};

/**
 * Generate a professional A4 Portrait Customer Account Ledger Statement PDF
 * using configured CompanyDocumentSettings.
 */
export const buildCustomerLedgerPDF = async ({
  ledger = {},
  settings = {},
}) => {
  const doc = new jsPDF('portrait', 'pt', 'a4');
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 34;
  const contentWidth = pageWidth - marginX * 2;

  const customer = ledger.customer || {};
  const summary = ledger.summary || {};
  const period = ledger.period || {};
  const statement = ledger.statement || [];

  const [logoDataUrl, sigDataUrl] = await Promise.all([
    loadImageAsDataUrl(settings.logoUrl || '/logo.png'),
    loadImageAsDataUrl(settings.signatureUrl || ''),
  ]);

  // ── 1. TOP LETTERHEAD HEADER ──
  doc.setFillColor(11, 19, 43);
  doc.rect(0, 0, pageWidth, 16, 'F');

  const headerTop = 28;
  let textStartX = marginX;
  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, 'PNG', marginX, headerTop, 50, 50);
      textStartX = marginX + 62;
    } catch {
      textStartX = marginX;
    }
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14.5);
  doc.setTextColor(15, 23, 42);
  doc.text(settings.companyLegalName || 'Satya Sai Electricals', textStartX, headerTop + 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);

  const companyMetaLines = [
    settings.registeredAddress || '',
    settings.branchAddress ? `Branch: ${settings.branchAddress}` : '',
    [settings.phone ? `Ph: ${settings.phone}` : '', settings.email || '', settings.website || '']
      .filter(Boolean)
      .join('  |  '),
    [
      settings.gstin ? `GSTIN: ${settings.gstin}` : '',
      settings.pan ? `PAN: ${settings.pan}` : '',
      settings.cin ? `CIN: ${settings.cin}` : '',
    ]
      .filter(Boolean)
      .join('  |  '),
  ].filter(Boolean);

  const maxLeftTextW = contentWidth - (textStartX - marginX) - 165;
  let iy = headerTop + 25;
  companyMetaLines.forEach((line) => {
    const wrapped = doc.splitTextToSize(line, maxLeftTextW);
    doc.text(wrapped, textStartX, iy);
    iy += wrapped.length * 10;
  });

  // Title Badge & Statement Metadata (Right)
  doc.setFillColor(2, 132, 199);
  doc.roundedRect(pageWidth - marginX - 155, headerTop, 155, 24, 4, 4, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(255, 255, 255);
  doc.text('ACCOUNT LEDGER', pageWidth - marginX - 77.5, headerTop + 16, { align: 'center' });

  const periodLabel =
    period.startDate || period.endDate
      ? `${period.startDate ? formatDate(period.startDate) : 'Beginning'} to ${period.endDate ? formatDate(period.endDate) : 'Today'}`
      : 'All Dates';

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(15, 23, 42);
  doc.text(`Account: ${customer.customerCode || '—'}`, pageWidth - marginX, headerTop + 37, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(`Period: ${periodLabel}`, pageWidth - marginX, headerTop + 49, { align: 'right' });
  doc.text(`Generated: ${formatDate(new Date())}`, pageWidth - marginX, headerTop + 61, { align: 'right' });

  let cursorY = Math.max(iy + 8, headerTop + 72);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.8);
  doc.line(marginX, cursorY, pageWidth - marginX, cursorY);
  cursorY += 10;

  // ── 2. TWO-COLUMN CUSTOMER PROFILE BOX (Dynamic Height, No Clipping) ──
  const leftColW = contentWidth * 0.56 - 6;
  const rightColW = contentWidth * 0.44 - 6;
  const rightColX = marginX + leftColW + 12;

  const addrText = [
    customer.contactPerson ? `Attn: ${customer.contactPerson}` : '',
    customer.billingAddress || 'No billing address recorded',
    [customer.state || '', customer.pinCode ? `PIN: ${customer.pinCode}` : ''].filter(Boolean).join(' - '),
  ]
    .filter(Boolean)
    .join('\n');
  const wrappedAddr = doc.splitTextToSize(addrText, leftColW - 18);

  const rightMetaLines = [
    `Mobile: ${customer.mobile || '—'}`,
    customer.email ? `Email: ${customer.email}` : '',
    `GSTIN: ${customer.gstin || 'Unregistered'}`,
    `State: ${customer.state || '—'}${customer.stateCode ? ` (Code ${customer.stateCode})` : ''}`,
    `Customer Type: ${customer.customerType || 'B2B'}`,
  ].filter(Boolean);

  const custBoxH = Math.max(66, 30 + wrappedAddr.length * 10.5, 24 + rightMetaLines.length * 11);

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(marginX, cursorY, leftColW, custBoxH, 4, 4, 'FD');
  doc.roundedRect(rightColX, cursorY, rightColW, custBoxH, 4, 4, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(2, 132, 199);
  doc.text('CUSTOMER / ACCOUNT HOLDER', marginX + 9, cursorY + 13);
  doc.text('REGISTRATION & TAX PROFILE', rightColX + 9, cursorY + 13);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(doc.splitTextToSize(customer.customerName || 'Customer', leftColW - 18), marginX + 9, cursorY + 26);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);
  doc.text(wrappedAddr, marginX + 9, cursorY + 38);

  let rY = cursorY + 26;
  rightMetaLines.forEach((line) => {
    doc.text(line, rightColX + 9, rY);
    rY += 11;
  });

  cursorY += custBoxH + 10;

  // ── 3. SUMMARY KPI CARDS ──
  const closingVal = Number(summary.closingBalance || 0);
  const closingSuffix = closingVal > 0 ? ' Dr' : closingVal < 0 ? ' Cr' : '';
  const kpis = [
    { label: 'OPENING BALANCE', val: formatINR(summary.openingBalance), color: [71, 85, 105], bg: [248, 250, 252] },
    { label: 'TOTAL BILLED (DEBIT +)', val: formatINR(summary.totalDebits), color: [2, 132, 199], bg: [240, 249, 255] },
    { label: 'TOTAL RECEIVED (CREDIT -)', val: formatINR(summary.totalCredits), color: [16, 185, 129], bg: [236, 253, 245] },
    {
      label: 'CLOSING BALANCE',
      val: `${formatINR(Math.abs(closingVal))}${closingSuffix}`,
      color: closingVal > 0 ? [220, 38, 38] : [16, 185, 129],
      bg: closingVal > 0 ? [254, 242, 242] : [236, 253, 245],
    },
  ];
  const boxW = (contentWidth - 18) / 4;
  kpis.forEach((k, idx) => {
    const bx = marginX + idx * (boxW + 6);
    doc.setFillColor(...k.bg);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(bx, cursorY, boxW, 40, 4, 4, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(100, 116, 139);
    doc.text(k.label, bx + 8, cursorY + 13);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...k.color);
    doc.text(k.val, bx + 8, cursorY + 30);
  });

  cursorY += 50;

  // ── 4. CHRONOLOGICAL LEDGER TABLE ──
  const tableRows = [];
  if (period.startDate) {
    const ob = Number(summary.openingBalance || 0);
    tableRows.push([
      formatDate(period.startDate),
      '—',
      'OPENING',
      'Opening Balance brought forward',
      '—',
      '—',
      `${formatNumIN(Math.abs(ob))}${ob > 0 ? ' Dr' : ob < 0 ? ' Cr' : ''}`,
    ]);
  }
  statement.forEach((row) => {
    const rb = Number(row.runningBalance || 0);
    const rbStr = `${formatNumIN(Math.abs(rb))}${rb > 0 ? ' Dr' : rb < 0 ? ' Cr' : ''}`;
    tableRows.push([
      formatDate(row.date),
      row.referenceNumber || '—',
      row.entryType.replace('_', ' '),
      row.description || '—',
      row.debit > 0 ? formatNumIN(row.debit) : '—',
      row.credit > 0 ? formatNumIN(row.credit) : '—',
      rbStr,
    ]);
  });

  if (tableRows.length === 0) {
    tableRows.push(['—', '—', '—', 'No ledger transactions found in selected period', '—', '—', '0.00']);
  }

  const totalsRow = [
    '',
    '',
    '',
    'PERIOD TOTALS & CLOSING BALANCE',
    formatNumIN(summary.totalDebits || 0),
    formatNumIN(summary.totalCredits || 0),
    `${formatNumIN(Math.abs(closingVal))}${closingSuffix}`,
  ];

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX, bottom: 48 },
    head: [['Date', 'Reference #', 'Type', 'Particulars / Description', 'Debit (+)', 'Credit (-)', 'Balance']],
    body: tableRows,
    foot: [totalsRow],
    showFoot: 'lastPage',
    theme: 'grid',
    showHead: 'everyPage',
    headStyles: {
      fillColor: [11, 19, 43],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.8,
      cellPadding: 5,
    },
    footStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
      fontSize: 8,
      cellPadding: 5,
      lineColor: [148, 163, 184],
      lineWidth: 0.6,
    },
    styles: {
      fontSize: 7.6,
      cellPadding: 4.5,
      textColor: [30, 41, 59],
      lineColor: [203, 213, 225],
      lineWidth: 0.4,
      overflow: 'linebreak',
      valign: 'middle',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0: { cellWidth: 60 },
      1: { cellWidth: 78, fontStyle: 'bold' },
      2: { cellWidth: 54 },
      3: { cellWidth: 152 },
      4: { cellWidth: 60, halign: 'right', textColor: [2, 132, 199] },
      5: { cellWidth: 60, halign: 'right', textColor: [16, 185, 129] },
      6: { cellWidth: 63, halign: 'right', fontStyle: 'bold' },
    },
    didParseCell: (data) => {
      if ((data.section === 'head' || data.section === 'foot') && data.column.index >= 4) {
        data.cell.styles.halign = 'right';
      }
    },
  });

  // ── 5. CLOSING BALANCE IN WORDS, BANK REMITTANCE & SIGNATORY ──
  let afterY = (doc.lastAutoTable?.finalY || cursorY + 40) + 14;
  if (afterY + 120 > pageHeight - 40) {
    doc.addPage();
    afterY = 40;
  }

  const leftW = contentWidth * 0.6;
  const bank = settings.bankDetails || {};

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(marginX, afterY, leftW, 76, 4, 4, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text('NET CLOSING BALANCE IN WORDS:', marginX + 8, afterY + 13);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  const wordsStr =
    closingVal === 0
      ? 'Account Settled (Rupees Zero Only)'
      : `${numberToIndianWords(closingVal)} (${closingVal > 0 ? 'Receivable / Debit' : 'Advance / Credit'})`;
  doc.text(doc.splitTextToSize(wordsStr, leftW - 16), marginX + 8, afterY + 24);

  if (bank.bankName || bank.accountNumber) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.3);
    doc.setTextColor(2, 132, 199);
    doc.text('REMITTANCE BANK DETAILS:', marginX + 8, afterY + 48);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.3);
    doc.setTextColor(51, 65, 85);
    const bankLine = `${bank.bankName || '—'} | A/C: ${bank.accountNumber || '—'} | IFSC: ${bank.ifscCode || '—'}${bank.upiId ? ` | UPI: ${bank.upiId}` : ''}`;
    doc.text(doc.splitTextToSize(bankLine, leftW - 16), marginX + 8, afterY + 59);
  }

  // Authorized Signatory Box (Right)
  const sigX = pageWidth - marginX - 170;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text(`For ${settings.companyLegalName || 'Satya Sai Electricals'}`, sigX + 85, afterY + 10, { align: 'center' });

  if (sigDataUrl) {
    try {
      doc.addImage(sigDataUrl, 'PNG', sigX + 40, afterY + 15, 90, 30);
    } catch {
      // ignore invalid sig image
    }
  }

  doc.setDrawColor(148, 163, 184);
  doc.line(sigX + 15, afterY + 50, sigX + 155, afterY + 50);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.text(settings.authorizedSignatoryName || 'Authorized Signatory', sigX + 85, afterY + 61, { align: 'center' });
  if (settings.authorizedSignatoryDesignation) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(settings.authorizedSignatoryDesignation, sigX + 85, afterY + 71, { align: 'center' });
  }

  // ── 6. FOOTER & PAGE NUMBERS ──
  const pageCount = doc.internal.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.line(marginX, pageHeight - 28, pageWidth - marginX, pageHeight - 28);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(settings.footerText || 'Official Customer Account Ledger Statement.', marginX, pageHeight - 16);
    doc.text(`Page ${i} of ${pageCount}`, pageWidth - marginX, pageHeight - 16, { align: 'right' });
  }

  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);
  const fileName = `Ledger_${(customer.customerName || 'Customer').replace(/[^a-zA-Z0-9]/g, '_')}_${new Date().toISOString().split('T')[0]}.pdf`;

  return { doc, blobUrl, fileName };
};
