import QRCode from 'qrcode';

export interface CertificateRenderData {
  certificateCode?: string | null;
  recipientName: string;
  courseName: string;
  joinDate: string; // YYYY-MM-DD
  completionDate: string; // YYYY-MM-DD
  progressPercentage?: number;
  isEarlyGrant?: boolean;
  approvedAt?: string | null;
}

export const CERT_WIDTH = 1600;
export const CERT_HEIGHT = 1131; // Exact A4 Landscape ratio (sqrt(2):1)

const LOGO_URL = '/assets/aistudio/wealthon_bull_hd.png';

let cachedLogoPromise: Promise<HTMLImageElement | null> | null = null;

function loadLogoImage(): Promise<HTMLImageElement | null> {
  if (cachedLogoPromise) return cachedLogoPromise;
  cachedLogoPromise = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => {
      cachedLogoPromise = null;
      resolve(null);
    };
    img.src = LOGO_URL;
  });
  return cachedLogoPromise;
}

export function formatCertificateDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '—';
  const clean = dateStr.trim().slice(0, 10);
  const parts = clean.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return dateStr;
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function buildCertificateVerifyUrl(certificateCode: string | null | undefined): string {
  const code = (certificateCode || '').trim().toUpperCase();
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://ais-pre-dsxrbaqv2m6uoqsbhy6yjw-402715075188.asia-southeast1.run.app';
  if (!code || code === 'PENDING VERIFICATION') {
    return `${origin}/?verify=`;
  }
  return `${origin}/?verify=${encodeURIComponent(code)}`;
}

function createGoldGradient(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): CanvasGradient {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, '#9A6F1C');
  g.addColorStop(0.26, '#DFBA57');
  g.addColorStop(0.5, '#F8E7A2');
  g.addColorStop(0.75, '#C8982E');
  g.addColorStop(1, '#8A5F12');
  return g;
}

function drawDiamond(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  fill: string | CanvasGradient
): void {
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx + r, cy);
  ctx.lineTo(cx, cy + r);
  ctx.lineTo(cx - r, cy);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function drawTrackedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  y: number,
  spacing: number
): void {
  const chars = Array.from(text);
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const totalWidth = widths.reduce((sum, w) => sum + w, 0) + spacing * Math.max(0, chars.length - 1);
  let x = cx - totalWidth / 2;
  const prevAlign = ctx.textAlign;
  ctx.textAlign = 'left';
  for (let i = 0; i < chars.length; i += 1) {
    ctx.fillText(chars[i], x, y);
    x += widths[i] + spacing;
  }
  ctx.textAlign = prevAlign;
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i += 1) {
    const test = `${current} ${words[i]}`;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) {
        const rest = words.slice(i + 1).join(' ');
        current = rest ? `${current} ${rest}` : current;
        break;
      }
    }
  }
  lines.push(current);
  return lines.slice(0, maxLines);
}

