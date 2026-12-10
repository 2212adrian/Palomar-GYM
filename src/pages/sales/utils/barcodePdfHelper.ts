// src/pages/sales/utils/barcodePdfHelper.ts
import JsBarcode from 'jsbarcode';

export type LabelTemplateType =
  | '32_labels'
  | '40_labels'
  | '24_labels'
  | '65_labels'
  | '30_labels'
  | '21_labels'
  | '14_labels'
  | '80_labels';

export interface LabelTemplate {
  id: LabelTemplateType;
  name: string;
  labelsPerPage: number;
  cols: number;
  rows: number;
  labelWidth: number; // in mm
  labelHeight: number; // in mm
  marginTop: number; // in mm
  marginLeft: number; // in mm
  gapHorizontal: number; // in mm
  gapVertical: number; // in mm
}

export interface BarcodeSettingsState {
  templateId: LabelTemplateType;
  copies: number;
  showProductName: boolean;
  showPrice: boolean;
  showBarcodeText: boolean;
  barcodeWidth: number;
  barcodeHeight: number;
  fontSize: number;
  margin: number;
  gapBetweenLabels: number;
  zoom: number;
}

export interface PrintableItem {
  id: string;
  barcode_id: string;
  product_name: string;
  selling_price: number;
  copiesToPrint?: number;
}

export const MM_TO_POINTS = 2.83465;

// Hardcoded standard Letter paper dimension: 8.5" x 11" (215.9mm x 279.4mm)
export const LETTER_PAPER = {
  width: 215.9,
  height: 279.4,
  name: 'Letter (8.5" x 11")',
};

export const LABEL_TEMPLATES: Record<LabelTemplateType, LabelTemplate> = {
  '32_labels': {
    id: '32_labels',
    name: '32 Labels (4 x 8 Grid)',
    labelsPerPage: 32,
    cols: 4,
    rows: 8,
    labelWidth: 48.5,
    labelHeight: 32.0,
    marginTop: 15,
    marginLeft: 10,
    gapHorizontal: 3.0,
    gapVertical: 2.0,
  },
  '40_labels': {
    id: '40_labels',
    name: '40 Labels (4 x 10 Grid)',
    labelsPerPage: 40,
    cols: 4,
    rows: 10,
    labelWidth: 48.5,
    labelHeight: 25.4,
    marginTop: 11.5,
    marginLeft: 10,
    gapHorizontal: 3.0,
    gapVertical: 0,
  },
  '24_labels': {
    id: '24_labels',
    name: '24 Labels (3 x 8 Grid)',
    labelsPerPage: 24,
    cols: 3,
    rows: 8,
    labelWidth: 63.5,
    labelHeight: 33.9,
    marginTop: 12.5,
    marginLeft: 10,
    gapHorizontal: 4.0,
    gapVertical: 0,
  },
  '65_labels': {
    id: '65_labels',
    name: '65 Labels (5 x 13 Grid)',
    labelsPerPage: 65,
    cols: 5,
    rows: 13,
    labelWidth: 38.1,
    labelHeight: 21.2,
    marginTop: 10,
    marginLeft: 10,
    gapHorizontal: 2.5,
    gapVertical: 0,
  },
  '30_labels': {
    id: '30_labels',
    name: '30 Labels (3 x 10 Grid)',
    labelsPerPage: 30,
    cols: 3,
    rows: 10,
    labelWidth: 66.7,
    labelHeight: 25.4,
    marginTop: 12.7,
    marginLeft: 4.6,
    gapHorizontal: 3.1,
    gapVertical: 0,
  },
  '21_labels': {
    id: '21_labels',
    name: '21 Labels (3 x 7 Grid)',
    labelsPerPage: 21,
    cols: 3,
    rows: 7,
    labelWidth: 63.5,
    labelHeight: 38.1,
    marginTop: 12.7,
    marginLeft: 10.0,
    gapHorizontal: 4.0,
    gapVertical: 0,
  },
  '14_labels': {
    id: '14_labels',
    name: '14 Labels (2 x 7 Grid)',
    labelsPerPage: 14,
    cols: 2,
    rows: 7,
    labelWidth: 101.6,
    labelHeight: 33.8,
    marginTop: 21.0,
    marginLeft: 4.0,
    gapHorizontal: 4.7,
    gapVertical: 0,
  },
  '80_labels': {
    id: '80_labels',
    name: '80 Labels (4 x 16 Grid)',
    labelsPerPage: 80,
    cols: 4,
    rows: 16,
    labelWidth: 44.4,
    labelHeight: 14.7,
    marginTop: 12.7,
    marginLeft: 7.6,
    gapHorizontal: 2.5,
    gapVertical: 0,
  },
};

