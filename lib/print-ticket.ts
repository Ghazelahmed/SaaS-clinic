'use client';

/**
 * Prints the ticket currently shown in the dialog. It is copied into a hidden frame so the page's own
 * layout and scrolling cannot cut it off, and the frame is removed after the print dialog closes.
 */
export function printTicketFrame(paperMm = 80) {
  const node = document.querySelector('.thermal-print') as HTMLElement | null;
  if (!node) return;
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  Object.assign(frame.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' });
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  if (!doc || !frame.contentWindow) { frame.remove(); return; }
  doc.open();
  doc.write(`<!doctype html><html><head><meta charset="utf-8"><style>
    @page { size: ${paperMm}mm auto; margin: 3mm; }
    html, body { margin: 0; padding: 0; background: #fff; color: #000; font-family: system-ui, sans-serif; }
    .thermal-print { width: ${paperMm}mm; box-sizing: border-box; padding: 3mm; font-size: 12px; line-height: 1.3; }
    .thermal-print p { margin: 2px 0; }
    .thermal-print .text-center { text-align: center; }
    .thermal-print .font-bold, .thermal-print b { font-weight: 700; }
    .thermal-print .font-black { font-weight: 900; }
    .thermal-print .text-5xl { font-size: 44px; }
    .thermal-print .text-sm { font-size: 13px; }
    .thermal-print .text-\\[10px\\] { font-size: 10px; }
    .thermal-print .text-\\[11px\\] { font-size: 11px; }
    .thermal-print .uppercase { text-transform: uppercase; }
    .thermal-print .tabular-nums { font-variant-numeric: tabular-nums; }
    .thermal-print hr { border: 0; border-top: 1px dashed #000; margin: 6px 0; }
    .thermal-print img { display: block; margin: 0 auto; }
    .thermal-print .flex { display: flex; }
    .thermal-print .flex-col { flex-direction: column; }
    .thermal-print .items-center { align-items: center; }
    .thermal-print .mt-1 { margin-top: 4px; } .thermal-print .mt-3 { margin-top: 10px; }
  </style></head><body>${node.outerHTML}</body></html>`);
  doc.close();
  // Print once, after the copied markup has rendered in the frame.
  setTimeout(() => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    setTimeout(() => frame.remove(), 1000);
  }, 300);
}