/** Symmetrical architectural diploma mat & double gold border — zero overlap */
function drawExecutiveMatAndFrame(ctx: CanvasRenderingContext2D): void {
  // Outer full-bleed royal purple mat
  const matGrad = ctx.createLinearGradient(0, 0, CERT_WIDTH, CERT_HEIGHT);
  matGrad.addColorStop(0, '#180638');
  matGrad.addColorStop(0.5, '#2E1065');
  matGrad.addColorStop(1, '#180638');
  ctx.fillStyle = matGrad;
  ctx.fillRect(0, 0, CERT_WIDTH, CERT_HEIGHT);

  // Subtle gold hairline on very outer mat edge
  ctx.strokeStyle = 'rgba(223, 186, 87, 0.32)';
  ctx.lineWidth = 2;
  ctx.strokeRect(18, 18, CERT_WIDTH - 36, CERT_HEIGHT - 36);

  // Clean inner luxury ivory parchment sheet
  const sheetX = 40;
  const sheetY = 40;
  const sheetW = CERT_WIDTH - 80;
  const sheetH = CERT_HEIGHT - 80;

  const parchment = ctx.createRadialGradient(
    CERT_WIDTH / 2,
    CERT_HEIGHT / 2 - 60,
    100,
    CERT_WIDTH / 2,
    CERT_HEIGHT / 2,
    950
  );
  parchment.addColorStop(0, '#FFFEFA');
  parchment.addColorStop(0.6, '#FBF6EA');
  parchment.addColorStop(1, '#F2E7CC');

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
  ctx.shadowBlur = 24;
  ctx.fillStyle = parchment;
  ctx.fillRect(sheetX, sheetY, sheetW, sheetH);
  ctx.restore();

  // Ultra-subtle diagonal diamond weave inside parchment only
  ctx.save();
  ctx.beginPath();
  ctx.rect(sheetX, sheetY, sheetW, sheetH);
  ctx.clip();
  ctx.strokeStyle = 'rgba(59, 7, 100, 0.022)';
  ctx.lineWidth = 1;
  const step = 48;
  for (let x = sheetX - sheetH; x < sheetX + sheetW + sheetH; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, sheetY);
    ctx.lineTo(x + sheetH, sheetY + sheetH);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x, sheetY + sheetH);
    ctx.lineTo(x + sheetH, sheetY);
    ctx.stroke();
  }
  ctx.restore();

  const goldGrad = createGoldGradient(ctx, sheetX, sheetY, sheetX + sheetW, sheetY + sheetH);

  // Outer thick gold frame (inset inside parchment)
  ctx.strokeStyle = goldGrad;
  ctx.lineWidth = 5;
  ctx.strokeRect(56, 56, CERT_WIDTH - 112, CERT_HEIGHT - 112);

  // Inner refined deep-purple rule
  ctx.strokeStyle = '#3B0764';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(68, 68, CERT_WIDTH - 136, CERT_HEIGHT - 136);

  // Innermost delicate dashed gold filigree
  ctx.save();
  ctx.strokeStyle = 'rgba(184, 134, 11, 0.65)';
  ctx.lineWidth = 1.2;
  ctx.setLineDash([4, 4]);
  ctx.strokeRect(76, 76, CERT_WIDTH - 152, CERT_HEIGHT - 152);
  ctx.setLineDash([]);
  ctx.restore();

  // Four symmetrical geometric corner medallions (strictly tucked in border corners)
  const corners = [
    { x: 56, y: 56, sx: 1, sy: 1 },
    { x: CERT_WIDTH - 56, y: 56, sx: -1, sy: 1 },
    { x: 56, y: CERT_HEIGHT - 56, sx: 1, sy: -1 },
    { x: CERT_WIDTH - 56, y: CERT_HEIGHT - 56, sx: -1, sy: -1 },
  ];

  corners.forEach(({ x, y, sx, sy }) => {
    ctx.save();
    // Clean purple corner triangle strictly flush with outer gold frame
    ctx.fillStyle = '#250B52';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + sx * 68, y);
    ctx.lineTo(x, y + sy * 68);
    ctx.closePath();
    ctx.fill();

    // Inner gold bevel line
    ctx.strokeStyle = '#E5C563';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(x + sx * 68, y);
    ctx.lineTo(x, y + sy * 68);
    ctx.stroke();

    // Small gold corner diamond stud
    drawDiamond(ctx, x + sx * 19, y + sy * 19, 6, '#F5DF8A');
    ctx.restore();
  });
}