// Generates high-resolution binary barcode images with integer module widths and standard quiet zones
export const generateBarcodeDataUrl = (
  value: string,
  options: { width?: number; height?: number; margin?: number } = {}
): string => {
  const canvas = document.createElement('canvas');
  try {
    JsBarcode(canvas, value, {
      format: 'CODE128',
      width: Math.max(2, Math.round(options.width || 2)), // Strict integer module width (min 2px)
      height: Math.max(40, options.height || 50),
      displayValue: false,
      margin: options.margin ?? 10, // Standard 10X quiet zone (ISO/IEC 15417)
      background: '#ffffff',
      lineColor: '#000000',
    });
    return canvas.toDataURL('image/png');
  } catch (err) {
    console.error('Barcode rendering error:', err);
    return '';
  }
};

const safePdfText = (val: string | number | null | undefined): string => {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/[\u20B1₱]/g, 'Php ')
    .replace(/[\u2022\u2023\u25E6\u2043\u2219]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ')
    .trim();
};

// Generates high-resolution PDF document bytes without horizontal distortion
export const generatePdfFile = async (
  items: PrintableItem[],
  settings: BarcodeSettingsState
): Promise<Uint8Array> => {
  const { PDFDocument, rgb, StandardFonts } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  const template = LABEL_TEMPLATES[settings.templateId];

  const pageWidth = LETTER_PAPER.width * MM_TO_POINTS;
  const pageHeight = LETTER_PAPER.height * MM_TO_POINTS;

  const labelsToPrint: PrintableItem[] = [];
  items.forEach((item) => {
    const totalCopies = item.copiesToPrint ?? settings.copies;
    for (let i = 0; i < totalCopies; i++) {
      labelsToPrint.push(item);
    }
  });

  if (labelsToPrint.length === 0) {
    return new Uint8Array();
  }

  const labelsPerPage = template.labelsPerPage;
  const totalPages = Math.ceil(labelsToPrint.length / labelsPerPage);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);

  // Proportional font sizing based on label template height
  const isSmallLabel = template.labelHeight < 22;
  const productNameSize = isSmallLabel ? 6.5 : 8.5;
  const barcodeTextSize = isSmallLabel ? 6.0 : 7.5;
  const priceTextSize = isSmallLabel ? 7.5 : 9.5;

  for (let pageIdx = 0; pageIdx < totalPages; pageIdx++) {
    const page = doc.addPage([pageWidth, pageHeight]);
    const startIndex = pageIdx * labelsPerPage;
    const pageLabels = labelsToPrint.slice(
      startIndex,
      startIndex + labelsPerPage
    );

    for (let i = 0; i < pageLabels.length; i++) {
      const labelItem = pageLabels[i];
      const col = i % template.cols;
      const row = Math.floor(i / template.cols);

      const xMm =
        template.marginLeft +
        col * (template.labelWidth + template.gapHorizontal);
      const yMm =
        template.marginTop +
        row * (template.labelHeight + template.gapVertical);

      const x = xMm * MM_TO_POINTS;
      const y = pageHeight - (yMm + template.labelHeight) * MM_TO_POINTS;
      const width = template.labelWidth * MM_TO_POINTS;
      const height = template.labelHeight * MM_TO_POINTS;

      // Draw dotted outline boundary guide
      page.drawRectangle({
        x,
        y,
        width,
        height,
        borderColor: rgb(0.75, 0.8, 0.85),
        borderWidth: 0.5,
        borderDashArray: [2, 2],
      });

      // 1. Calculate Bottom Text Zone
      let yPaddingBottom = isSmallLabel ? 2.0 : 3.0;
      let yPrice = y + yPaddingBottom;

      if (settings.showPrice) {
        yPaddingBottom += priceTextSize + (isSmallLabel ? 1.0 : 2.0);
      }

      let yBarcodeText = y + yPaddingBottom;

      if (settings.showBarcodeText) {
        yPaddingBottom += barcodeTextSize + (isSmallLabel ? 1.0 : 2.0);
      }

      const barcodeMinY = y + yPaddingBottom;

      // 2. Calculate Top Text Zone
      let yPaddingTop = isSmallLabel ? 2.0 : 3.0;
      let yProductName = y + height - yPaddingTop - productNameSize;

      if (settings.showProductName) {
        yPaddingTop += productNameSize + (isSmallLabel ? 1.0 : 2.0);
      }

      const barcodeMaxY = y + height - yPaddingTop;

      // 3. Render Barcode with Strict Aspect Ratio Preservation
      const availableHeight = barcodeMaxY - barcodeMinY;
      const barcodeDataUrl = generateBarcodeDataUrl(labelItem.barcode_id, {
        width: 2, // Integer module width
        height: 50,
        margin: 10, // 10X quiet zone
      });

      if (barcodeDataUrl && availableHeight > 5) {
        const response = await fetch(barcodeDataUrl);
        const imageBytes = await response.arrayBuffer();
        const image = await doc.embedPng(imageBytes);

        // Scale preserving aspect ratio without stretching/squishing module bars
        const imgAspect = image.width / image.height;
        const maxAllowedWidth = width * 0.9;
        const maxAllowedHeight = Math.min(availableHeight, height * 0.65);

        let drawWidth = maxAllowedWidth;
        let drawHeight = drawWidth / imgAspect;

        if (drawHeight > maxAllowedHeight) {
          drawHeight = maxAllowedHeight;
          drawWidth = drawHeight * imgAspect;
        }

        const imgX = x + (width - drawWidth) / 2;
        const imgY = barcodeMinY + (availableHeight - drawHeight) / 2;

        page.drawImage(image, {
          x: imgX,
          y: imgY,
          width: drawWidth,
          height: drawHeight,
        });
      }

      // 4. Draw Texts
      if (settings.showProductName) {
        const cleanName = safePdfText(labelItem.product_name);
        const truncatedName =
          cleanName.length > (isSmallLabel ? 20 : 25)
            ? cleanName.substring(0, isSmallLabel ? 17 : 22) + '...'
            : cleanName;

        const textWidth = font.widthOfTextAtSize(
          truncatedName,
          productNameSize
        );
        page.drawText(truncatedName, {
          x: x + (width - textWidth) / 2,
          y: yProductName,
          size: productNameSize,
          font,
          color: rgb(0.1, 0.1, 0.1),
        });
      }

      if (settings.showBarcodeText) {
        const codeText = safePdfText(labelItem.barcode_id);
        const textWidth = font.widthOfTextAtSize(codeText, barcodeTextSize);
        page.drawText(codeText, {
          x: x + (width - textWidth) / 2,
          y: yBarcodeText,
          size: barcodeTextSize,
          font,
          color: rgb(0.3, 0.3, 0.3),
        });
      }

      if (settings.showPrice) {
        const priceText = safePdfText(
          `Php ${Number(labelItem.selling_price).toFixed(2)}`
        );
        const textWidth = font.widthOfTextAtSize(priceText, priceTextSize);
        page.drawText(priceText, {
          x: x + (width - textWidth) / 2,
          y: yPrice,
          size: priceTextSize,
          font,
          color: rgb(0.05, 0.05, 0.05),
        });
      }
    }
  }

  return await doc.save();
};

