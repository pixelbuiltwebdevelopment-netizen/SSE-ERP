import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { getSavedDocGstInclusiveSummary } from './billingSummaryUtils.js';
import { generateQRDataUrl } from './qrCodeUtils.js';

const FIXED_DOCUMENT_BILLING_ADDRESS = [
  'H.NO 17-1-382/N/13',
  'Nagarjuna Colony, Hyderabad',
  'Hyderabad, TELANGANA, 500059',
].join('\n');

// Brand Palette (Strictly SSE Orange #F47227, Black #000000, White #FFFFFF + neutral gray shades)
const BRAND_ORANGE = [244, 114, 39];  // #F47227 — Document title, table top/bottom rules, summary rule
const INK_DARK = [0, 0, 0];           // #000000 — Headings, company name, bold labels & totals
const INK_BODY = [38, 38, 38];        // #262626 — Body copy, addresses, HSN, notes, terms
const INK_MUTED = [95, 95, 95];       // #5F5F5F — Footer, subtle secondary metadata
const BORDER_GRAY = [212, 212, 212];  // #D4D4D4 — Thin horizontal dividers between item rows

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

const formatAmountInWordsINR = (amount, existingWords = '') => {
  const raw = (existingWords && existingWords.trim()) || numberToIndianWords(amount);
  let cleaned = raw.replace(/^INR\s+/i, '').replace(/^Rupees\s+/i, '').trim();
  cleaned = cleaned.replace(/\s*Only\.?$/i, '').trim();
  if (!/\bRupees\b/i.test(cleaned)) {
    // Move "and Paise ..." after "Rupees" if present
    const paiseMatch = cleaned.match(/^(.*?)\s+(and\s+Paise\s+.*)$/i);
    if (paiseMatch) {
      cleaned = `${paiseMatch[1]} Rupees ${paiseMatch[2]}`;
    } else {
      cleaned = `${cleaned} Rupees`;
    }
  }
  return `INR ${cleaned} Only.`;
};