function drawGoldSeal(ctx: CanvasRenderingContext2D, cx: number, cy: number, year: string): void {
  ctx.save();

  // Compact trailing royal-purple silk ribbons (ending cleanly above footer)
  const drawRibbon = (side: -1 | 1) => {
    ctx.save();
    ctx.translate(cx, cy + 20);
    ctx.rotate(side * 0.22);
    const rg = ctx.createLinearGradient(0, 0, 0, 58);
    rg.addColorStop(0, '#250B52');
    rg.addColorStop(0.65, '#4C1D95');
    rg.addColorStop(1, '#1B073E');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.moveTo(-15, 0);
    ctx.lineTo(15, 0);
    ctx.lineTo(15, 62);
    ctx.lineTo(0, 48);
    ctx.lineTo(-15, 62);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#E5C563';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();
  };
  drawRibbon(-1);
  drawRibbon(1);

  // Scalloped metallic gold rosette
  const outerR = 52;
  const innerR = 45;
  const teeth = 26;
  ctx.beginPath();
  for (let i = 0; i < teeth * 2; i += 1) {
    const angle = (i * Math.PI) / teeth;
    const r = i % 2 === 0 ? outerR : innerR;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();

  const sealGrad = ctx.createRadialGradient(cx - 14, cy - 16, 6, cx, cy, outerR);
  sealGrad.addColorStop(0, '#FFF1B8');
  sealGrad.addColorStop(0.42, '#DCBA4F');
  sealGrad.addColorStop(0.8, '#B0821B');
  sealGrad.addColorStop(1, '#7D580D');
  ctx.shadowColor = 'rgba(37, 11, 82, 0.22)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = sealGrad;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = '#7D580D';
  ctx.stroke();

  // Inner embossed royal-purple medallion
  const coreGrad = ctx.createRadialGradient(cx - 10, cy - 10, 4, cx, cy, 37);
  coreGrad.addColorStop(0, '#5B21B6');
  coreGrad.addColorStop(0.65, '#31106B');
  coreGrad.addColorStop(1, '#1C083F');
  ctx.beginPath();
  ctx.arc(cx, cy, 37, 0, Math.PI * 2);
  ctx.fillStyle = coreGrad;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#F3DA7B';
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#F7E396';
  ctx.font = '700 7.5px "Inter", "Segoe UI", sans-serif';
  ctx.fillText('OFFICIAL SEAL', cx, cy - 14);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 11.5px "Georgia", "Times New Roman", serif';
  ctx.fillText('VERIFIED', cx, cy + 1);

  ctx.fillStyle = '#F7E396';
  ctx.font = '700 8px "Inter", "Segoe UI", sans-serif';
  ctx.fillText(`★ ${year} ★`, cx, cy + 15);

  ctx.restore();
}

/** Draw real scannable QR code badge with thin gold border */
async function drawQrVerificationBox(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  certificateCode: string | null | undefined
): Promise<void> {
  const verifyUrl = buildCertificateVerifyUrl(certificateCode);
  const qrCanvas = document.createElement('canvas');
  const qrSize = 112;

  try {
    await QRCode.toCanvas(qrCanvas, verifyUrl, {
      width: qrSize,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#1E0A42',
        light: '#FFFFFF',
      },
    });
  } catch {
    // Graceful fallback if QR generation fails
    return;
  }

  const cardW = 128;
  const cardH = 128;
  const x = cx - cardW / 2;
  const y = cy - cardH / 2 - 8;

  ctx.save();
  ctx.shadowColor = 'rgba(37, 11, 82, 0.14)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(x, y, cardW, cardH);
  ctx.restore();

  ctx.strokeStyle = '#C8982E';
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, cardW, cardH);

  ctx.drawImage(qrCanvas, cx - qrSize / 2, y + (cardH - qrSize) / 2, qrSize, qrSize);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#250B52';
  ctx.font = '700 10px "Inter", "Segoe UI", sans-serif';
  drawTrackedText(ctx, 'SCAN TO VERIFY', cx, y + cardH + 9, 2.2);
}