export const triggerBrowserPrint = (printableElementId: string): void => {
  const content = document.getElementById(printableElementId);
  if (!content) return;

  let stylesHtml = '';
  document.querySelectorAll('style, link[rel="stylesheet"]').forEach((el) => {
    stylesHtml += el.outerHTML;
  });

  import('../../../lib/securityUtils').then(({ printHtmlInHiddenFrame }) => {
    void printHtmlInHiddenFrame(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Barcode Print Sheets</title>
          ${stylesHtml}
          <style>
            @media print {
              body {
                margin: 0 !important;
                padding: 0 !important;
                background-color: #ffffff !important;
                color: #000000 !important;
              }
              .print-page-sheet {
                page-break-after: always !important;
                box-shadow: none !important;
                border: none !important;
                margin: 0 !important;
                background: #ffffff !important;
              }
              .print-page-sheet:not(:last-child) {
                page-break-after: always !important;
              }
              .print-label-item {
                border: 1px dashed #cbd5e1 !important;
              }
            }
          </style>
        </head>
        <body>
          <div>${content.innerHTML}</div>
        </body>
      </html>
    `);
  });
};

const loadCanvasImage = (src: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });

const drawBarcodeLabelOnCanvas = async (
  ctx: CanvasRenderingContext2D,
  labelItem: PrintableItem,
  x: number,
  y: number,
  width: number,
  height: number,
  pxPerMm: number,
  settings: BarcodeSettingsState,
  isSmallLabel: boolean,
  drawDashedBorder: boolean
) => {
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x, y, width, height);

  if (drawDashedBorder) {
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = Math.max(1, 0.25 * pxPerMm);
    ctx.setLineDash([1.2 * pxPerMm, 1.2 * pxPerMm]);
    ctx.strokeRect(x, y, width, height);
    ctx.setLineDash([]);
  }

  const productNamePx = (isSmallLabel ? 2.2 : 2.9) * pxPerMm;
  const barcodeTextPx = (isSmallLabel ? 2.0 : 2.6) * pxPerMm;
  const priceTextPx = (isSmallLabel ? 2.5 : 3.2) * pxPerMm;

  let padTop = (isSmallLabel ? 0.9 : 1.4) * pxPerMm;
  if (settings.showProductName) {
    const cleanName = String(labelItem.product_name || '').toUpperCase();
    ctx.fillStyle = '#0f172a';
    ctx.font = `900 ${Math.round(productNamePx)}px Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    let display = cleanName;
    while (
      display.length > 4 &&
      ctx.measureText(display).width > width * 0.9
    ) {
      display = display.slice(0, -4).trimEnd() + '...';
    }
    ctx.fillText(display, x + width / 2, y + padTop);
    padTop += productNamePx + (isSmallLabel ? 0.5 : 0.8) * pxPerMm;
  }

  let padBottom = (isSmallLabel ? 0.9 : 1.3) * pxPerMm;
  if (settings.showPrice) {
    ctx.fillStyle = '#0f172a';
    ctx.font = `800 ${Math.round(priceTextPx)}px Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(
      `₱${Number(labelItem.selling_price).toFixed(2)}`,
      x + width / 2,
      y + height - padBottom
    );
    padBottom += priceTextPx + (isSmallLabel ? 0.4 : 0.7) * pxPerMm;
  }

  if (settings.showBarcodeText) {
    ctx.fillStyle = '#475569';
    ctx.font = `700 ${Math.round(barcodeTextPx)}px monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(
      String(labelItem.barcode_id || ''),
      x + width / 2,
      y + height - padBottom
    );
    padBottom += barcodeTextPx + (isSmallLabel ? 0.4 : 0.7) * pxPerMm;
  }

  const availHeight = Math.max(0, height - padTop - padBottom);
  const barcodeDataUrl = generateBarcodeDataUrl(labelItem.barcode_id, {
    width: 2,
    height: 60,
    margin: 10,
  });

  if (barcodeDataUrl && availHeight > 6) {
    const img = await loadCanvasImage(barcodeDataUrl);
    const imgAspect = img.width / img.height;
    const maxW = width * 0.92;
    const maxH = Math.min(availHeight, height * 0.65);

    let drawW = maxW;
    let drawH = drawW / imgAspect;
    if (drawH > maxH) {
      drawH = maxH;
      drawW = drawH * imgAspect;
    }

    const drawX = x + (width - drawW) / 2;
    const drawY = y + padTop + (availHeight - drawH) / 2;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, drawX, drawY, drawW, drawH);
  }

  ctx.restore();
};

/**
 * Renders a crisp high-resolution single barcode sticker JPEG canvas for an individual product.
 */
export const generateSingleBarcodeLabelCanvas = async (
  item: PrintableItem,
  settings: BarcodeSettingsState
): Promise<HTMLCanvasElement> => {
  const pxPerMm = 300 / 25.4;
  // Minimum sticker export dimensions so even compact 80-label templates export clearly
  const labelWmm = Math.max(58, LABEL_TEMPLATES[settings.templateId].labelWidth);
  const labelHmm = Math.max(32, LABEL_TEMPLATES[settings.templateId].labelHeight);
  const paddingMm = 3;

  const canvas = document.createElement('canvas');
  canvas.width = Math.round((labelWmm + paddingMm * 2) * pxPerMm);
  canvas.height = Math.round((labelHmm + paddingMm * 2) * pxPerMm);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize canvas.');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await drawBarcodeLabelOnCanvas(
    ctx,
    item,
    paddingMm * pxPerMm,
    paddingMm * pxPerMm,
    labelWmm * pxPerMm,
    labelHmm * pxPerMm,
    pxPerMm,
    settings,
    false,
    true
  );

  return canvas;
};

