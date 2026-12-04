// Turns the on-screen A4 intake form into a real PDF file, then shares it
// (phones / browsers with the Web Share API) or downloads it.

const PAGE = { width: 210, height: 297, marginX: 10, marginY: 8 };
const CAPTURE_WIDTH_PX = 760;

export function buildPdfFilename(application = {}, program = '') {
  const clean = (value) => String(value || '')
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 60);
  const parts = [clean(application.reference_number), clean(program)].filter(Boolean);
  return `${parts.join('_') || 'application'}.pdf`;
}

async function renderFormToCanvas(formElement) {
  const { default: html2canvas } = await import('html2canvas-pro');

  // Capture an off-screen copy at a fixed width: the live form is scaled with CSS zoom
  // to fit the screen, and may be hidden while the editor is open.
  const stage = document.createElement('div');
  stage.setAttribute('aria-hidden', 'true');
  stage.style.cssText = `position:fixed;left:-10000px;top:0;width:${CAPTURE_WIDTH_PX}px;background:#fff;pointer-events:none;`;
  const clone = formElement.cloneNode(true);
  clone.style.zoom = '1';
  clone.style.width = `${CAPTURE_WIDTH_PX}px`;
  clone.style.minWidth = '0';
  clone.style.maxWidth = 'none';
  // Stretch the form to the full printable height of an A4 page.
  const pageRatio = (PAGE.height - PAGE.marginY * 2) / (PAGE.width - PAGE.marginX * 2);
  clone.style.minHeight = `${Math.floor(CAPTURE_WIDTH_PX * pageRatio)}px`;
  stage.appendChild(clone);
  document.body.appendChild(stage);

  try {
    if (document.fonts?.ready) await document.fonts.ready;
    return await html2canvas(clone, {
      scale: 2,
      backgroundColor: '#ffffff',
      useCORS: true,
      logging: false,
      windowWidth: CAPTURE_WIDTH_PX
    });
  } finally {
    stage.remove();
  }
}

export async function createApplicationPdf(formElement) {
  if (!formElement) throw new Error('The application form is not ready yet.');
  const [canvas, { jsPDF }] = await Promise.all([
    renderFormToCanvas(formElement),
    import('jspdf')
  ]);
  if (!canvas.width || !canvas.height) throw new Error('The application form is empty.');

  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
  const maxWidth = PAGE.width - PAGE.marginX * 2;
  const maxHeight = PAGE.height - PAGE.marginY * 2;
  // The form is designed for one A4 page: fit it inside the margins, never stretch it.
  const ratio = canvas.height / canvas.width;
  let width = maxWidth;
  let height = width * ratio;
  if (height > maxHeight) {
    height = maxHeight;
    width = height / ratio;
  }
  pdf.addImage(
    canvas.toDataURL('image/jpeg', 0.95),
    'JPEG',
    (PAGE.width - width) / 2,
    PAGE.marginY,
    width,
    height,
    undefined,
    'FAST'
  );
  return pdf.output('blob');
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

// Returns 'shared', 'downloaded' or 'cancelled'.
export async function shareOrDownloadPdf(blob, filename, title) {
  const file = new File([blob], filename, { type: 'application/pdf' });
  if (typeof navigator !== 'undefined' && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: title || filename });
      return 'shared';
    } catch (error) {
      if (error?.name === 'AbortError') return 'cancelled';
      // Share blocked (e.g. the permission window expired): download instead.
    }
  }
  downloadBlob(blob, filename);
  return 'downloaded';
}