const formatDate = (d) => {
  if (!d) return '—';
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

/**
 * Load an image URL or data URI safely into a PNG DataURL + natural dimensions.
 * Also supports generating a faded transparent-background watermark PNG.
 */
const loadImageAsset = (url, { makeWatermark = false, watermarkAlpha = 0.11 } = {}) => {
  return new Promise((resolve) => {
    if (!url || typeof Image === 'undefined' || typeof document === 'undefined') return resolve(null);

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width || 200;
        const h = img.naturalHeight || img.height || 200;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);

        let watermarkDataUrl = null;
        if (makeWatermark) {
          const wmCanvas = document.createElement('canvas');
          wmCanvas.width = w;
          wmCanvas.height = h;
          const wmCtx = wmCanvas.getContext('2d');
          wmCtx.drawImage(img, 0, 0, w, h);
          const imgData = wmCtx.getImageData(0, 0, w, h);
          const d = imgData.data;
          for (let i = 0; i < d.length; i += 4) {
            const r = d[i];
            const g = d[i + 1];
            const b = d[i + 2];
            const a = d[i + 3];
            // Strip pure/near-white background pixels so watermark never paints a white box over content
            if (a === 0 || (r > 238 && g > 238 && b > 238)) {
              d[i + 3] = 0;
            } else {
              d[i + 3] = Math.max(1, Math.round(a * watermarkAlpha));
            }
          }
          wmCtx.putImageData(imgData, 0, 0);
          watermarkDataUrl = wmCanvas.toDataURL('image/png');
        }

        resolve({
          dataUrl: canvas.toDataURL('image/png'),
          watermarkDataUrl,
          width: w,
          height: h,
        });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
};

/**
 * Draw a crisp vector Indian Rupee symbol (₹) aligned to text baseline at (x, y).
 */
const drawRupeeGlyph = (doc, x, y, fontSize, color = INK_DARK, bold = false) => {
  const h = fontSize * 0.67;
  const w = fontSize * 0.43;
  const top = y - h;
  const lw = bold ? fontSize * 0.088 : fontSize * 0.066;

  doc.saveGraphicsState?.();
  doc.setDrawColor(...color);
  doc.setLineWidth(lw);
  doc.setLineCap('round');
  doc.setLineJoin('round');

  // Top horizontal bar & middle horizontal bar
  doc.line(x, top, x + w, top);
  doc.line(x, top + h * 0.30, x + w, top + h * 0.30);

  // Curved shoulder + diagonal descender
  const pts = [
    [x + w * 0.22, top],
    [x + w * 0.56, top + h * 0.06],
    [x + w * 0.68, top + h * 0.28],
    [x + w * 0.56, top + h * 0.50],
    [x + w * 0.08, top + h * 0.58],
    [x + w * 0.78, y],
  ];
  for (let i = 0; i < pts.length - 1; i += 1) {
    doc.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
  }
  doc.restoreGraphicsState?.();
};

/**
 * Draw a right-aligned ₹ amount (e.g. ₹99,32,500.00) at (rightX, y).
 */
const drawRupeeAmountRight = (doc, amount, rightX, y, { fontSize = 8.5, color = INK_DARK, bold = false, negative = false } = {}) => {
  doc.setFont('helvetica', bold ? 'bold' : 'normal');
  doc.setFontSize(fontSize);
  doc.setTextColor(...color);

  const numStr = formatNumIN(Math.abs(Number(amount) || 0));
  const numW = doc.getTextWidth(numStr);
  doc.text(numStr, rightX, y, { align: 'right' });

  const glyphW = fontSize * 0.43;
  const gap = fontSize * 0.14;
  const glyphX = rightX - numW - gap - glyphW;
  drawRupeeGlyph(doc, glyphX, y, fontSize, color, bold);

  if (negative) {
    doc.text('-', glyphX - fontSize * 0.18, y, { align: 'right' });
  }
};

/**
 * Draw centered watermark logo on the current page.
 */
const drawPageWatermark = (doc, logoAsset, pageWidth, pageHeight) => {
  if (!logoAsset?.watermarkDataUrl) return;
  try {
    const maxW = pageWidth - 52;
    const maxH = pageHeight * 0.5;
    const ratio = (logoAsset.width || 1) / (logoAsset.height || 1);
    let wmW = maxW;
    let wmH = wmW / ratio;
    if (wmH > maxH) {
      wmH = maxH;
      wmW = wmH * ratio;
    }
    const x = (pageWidth - wmW) / 2;
    const y = (pageHeight - wmH) / 2;
    doc.addImage(logoAsset.watermarkDataUrl, 'PNG', x, y, wmW, wmH);
  } catch {
    // ignore watermark rendering failures
  }
};

/**
 * Draw inline bold label + regular value (or bold value) and return ending X.
 */
const drawInlinePair = (doc, label, value, x, y, { fontSize = 8.5, labelBold = true, valueBold = false, gap = 4 } = {}) => {
  doc.setFontSize(fontSize);
  doc.setTextColor(...INK_DARK);
  doc.setFont('helvetica', labelBold ? 'bold' : 'normal');
  doc.text(label, x, y);
  const lw = doc.getTextWidth(label);
  doc.setFont('helvetica', valueBold ? 'bold' : 'normal');
  doc.setTextColor(...(valueBold ? INK_DARK : INK_BODY));
  doc.text(value, x + lw + gap, y);
  return x + lw + gap + doc.getTextWidth(value);
};

const drawCanvasStar = (ctx, x, y, outerR, innerR = outerR * 0.44) => {
  ctx.beginPath();
  for (let i = 0; i < 10; i += 1) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    const px = x + Math.cos(angle) * r;
    const py = y + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
};

const splitStampText = (rawText = '') => {
  const cleaned = String(rawText || 'Satya Sai Electricals Miryalaguda')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
  if (!cleaned) return { topText: 'SATYA SAI ELECTRICALS', bottomText: 'MIRYALAGUDA' };
  const delimited = cleaned.split(/[,|\n]+/).map((s) => s.trim()).filter(Boolean);
  if (delimited.length >= 2) {
    return { topText: delimited[0], bottomText: delimited.slice(1).join(' ') };
  }
  const words = cleaned.split(' ');
  if (words.length >= 3) {
    return { topText: words.slice(0, -1).join(' '), bottomText: words[words.length - 1] };
  }
  if (words.length === 2) {
    return { topText: words[0], bottomText: words[1] };
  }
  return { topText: cleaned, bottomText: 'AUTHORIZED' };
};

const drawArcText = (ctx, text, cx, cy, radius, maxSpanRad, isTop, baseFontSize) => {
  if (!text) return;
  let fontSize = baseFontSize;
  const setFont = (sz) => {
    ctx.font = `700 ${sz}px Arial, Helvetica, sans-serif`;
  };
  setFont(fontSize);
  const chars = Array.from(text);
  const measureTotal = () => chars.reduce((sum, ch) => sum + ctx.measureText(ch).width + 2, 0);
  let totalW = measureTotal();
  const maxArcLen = maxSpanRad * radius;
  while (totalW > maxArcLen && fontSize > 14) {
    fontSize -= 1;
    setFont(fontSize);
    totalW = measureTotal();
  }
  const totalAngle = Math.min(maxSpanRad, totalW / radius);
  const widths = chars.map((ch) => ctx.measureText(ch).width + 2);
  const sumW = widths.reduce((a, b) => a + b, 0) || 1;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  let angleCursor = isTop ? -Math.PI / 2 - totalAngle / 2 : Math.PI / 2 + totalAngle / 2;
  chars.forEach((ch, idx) => {
    const charAngle = (widths[idx] / sumW) * totalAngle;
    const midAngle = isTop ? angleCursor + charAngle / 2 : angleCursor - charAngle / 2;
    ctx.save();
    ctx.translate(cx + Math.cos(midAngle) * radius, cy + Math.sin(midAngle) * radius);
    ctx.rotate(isTop ? midAngle + Math.PI / 2 : midAngle - Math.PI / 2);
    ctx.fillText(ch, 0, 0);
    ctx.restore();
    angleCursor = isTop ? angleCursor + charAngle : angleCursor - charAngle;
  });
};

/**
 * Generate a crisp circular rubber-stamp PNG DataURL for commercial documents.
 */
const generateCompanyStampDataUrl = (stampText = 'Satya Sai Electricals Miryalaguda') => {
  if (typeof document === 'undefined') return null;
  try {
    const size = 420;
    const cx = size / 2;
    const cy = size / 2;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const ink = 'rgba(26, 61, 148, 0.86)';

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((-8 * Math.PI) / 180);
    ctx.translate(-cx, -cy);

    ctx.strokeStyle = ink;
    ctx.fillStyle = ink;

    // Outer double ring & inner ring
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(cx, cy, 188, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(cx, cy, 176, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, 108, 0, Math.PI * 2);
    ctx.stroke();

    const { topText: ringText, bottomText: centerText } = splitStampText(stampText);
    drawArcText(ctx, ringText, cx, cy, 142, (148 * Math.PI) / 180, true, 25);
    drawArcText(ctx, ringText, cx, cy, 144, (148 * Math.PI) / 180, false, 25);

    // Side divider stars at 9 o'clock and 3 o'clock
    drawCanvasStar(ctx, cx - 142, cy, 10);
    drawCanvasStar(ctx, cx + 142, cy, 10);

    // Center location / label between horizontal bars (no SSE)
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(cx - 88, cy - 26);
    ctx.lineTo(cx + 88, cy - 26);
    ctx.moveTo(cx - 88, cy + 26);
    ctx.lineTo(cx + 88, cy + 26);
    ctx.stroke();

    let centerFontSize = 25;
    ctx.font = `800 ${centerFontSize}px Arial, Helvetica, sans-serif`;
    while (ctx.measureText(centerText).width > 176 && centerFontSize > 13) {
      centerFontSize -= 1;
      ctx.font = `800 ${centerFontSize}px Arial, Helvetica, sans-serif`;
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(centerText, cx, cy + 1);

    drawCanvasStar(ctx, cx, cy - 56, 8);
    drawCanvasStar(ctx, cx, cy + 56, 8);

    ctx.restore();
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
};

/**
 * Draw a stylized digital signature when no handwritten signature image is uploaded.
 */
const drawStylizedSignature = (doc, signatoryName, anchorX, baselineY, align = 'right') => {
  const sigText = (signatoryName || 'D.VENKATA LAKSHMI').trim();
  doc.setFont('times', 'bolditalic');
  doc.setFontSize(11.5);
  doc.setTextColor(22, 48, 114);
  doc.text(sigText, anchorX, baselineY, { align });
};

/**
 * Generate a professional A4 Portrait PDF for Quotation, Proforma Invoice, or Tax Invoice
 * matching the corporate royal-blue / clean-rule / centered-watermark / UPI-QR layout.
 * Returns { doc, blobUrl, fileName }.
 */
export const buildCommercialDocumentPDF = async ({
  type = 'QUOTATION', // 'QUOTATION' | 'PROFORMA' | 'INVOICE'
  documentData = {},
  settings = {},
  copyLabel = '',
}) => {
  const doc = new jsPDF('portrait', 'pt', 'a4');
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 28;
  const contentWidth = pageWidth - marginX * 2;

  const isInvoice = type === 'INVOICE';
  const isProforma = type === 'PROFORMA';
  const isQuotation = !isInvoice && !isProforma;

  const docTitle = isInvoice ? 'TAX INVOICE' : isProforma ? 'PROFORMA INVOICE' : 'QUOTATION';
  const resolvedCopyLabel = copyLabel || (isQuotation ? 'CUSTOMER COPY' : 'ORIGINAL FOR RECIPIENT');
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
  const secondaryDateLabel = isInvoice
    ? 'Due Date:'
    : isProforma
    ? (documentData.dueDate ? 'Due Date:' : 'Valid Until:')
    : 'Valid Until:';
  const secondaryDateVal = isInvoice
    ? documentData.dueDate
    : documentData.dueDate || documentData.validUntil;

  const companyName = (settings.companyLegalName || 'SRI SATYA SAI ELECTRICAL').trim();
  const effectiveSettings = {
    registeredAddress: 'Sy.No.210, Bypass Road, Miryalaguda, Nalgonda, TELANGANA, 508207',
    branchAddress: 'Sy.No.210 Bypass Road, Miryalaguda, Nalgonda, TELANGANA, 508207',
    state: 'Telangana',
    stateCode: '36',
    pinCode: '508207',
    phone: '+91 7382356999, 7382357999',
    email: 'satyasaielectricals@gmail.com',
    gstin: '36CTTPD4652H1ZD',
    pan: 'CTTPD4652H',
    ...settings,
  };
  const rawBank = settings.bankDetails || {};
  const bank = {
    bankName: rawBank.bankName || 'HDFC BANK',
    accountName: rawBank.accountName || companyName,
    accountNumber: rawBank.accountNumber || '50200070191524',
    ifscCode: rawBank.ifscCode || 'HDFC0002081',
    branch: rawBank.branch || 'MIRYALGUDA',
    upiId: (rawBank.upiId || '').trim(),
  };
  const upiId = bank.upiId;
  const upiPayAddress =
    upiId ||
    (bank.accountNumber && bank.ifscCode
      ? `${bank.accountNumber}@${bank.ifscCode}.ifsc.npci`
      : '');

  const effectiveLogoUrl =
    !effectiveSettings.logoUrl || effectiveSettings.logoUrl === '/logo.png'
      ? '/sse-logo-orange.png'
      : effectiveSettings.logoUrl;

  const shouldShowStamp = documentData.showStamp !== false;
  const shouldShowSignature = documentData.showSignature !== false;

  // Load logo (+ transparent watermark), optional signature, optional stamp, and generate UPI QR
  const [logoAsset, sigAsset, stampAsset] = await Promise.all([
    loadImageAsset(effectiveLogoUrl, { makeWatermark: true, watermarkAlpha: 0.08 }),
    shouldShowSignature ? loadImageAsset(effectiveSettings.signatureUrl || '') : Promise.resolve(null),
    shouldShowStamp && effectiveSettings.stampUrl
      ? loadImageAsset(effectiveSettings.stampUrl)
      : Promise.resolve(null),
  ]);
  const stampDataUrl = shouldShowStamp
    ? stampAsset?.dataUrl ||
      generateCompanyStampDataUrl(effectiveSettings.stampText || 'Satya Sai Electricals Miryalaguda')
    : null;

  const upiQrUrl = upiPayAddress
    ? generateQRDataUrl(
        `upi://pay?pa=${encodeURIComponent(upiPayAddress)}&pn=${encodeURIComponent(companyName)}&am=${Number(
          documentData.grandTotal || 0
        ).toFixed(2)}&cu=INR&tn=${encodeURIComponent(docNumber || docTitle)}`,
        220
      )
    : null;

  // Track which pages already have the watermark rendered underneath content
  const watermarkedPages = new Set();
  const ensureWatermarkOnPage = (pageNum) => {
    if (!watermarkedPages.has(pageNum)) {
      watermarkedPages.add(pageNum);
      drawPageWatermark(doc, logoAsset, pageWidth, pageHeight);
    }
  };

  // Draw watermark on Page 1 first so everything sits cleanly on top
  ensureWatermarkOnPage(1);

  // ── 1. TOP TITLE BAR & COMPANY HEADER ──
  const topY = 28;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(...BRAND_ORANGE);
  doc.text(docTitle, marginX, topY, { charSpace: 1.4 });

  if (resolvedCopyLabel) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(...INK_BODY);
    doc.text(resolvedCopyLabel, pageWidth - marginX, topY, { align: 'right', charSpace: 0.6 });
  }

  // Logo on top-right below copy label
  const logoBoxW = 104;
  const logoBoxH = 74;
  const logoX = pageWidth - marginX - logoBoxW;
  const logoY = 36;
  if (logoAsset?.dataUrl) {
    try {
      const ratio = (logoAsset.width || 1) / (logoAsset.height || 1);
      let lw = logoBoxW;
      let lh = lw / ratio;
      if (lh > logoBoxH) {
        lh = logoBoxH;
        lw = lh * ratio;
      }
      const lx = logoX + (logoBoxW - lw) / 2;
      const ly = logoY + (logoBoxH - lh) / 2;
      doc.addImage(logoAsset.dataUrl, 'PNG', lx, ly, lw, lh);
    } catch {
      // ignore invalid logo
    }
  }

  // Company Legal Name (Uppercased Bold)
  const leftHeaderMaxW = contentWidth - logoBoxW - 16;
  let hy = 48;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14.5);
  doc.setTextColor(...INK_DARK);
  const compLines = doc.splitTextToSize(companyName.toUpperCase(), leftHeaderMaxW);
  doc.text(compLines, marginX, hy);
  hy += compLines.length * 16;

  // GSTIN / PAN / CIN
  if (effectiveSettings.gstin || effectiveSettings.pan || effectiveSettings.cin) {
    let tx = marginX;
    if (effectiveSettings.gstin) {
      tx = drawInlinePair(doc, 'GSTIN', effectiveSettings.gstin, tx, hy, { fontSize: 8.5, labelBold: true, valueBold: true, gap: 4 });
      tx += 10;
    }
    if (effectiveSettings.pan) {
      tx = drawInlinePair(doc, 'PAN', effectiveSettings.pan, tx, hy, { fontSize: 8.5, labelBold: true, valueBold: true, gap: 4 });
      tx += 10;
    }
    if (effectiveSettings.cin) {
      drawInlinePair(doc, 'CIN', effectiveSettings.cin, tx, hy, { fontSize: 8.5, labelBold: true, valueBold: false, gap: 4 });
    }
    hy += 12;
  }

  // Registered Address
  const regAddrParts = [];
  if (effectiveSettings.registeredAddress) regAddrParts.push(effectiveSettings.registeredAddress.trim());
  const regLower = (effectiveSettings.registeredAddress || '').toLowerCase();
  const stateLineParts = [];
  if (effectiveSettings.state && !regLower.includes(effectiveSettings.state.toLowerCase())) {
    stateLineParts.push(effectiveSettings.state.toUpperCase());
  }
  if (effectiveSettings.pinCode && !regLower.includes(String(effectiveSettings.pinCode))) {
    stateLineParts.push(effectiveSettings.pinCode);
  }
  if (stateLineParts.length) regAddrParts.push(stateLineParts.join(', '));

  if (regAddrParts.length) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...INK_BODY);
    const wrappedAddr = doc.splitTextToSize(regAddrParts.join('\n'), leftHeaderMaxW);
    doc.text(wrappedAddr, marginX, hy);
    hy += wrappedAddr.length * 11;
  }

  // Mobile / Email / Website
  if (effectiveSettings.phone || effectiveSettings.email || effectiveSettings.website) {
    let cx = marginX;
    if (effectiveSettings.phone) {
      cx = drawInlinePair(doc, 'Mobile', effectiveSettings.phone, cx, hy, { fontSize: 8.5, labelBold: true, valueBold: false, gap: 4 });
      cx += 10;
    }
    if (effectiveSettings.email) {
      const emailNeededW = doc.getTextWidth(`Email ${effectiveSettings.email}`);
      if (cx + emailNeededW > marginX + leftHeaderMaxW) {
        hy += 11;
        cx = marginX;
      }
      cx = drawInlinePair(doc, 'Email', effectiveSettings.email, cx, hy, { fontSize: 8.5, labelBold: true, valueBold: false, gap: 4 });
      cx += 10;
    }
    if (effectiveSettings.website) {
      const webNeededW = doc.getTextWidth(`Web ${effectiveSettings.website}`);
      if (cx + webNeededW > marginX + leftHeaderMaxW) {
        hy += 11;
        cx = marginX;
      }
      drawInlinePair(doc, 'Web', effectiveSettings.website, cx, hy, { fontSize: 8.5, labelBold: true, valueBold: false, gap: 4 });
    }
    hy += 12;
  }

  if (settings.headerText) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(7.8);
    doc.setTextColor(...INK_MUTED);
    doc.text(settings.headerText, marginX, hy);
    hy += 11;
  }

  let cursorY = Math.max(hy + 6, logoY + logoBoxH + 10);

  // ── 2. DOCUMENT METADATA ROW (3 Columns) ──
  const docNumLabel = isInvoice
    ? 'Invoice #:'
    : isProforma
    ? 'Pro Forma Invoice #:'
    : 'Quotation #:';
  const docDateLabel = isInvoice
    ? 'Invoice Date:'
    : isProforma
    ? 'Proforma Invoice Date:'
    : 'Quotation Date:';

  drawInlinePair(doc, docNumLabel, docNumber || 'DRAFT', marginX, cursorY, {
    fontSize: 8.5,
    labelBold: false,
    valueBold: true,
    gap: 4,
  });
  drawInlinePair(doc, docDateLabel, formatDate(docDate), marginX + contentWidth * 0.34, cursorY, {
    fontSize: 8.5,
    labelBold: false,
    valueBold: true,
    gap: 4,
  });
  drawInlinePair(doc, secondaryDateLabel, formatDate(secondaryDateVal), marginX + contentWidth * 0.71, cursorY, {
    fontSize: 8.5,
    labelBold: false,
    valueBold: true,
    gap: 4,
  });
  cursorY += 13;

  // Optional secondary reference line (Ref Qtn / Buyer PO / Stock Status / Terms)
  const extraMeta = [];
  if ((isInvoice || isProforma) && documentData.quotationNumber) {
    extraMeta.push(`Ref Qtn: ${documentData.quotationNumber}`);
  }
  if (isProforma && documentData.buyerPoNumber) {
    extraMeta.push(`Buyer PO: ${documentData.buyerPoNumber}${documentData.buyerPoDate ? ` (${formatDate(documentData.buyerPoDate)})` : ''}`);
  }
  if (isProforma && documentData.paymentTerms) {
    extraMeta.push(`Payment: ${documentData.paymentTerms}`);
  }
  if (isProforma && documentData.deliveryTerms) {
    extraMeta.push(`Delivery: ${documentData.deliveryTerms}`);
  }
  if (isInvoice && documentData.creditNoteNumber) {
    extraMeta.push(`Credit Note: ${documentData.creditNoteNumber}`);
  }
  if (extraMeta.length > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(...INK_MUTED);
    doc.text(extraMeta.join('   |   '), marginX, cursorY);
    cursorY += 12;
  } else {
    cursorY += 4;
  }

  // ── 3. THREE-COLUMN PARTY / BILLING / DISPATCH BLOCK ──
  const rawCust = documentData.customerSnapshot || {};
  const populatedCust =
    documentData.customerId && typeof documentData.customerId === 'object' ? documentData.customerId : {};
  const cust = {
    ...populatedCust,
    ...rawCust,
    billingAddress: rawCust.billingAddress || populatedCust.billingAddress || '',
    shippingAddress: rawCust.shippingAddress || populatedCust.shippingAddress || '',
    state: rawCust.state || populatedCust.state || '',
    stateCode: rawCust.stateCode || populatedCust.stateCode || '',
    pinCode: rawCust.pinCode || populatedCust.pinCode || '',
    gstin: rawCust.gstin || populatedCust.gstin || '',
    pan: rawCust.pan || populatedCust.pan || '',
    mobile: rawCust.mobile || populatedCust.mobile || '',
    contactPerson: rawCust.contactPerson || populatedCust.contactPerson || '',
  };
  const colW3 = (contentWidth - 20) / 3;
  const col1X = marginX;
  const col2X = marginX + colW3 + 10;
  const col3X = marginX + (colW3 + 10) * 2;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(...INK_BODY);
  doc.text('Customer Details:', col1X, cursorY);
  doc.text('Billing Address:', col2X, cursorY);

  const hasCustomConsignee = isProforma && Boolean(documentData.consigneeName || documentData.consigneeAddress);
  const hasDistinctShipping =
    cust.shippingAddress &&
    cust.shippingAddress.trim() &&
    cust.shippingAddress.trim() !== (cust.billingAddress || '').trim();
  doc.text('Dispatch From:', col3X, cursorY);

  const partyBodyY = cursorY + 13;

  // Column 1: Customer Name, GSTIN, PAN, Mobile
  let c1Y = partyBodyY;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...INK_DARK);
  const custNameLines = doc.splitTextToSize((cust.customerName || 'Customer').toUpperCase(), colW3);
  doc.text(custNameLines, col1X, c1Y);
  c1Y += custNameLines.length * 11;

  if (cust.gstin) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(...INK_DARK);
    doc.text(`GSTIN: ${cust.gstin}`, col1X, c1Y);
    c1Y += 11;
  }
  if (cust.pan) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(...INK_DARK);
    doc.text(`PAN: ${cust.pan}`, col1X, c1Y);
    c1Y += 11;
  }
  if (cust.contactPerson || cust.mobile) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...INK_BODY);
    const contactStr = [cust.contactPerson ? `Attn: ${cust.contactPerson}` : '', cust.mobile ? `Ph: ${cust.mobile}` : '']
      .filter(Boolean)
      .join('  |  ');
    const cLines = doc.splitTextToSize(contactStr, colW3);
    doc.text(cLines, col1X, c1Y);
    c1Y += cLines.length * 10.5;
  }

  // Column 2: Billing Address (fixed across Quotation, Tax Invoice, and Proforma Invoice)
  let c2Y = partyBodyY;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(...INK_BODY);
  const billLines = doc.splitTextToSize(FIXED_DOCUMENT_BILLING_ADDRESS, colW3);
  doc.text(billLines, col2X, c2Y);
  c2Y += billLines.length * 11;

  // Column 3: Dispatch From (always shown like reference layout)
  let c3Y = partyBodyY;
  const dispatchBase = (effectiveSettings.branchAddress || effectiveSettings.registeredAddress || '').trim();
  const dispLower = dispatchBase.toLowerCase();
  const dispSuffix = [
    effectiveSettings.state && !dispLower.includes(effectiveSettings.state.toLowerCase())
      ? effectiveSettings.state.toUpperCase()
      : '',
    effectiveSettings.pinCode && !dispLower.includes(String(effectiveSettings.pinCode))
      ? effectiveSettings.pinCode
      : '',
  ]
    .filter(Boolean)
    .join(', ');
  const col3Text = [dispatchBase, dispSuffix].filter(Boolean).join('\n') || '—';
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(...INK_BODY);
  const col3Lines = doc.splitTextToSize(col3Text, colW3);
  doc.text(col3Lines, col3X, c3Y);
  c3Y += col3Lines.length * 11;

  cursorY = Math.max(c1Y, c2Y, c3Y) + 6;

  // Place of Supply (+ optional Ship To / Consignee, and Invoice Status on right)
  const posCode = documentData.placeOfSupplyStateCode || cust.stateCode || effectiveSettings.stateCode || '';
  const posState = (documentData.placeOfSupplyState || cust.state || effectiveSettings.state || '—').toUpperCase();
  const posText = posCode ? `${posCode}-${posState}` : posState;

  const invoiceStatusMeta = (() => {
    if (!isInvoice) return null;
    if (documentData.status === 'Cancelled') {
      return { label: 'Cancelled', fill: [254, 226, 226], border: [248, 113, 113], text: [185, 28, 28] };
    }
    if (documentData.status === 'Draft') {
      return { label: 'Draft', fill: [241, 245, 249], border: [203, 213, 225], text: [71, 85, 105] };
    }
    const isPaidInvoice =
      documentData.status === 'Paid' ||
      documentData.paymentStatus === 'Paid' ||
      (Number(documentData.grandTotal || 0) > 0 && Number(documentData.outstandingBalance ?? 1) <= 0.01);
    if (isPaidInvoice) {
      return { label: 'Paid', fill: [220, 252, 231], border: [34, 197, 94], text: [21, 128, 61] };
    }
    return { label: 'Pending', fill: [255, 237, 213], border: [251, 146, 60], text: [234, 88, 12] };
  })();

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(...INK_BODY);
  doc.text('Place of Supply:', marginX, cursorY);
  if (hasCustomConsignee || hasDistinctShipping) {
    doc.text(hasCustomConsignee ? 'Consignee / Ship To:' : 'Shipping Address:', col2X, cursorY);
  }
  cursorY += 12;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...INK_DARK);
  doc.text(posText, marginX, cursorY);

  let extraShipH = 0;
  if (hasCustomConsignee || hasDistinctShipping) {
    const shipStr = hasCustomConsignee
      ? [
          documentData.consigneeName || '',
          documentData.consigneeAddress || '',
          documentData.consigneeGstin ? `GSTIN: ${documentData.consigneeGstin}` : '',
        ]
          .filter(Boolean)
          .join(', ')
      : cust.shippingAddress.trim();
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...INK_BODY);
    const shipMaxW = isInvoice ? colW3 : contentWidth - colW3 - 10;
    const shipWrapped = doc.splitTextToSize(shipStr, shipMaxW);
    doc.text(shipWrapped, col2X, cursorY);
    extraShipH = Math.max(0, (shipWrapped.length - 1) * 10);
  }

  const refText = String(documentData.reference || '').trim();
  const shouldShowRefBox = Boolean(documentData.showRefBox || refText);
  const refBoxTopY = c3Y - 2;
  let refBoxBottomY = refBoxTopY;

  if (shouldShowRefBox) {
    const boxPadX = 7;
    const boxInnerW = colW3 - boxPadX * 2;
    const refPrefix = 'Ref:';

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    const refPrefixW = doc.getTextWidth(refPrefix);

    let refLines = [];
    if (refText) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      refLines = doc.splitTextToSize(`${refPrefix} ${refText}`, boxInnerW);
    }

    const lineCount = Math.max(1, refLines.length);
    const refBoxH = Math.max(30, 15 + lineCount * 11);
    refBoxBottomY = refBoxTopY + refBoxH;

    doc.saveGraphicsState?.();
    doc.setDrawColor(168, 168, 168);
    doc.setLineWidth(0.75);
    doc.roundedRect(col3X, refBoxTopY, colW3, refBoxH, 3, 3, 'D');
    doc.restoreGraphicsState?.();

    const textStartY = refBoxTopY + 14;
    if (refLines.length === 0) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(...INK_DARK);
      doc.text(refPrefix, col3X + boxPadX, textStartY);
    } else {
      refLines.forEach((line, idx) => {
        const ly = textStartY + idx * 11;
        if (idx === 0 && line.startsWith(refPrefix)) {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(8.2);
          doc.setTextColor(...INK_DARK);
          doc.text(refPrefix, col3X + boxPadX, ly);
          const rest = line.slice(refPrefix.length);
          if (rest) {
            doc.setFont('helvetica', 'normal');
            doc.setTextColor(...INK_BODY);
            doc.text(rest, col3X + boxPadX + refPrefixW, ly);
          }
        } else {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8.2);
          doc.setTextColor(...INK_BODY);
          doc.text(line, col3X + boxPadX, ly);
        }
      });
    }
  }

  if (invoiceStatusMeta) {
    const statusY = shouldShowRefBox ? Math.max(cursorY - 2, refBoxBottomY + 14) : cursorY - 2;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...INK_BODY);
    const statusPrefix = 'Status:';
    doc.text(statusPrefix, col3X, statusY);
    const prefixW = doc.getTextWidth(statusPrefix);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    const statusLabelW = doc.getTextWidth(invoiceStatusMeta.label);
    const pillW = statusLabelW + 20;
    const pillH = 14;
    const pillX = col3X + prefixW + 6;
    const pillY = statusY - 10;
    doc.setFillColor(...invoiceStatusMeta.fill);
    doc.setDrawColor(...invoiceStatusMeta.border);
    doc.setLineWidth(0.7);
    doc.roundedRect(pillX, pillY, pillW, pillH, 3.5, 3.5, 'FD');
    doc.setFillColor(...invoiceStatusMeta.text);
    doc.circle(pillX + 7, pillY + pillH / 2, 1.8, 'F');
    doc.setTextColor(...invoiceStatusMeta.text);
    doc.text(invoiceStatusMeta.label, pillX + 12.5, statusY);
    doc.setLineWidth(0.5);
    doc.setTextColor(...INK_DARK);
  }

  const leftBottomY = cursorY + (invoiceStatusMeta && !shouldShowRefBox ? 12 : 10) + extraShipH;
  const rightBottomY = shouldShowRefBox
    ? invoiceStatusMeta
      ? Math.max(cursorY - 2, refBoxBottomY + 14) + 12
      : refBoxBottomY + 10
    : 0;
  cursorY = Math.max(leftBottomY, rightBottomY);

  // ── 4. LINE ITEMS TABLE (Transparent cells so watermark shines through, Royal Blue top/bottom header rules) ──
  const items = documentData.items || [];
  const isWithoutGst = documentData.billType === 'WITHOUT_GST';
  const hasItemDiscount =
    items.some((it) => Number(it.discountPercentage || 0) > 0 || Number(it.discountAmount || 0) > 0) ||
    Number(documentData.totalItemDiscount || 0) > 0;

  const vc = documentData.visibleColumns || null;
  const hasVc = Boolean(vc && Object.keys(vc).length > 0);
  const showBrandCat = hasVc ? vc.brandCat !== false : true;
  const showHsn = hasVc ? vc.hsn !== false : true;
  const showQty = hasVc ? vc.qty !== false : true;
  const showUnit = hasVc ? vc.unit !== false : true;
  const showQtyUnit = showQty || showUnit;
  const showLp = hasVc
    ? (vc.lp !== undefined ? vc.lp !== false : vc.rate !== false)
    : true;
  const showDisc = hasVc ? vc.disc === true : hasItemDiscount;
  const showRate = hasVc ? vc.rate !== false : hasItemDiscount;
  const showGst = !isWithoutGst && (hasVc ? vc.gst !== false : true);
  const showTotal = hasVc ? vc.lineTotal !== false : true;
  const showTaxable = !isWithoutGst && (showLp || showRate) && showGst;
  const hasAnyPricing = showLp || showRate || showDisc || showGst || showTotal;

  const isDenseCols = showLp && showDisc && showRate;
  const colDefs = [
    { key: 'sno', label: 'SNO', weight: 30, halign: 'left' },
    { key: 'desc', label: 'Item', weight: isDenseCols ? 162 : 186, halign: 'left' },
  ];
  if (showLp) colDefs.push({ key: 'lp', label: 'LP', weight: isDenseCols ? 58 : 70, halign: 'right' });
  if (showQtyUnit) {
    const qtyLabel = showQty && showUnit ? 'Qty' : showQty ? 'Wanted Qty' : 'Unit';
    colDefs.push({ key: 'qtyUnit', label: qtyLabel, weight: 48, halign: 'right' });
  }
  if (showDisc) colDefs.push({ key: 'disc', label: 'Disc', weight: 38, halign: 'right' });
  if (showRate) colDefs.push({ key: 'netRate', label: 'Rate', weight: isDenseCols ? 58 : 70, halign: 'right' });
  if (showTaxable) colDefs.push({ key: 'taxable', label: 'Taxable Value', weight: isDenseCols ? 68 : 78, halign: 'right' });
  if (showGst) colDefs.push({ key: 'gst', label: 'Tax Amount', weight: isDenseCols ? 66 : 72, halign: 'right' });
  if (showTotal) colDefs.push({ key: 'total', label: 'Amount', weight: isDenseCols ? 68 : 78, halign: 'right' });

  const totalWeight = colDefs.reduce((s, c) => s + c.weight, 0) || 1;
  const tableHead = [colDefs.map((c) => c.label)];
  const tableColumnStyles = {};
  let usedW = 0;
  colDefs.forEach((col, idx) => {
    const w =
      idx === colDefs.length - 1
        ? Math.max(32, Number((contentWidth - usedW).toFixed(2)))
        : Number(((col.weight / totalWeight) * contentWidth).toFixed(2));
    usedW += w;
    tableColumnStyles[idx] = {
      cellWidth: w,
      halign: col.halign,
    };
  });

  const descColIdx = colDefs.findIndex((c) => c.key === 'desc');
  const itemRichMeta = [];

  const tableRows = items.map((item, idx) => {
    const titleText = item.productName || 'Item';
    const subLines = [];
    if (showHsn && item.hsnCode) {
      subLines.push(`HSN: ${item.hsnCode}`);
    }
    if (showBrandCat) {
      const makeCat = [
        item.brand ? `Make: ${item.brand}` : '',
        item.catalogueNumber ? `Cat: ${item.catalogueNumber}` : '',
      ]
        .filter(Boolean)
        .join('  |  ');
      if (makeCat) subLines.push(makeCat);
    }
    if (item.description && item.description.trim() && item.description.trim() !== titleText.trim()) {
      subLines.push(item.description.trim());
    }
    if (isProforma && Number(item.receivedQuantity || 0) > 0) {
      subLines.push(`Stock Recd: ${item.receivedQuantity} / ${item.quantity} ${(item.unit || 'NOS').toUpperCase()}`);
    }

    itemRichMeta.push({ titleText, subLines });

    return colDefs.map((col) => {
      switch (col.key) {
        case 'sno':
          return String(idx + 1);
        case 'desc':
          return [titleText, ...subLines].join('\n');
        case 'lp':
          return formatNumIN(item.unitPrice || 0);
        case 'qtyUnit':
          if (showQty && showUnit) return `${item.quantity} ${(item.unit || 'NOS').toUpperCase()}`;
          return showQty ? `${item.quantity}` : `${(item.unit || 'NOS').toUpperCase()}`;
        case 'disc':
          return `${Number(item.discountPercentage || 0).toFixed(1)}%`;
        case 'netRate': {
          const lp = Number(item.unitPrice) || 0;
          const discPct = Math.max(0, Math.min(100, Number(item.discountPercentage) || 0));
          return formatNumIN(lp * (1 - discPct / 100));
        }
        case 'taxable':
          return formatNumIN(item.taxableAmount || 0);
        case 'gst':
          return `${formatNumIN(item.gstAmount || 0)}\n(${Number(item.gstPercentage || 0).toFixed(0)}%)`;
        case 'total':
          return formatNumIN(item.lineTotal || 0);
        default:
          return '';
      }
    });
  });

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX, top: 32, bottom: 44 },
    head: tableHead,
    body: tableRows,
    theme: 'plain',
    showHead: 'everyPage',
    headStyles: {
      fillColor: false,
      textColor: INK_DARK,
      fontStyle: 'bold',
      fontSize: 8.2,
      cellPadding: { top: 6, bottom: 6, left: 3, right: 3 },
      valign: 'middle',
    },
    styles: {
      fillColor: false,
      fontSize: 8.2,
      cellPadding: { top: 6, bottom: 6, left: 3, right: 3 },
      textColor: INK_BODY,
      lineWidth: 0,
      overflow: 'linebreak',
      valign: 'top',
    },
    columnStyles: tableColumnStyles,
    willDrawPage: (data) => {
      ensureWatermarkOnPage(data.pageNumber);
    },
    didParseCell: (data) => {
      // Align header text to match column alignment
      if (data.section === 'head' && colDefs[data.column.index]) {
        data.cell.styles.halign = colDefs[data.column.index].halign;
      }
      // Pre-compute wrapped bold title + regular sub-lines so row height is guaranteed sufficient
      if (data.section === 'body' && data.column.index === descColIdx) {
        const meta = itemRichMeta[data.row.index] || { titleText: '', subLines: [] };
        const colW = tableColumnStyles[descColIdx]?.cellWidth || 180;
        const availW = Math.max(20, colW - 6);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.3);
        const titleWrapped = doc.splitTextToSize(meta.titleText, availW);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.8);
        const subWrapped = [];
        meta.subLines.forEach((sl) => {
          subWrapped.push(...doc.splitTextToSize(sl, availW));
        });

        meta.titleWrapped = titleWrapped;
        meta.subWrapped = subWrapped;
        const neededH = 12 + titleWrapped.length * 10 + subWrapped.length * 9.5;
        data.cell.styles.minCellHeight = Math.max(data.cell.styles.minCellHeight || 0, neededH);
      }
    },
    willDrawCell: (data) => {
      // Suppress default plain text in Item column so we can render Bold title + Regular HSN/Make lines
      if (data.section === 'body' && data.column.index === descColIdx) {
        data.cell._suppressDescText = true;
        data.cell._origText = data.cell.text;
        data.cell.text = [''];
      }
    },
    didDrawCell: (data) => {
      const { cell, section, row, column } = data;
      // Draw Brand Orange top & bottom borders on header row
      if (section === 'head') {
        doc.setDrawColor(...BRAND_ORANGE);
        doc.setLineWidth(1.2);
        doc.line(cell.x, cell.y, cell.x + cell.width, cell.y);
        doc.setLineWidth(0.85);
        doc.line(cell.x, cell.y + cell.height, cell.x + cell.width, cell.y + cell.height);
        return;
      }

      if (section === 'body') {
        // Render Bold Product Name + Regular Sub-lines in Item column
        if (column.index === descColIdx && cell._suppressDescText) {
          const meta = itemRichMeta[row.index] || { titleText: '', subLines: [] };
          const padL = typeof cell.padding === 'function' ? cell.padding('left') : 3;
          const padR = typeof cell.padding === 'function' ? cell.padding('right') : 3;
          const padT = typeof cell.padding === 'function' ? cell.padding('top') : 6;
          const availW = Math.max(20, cell.width - padL - padR);
          const textX = cell.x + padL;
          let textY = cell.y + padT + 7.2;

          doc.setFont('helvetica', 'bold');
          doc.setFontSize(8.3);
          doc.setTextColor(...INK_DARK);
          const titleWrapped = meta.titleWrapped || doc.splitTextToSize(meta.titleText, availW);
          doc.text(titleWrapped, textX, textY);
          textY += titleWrapped.length * 10;

          const subWrapped = meta.subWrapped || [];
          if (subWrapped.length > 0) {
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(7.8);
            doc.setTextColor(...INK_BODY);
            doc.text(subWrapped, textX, textY);
          } else if (meta.subLines.length > 0) {
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(7.8);
            doc.setTextColor(...INK_BODY);
            meta.subLines.forEach((sl) => {
              const sw = doc.splitTextToSize(sl, availW);
              doc.text(sw, textX, textY);
              textY += sw.length * 9.5;
            });
          }
        }

        // Draw subtle horizontal gray row divider under each body row
        doc.setDrawColor(...BORDER_GRAY);
        doc.setLineWidth(0.45);
        doc.line(cell.x, cell.y + cell.height, cell.x + cell.width, cell.y + cell.height);
      }
    },
  });

  let afterTableY = (doc.lastAutoTable?.finalY || cursorY + 40) + 12;

  const ensureSpace = (neededHeight) => {
    if (afterTableY + neededHeight > pageHeight - 44) {
      doc.addPage();
      ensureWatermarkOnPage(doc.internal.getNumberOfPages());
      afterTableY = 36;
    }
  };

  // ── 5. CHARGES, TAX SUMMARY, TOTAL & AMOUNT IN WORDS ──
  const totalQtySum = items.reduce((s, it) => s + (Number(it.quantity) || 0), 0);
  const totalQtyDisplay = Number.isInteger(totalQtySum) ? `${totalQtySum}` : `${Number(totalQtySum.toFixed(2))}`;

  if (isProforma && !hasAnyPricing) {
    // Wanting-list-only mode for Proforma
    ensureSpace(95);
    const recTotal = items.reduce((s, it) => s + (Number(it.receivedQuantity) || 0), 0);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...INK_DARK);
    doc.text('MATERIAL REQUISITION / STOCK SUMMARY', marginX, afterTableY);
    afterTableY += 13;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.3);
    doc.setTextColor(...INK_BODY);
    doc.text(
      `Total Items: ${items.length}   |   Total Wanted Qty: ${totalQtyDisplay}   |   Stock Arrived Qty: ${recTotal}   |   Status: ${documentData.stockStatus || 'Pending'}`,
      marginX,
      afterTableY
    );
    afterTableY += 10;
    doc.setDrawColor(...BRAND_ORANGE);
    doc.setLineWidth(0.9);
    doc.line(marginX, afterTableY, pageWidth - marginX, afterTableY);
    afterTableY += 14;
  } else {
    const chg = documentData.additionalCharges || {};
    const summaryLines = [];

    if (isWithoutGst) {
      const summary = getSavedDocGstInclusiveSummary(documentData);
      if (hasItemDiscount && summary.itemDiscWithGst > 0) {
        summaryLines.push({ label: 'Item Discounts', amount: summary.itemDiscWithGst, negative: true });
      }
      if (summary.addDiscWithGst > 0) {
        summaryLines.push({
          label: `Additional Discount (${documentData.additionalDiscountPercentage}%)`,
          amount: summary.addDiscWithGst,
          negative: true,
        });
      }
      if (summary.addChgWithGst > 0) {
        summaryLines.push({ label: 'Additional Charges (Incl. Tax)', amount: summary.addChgWithGst });
      }
      if (Number(summary.roundOff) !== 0) {
        summaryLines.push({
          label: 'Round Off',
          amount: Math.abs(Number(summary.roundOff)),
          negative: Number(summary.roundOff) < 0,
        });
      }
    } else {
      if (Number(chg.transportation) > 0) {
        summaryLines.push({ label: 'Delivery/Shipping Charges', subLabel: 'SAC: 996819', amount: chg.transportation });
      }
      if (Number(chg.packaging) > 0) {
        summaryLines.push({ label: 'Packaging Charges', subLabel: 'SAC: 996764', amount: chg.packaging });
      }
      if (Number(chg.labour) > 0) {
        summaryLines.push({ label: 'Labour / Installation Charges', amount: chg.labour });
      }
      if (Number(chg.other) > 0) {
        summaryLines.push({ label: chg.description || 'Other Charges', amount: chg.other });
      }
      if (Number(documentData.additionalDiscountAmount) > 0) {
        summaryLines.push({
          label: `Additional Discount (${documentData.additionalDiscountPercentage}%)`,
          amount: documentData.additionalDiscountAmount,
          negative: true,
        });
      }
      summaryLines.push({ label: 'Taxable Amount', amount: documentData.totalTaxableAmount });

      if (showGst) {
        if (documentData.taxType === 'IGST') {
          const effIgstPct =
            Number(documentData.totalTaxableAmount) > 0
              ? ((Number(documentData.totalIgst || 0) / Number(documentData.totalTaxableAmount)) * 100).toFixed(1)
              : '';
          summaryLines.push({
            label: effIgstPct ? `IGST ${effIgstPct}%` : 'IGST',
            amount: documentData.totalIgst,
          });
        } else {
          const effHalfPct =
            Number(documentData.totalTaxableAmount) > 0
              ? ((Number(documentData.totalCgst || 0) / Number(documentData.totalTaxableAmount)) * 100).toFixed(1)
              : '';
          summaryLines.push({
            label: effHalfPct ? `CGST ${effHalfPct}%` : 'CGST',
            amount: documentData.totalCgst,
          });
          summaryLines.push({
            label: effHalfPct ? `SGST ${effHalfPct}%` : 'SGST',
            amount: documentData.totalSgst,
          });
        }
      }
      if (Number(documentData.roundOff) !== 0) {
        summaryLines.push({
          label: 'Round Off',
          amount: Math.abs(Number(documentData.roundOff)),
          negative: Number(documentData.roundOff) < 0,
        });
      }
    }

    const extraInvoiceLines = isInvoice && Number(documentData.totalPaid || 0) > 0 ? 2 : 0;
    const summaryBlockH =
      summaryLines.reduce((acc, s) => acc + (s.subLabel ? 21 : 13.5), 0) +
      26 +
      extraInvoiceLines * 13 +
      24;
    ensureSpace(summaryBlockH);

    const labelRightX = pageWidth - marginX - 96;
    const valRightX = pageWidth - marginX;

    summaryLines.forEach((row) => {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(...INK_DARK);
      doc.text(row.label, labelRightX, afterTableY, { align: 'right' });

      drawRupeeAmountRight(doc, row.amount, valRightX, afterTableY, {
        fontSize: 8.3,
        color: INK_DARK,
        bold: false,
        negative: Boolean(row.negative),
      });

      if (row.subLabel) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.2);
        doc.setTextColor(...INK_BODY);
        doc.text(row.subLabel, labelRightX, afterTableY + 9, { align: 'right' });
        afterTableY += 20;
      } else {
        afterTableY += 13.5;
      }
    });

    // Grand Total Row
    afterTableY += 3;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(...INK_DARK);
    doc.text('Total', labelRightX, afterTableY, { align: 'right' });
    drawRupeeAmountRight(doc, documentData.grandTotal, valRightX, afterTableY, {
      fontSize: 13,
      color: INK_DARK,
      bold: true,
    });
    afterTableY += 14;

    // Optional Paid / Balance Due for Invoices with payments
    if (isInvoice && Number(documentData.totalPaid || 0) > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...INK_BODY);
      doc.text('Amount Paid', labelRightX, afterTableY, { align: 'right' });
      drawRupeeAmountRight(doc, documentData.totalPaid, valRightX, afterTableY, {
        fontSize: 8,
        color: INK_DARK,
        bold: true,
      });
      afterTableY += 12;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.3);
      doc.setTextColor(...INK_DARK);
      doc.text(`Balance Due (${documentData.status || 'Issued'})`, labelRightX, afterTableY, { align: 'right' });
      drawRupeeAmountRight(doc, documentData.outstandingBalance, valRightX, afterTableY, {
        fontSize: 8.3,
        color: Number(documentData.outstandingBalance) > 0 ? BRAND_ORANGE : INK_DARK,
        bold: true,
      });
      afterTableY += 13;
    }

    // Total Items / Qty + Amount in Words row
    const leftItemsQty = `Total Items / Qty : ${items.length} / ${totalQtyDisplay}`;
    const wordsText = `Total amount (in words): ${formatAmountInWordsINR(
      documentData.grandTotal,
      documentData.amountInWords
    )}`;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(...INK_DARK);
    doc.text(leftItemsQty, marginX, afterTableY);

    const wordsMaxW = contentWidth - doc.getTextWidth(leftItemsQty) - 18;
    const wordsWrapped = doc.splitTextToSize(wordsText, Math.max(200, wordsMaxW));
    doc.text(wordsWrapped, pageWidth - marginX, afterTableY, { align: 'right' });

    afterTableY += (wordsWrapped.length - 1) * 10.5 + 7;

    // Brand Orange Divider Rule below Totals & Words
    doc.setDrawColor(...BRAND_ORANGE);
    doc.setLineWidth(1.0);
    doc.line(marginX, afterTableY, pageWidth - marginX, afterTableY);
    afterTableY += 14;
  }

  // ── 6. PAY USING UPI QR + BANK DETAILS + OPTIONAL STAMP + AUTHORIZED SIGNATORY ──
  const hasBank = Boolean(bank.bankName || bank.accountNumber || bank.ifscCode || bank.branch);
  const paymentRowH = Math.max(upiQrUrl ? 88 : 78, 84);
  ensureSpace(paymentRowH + 14);

  const payRowStartY = afterTableY;
  let bankStartX = marginX;

  if (upiQrUrl) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...INK_DARK);
    doc.text('Pay using UPI:', marginX, payRowStartY);
    try {
      doc.addImage(upiQrUrl, 'PNG', marginX, payRowStartY + 5, 70, 70);
    } catch {
      // ignore QR draw error
    }
    bankStartX = marginX + 94;
  }

  if (hasBank) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...INK_DARK);
    doc.text('Bank Details:', bankStartX, payRowStartY);

    const bLabelX = bankStartX;
    const bValX = bankStartX + 66;
    let by = payRowStartY + 13;
    const bankRows = [
      ['Bank:', bank.bankName || '—'],
      ['Account #:', bank.accountNumber || '—'],
      ['IFSC Code:', bank.ifscCode || '—'],
      ['Branch:', bank.branch || '—'],
    ];
    if (!upiQrUrl && upiId) {
      bankRows.push(['UPI ID:', upiId]);
    }
    bankRows.forEach(([lbl, val]) => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      doc.setTextColor(...INK_BODY);
      doc.text(lbl, bLabelX, by);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...INK_DARK);
      doc.text(val, bValX, by);
      by += 12.5;
    });
  }

  // Right: Optional Stamp and Authorized Signatory Block (always keep signatory label, line, name & designation)
  const sigRightX = pageWidth - marginX;
  if (stampDataUrl) {
    try {
      const stampX = sigRightX - 208;
      doc.addImage(stampDataUrl, 'PNG', stampX, payRowStartY + 6, 64, 64);
    } catch {
      // ignore invalid stamp image
    }
  }

  const rawSignatoryName = (effectiveSettings.authorizedSignatoryName || '').trim();
  const signatoryName =
    !rawSignatoryName || rawSignatoryName === 'Authorized Signatory'
      ? 'D.VENKATA LAKSHMI'
      : rawSignatoryName;
  const signatoryDesignation = (
    effectiveSettings.authorizedSignatoryDesignation !== undefined
      ? effectiveSettings.authorizedSignatoryDesignation
      : 'Authorized Signatory'
  ).trim();

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.3);
  doc.setTextColor(...INK_DARK);
  doc.text(`For ${companyName.toUpperCase()}`, sigRightX, payRowStartY + 6, { align: 'right' });

  if (shouldShowSignature) {
    if (sigAsset?.dataUrl) {
      try {
        const maxSigW = 92;
        const maxSigH = 34;
        const sRatio = (sigAsset.width || 2) / (sigAsset.height || 1);
        let sw = maxSigW;
        let sh = sw / sRatio;
        if (sh > maxSigH) {
          sh = maxSigH;
          sw = sh * sRatio;
        }
        doc.addImage(sigAsset.dataUrl, 'PNG', sigRightX - sw, payRowStartY + 12, sw, sh);
      } catch {
        drawStylizedSignature(doc, signatoryName, sigRightX, payRowStartY + 35, 'right');
      }
    } else {
      drawStylizedSignature(doc, signatoryName, sigRightX, payRowStartY + 35, 'right');
    }
  }

  doc.setDrawColor(...BORDER_GRAY);
  doc.setLineWidth(0.7);
  doc.line(sigRightX - 130, payRowStartY + 46, sigRightX, payRowStartY + 46);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.3);
  doc.setTextColor(...INK_DARK);
  doc.text(signatoryName, sigRightX, payRowStartY + 58, { align: 'right' });
  if (signatoryDesignation) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    doc.setTextColor(...INK_MUTED);
    doc.text(signatoryDesignation, sigRightX, payRowStartY + 69, { align: 'right' });
  }

  afterTableY = payRowStartY + paymentRowH + 8;

  // ── 7. NOTES, TERMS & CONDITIONS, DECLARATION (Multi-page aware with watermark!) ──
  const notesText = (documentData.notes || `Thank you for choosing ${companyName.toUpperCase()}`).trim();
  const termsText = (
    documentData.termsAndConditions ||
    (isInvoice ? settings.defaultInvoiceTerms : isProforma ? settings.defaultProformaTerms : settings.defaultQuotationTerms) ||
    ''
  ).trim();
  const declarationText = isQuotation
    ? 'We declare that this quotation reflects our best commercial offer for the goods/services described and that all particulars are true and correct.'
    : isProforma
    ? 'We declare that this proforma invoice shows the actual price of the goods/services described and that all the particulars are true and correct.'
    : 'We declare that this invoice shows the actual price of the goods/services described and that all the particulars are true and correct.';

  // Notes
  ensureSpace(26);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.3);
  doc.setTextColor(...INK_DARK);
  doc.text('Notes:', marginX, afterTableY);
  afterTableY += 12;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(...INK_BODY);
  const noteLines = doc.splitTextToSize(notesText, contentWidth);
  noteLines.forEach((line) => {
    ensureSpace(12);
    doc.text(line, marginX, afterTableY);
    afterTableY += 11;
  });
  afterTableY += 5;

  // Terms and Conditions
  if (termsText) {
    ensureSpace(24);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.3);
    doc.setTextColor(...INK_DARK);
    doc.text('Terms and Conditions:', marginX, afterTableY);
    afterTableY += 12;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...INK_BODY);
    const termParagraphs = termsText.split(/\r?\n/);
    termParagraphs.forEach((para) => {
      const wrapped = doc.splitTextToSize(para, contentWidth);
      if (wrapped.length === 0) {
        afterTableY += 5;
        return;
      }
      wrapped.forEach((line) => {
        ensureSpace(12);
        doc.text(line, marginX, afterTableY);
        afterTableY += 10.5;
      });
    });
    afterTableY += 6;
  }

  // Payment instructions if configured
  if (settings.paymentInstructions && (isInvoice || isProforma)) {
    const piWrapped = doc.splitTextToSize(`Payment Instructions: ${settings.paymentInstructions}`, contentWidth);
    ensureSpace(piWrapped.length * 10.5 + 8);
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(7.6);
    doc.setTextColor(...INK_MUTED);
    piWrapped.forEach((line) => {
      ensureSpace(12);
      doc.text(line, marginX, afterTableY);
      afterTableY += 10;
    });
    afterTableY += 6;
  }

  // Declaration
  const declFull = `Declaration: ${declarationText}`;
  const declWrapped = doc.splitTextToSize(declFull, contentWidth);
  ensureSpace(declWrapped.length * 11 + 8);
  doc.setFontSize(8);
  declWrapped.forEach((line, idx) => {
    if (idx === 0 && line.startsWith('Declaration:')) {
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...INK_DARK);
      doc.text('Declaration:', marginX, afterTableY);
      const dw = doc.getTextWidth('Declaration:');
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...INK_BODY);
      doc.text(line.slice('Declaration:'.length), marginX + dw, afterTableY);
    } else {
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...INK_BODY);
      doc.text(line, marginX, afterTableY);
    }
    afterTableY += 11;
  });

  // ── 8. FOOTER & PAGE NUMBERS ON EVERY PAGE ──
  const pageCount = doc.internal.getNumberOfPages();
  const footerNote =
    settings.footerText || 'This is a computer generated document and requires no signature.';
  for (let i = 1; i <= pageCount; i += 1) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...INK_BODY);
    const pagePrefix =
      i > 1 && docNumber
        ? `Page ${i} / ${pageCount}  •  ${docNumber}  •  `
        : `Page ${i} / ${pageCount}  •  `;
    doc.text(`${pagePrefix}${footerNote}`, marginX, pageHeight - 20);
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

  const effectiveLogoUrl =
    !settings.logoUrl || settings.logoUrl === '/logo.png'
      ? '/sse-logo-orange.png'
      : settings.logoUrl;

  const [logoAsset, sigAsset] = await Promise.all([
    loadImageAsset(effectiveLogoUrl, { makeWatermark: true, watermarkAlpha: 0.09 }),
    loadImageAsset(settings.signatureUrl || ''),
  ]);

  const watermarkedPages = new Set();
  const ensureWatermarkOnPage = (pageNum) => {
    if (!watermarkedPages.has(pageNum)) {
      watermarkedPages.add(pageNum);
      drawPageWatermark(doc, logoAsset, pageWidth, pageHeight);
    }
  };
  ensureWatermarkOnPage(1);

  // ── 1. TOP LETTERHEAD HEADER ──
  doc.setFillColor(...BRAND_ORANGE);
  doc.rect(0, 0, pageWidth, 12, 'F');

  const headerTop = 26;
  let textStartX = marginX;
  if (logoAsset?.dataUrl) {
    try {
      doc.addImage(logoAsset.dataUrl, 'PNG', marginX, headerTop, 50, 50);
      textStartX = marginX + 62;
    } catch {
      textStartX = marginX;
    }
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14.5);
  doc.setTextColor(...INK_DARK);
  doc.text((settings.companyLegalName || 'SRI SATYA SAI ELECTRICAL').toUpperCase(), textStartX, headerTop + 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...INK_BODY);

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
  doc.setFillColor(...INK_DARK);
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
  doc.setTextColor(...INK_DARK);
  doc.text(`Account: ${customer.customerCode || '—'}`, pageWidth - marginX, headerTop + 37, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...INK_BODY);
  doc.text(`Period: ${periodLabel}`, pageWidth - marginX, headerTop + 49, { align: 'right' });
  doc.text(`Generated: ${formatDate(new Date())}`, pageWidth - marginX, headerTop + 61, { align: 'right' });

  let cursorY = Math.max(iy + 8, headerTop + 72);
  doc.setDrawColor(...BRAND_ORANGE);
  doc.setLineWidth(0.9);
  doc.line(marginX, cursorY, pageWidth - marginX, cursorY);
  cursorY += 10;

  // ── 2. TWO-COLUMN CUSTOMER PROFILE BOX ──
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

  doc.setDrawColor(...BORDER_GRAY);
  doc.roundedRect(marginX, cursorY, leftColW, custBoxH, 4, 4, 'D');
  doc.roundedRect(rightColX, cursorY, rightColW, custBoxH, 4, 4, 'D');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...BRAND_ORANGE);
  doc.text('CUSTOMER / ACCOUNT HOLDER', marginX + 9, cursorY + 13);
  doc.text('REGISTRATION & TAX PROFILE', rightColX + 9, cursorY + 13);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...INK_DARK);
  doc.text(doc.splitTextToSize(customer.customerName || 'Customer', leftColW - 18), marginX + 9, cursorY + 26);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...INK_BODY);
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
    { label: 'OPENING BALANCE', val: formatINR(summary.openingBalance), color: INK_BODY, bg: [248, 248, 248] },
    { label: 'TOTAL BILLED (DEBIT +)', val: formatINR(summary.totalDebits), color: BRAND_ORANGE, bg: [255, 247, 242] },
    { label: 'TOTAL RECEIVED (CREDIT -)', val: formatINR(summary.totalCredits), color: INK_DARK, bg: [248, 248, 248] },
    {
      label: 'CLOSING BALANCE',
      val: `${formatINR(Math.abs(closingVal))}${closingSuffix}`,
      color: closingVal > 0 ? BRAND_ORANGE : INK_DARK,
      bg: closingVal > 0 ? [255, 247, 242] : [248, 248, 248],
    },
  ];
  const boxW = (contentWidth - 18) / 4;
  kpis.forEach((k, idx) => {
    const bx = marginX + idx * (boxW + 6);
    doc.setFillColor(...k.bg);
    doc.setDrawColor(...BORDER_GRAY);
    doc.roundedRect(bx, cursorY, boxW, 40, 4, 4, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(...INK_MUTED);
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
    theme: 'plain',
    showHead: 'everyPage',
    headStyles: {
      fillColor: false,
      textColor: INK_DARK,
      fontStyle: 'bold',
      fontSize: 7.8,
      cellPadding: 5,
    },
    footStyles: {
      fillColor: false,
      textColor: INK_DARK,
      fontStyle: 'bold',
      fontSize: 8,
      cellPadding: 5,
    },
    styles: {
      fillColor: false,
      fontSize: 7.6,
      cellPadding: 4.5,
      textColor: INK_BODY,
      lineWidth: 0,
      overflow: 'linebreak',
      valign: 'middle',
    },
    columnStyles: {
      0: { cellWidth: 60 },
      1: { cellWidth: 78, fontStyle: 'bold' },
      2: { cellWidth: 54 },
      3: { cellWidth: 151 },
      4: { cellWidth: 60, halign: 'right', textColor: BRAND_ORANGE },
      5: { cellWidth: 60, halign: 'right', textColor: INK_DARK },
      6: { cellWidth: 63, halign: 'right', fontStyle: 'bold' },
    },
    willDrawPage: (data) => {
      ensureWatermarkOnPage(data.pageNumber);
    },
    didParseCell: (data) => {
      if ((data.section === 'head' || data.section === 'foot') && data.column.index >= 4) {
        data.cell.styles.halign = 'right';
      }
    },
    didDrawCell: (data) => {
      const { cell, section } = data;
      if (section === 'head') {
        doc.setDrawColor(...BRAND_ORANGE);
        doc.setLineWidth(1.1);
        doc.line(cell.x, cell.y, cell.x + cell.width, cell.y);
        doc.setLineWidth(0.8);
        doc.line(cell.x, cell.y + cell.height, cell.x + cell.width, cell.y + cell.height);
      } else if (section === 'body') {
        doc.setDrawColor(...BORDER_GRAY);
        doc.setLineWidth(0.4);
        doc.line(cell.x, cell.y + cell.height, cell.x + cell.width, cell.y + cell.height);
      } else if (section === 'foot') {
        doc.setDrawColor(...BRAND_ORANGE);
        doc.setLineWidth(0.9);
        doc.line(cell.x, cell.y, cell.x + cell.width, cell.y);
        doc.line(cell.x, cell.y + cell.height, cell.x + cell.width, cell.y + cell.height);
      }
    },
  });

  // ── 5. CLOSING BALANCE IN WORDS, BANK REMITTANCE & SIGNATORY ──
  let afterY = (doc.lastAutoTable?.finalY || cursorY + 40) + 14;
  if (afterY + 120 > pageHeight - 40) {
    doc.addPage();
    ensureWatermarkOnPage(doc.internal.getNumberOfPages());
    afterY = 40;
  }

  const leftW = contentWidth * 0.6;
  const rawBankLedger = settings.bankDetails || {};
  const bank = {
    bankName: rawBankLedger.bankName || 'HDFC BANK',
    accountName: rawBankLedger.accountName || 'SRI SATYA SAI ELECTRICAL',
    accountNumber: rawBankLedger.accountNumber || '50200070191524',
    ifscCode: rawBankLedger.ifscCode || 'HDFC0002081',
    branch: rawBankLedger.branch || 'MIRYALGUDA',
    upiId: rawBankLedger.upiId || '',
  };

  doc.setDrawColor(...BORDER_GRAY);
  doc.roundedRect(marginX, afterY, leftW, 76, 4, 4, 'D');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...INK_MUTED);
  doc.text('NET CLOSING BALANCE IN WORDS:', marginX + 8, afterY + 13);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...INK_DARK);
  const wordsStr =
    closingVal === 0
      ? 'Account Settled (Rupees Zero Only)'
      : `${numberToIndianWords(closingVal)} (${closingVal > 0 ? 'Receivable / Debit' : 'Advance / Credit'})`;
  doc.text(doc.splitTextToSize(wordsStr, leftW - 16), marginX + 8, afterY + 24);

  if (bank.bankName || bank.accountNumber) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.3);
    doc.setTextColor(...BRAND_ORANGE);
    doc.text('REMITTANCE BANK DETAILS:', marginX + 8, afterY + 48);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.3);
    doc.setTextColor(...INK_BODY);
    const bankLine = `${bank.bankName || '—'} | A/C: ${bank.accountNumber || '—'} | IFSC: ${bank.ifscCode || '—'}${bank.upiId ? ` | UPI: ${bank.upiId}` : ''}`;
    doc.text(doc.splitTextToSize(bankLine, leftW - 16), marginX + 8, afterY + 59);
  }

  const sigX = pageWidth - marginX - 170;
  const rawLedgerSignatory = (settings.authorizedSignatoryName || '').trim();
  const ledgerSignatoryName =
    !rawLedgerSignatory || rawLedgerSignatory === 'Authorized Signatory'
      ? 'D.VENKATA LAKSHMI'
      : rawLedgerSignatory;
  const ledgerSignatoryDesignation = (
    settings.authorizedSignatoryDesignation !== undefined
      ? settings.authorizedSignatoryDesignation
      : 'Authorized Signatory'
  ).trim();

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...INK_DARK);
  doc.text(`For ${(settings.companyLegalName || 'SRI SATYA SAI ELECTRICAL').toUpperCase()}`, sigX + 85, afterY + 10, { align: 'center' });

  if (sigAsset?.dataUrl) {
    try {
      doc.addImage(sigAsset.dataUrl, 'PNG', sigX + 40, afterY + 15, 90, 30);
    } catch {
      drawStylizedSignature(doc, ledgerSignatoryName, sigX + 85, afterY + 38, 'center');
    }
  } else {
    drawStylizedSignature(doc, ledgerSignatoryName, sigX + 85, afterY + 38, 'center');
  }

  doc.setDrawColor(...BORDER_GRAY);
  doc.line(sigX + 15, afterY + 50, sigX + 155, afterY + 50);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(...INK_DARK);
  doc.text(ledgerSignatoryName, sigX + 85, afterY + 61, { align: 'center' });
  if (ledgerSignatoryDesignation) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(...INK_MUTED);
    doc.text(ledgerSignatoryDesignation, sigX + 85, afterY + 71, { align: 'center' });
  }

  // ── 6. FOOTER & PAGE NUMBERS ──
  const pageCount = doc.internal.getNumberOfPages();
  for (let i = 1; i <= pageCount; i += 1) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(...INK_BODY);
    doc.text(
      `Page ${i} / ${pageCount}  •  ${settings.footerText || 'Official Customer Account Ledger Statement.'}`,
      marginX,
      pageHeight - 18
    );
  }

  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);
  const fileName = `Ledger_${(customer.customerName || 'Customer').replace(/[^a-zA-Z0-9]/g, '_')}_${new Date().toISOString().split('T')[0]}.pdf`;

  return { doc, blobUrl, fileName };
};
