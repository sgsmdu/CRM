export function formatWhatsAppPhone(rawPhone?: string): string {
  const digits = (rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  return digits;
}

export function buildQuotationWhatsAppMessage(): string {
  return [
    'Dear Customer,',
    '',
    'Greetings from Spider Grid Solutions!',
    '',
    'Please find attached your quotation.',
    '',
    'Kindly review and let us know if you have any queries.',
    '',
    'Thank you,',
    'SGS – Spider Grid Solutions',
    'Madurai',
    '9176795665',
  ].join('\n');
}

export function buildInvoiceWhatsAppMessage(params: {
  invoiceNumber: string;
  billAmount: number;
  paidAmount: number;
  pendingAmount: number;
}): string {
  const fmt = (n: number) =>
    Number(n || 0).toLocaleString('en-IN', {
      minimumFractionDigits: Number.isInteger(Number(n || 0)) ? 0 : 2,
      maximumFractionDigits: 2,
    });

  return [
    'Dear Customer,',
    '',
    'Thank you for choosing Spider Grid Solutions!',
    '',
    'Please find attached your invoice.',
    '',
    `Invoice No: ${params.invoiceNumber}`,
    `Bill Amount: ₹${fmt(params.billAmount)}`,
    `Paid Amount: ₹${fmt(params.paidAmount)}`,
    `Balance: ₹${fmt(params.pendingAmount)}`,
    '',
    'Thank you,',
    'SGS – Spider Grid Solutions',
    'Madurai',
    '9176795665',
  ].join('\n');
}

export function sanitizePdfFileName(raw: string): string {
  const cleaned = (raw || 'SGS_Document')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned.toLowerCase().endsWith('.pdf') ? cleaned : `${cleaned}.pdf`;
}

/**
 * Renders a printable HTML element (Quotation or Invoice A4 sheet) into an actual
 * A4 Portrait (210mm x 297mm) multi-page PDF Blob & File, preserving header, logo,
 * styling, tables, and footer.
 */
export async function generateA4PortraitPdfFromElement(
  element: HTMLElement,
  fileName: string
): Promise<{ blob: Blob; file: File; fileName: string; pageCount: number }> {
  const [{ jsPDF }, html2canvasMod] = await Promise.all([
    import('jspdf'),
    import('html2canvas-pro'),
  ]);
  const html2canvas = html2canvasMod.default;
  const safeName = sanitizePdfFileName(fileName);

  // Wait for any images inside the target element to finish decoding
  const imgs = Array.from(element.querySelectorAll('img'));
  await Promise.all(
    imgs.map(img => {
      if (img.complete) return Promise.resolve();
      return new Promise<void>(resolve => {
        const done = () => resolve();
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', done, { once: true });
        setTimeout(done, 2500);
      });
    })
  );

  // Capture at crisp 2x scale using html2canvas-pro (full Tailwind v4 oklch support)
  const canvas = await html2canvas(element, {
    scale: 2,
    useCORS: true,
    allowTaint: false,
    backgroundColor: '#ffffff',
    logging: false,
    windowWidth: Math.max(element.scrollWidth, 794),
  });

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidthMm = 210;
  const pageHeightMm = 297;
  const marginMm = 5;
  const contentWidthMm = pageWidthMm - marginMm * 2; // 200mm
  const contentHeightMm = pageHeightMm - marginMm * 2; // 287mm

  const canvasWidthPx = canvas.width;
  const canvasHeightPx = canvas.height;
  // Number of canvas pixels that fit on one A4 portrait page height at contentWidthMm
  const pageHeightPx = Math.floor((contentHeightMm * canvasWidthPx) / contentWidthMm);

  let renderedHeightPx = 0;
  let pageCount = 0;

  // If the entire sheet is only slightly taller than 1 page (<= 6% overflow), fit cleanly on 1 page
  if (canvasHeightPx <= pageHeightPx * 1.06) {
    const scaleToFit = Math.min(contentWidthMm / canvasWidthPx, contentHeightMm / canvasHeightPx);
    const drawW = canvasWidthPx * scaleToFit;
    const drawH = canvasHeightPx * scaleToFit;
    const offsetX = (pageWidthMm - drawW) / 2;
    const imgData = canvas.toDataURL('image/jpeg', 0.94);
    pdf.addImage(imgData, 'JPEG', offsetX, marginMm, drawW, drawH, undefined, 'FAST');
    pageCount = 1;
  } else {
    while (renderedHeightPx < canvasHeightPx) {
      if (pageCount > 0) pdf.addPage('a4', 'portrait');
      const sliceHeightPx = Math.min(pageHeightPx, canvasHeightPx - renderedHeightPx);

      const pageCanvas = document.createElement('canvas');
      pageCanvas.width = canvasWidthPx;
      pageCanvas.height = sliceHeightPx;
      const ctx = pageCanvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvasWidthPx, sliceHeightPx);
        ctx.drawImage(
          canvas,
          0,
          renderedHeightPx,
          canvasWidthPx,
          sliceHeightPx,
          0,
          0,
          canvasWidthPx,
          sliceHeightPx
        );
      }

      const sliceHeightMm = (sliceHeightPx * contentWidthMm) / canvasWidthPx;
      const imgData = pageCanvas.toDataURL('image/jpeg', 0.94);
      pdf.addImage(imgData, 'JPEG', marginMm, marginMm, contentWidthMm, sliceHeightMm, undefined, 'FAST');

      renderedHeightPx += sliceHeightPx;
      pageCount += 1;
    }
  }

  const blob = pdf.output('blob');
  const file = new File([blob], safeName, { type: 'application/pdf' });
  return { blob, file, fileName: safeName, pageCount };
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = sanitizePdfFileName(fileName);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function buildWhatsAppWebUrl(phone: string, message: string): string {
  const cleanPhone = formatWhatsAppPhone(phone);
  const encodedMsg = encodeURIComponent(message);
  return cleanPhone
    ? `https://wa.me/${cleanPhone}?text=${encodedMsg}`
    : `https://wa.me/?text=${encodedMsg}`;
}