/** Sleek fountain-pen signature for Akshay M Soman */
function drawSignatureAkshay(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  ctx.save();
  ctx.translate(cx - 102, cy + 4);
  ctx.strokeStyle = '#141B52';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Graceful executive "A"
  ctx.lineWidth = 2.9;
  ctx.beginPath();
  ctx.moveTo(6, 16);
  ctx.bezierCurveTo(18, -22, 34, -40, 41, -28);
  ctx.bezierCurveTo(45, -20, 36, 12, 43, 15);
  ctx.bezierCurveTo(50, 18, 60, -8, 70, -10);
  ctx.bezierCurveTo(75, -11, 69, 10, 78, 9);
  ctx.stroke();

  // Horizontal calligraphic crossbar
  ctx.lineWidth = 1.9;
  ctx.beginPath();
  ctx.moveTo(14, -3);
  ctx.bezierCurveTo(32, -12, 50, -11, 65, -15);
  ctx.stroke();

  // Smooth connected "kshay M Soman"
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(78, 8);
  ctx.bezierCurveTo(84, -14, 92, -22, 90, -2);
  ctx.bezierCurveTo(88, 12, 98, 12, 105, 1);
  ctx.bezierCurveTo(111, -8, 115, 10, 122, 5);
  ctx.bezierCurveTo(129, 0, 132, -12, 139, -9);
  ctx.bezierCurveTo(144, -6, 139, 9, 148, 8);
  ctx.bezierCurveTo(154, 7, 158, -5, 164, -2);
  ctx.bezierCurveTo(169, 1, 166, 16, 161, 20);
  ctx.bezierCurveTo(156, 24, 153, 15, 167, 9);
  ctx.stroke();

  // Ending sweep + refined underscore
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(173, 4);
  ctx.bezierCurveTo(183, -15, 196, -22, 195, -9);
  ctx.bezierCurveTo(194, -1, 178, 4, 182, 12);
  ctx.bezierCurveTo(186, 18, 201, 4, 211, 2);
  ctx.stroke();

  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(26, 26);
  ctx.bezierCurveTo(86, 19, 148, 19, 206, 13);
  ctx.stroke();
  ctx.restore();
}

/** Distinct sleek fountain-pen signature for Anson Mathukutty */
function drawSignatureAnson(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  ctx.save();
  ctx.translate(cx - 104, cy + 4);
  ctx.strokeStyle = '#141B52';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Confident slanted "A"
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.moveTo(2, 12);
  ctx.bezierCurveTo(18, 2, 29, -36, 42, -40);
  ctx.bezierCurveTo(48, -42, 42, -2, 46, 15);
  ctx.bezierCurveTo(48, 22, 58, 8, 65, -2);
  ctx.stroke();

  // Sweeping crossbar
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(10, -2);
  ctx.bezierCurveTo(36, -12, 66, -12, 78, -10);
  ctx.stroke();

  // Rhythmic "nson"
  ctx.lineWidth = 2.1;
  ctx.beginPath();
  ctx.moveTo(65, -1);
  ctx.bezierCurveTo(72, -12, 75, 8, 82, 7);
  ctx.bezierCurveTo(90, 6, 92, -10, 99, -7);
  ctx.bezierCurveTo(105, -4, 101, 9, 109, 8);
  ctx.bezierCurveTo(116, 7, 119, -5, 127, -3);
  ctx.bezierCurveTo(133, -1, 131, 8, 139, 7);
  ctx.stroke();

  // Tall initial "M" flourish
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(146, 12);
  ctx.bezierCurveTo(152, -20, 160, -25, 164, -7);
  ctx.bezierCurveTo(167, 7, 175, -21, 182, -17);
  ctx.bezierCurveTo(187, -13, 181, 7, 189, 8);
  ctx.bezierCurveTo(197, 9, 205, -5, 212, -9);
  ctx.stroke();

  // Clean signature underline
  ctx.lineWidth = 1.7;
  ctx.beginPath();
  ctx.moveTo(30, 23);
  ctx.bezierCurveTo(90, 25, 148, 17, 204, 16);
  ctx.stroke();

  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(72, 29);
  ctx.bezierCurveTo(114, 27, 146, 25, 174, 21);
  ctx.stroke();
  ctx.restore();
}

