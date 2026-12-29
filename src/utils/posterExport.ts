/**
 * Zero-Cost Visual Exports (₹0 client-side generators):
 *  1. 1-Click "Top 10 Batch Rankers" Branded PNG Poster (Canvas 2D — zero referral codes)
 *  2. 1-Click Student Monthly Progress Summary PDF (vector jsPDF)
 */

export interface BatchPosterRankerRow {
  rank: number;
  name: string;
  batch?: string;
  wpmOrScore: string;
  accuracyOrPct: string;
  isStaff?: boolean;
}

export interface BatchPosterConfig {
  title: string;
  batchName: string;
  dateLabel: string;
  rows: ReadonlyArray<BatchPosterRankerRow>;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export async function exportBatchRankersPosterPng(config: BatchPosterConfig): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;

  // Deep Slate-Blue Editorial Gradient Background
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#0f172a');
  bg.addColorStop(0.55, '#172554');
  bg.addColorStop(1, '#0c4a6e');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle decorative border card
  ctx.strokeStyle = 'rgba(147, 197, 253, 0.25)';
  ctx.lineWidth = 3;
  drawRoundedRect(ctx, 36, 36, W - 72, H - 72, 28);
  ctx.stroke();

  // Header Badge
  ctx.fillStyle = 'rgba(37, 99, 235, 0.28)';
  drawRoundedRect(ctx, 72, 76, 390, 44, 22);
  ctx.fill();
  ctx.fillStyle = '#93c5fd';
  ctx.font = 'bold 20px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('RP SKILL | RANJAN PATHSHALA', 96, 105);

  // Main Title
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 46px "Bricolage Grotesque", system-ui, sans-serif';
  ctx.fillText(String(config.title || 'Top 10 Batch Rankers').slice(0, 38), 72, 180);

  ctx.fillStyle = '#bae6fd';
  ctx.font = '600 24px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(`${config.batchName || 'All Batches'}   •   ${config.dateLabel || new Date().toLocaleDateString('en-IN')}`, 72, 220);

  // Table Container
  const topY = 264;
  const rows = (config.rows || []).slice(0, 10);
  const rowH = 90;

  rows.forEach((row, idx) => {
    const y = topY + idx * (rowH + 10);
    const isPodium = idx < 3;
    ctx.fillStyle = isPodium ? 'rgba(30, 58, 138, 0.72)' : 'rgba(15, 23, 42, 0.62)';
    drawRoundedRect(ctx, 72, y, W - 144, rowH, 16);
    ctx.fill();

    ctx.strokeStyle = idx === 0 ? '#f59e0b' : idx === 1 ? '#94a3b8' : idx === 2 ? '#d97706' : 'rgba(148,163,184,0.22)';
    ctx.lineWidth = isPodium ? 2.5 : 1;
    drawRoundedRect(ctx, 72, y, W - 144, rowH, 16);
    ctx.stroke();

    // Rank circle
    ctx.fillStyle = idx === 0 ? '#f59e0b' : idx === 1 ? '#cbd5e1' : idx === 2 ? '#ea580c' : '#1e40af';
    drawRoundedRect(ctx, 94, y + 20, 52, 50, 14);
    ctx.fill();
    ctx.fillStyle = idx === 1 || idx === 0 ? '#0f172a' : '#ffffff';
    ctx.font = '800 24px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`#${row.rank || idx + 1}`, 120, y + 53);

    // Name + Badge
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 26px "Plus Jakarta Sans", system-ui, sans-serif';
    const nameLabel = `${String(row.name || 'Candidate').slice(0, 26)}${row.isStaff ? ' [Staff]' : ''}`;
    ctx.fillText(nameLabel, 170, y + 44);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 18px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(String(row.batch || config.batchName || 'Verified Attempt').slice(0, 34), 170, y + 72);

    // Metrics right-aligned
    ctx.textAlign = 'right';
    ctx.fillStyle = '#34d399';
    ctx.font = '800 26px "JetBrains Mono", monospace';
    ctx.fillText(String(row.wpmOrScore || '-'), W - 102, y + 44);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 18px "JetBrains Mono", monospace';
    ctx.fillText(String(row.accuracyOrPct || '-'), W - 102, y + 72);
    ctx.textAlign = 'left';
  });

