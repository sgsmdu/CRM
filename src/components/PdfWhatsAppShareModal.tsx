import React, { useState, useEffect } from 'react';
import {
  X,
  Share2,
  Download,
  Phone,
  MessageSquare,
  FileText,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Info,
} from 'lucide-react';
import {
  buildWhatsAppWebUrl,
  executePdfWhatsAppShare,
  formatWhatsAppPhone,
  generateA4PortraitPdfFromElement,
  PdfShareOutcome,
  triggerBlobDownload,
} from '../utils/pdfShare';

export interface PdfWhatsAppShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  documentType: 'quotation' | 'invoice';
  documentNumber: string;
  customerName: string;
  initialPhone?: string;
  initialMessage: string;
  suggestedFileName: string;
  getPrintElement: () => HTMLElement | null;
  isDark?: boolean;
}

export const PdfWhatsAppShareModal: React.FC<PdfWhatsAppShareModalProps> = ({
  isOpen,
  onClose,
  documentType,
  documentNumber,
  customerName,
  initialPhone,
  initialMessage,
  suggestedFileName,
  getPrintElement,
  isDark = false,
}) => {
  const [phone, setPhone] = useState(initialPhone || '');
  const [message, setMessage] = useState(initialMessage);
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<PdfShareOutcome | null>(null);
  const [generatedMeta, setGeneratedMeta] = useState<{
    blob: Blob;
    file: File;
    fileName: string;
    pageCount: number;
  } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setPhone(initialPhone || '');
      setMessage(initialMessage);
      setErrorMsg(null);
      setOutcome(null);
      setGeneratedMeta(null);
    }
  }, [isOpen, initialPhone, initialMessage, documentNumber]);

  if (!isOpen) return null;

  const cleanPhone = formatWhatsAppPhone(phone);

  const ensurePdfGenerated = async () => {
    if (generatedMeta) return generatedMeta;
    const el = getPrintElement();
    if (!el) {
      throw new Error('Document preview sheet is not ready. Please try again.');
    }
    const result = await generateA4PortraitPdfFromElement(el, suggestedFileName);
    setGeneratedMeta(result);
    return result;
  };

  const handleSharePdf = async () => {
    setErrorMsg(null);
    setOutcome(null);

    if (!cleanPhone || cleanPhone.length < 10) {
      setErrorMsg('Please enter a valid 10-digit customer WhatsApp mobile number.');
      return;
    }

    setIsGenerating(true);
    try {
      const pdfData = await ensurePdfGenerated();
      const res = await executePdfWhatsAppShare({
        file: pdfData.file,
        blob: pdfData.blob,
        phone: cleanPhone,
        message,
      });
      setOutcome(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to generate A4 PDF.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDownloadOnly = async () => {
    setErrorMsg(null);
    setIsGenerating(true);
    try {
      const pdfData = await ensurePdfGenerated();
      triggerBlobDownload(pdfData.blob, pdfData.fileName);
      setOutcome({
        status: 'manual_attach_required',
        whatsappUrl: buildWhatsAppWebUrl(cleanPhone, message),
        message: `Downloaded "${pdfData.fileName}" (${pdfData.pageCount} page${pdfData.pageCount === 1 ? '' : 's'}, A4 Portrait). Attach this file manually in WhatsApp if needed.`,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to download PDF.');
    } finally {
      setIsGenerating(false);
    }
  };

  const waDirectUrl = buildWhatsAppWebUrl(cleanPhone, message);

  return (
    <div className="no-print fixed inset-0 z-[70] bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div
        className={`w-full max-w-lg rounded-2xl border shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150 ${
          isDark
            ? 'bg-slate-900 border-slate-700 text-slate-100'
            : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        {/* Header */}
        <div
          className={`px-5 py-3.5 border-b flex items-center justify-between ${
            isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-emerald-50/70 border-slate-200'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <Share2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold truncate">
                Share {documentType === 'quotation' ? 'Quotation' : 'Invoice'} PDF on WhatsApp
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {documentNumber} · A4 Portrait PDF
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
            aria-label="Close share dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 text-xs max-h-[75vh] overflow-y-auto">
          {/* Customer Name & Editable Phone */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Customer Name
              </label>
              <div
                className={`px-3 py-2 rounded-xl border font-semibold ${
                  isDark
                    ? 'bg-slate-950/60 border-slate-800 text-slate-200'
                    : 'bg-slate-50 border-slate-200 text-slate-800'
                }`}
              >
                {customerName || 'Walk-in Customer'}
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                WhatsApp Mobile Number *
              </label>
              <div className="relative">
                <Phone className="w-3.5 h-3.5 text-emerald-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="tel"
                  value={phone}
                  onChange={e => setPhone(e.target.value)}
                  placeholder="10-digit WhatsApp number"
                  className={`w-full pl-8 pr-3 py-2 rounded-xl border font-mono font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500/40 ${
                    isDark
                      ? 'bg-slate-950 border-slate-700 text-white'
                      : 'bg-white border-slate-300 text-slate-900'
                  }`}
                />
              </div>
              {cleanPhone && (
                <p className="text-[10px] text-slate-400 mt-0.5 font-mono">
                  Target: +{cleanPhone}
                </p>
              )}
            </div>
          </div>

          {/* PDF Info Strip */}
          <div
            className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${
              isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-blue-50/50 border-blue-200'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <FileText className="w-4 h-4 text-blue-500 shrink-0" />
              <div className="min-w-0">
                <div className="font-semibold truncate">{suggestedFileName}</div>
                <div className="text-[10px] text-slate-500">
                  A4 Portrait · Preserves SGS header, logo, tables &amp; footer
                  {generatedMeta ? ` · Ready (${generatedMeta.pageCount} pg)` : ''}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={handleDownloadOnly}
              disabled={isGenerating}
              className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1 shrink-0 cursor-pointer ${
                isDark
                  ? 'border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200'
                  : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-700'
              }`}
            >
              <Download className="w-3.5 h-3.5" /> Save PDF
            </button>
          </div>

          {/* Editable WhatsApp Message */}
          <div>
            <label className="flex items-center gap-1.5 text-[10px] font-bold uppercase text-slate-500 mb-1">
              <MessageSquare className="w-3 h-3 text-emerald-500" /> WhatsApp Message (Editable)
            </label>
            <textarea
              rows={8}
              value={message}
              onChange={e => setMessage(e.target.value)}
              className={`w-full rounded-xl p-3 border text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-emerald-500/40 ${
                isDark
                  ? 'bg-slate-950 border-slate-700 text-slate-100'
                  : 'bg-slate-50 border-slate-300 text-slate-800'
              }`}
            />
          </div>

          {/* Error Banner */}
          {errorMsg && (
            <div className="p-3 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-400 font-semibold flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Honest Outcome / Manual Attach Instruction */}
          {outcome && (
            <div
              className={`p-3 rounded-xl border space-y-2 ${
                outcome.status === 'native_completed'
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : outcome.status === 'native_cancelled'
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                  : 'border-blue-500/40 bg-blue-500/10 text-blue-800 dark:text-blue-200'
              }`}
            >
              <div className="flex items-start gap-2 font-semibold">
                {outcome.status === 'native_completed' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-500" />
                ) : (
                  <Info className="w-4 h-4 shrink-0 mt-0.5 text-blue-500" />
                )}
                <span>{outcome.message}</span>
              </div>
              {outcome.status === 'manual_attach_required' && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <a
                    href={outcome.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-sm"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> Open WhatsApp with Message
                  </a>
                  <span className="text-[11px] opacity-80">
                    Then attach the downloaded PDF in WhatsApp.
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div
          className={`px-5 py-3.5 border-t flex flex-wrap items-center justify-between gap-2 ${
            isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <button
            type="button"
            onClick={onClose}
            className={`px-4 py-2 rounded-xl border text-xs font-semibold cursor-pointer ${
              isDark
                ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                : 'border-slate-300 text-slate-700 hover:bg-slate-100'
            }`}
          >
            Close
          </button>

          <div className="flex items-center gap-2">
            {cleanPhone.length >= 10 && outcome?.status !== 'manual_attach_required' && (
              <a
                href={waDirectUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 ${
                  isDark
                    ? 'border-emerald-800 text-emerald-400 hover:bg-emerald-950/60'
                    : 'border-emerald-300 text-emerald-700 hover:bg-emerald-50'
                }`}
                title="Open WhatsApp message text only"
              >
                <ExternalLink className="w-3.5 h-3.5" /> WhatsApp Web
              </a>
            )}
            <button
              type="button"
              onClick={handleSharePdf}
              disabled={isGenerating}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Generating A4 PDF...
                </>
              ) : (
                <>
                  <Share2 className="w-3.5 h-3.5" /> Generate &amp; Share PDF
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
