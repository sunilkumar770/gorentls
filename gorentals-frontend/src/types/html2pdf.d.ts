// Type definitions for html2pdf.js
// Ambient declarations for html2pdf.js and window.html2pdf

declare module 'html2pdf.js' {
  export interface Html2PdfOptions {
    margin?: number | [number, number, number, number];
    filename?: string;
    image?: {
      type?: 'jpeg' | 'png' | 'webp';
      quality?: number;
    };
    enableLinks?: boolean;
    html2canvas?: {
      scale?: number;
      useCORS?: boolean;
      logging?: boolean;
      scrollX?: number;
      scrollY?: number;
      letterRendering?: boolean;
      allowTaint?: boolean;
      [key: string]: unknown;
    };
    jsPDF?: {
      unit?: 'pt' | 'mm' | 'cm' | 'in' | 'px';
      format?: string | [number, number];
      orientation?: 'portrait' | 'landscape';
      compressPdf?: boolean;
      [key: string]: unknown;
    };
    pagebreak?: {
      mode?: string | string[];
      before?: string | string[];
      after?: string | string[];
      avoid?: string | string[];
    };
  }

  export interface Html2PdfInstance {
    set(options: Html2PdfOptions): Html2PdfInstance;
    from(element: HTMLElement | string): Html2PdfInstance;
    save(): Promise<void>;
    output(type?: string, options?: unknown): Promise<unknown>;
    toPdf(): Html2PdfInstance;
    outputPdf(type?: string, params?: unknown): Promise<unknown>;
  }

  export interface Html2PdfFunction {
    (): Html2PdfInstance;
    (element: HTMLElement | string, options?: Html2PdfOptions): Promise<void>;
  }

  const html2pdf: Html2PdfFunction;
  export default html2pdf;
}

interface Window {
  html2pdf?: import('html2pdf.js').Html2PdfFunction;
}