  // Clean Footer (Strictly no referral code!)
  ctx.fillStyle = '#93c5fd';
  ctx.font = '600 20px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('RP Skill | Ranjan Pathshala — Verified Skill & CBT Portal', 72, H - 72);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#64748b';
  ctx.fillText('ranjanpathshala.github.io', W - 72, H - 72);
  ctx.textAlign = 'left';

  const blob: Blob | null = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png', 0.95));
  if (!blob) return false;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `rp-top10-${String(config.batchName || 'batch').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    try { a.remove(); } catch { /* ignore */ }
    try { URL.revokeObjectURL(url); } catch { /* ignore */ }
  }, 1500);
  return true;
}

export interface MonthlySummaryReportInput {
  studentName: string;
  userId: string;
  batches: string;
  monthLabel: string;
  streakDays: number;
  testsCount: number;
  avgWpm: number;
  avgAccuracy: number;
  recentRows: ReadonlyArray<{ date: string; exam: string; mode: string; speed: string; accuracy: string; status: string }>;
}

export async function exportMonthlyProgressSummaryPdf(input: MonthlySummaryReportInput): Promise<boolean> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, 210, 34, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(17);
  doc.text('RP Skill | Ranjan Pathshala — Monthly Progress Report', 14, 16);
  doc.setFontSize(10);
  doc.setTextColor(186, 230, 253);
  doc.text(`Student: ${input.studentName} (${input.userId})  |  Period: ${input.monthLabel}`, 14, 25);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  doc.text(`Active Batches: ${input.batches || 'RP-Trial'}`, 14, 45);
  doc.text(
    `Tests Completed: ${input.testsCount}   |   Avg WPM: ${input.avgWpm}   |   Avg Accuracy: ${input.avgAccuracy}%   |   Streak: ${input.streakDays} day(s)`,
    14,
    53,
  );

  doc.setDrawColor(203, 213, 225);
  doc.line(14, 58, 196, 58);

  doc.setFontSize(12);
  doc.text('Recent Verified Test Attempts', 14, 67);

  let y = 75;
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text('Date', 14, y);
  doc.text('Exam / Test', 42, y);
  doc.text('Mode', 112, y);
  doc.text('WPM / Score', 138, y);
  doc.text('Acc%', 168, y);
  doc.text('Result', 184, y);
  y += 4;
  doc.line(14, y, 196, y);
  y += 6;

  doc.setTextColor(15, 23, 42);
  const rows = (input.recentRows || []).slice(0, 22);
  for (const r of rows) {
    if (y > 274) {
      doc.addPage();
      y = 20;
    }
    doc.text(String(r.date || '-').slice(0, 12), 14, y);
    doc.text(String(r.exam || 'Skill Test').slice(0, 34), 42, y);
    doc.text(String(r.mode || '-').slice(0, 12), 112, y);
    doc.text(String(r.speed || '-').slice(0, 14), 138, y);
    doc.text(String(r.accuracy || '-').slice(0, 8), 168, y);
    doc.text(String(r.status || '-').slice(0, 10), 184, y);
    y += 7;
  }

  if (rows.length === 0) {
    doc.setTextColor(100, 116, 139);
    doc.text('No completed tests recorded in this period yet.', 14, y);
  }

  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text(`Generated by RP Skill Portal on ${new Date().toLocaleDateString('en-IN')}`, 14, 287);

  doc.save(`rp-monthly-progress-${String(input.userId || 'student').toLowerCase()}.pdf`);
  return true;
}
