import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';

/**
 * Exporta la tapa del diario a un PDF de una sola hoja larga (como una tapa
 * de diario), al ancho exacto del elemento.
 */
export async function exportDiarioPdf(
  element: HTMLElement,
  filename: string,
): Promise<void> {
  const canvas = await html2canvas(element, {
    backgroundColor: '#ffffff',
    scale: 2,
    useCORS: true,
    logging: false,
    windowWidth: 1240,
  });
  const w = canvas.width / 2;
  const h = canvas.height / 2;
  const pdf = new jsPDF({
    unit: 'px',
    format: [w, h],
    orientation: h >= w ? 'portrait' : 'landscape',
    hotfixes: ['px_scaling'],
  });
  pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, w, h);
  pdf.save(filename);
}