/**
 * Renders 300 DPI full Letter sheet canvases matching the print layout grid.
 */
export const generateBarcodeSheetCanvases = async (
  items: PrintableItem[],
  settings: BarcodeSettingsState
): Promise<HTMLCanvasElement[]> => {
  const template = LABEL_TEMPLATES[settings.templateId];
  const labelsToPrint: PrintableItem[] = [];
  items.forEach((item) => {
    const totalCopies = item.copiesToPrint ?? settings.copies;
    for (let i = 0; i < totalCopies; i++) {
      labelsToPrint.push(item);
    }
  });

  if (labelsToPrint.length === 0) return [];

  const pxPerMm = 300 / 25.4;
  const pageWidthPx = Math.round(LETTER_PAPER.width * pxPerMm);
  const pageHeightPx = Math.round(LETTER_PAPER.height * pxPerMm);
  const totalPages = Math.ceil(labelsToPrint.length / template.labelsPerPage);
  const isSmallLabel = template.labelHeight < 22;

  const canvases: HTMLCanvasElement[] = [];

  for (let pageIdx = 0; pageIdx < totalPages; pageIdx++) {
    const canvas = document.createElement('canvas');
    canvas.width = pageWidthPx;
    canvas.height = pageHeightPx;
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, pageWidthPx, pageHeightPx);

    const startIndex = pageIdx * template.labelsPerPage;
    const pageLabels = labelsToPrint.slice(
      startIndex,
      startIndex + template.labelsPerPage
    );

    for (let i = 0; i < pageLabels.length; i++) {
      const col = i % template.cols;
      const row = Math.floor(i / template.cols);
      const x =
        (template.marginLeft +
          col * (template.labelWidth + template.gapHorizontal)) *
        pxPerMm;
      const y =
        (template.marginTop +
          row * (template.labelHeight + template.gapVertical)) *
        pxPerMm;
      const w = template.labelWidth * pxPerMm;
      const h = template.labelHeight * pxPerMm;

      await drawBarcodeLabelOnCanvas(
        ctx,
        pageLabels[i],
        x,
        y,
        w,
        h,
        pxPerMm,
        settings,
        isSmallLabel,
        true
      );
    }

    canvases.push(canvas);
  }

  return canvases;
};