function drawSignatureColumn(
  ctx: CanvasRenderingContext2D,
  cx: number,
  baselineY: number,
  name: string,
  title: string,
  drawInk: (ctx: CanvasRenderingContext2D, cx: number, cy: number) => void
): void {
  drawInk(ctx, cx, baselineY - 40);

  const halfRule = 148;
  const lineGrad = createGoldGradient(ctx, cx - halfRule, baselineY, cx + halfRule, baselineY);
  ctx.strokeStyle = lineGrad;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - halfRule, baselineY);
  ctx.lineTo(cx + halfRule, baselineY);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#1E0A42';
  ctx.font = '700 24px "Georgia", "Times New Roman", serif';
  ctx.fillText(name, cx, baselineY + 13);

  ctx.fillStyle = '#9A6F1C';
  ctx.font = '700 12.5px "Inter", "Segoe UI", sans-serif';
  drawTrackedText(ctx, title.toUpperCase(), cx, baselineY + 46, 3.0);

  ctx.fillStyle = '#6B6280';
  ctx.font = '500 11.5px "Inter", "Segoe UI", sans-serif';
  ctx.fillText('WealthOn Trading Academy', cx, baselineY + 67);
}

export async function drawCertificateToCanvas(
  canvas: HTMLCanvasElement,
  data: CertificateRenderData
): Promise<void> {
  if (document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Ignore font API quirks
    }
  }

  const logo = await loadLogoImage();

  canvas.width = CERT_WIDTH;
  canvas.height = CERT_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // 1. Royal purple outer mat, clean ivory parchment, double gold border & corner medallions
  drawExecutiveMatAndFrame(ctx);

  // 2. Subtle center watermark bull emblem
  if (logo) {
    ctx.save();
    ctx.globalAlpha = 0.04;
    const wmW = 580;
    const wmH = (logo.naturalHeight / Math.max(1, logo.naturalWidth)) * wmW;
    ctx.drawImage(logo, (CERT_WIDTH - wmW) / 2, (CERT_HEIGHT - wmH) / 2 - 20, wmW, wmH);
    ctx.restore();
  }

  // 3. Header Logo & Academy Brand
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  if (logo) {
    const logoW = 148;
    const logoH = (logo.naturalHeight / Math.max(1, logo.naturalWidth)) * logoW;
    ctx.drawImage(logo, (CERT_WIDTH - logoW) / 2, 92, logoW, logoH);
  }

  ctx.fillStyle = '#250B52';
  ctx.font = '700 22px "Georgia", "Times New Roman", serif';
  drawTrackedText(ctx, 'WEALTHON TRADING ACADEMY', CERT_WIDTH / 2, 188, 4.6);

  ctx.fillStyle = '#9A6F1C';
  ctx.font = '600 11.5px "Inter", "Segoe UI", sans-serif';
  drawTrackedText(ctx, 'DISCIPLINED ALGO & MARKET EDUCATION', CERT_WIDTH / 2, 220, 3.6);

  // Gold divider with center diamond
  const divGrad = createGoldGradient(ctx, CERT_WIDTH / 2 - 240, 0, CERT_WIDTH / 2 + 240, 0);
  ctx.strokeStyle = divGrad;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(CERT_WIDTH / 2 - 230, 252);
  ctx.lineTo(CERT_WIDTH / 2 - 22, 252);
  ctx.moveTo(CERT_WIDTH / 2 + 22, 252);
  ctx.lineTo(CERT_WIDTH / 2 + 230, 252);
  ctx.stroke();
  drawDiamond(ctx, CERT_WIDTH / 2, 252, 6.5, '#D4AF37');
  drawDiamond(ctx, CERT_WIDTH / 2 - 15, 252, 3, '#9A6F1C');
  drawDiamond(ctx, CERT_WIDTH / 2 + 15, 252, 3, '#9A6F1C');

  // 4. CERTIFICATE OF COMPLETION
  ctx.fillStyle = '#1E0A42';
  ctx.font = '700 62px "Georgia", "Times New Roman", serif';
  drawTrackedText(ctx, 'CERTIFICATE', CERT_WIDTH / 2, 278, 10.5);

  const subGoldGrad = createGoldGradient(ctx, CERT_WIDTH / 2 - 240, 0, CERT_WIDTH / 2 + 240, 0);
  ctx.fillStyle = subGoldGrad;
  ctx.font = '700 23px "Georgia", "Times New Roman", serif';
  drawTrackedText(ctx, 'OF COMPLETION', CERT_WIDTH / 2, 352, 7.2);

  // 5. Recipient intro & name
  ctx.fillStyle = '#5B5273';
  ctx.font = '600 15px "Inter", "Segoe UI", sans-serif';
  drawTrackedText(ctx, 'THIS IS PROUDLY PRESENTED TO', CERT_WIDTH / 2, 410, 3.4);

  const displayName = (data.recipientName || 'Student Name').trim();
  let nameFontSize = 66;
  ctx.font = `italic 700 ${nameFontSize}px "Georgia", "Palatino Linotype", serif`;
  while (ctx.measureText(displayName).width > 1060 && nameFontSize > 36) {
    nameFontSize -= 2;
    ctx.font = `italic 700 ${nameFontSize}px "Georgia", "Palatino Linotype", serif`;
  }
  ctx.fillStyle = '#1E0A42';
  ctx.fillText(displayName, CERT_WIDTH / 2, 444);

  // Tapered gold underline beneath name
  const measuredNameW = Math.min(920, Math.max(400, ctx.measureText(displayName).width + 86));
  const ulGrad = createGoldGradient(
    ctx,
    CERT_WIDTH / 2 - measuredNameW / 2,
    0,
    CERT_WIDTH / 2 + measuredNameW / 2,
    0
  );
  ctx.strokeStyle = ulGrad;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(CERT_WIDTH / 2 - measuredNameW / 2, 532);
  ctx.lineTo(CERT_WIDTH / 2 + measuredNameW / 2, 532);
  ctx.stroke();

  // 6. Course completion statement
  ctx.fillStyle = '#4B4263';
  ctx.font = '500 18.5px "Inter", "Segoe UI", sans-serif';
  ctx.fillText(
    'for successfully completing all required training modules of the course',
    CERT_WIDTH / 2,
    556
  );

  const courseText = (data.courseName || 'WealthOn Trading Program').trim();
  let courseFontSize = 30;
  ctx.font = `700 ${courseFontSize}px "Georgia", "Times New Roman", serif`;
  let courseLines = wrapLines(ctx, courseText, 1080, 2);
  while (
    courseLines.some((l) => ctx.measureText(l).width > 1080) &&
    courseFontSize > 20
  ) {
    courseFontSize -= 2;
    ctx.font = `700 ${courseFontSize}px "Georgia", "Times New Roman", serif`;
    courseLines = wrapLines(ctx, courseText, 1080, 2);
  }
  ctx.fillStyle = '#3B0764';
  const courseStartY = courseLines.length === 1 ? 600 : 590;
  courseLines.forEach((line, i) => {
    ctx.fillText(line, CERT_WIDTH / 2, courseStartY + i * (courseFontSize + 9));
  });

  // 7. Flat 3-column credential strip
  const metaY = 684;
  const metaH = 64;
  const metaW = 860;
  const metaX = (CERT_WIDTH - metaW) / 2;

  ctx.save();
  ctx.fillStyle = 'rgba(255, 254, 250, 0.85)';
  ctx.strokeStyle = 'rgba(184, 134, 11, 0.5)';
  ctx.lineWidth = 1.4;
  ctx.fillRect(metaX, metaY, metaW, metaH);
  ctx.strokeRect(metaX, metaY, metaW, metaH);

  const colW = metaW / 3;
  ctx.strokeStyle = 'rgba(184, 134, 11, 0.35)';
  ctx.beginPath();
  ctx.moveTo(metaX + colW, metaY + 11);
  ctx.lineTo(metaX + colW, metaY + metaH - 11);
  ctx.moveTo(metaX + colW * 2, metaY + 11);
  ctx.lineTo(metaX + colW * 2, metaY + metaH - 11);
  ctx.stroke();

  const pct = Number(data.progressPercentage ?? 0);
  const showVerifiedOnly = Boolean(data.isEarlyGrant) && pct < 95;
  const statusDisplay = showVerifiedOnly ? 'Academy Verified' : `${Math.round(pct)}% Completed`;

  const metaItems = [
    { label: 'JOINED ON', value: formatCertificateDate(data.joinDate) },
    { label: 'COMPLETED ON', value: formatCertificateDate(data.completionDate) },
    { label: 'STATUS', value: statusDisplay },
  ];

  metaItems.forEach((item, idx) => {
    const colCx = metaX + colW * idx + colW / 2;
    ctx.fillStyle = '#9A6F1C';
    ctx.font = '700 10px "Inter", "Segoe UI", sans-serif';
    drawTrackedText(ctx, item.label, colCx, metaY + 12, 2.5);

    ctx.fillStyle = '#250B52';
    ctx.font = '700 18.5px "Georgia", "Times New Roman", serif';
    ctx.fillText(item.value, colCx, metaY + 32);
  });
  ctx.restore();

  // 8. Balanced Executive Footer Row:
  //    Left: Akshay M Soman — Managing Director
  //    Center-Left: Official Gold Seal
  //    Divider
  //    Center-Right: Real Scannable QR Code Verification Card
  //    Right: Anson Mathukutty — Technical Head
  const sigBaselineY = 890;

  drawSignatureColumn(
    ctx,
    295,
    sigBaselineY,
    'Akshay M Soman',
    'Managing Director',
    drawSignatureAkshay
  );

  const issueYear =
    (data.completionDate || data.approvedAt || new Date().toISOString()).slice(0, 4) ||
    String(new Date().getFullYear());
  drawGoldSeal(ctx, 690, 875, issueYear);

  // Clean vertical hairline divider between Seal and QR Code
  ctx.strokeStyle = 'rgba(184, 134, 11, 0.45)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(800, 816);
  ctx.lineTo(800, 944);
  ctx.stroke();

  await drawQrVerificationBox(ctx, 910, 882, data.certificateCode);

  drawSignatureColumn(
    ctx,
    CERT_WIDTH - 295,
    sigBaselineY,
    'Anson Mathukutty',
    'Technical Head',
    drawSignatureAnson
  );

  // 9. Clean bottom credential bar (generous clear space below seal, QR, and signatures)
  const certCode = data.certificateCode || 'PENDING VERIFICATION';
  const issuedDate = formatCertificateDate(data.approvedAt || data.completionDate);

  ctx.strokeStyle = 'rgba(184, 134, 11, 0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(110, 996);
  ctx.lineTo(CERT_WIDTH - 110, 996);
  ctx.stroke();

  ctx.textBaseline = 'middle';
  ctx.font = '600 11.5px "Inter", "Segoe UI", sans-serif';
  ctx.fillStyle = '#5B5273';

  ctx.textAlign = 'left';
  ctx.fillText(`CERTIFICATE ID: ${certCode}`, 110, 1024);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#8A5F12';
  ctx.fillText('SCAN QR CODE TO VERIFY AUTHENTICITY ONLINE', CERT_WIDTH / 2, 1024);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#5B5273';
  ctx.fillText(`ISSUED: ${issuedDate.toUpperCase()}`, CERT_WIDTH - 110, 1024);
}

export async function downloadCertificatePng(data: CertificateRenderData): Promise<void> {
  const offscreen = document.createElement('canvas');
  await drawCertificateToCanvas(offscreen, data);

  const safeName = (data.recipientName || 'student')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'student';
  const fileName = `WealthOn_Certificate_${safeName}.png`;

  await new Promise<void>((resolve, reject) => {
    offscreen.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Could not generate certificate image.'));
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      resolve();
    }, 'image/png', 1);
  });
}

export async function getCertificateDataUrl(data: CertificateRenderData): Promise<string> {
  const offscreen = document.createElement('canvas');
  await drawCertificateToCanvas(offscreen, data);
  return offscreen.toDataURL('image/png', 1);
}