export function canUseNativeFileShare(file: File): boolean {
  try {
    return (
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [file] })
    );
  } catch {
    return false;
  }
}

export type PdfShareOutcome =
  | { status: 'native_completed'; message: string }
  | { status: 'native_cancelled'; message: string }
  | { status: 'manual_attach_required'; whatsappUrl: string; message: string };

/**
 * Shares the generated PDF file via Web Share API (with attachment) where supported,
 * or downloads the PDF and provides the prepared WhatsApp Web link with explicit
 * manual attachment instructions (never falsely claims sent).
 */
export async function executePdfWhatsAppShare(params: {
  file: File;
  blob: Blob;
  phone: string;
  message: string;
}): Promise<PdfShareOutcome> {
  const whatsappUrl = buildWhatsAppWebUrl(params.phone, params.message);

  if (canUseNativeFileShare(params.file)) {
    try {
      await navigator.share({
        title: params.file.name,
        text: params.message,
        files: [params.file],
      });
      return {
        status: 'native_completed',
        message: 'Share sheet completed. Please verify the PDF message was sent inside WhatsApp.',
      };
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        return {
          status: 'native_cancelled',
          message: 'Share sheet was closed before completing. PDF was not sent.',
        };
      }
      // Fall through to download + WhatsApp Web fallback if native share fails (e.g. iframe policy)
    }
  }

  // Desktop / fallback path: download the actual A4 PDF and prepare WhatsApp Web link
  triggerBlobDownload(params.blob, params.file.name);
  return {
    status: 'manual_attach_required',
    whatsappUrl,
    message: `PDF "${params.file.name}" has been downloaded to your device. Direct PDF attachment is not supported in this browser — click "Open WhatsApp" below and attach the downloaded PDF file manually before sending.`,
  };
}
