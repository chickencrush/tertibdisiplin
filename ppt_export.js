// ============================================================================
// v110: DOWNLOAD DAILY REPORT → PPT (panel baru, terisolasi, tidak ganggu fitur lain)
// ----------------------------------------------------------------------------
// Alur: user pilih date range + multi-divisi → fetch /api/reports/daily-ppt →
// generate file .pptx di browser pakai PptxGenJS → trigger download otomatis.
// Tidak menyentuh AppState.dailyReports, tidak ganggu renderDailyReportBoard.
// ============================================================================

// Daftar divisi untuk checkbox (konsisten dgn filter existing di index.html line 770-793)
const PPT_DIVISIONS = [
  { value: 'HRD', label: 'HRD', group: 'Management' },
  { value: 'BM', label: 'BM (Branch Manager)', group: 'Management' },
  { value: 'Finance', label: 'Finance', group: 'Management' },
  { value: 'QC', label: 'QC (Quality Control)', group: 'Management' },
  { value: 'Creative', label: 'Creative', group: 'Management' },
  { value: 'DOS', label: 'DOS', group: 'Management' },
  { value: 'Logistik', label: 'Logistik', group: 'Management' },
  { value: 'Produksi', label: 'Produksi', group: 'Management' },
  { value: 'Driver', label: 'Driver', group: 'Management' },
  { value: 'HRGA', label: 'HRGA', group: 'Management' },
  { value: 'Security', label: 'Security', group: 'Management' },
  { value: 'PCD', label: 'PCD', group: 'Management' },
  { value: 'SPV', label: 'SPV', group: 'Tim Operasional' },
  { value: 'Head Kitchen', label: 'Head Kitchen', group: 'Tim Operasional' },
  { value: 'Head Bar', label: 'Head Bar', group: 'Tim Operasional' },
  { value: 'Kasir', label: 'Kasir', group: 'Tim Operasional' },
  { value: 'Server', label: 'Server', group: 'Tim Operasional' },
  { value: 'Kitchen', label: 'Kitchen', group: 'Tim Operasional' },
  { value: 'Bar', label: 'Bar', group: 'Tim Operasional' },
  { value: 'PA', label: 'PA', group: 'Tim Operasional' },
  { value: 'CS', label: 'CS', group: 'Tim Operasional' }
];

// Isi checkbox divisi ke panel. Dipanggil saat user buka view daily-report.
function loadPptDivisionCheckboxes() {
  // v110.1: Gate — panel PPT hanya untuk admin (SUPER ADMIN atau divisi PCD).
  // Pakai isDashboardAdmin() dari app.js (sudah ada, definisi: isSuperAdminUser || division==='PCD').
  // Non-admin: sembunyikan panel sepenuhnya + skip render checkbox.
  const panel = document.querySelector('#view-daily-report .modern-card:last-of-type');
  // Cari panel PPT secara eksplisit (lebih robust daripada :last-of-type)
  const pptPanel = document.getElementById('ppt-download-btn')?.closest('.modern-card');
  const target = pptPanel || panel;

  const isDashboardAdmin = (typeof window.isDashboardAdmin === 'function')
    ? window.isDashboardAdmin()
    : (AppState?.currentUser && (String(AppState.currentUser.role || '').toUpperCase() === 'SUPER ADMIN' || AppState.currentUser.division === 'PCD'));

  if (target) {
    target.style.display = isDashboardAdmin ? '' : 'none';
  }
  if (!isDashboardAdmin) return;  // skip render checkbox untuk non-admin

  const container = document.getElementById('ppt-division-checkboxes');
  if (!container) return;
  // Hindari duplikasi render
  if (container.children.length > 0) return;
  PPT_DIVISIONS.forEach((d) => {
    const label = document.createElement('label');
    label.style.cssText = 'display:flex; align-items:center; gap:6px; font-size:12px; color:#475569; cursor:pointer; padding:2px 4px; border-radius:4px;';
    label.innerHTML = `<input type="checkbox" value="${d.value}" style="cursor:pointer;" /> ${d.label}`;
    container.appendChild(label);
  });
}

// Toggle pilih semua / kosongkan
function pptSelectAllDivisions(selectAll) {
  const container = document.getElementById('ppt-division-checkboxes');
  if (!container) return;
  container.querySelectorAll('input[type="checkbox"]').forEach((cb) => { cb.checked = !!selectAll; });
}

// Set default date range saat panel pertama kali dimuat (default: hari ini)
function initPptDateDefaults() {
  const startInput = document.getElementById('ppt-start-date');
  const endInput = document.getElementById('ppt-end-date');
  if (!startInput || !endInput) return;
  if (startInput.dataset.init === '1' && endInput.dataset.init === '1') return;
  const today = new Date();
  const ymd = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
  startInput.value = ymd;
  endInput.value = ymd;
  startInput.dataset.init = '1';
  endInput.dataset.init = '1';
}

// Helper format angka ribuan (untuk tabel PPT)
function pptFmtNum(n) {
  const num = Number(n) || 0;
  return num.toLocaleString('id-ID');
}

// Helper escape text utk PptxGenJS (anti-injection sederhana)
function pptEsc(s) {
  return String(s == null ? '' : s).replace(/[<>]/g, '');
}

// Main: fetch data + generate PPTX
async function downloadDailyReportPpt() {
  const btn = document.getElementById('ppt-download-btn');
  const status = document.getElementById('ppt-status');
  if (btn) { btn.disabled = true; btn.style.opacity = '0.7'; }
  if (status) { status.textContent = '⏳ Mengambil data laporan...'; status.style.color = '#64748b'; }

  try {
    // Validasi PptxGenJS tersedia
    if (typeof PptxGenJS === 'undefined' && typeof window.pptxgen === 'undefined') {
      throw new Error('Library PptxGenJS belum termuat. Cek koneksi internet / refresh halaman.');
    }

    const startDate = document.getElementById('ppt-start-date')?.value || '';
    const endDate = document.getElementById('ppt-end-date')?.value || '';
    if (!startDate || !endDate) {
      throw new Error('Pilih tanggal mulai dan tanggal selesai terlebih dahulu.');
    }
    if (startDate > endDate) {
      throw new Error('Tanggal mulai tidak boleh lebih besar dari tanggal selesai.');
    }

    // Kumpulkan divisi terpilih
    const container = document.getElementById('ppt-division-checkboxes');
    const selectedDivs = Array.from(container.querySelectorAll('input[type="checkbox"]:checked')).map((cb) => cb.value);

    // v110.1: api-client.js me-rewrite SEMUA fetch ke POST Apps Script, jadi
    // kirim POST + body JSON (bukan GET + query string). Server baca dari ctx.body.
    const reqBody = {
      start_date: startDate,
      end_date: endDate
    };
    if (selectedDivs.length > 0) reqBody.divisions = selectedDivs;

    if (status) status.textContent = '⏳ Mengambil data dari server...';
    // fetchWithRetry return { res, data } — bukan Response langsung.
    const { res, data } = await fetchWithRetry('/api/reports/daily-ppt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(reqBody)
    });
    if (!res.ok) {
      const errMsg = (data && (data.message || data.error || data.detail)) || `Server error (${res.status})`;
      throw new Error(errMsg);
    }
    const payload = data;  // sudah di-parse JSON oleh fetchWithRetry

    // v110.2: Debug info — tampilkan distribusi raw per divisi supaya user bisa
    // konfirmasi apakah memang hanya 1 divisi yg punya laporan di rentang tsb.
    const rawByDiv = payload.meta?.raw_by_division || {};
    const reqDivCount = payload.meta?.divisions_requested_count || 0;
    const rawEntries = Object.entries(rawByDiv).sort((a, b) => b[1] - a[1]);

    if (!payload || !payload.rows || payload.rows.length === 0) {
      let msg = '⚠️ Tidak ada laporan pada rentang tanggal/divisi tersebut.';
      if (rawEntries.length > 0) {
        msg += ` Distribusi laporan di rentang ini (semua divisi): ${rawEntries.map(e => e[0] + '=' + e[1]).join(', ')}.`;
      }
      if (status) { status.textContent = msg; status.style.color = '#dc2626'; }
      return;
    }

    if (status) status.textContent = `📊 Menggenerate PPT (${payload.rows.length} laporan)...`;
    await generatePptxFile(payload);

    // v110.2: Pesan sukses + info divisi yang muncul (transparansi)
    const includedDivs = [...new Set(payload.rows.map(r => r.division))];
    let successMsg = `✅ PPT berhasil diunduh (${payload.rows.length} laporan dari ${includedDivs.length} divisi: ${includedDivs.join(', ')}).`;
    if (reqDivCount > 0 && includedDivs.length < reqDivCount) {
      successMsg += ` Anda memilih ${reqDivCount} divisi, tapi hanya ${includedDivs.length} yang punya laporan di rentang ini. Distribusi semua divisi: ${rawEntries.map(e => e[0] + '=' + e[1]).join(', ')}.`;
    }
    if (status) { status.textContent = successMsg; status.style.color = '#065f46'; }
  } catch (err) {
    console.error('v110: downloadDailyReportPpt error:', err);
    if (status) { status.textContent = '❌ ' + (err.message || 'Gagal generate PPT.'); status.style.color = '#dc2626'; }
    showToast && showToast(err.message || 'Gagal generate PPT', 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.style.opacity = '1'; }
  }
}

// Generate file PPTX pakai PptxGenJS
async function generatePptxFile(data) {
  const Pptx = (typeof PptxGenJS !== 'undefined') ? PptxGenJS : window.pptxgen;
  const pptx = new Pptx();
  const meta = data.meta || {};
  const summary = data.summary || {};
  const rows = data.rows || [];

  // Layout & theme
  pptx.defineLayout({ name: 'WIDE', width: 13.33, height: 7.5 });
  pptx.layout = 'WIDE';
  pptx.author = 'TERTIB DISIPLIN';
  pptx.company = meta.company || 'CHICKEN CRUSH INDONESIA';
  pptx.subject = 'Daily Report';

  const COLOR_PRIMARY = '701C34';   // burgundy
  const COLOR_DARK = '1E293B';
  const COLOR_MUTED = '64748B';
  const COLOR_LIGHT = 'F1F5F9';
  const COLOR_GREEN = '065F46';
  const COLOR_AMBER = '92400E';
  const COLOR_RED = '991B1B';

  // ========================================================================
  // SLIDE 1: COVER
  // ========================================================================
  const cover = pptx.addSlide();
  cover.background = { color: COLOR_PRIMARY };
  cover.addText(meta.company || 'CHICKEN CRUSH INDONESIA', {
    x: 0.6, y: 1.6, w: 12.1, h: 0.6, fontSize: 22, color: 'FFFFFF', bold: true, align: 'center', fontFace: 'Arial'
  });
  cover.addText('LAPORAN HARIAN (DAILY REPORT)', {
    x: 0.6, y: 2.5, w: 12.1, h: 0.8, fontSize: 36, color: 'FFFFFF', bold: true, align: 'center', fontFace: 'Arial'
  });
  cover.addText('Presentasi Operasional & Management', {
    x: 0.6, y: 3.4, w: 12.1, h: 0.5, fontSize: 18, color: 'FBCFE8', align: 'center', fontFace: 'Arial', italic: true
  });
  // Box periode
  cover.addShape(pptx.ShapeType.roundRect, {
    x: 3.66, y: 4.4, w: 6, h: 0.7, fill: { color: 'FFFFFF' }, rectRadius: 0.1
  });
  cover.addText(`Periode: ${meta.period?.label || '-'}`, {
    x: 3.66, y: 4.4, w: 6, h: 0.7, fontSize: 14, color: COLOR_PRIMARY, bold: true, align: 'center', valign: 'middle', fontFace: 'Arial'
  });
  cover.addText(`Divisi: ${(meta.divisions_filter || ['Semua Divisi']).join(', ')}`, {
    x: 0.6, y: 5.3, w: 12.1, h: 0.4, fontSize: 13, color: 'FBCFE8', align: 'center', fontFace: 'Arial'
  });
  cover.addText(`Total Laporan: ${meta.total || 0}  |  Dibuat: ${new Date(meta.generated_at || Date.now()).toLocaleString('id-ID')}  |  Oleh: ${meta.generated_by || '-'}`, {
    x: 0.6, y: 6.6, w: 12.1, h: 0.4, fontSize: 11, color: 'FBCFE8', align: 'center', fontFace: 'Arial'
  });

  // ========================================================================
  // SLIDE 2: RINGKASAN (KPI cards + chart bar per divisi)
  // ========================================================================
  const sumSlide = pptx.addSlide();
  sumSlide.background = { color: 'FFFFFF' };
  sumSlide.addText('Ringkasan Laporan', {
    x: 0.5, y: 0.3, w: 12.3, h: 0.6, fontSize: 26, color: COLOR_PRIMARY, bold: true, fontFace: 'Arial'
  });
  sumSlide.addText(`Periode: ${meta.period?.label || '-'}  •  Total: ${meta.total || 0} laporan`, {
    x: 0.5, y: 0.95, w: 12.3, h: 0.35, fontSize: 13, color: COLOR_MUTED, fontFace: 'Arial'
  });

  // KPI cards: Total, Proses, Hold, Selesai
  const byStatus = summary.by_status || {};
  const kpis = [
    { label: 'TOTAL', value: meta.total || 0, color: COLOR_PRIMARY },
    { label: 'PROSES', value: byStatus['Proses'] || 0, color: '2563EB' },
    { label: 'HOLD', value: byStatus['Hold'] || 0, color: COLOR_AMBER },
    { label: 'SELESAI', value: byStatus['Selesai'] || 0, color: COLOR_GREEN }
  ];
  kpis.forEach((kpi, i) => {
    const x = 0.5 + i * 3.1;
    sumSlide.addShape(pptx.ShapeType.roundRect, {
      x: x, y: 1.5, w: 2.9, h: 1.3, fill: { color: COLOR_LIGHT }, rectRadius: 0.08, line: { color: kpi.color, width: 1.5 }
    });
    sumSlide.addText(String(kpi.value), { x: x, y: 1.55, w: 2.9, h: 0.7, fontSize: 32, color: kpi.color, bold: true, align: 'center', fontFace: 'Arial' });
    sumSlide.addText(kpi.label, { x: x, y: 2.25, w: 2.9, h: 0.4, fontSize: 12, color: COLOR_MUTED, bold: true, align: 'center', fontFace: 'Arial' });
  });

  // Chart bar: laporan per divisi (top 10)
  const byDiv = summary.by_division || {};
  const divEntries = Object.entries(byDiv).sort((a, b) => b[1] - a[1]).slice(0, 10);
  if (divEntries.length > 0) {
    const chartData = [{ name: 'Jumlah Laporan', labels: divEntries.map((e) => e[0]), values: divEntries.map((e) => e[1]) }];
    sumSlide.addChart(pptx.ChartType.bar, chartData, {
      x: 0.5, y: 3.1, w: 6.0, h: 3.8,
      chartColors: [COLOR_PRIMARY],
      showLegend: false, showValue: true,
      valueFontSize: 10, catFontSize: 10,
      catAxisLabelColor: COLOR_DARK, valAxisLabelColor: COLOR_MUTED,
      barDir: 'bar',
      title: 'Laporan per Divisi (Top 10)', titleColor: COLOR_DARK, titleFontSize: 13, titleBold: true
    });
  }

  // Pie chart: distribusi per status
  const statusEntries = Object.entries(byStatus).filter((e) => e[1] > 0);
  if (statusEntries.length > 0) {
    const statusColors = { 'Proses': '2563EB', 'Hold': COLOR_AMBER, 'Selesai': COLOR_GREEN, 'Dibatalkan': COLOR_RED };
    const pieData = statusEntries.map((e) => ({ name: e[0], labels: ['Laporan'], values: [e[1]] }));
    sumSlide.addChart(pptx.ChartType.pie, pieData, {
      x: 6.8, y: 3.1, w: 6.0, h: 3.8,
      chartColors: statusEntries.map((e) => statusColors[e[0]] || COLOR_MUTED),
      showLegend: true, legendPos: 'r', legendFontSize: 10, legendColor: COLOR_DARK,
      showValue: true, valueFontSize: 10,
      title: 'Distribusi Status', titleColor: COLOR_DARK, titleFontSize: 13, titleBold: true
    });
  }

  // ========================================================================
  // SLIDE 3+: TABEL DETAIL LAPORAN (maks 15 baris per slide)
  // ========================================================================
  const PER_SLIDE = 12;
  const numSlides = Math.ceil(rows.length / PER_SLIDE);
  for (let s = 0; s < numSlides; s++) {
    const slice = rows.slice(s * PER_SLIDE, (s + 1) * PER_SLIDE);
    const slide = pptx.addSlide();
    slide.background = { color: 'FFFFFF' };

    slide.addText(`Detail Laporan ${s + 1}/${numSlides}`, {
      x: 0.4, y: 0.25, w: 12.5, h: 0.45, fontSize: 18, color: COLOR_PRIMARY, bold: true, fontFace: 'Arial'
    });
    slide.addText(`Periode: ${meta.period?.label || '-'}`, {
      x: 0.4, y: 0.7, w: 12.5, h: 0.3, fontSize: 10, color: COLOR_MUTED, fontFace: 'Arial'
    });

    // Header tabel
    const header = [
      [
        { text: 'No', options: { bold: true, fill: { color: COLOR_PRIMARY }, color: 'FFFFFF', align: 'center' } },
        { text: 'No. Laporan', options: { bold: true, fill: { color: COLOR_PRIMARY }, color: 'FFFFFF' } },
        { text: 'Judul', options: { bold: true, fill: { color: COLOR_PRIMARY }, color: 'FFFFFF' } },
        { text: 'Divisi', options: { bold: true, fill: { color: COLOR_PRIMARY }, color: 'FFFFFF' } },
        { text: 'Pelapor', options: { bold: true, fill: { color: COLOR_PRIMARY }, color: 'FFFFFF' } },
        { text: 'Outlet', options: { bold: true, fill: { color: COLOR_PRIMARY }, color: 'FFFFFF' } },
        { text: 'Status', options: { bold: true, fill: { color: COLOR_PRIMARY }, color: 'FFFFFF', align: 'center' } },
        { text: 'Prioritas', options: { bold: true, fill: { color: COLOR_PRIMARY }, color: 'FFFFFF', align: 'center' } },
        { text: 'Dibuat', options: { bold: true, fill: { color: COLOR_PRIMARY }, color: 'FFFFFF' } }
      ]
    ];
    // Body rows
    const bodyRows = slice.map((r, i) => {
      const no = s * PER_SLIDE + i + 1;
      const statusColor = r.status === 'Selesai' ? COLOR_GREEN : (r.status === 'Hold' ? COLOR_AMBER : (r.status === 'Proses' ? '2563EB' : COLOR_MUTED));
      const prioColor = r.priority === 'Tinggi' ? COLOR_RED : (r.priority === 'Normal' ? COLOR_DARK : COLOR_MUTED);
      return [
        { text: String(no), options: { align: 'center', color: COLOR_MUTED } },
        { text: pptEsc(r.number), options: { color: COLOR_DARK, fontSize: 9 } },
        { text: pptEsc(r.title), options: { color: COLOR_DARK, fontSize: 9 } },
        { text: pptEsc(r.division), options: { color: COLOR_DARK, fontSize: 9 } },
        { text: pptEsc(r.reporter), options: { color: COLOR_DARK, fontSize: 9 } },
        { text: pptEsc(r.outlet), options: { color: COLOR_DARK, fontSize: 9 } },
        { text: pptEsc(r.status), options: { align: 'center', color: statusColor, bold: true, fontSize: 9 } },
        { text: pptEsc(r.priority), options: { align: 'center', color: prioColor, fontSize: 9 } },
        { text: pptEsc(r.created), options: { color: COLOR_MUTED, fontSize: 9 } }
      ];
    });

    slide.addTable(header.concat(bodyRows), {
      x: 0.4, y: 1.1, w: 12.5,
      colW: [0.5, 1.5, 3.0, 1.2, 1.5, 1.5, 1.0, 1.0, 1.8],
      rowH: 0.35,
      border: { type: 'solid', pt: 0.5, color: 'CBD5E1' },
      valign: 'middle',
      autoPage: false
    });

    // Footer
    slide.addText(`${meta.company || 'CHICKEN CRUSH INDONESIA'} — TERTIB DISIPLIN`, {
      x: 0.4, y: 7.0, w: 12.5, h: 0.3, fontSize: 8, color: COLOR_MUTED, align: 'center', fontFace: 'Arial'
    });
  }

  // ========================================================================
  // SLIDE TERAKHIR: PENUTUP
  // ========================================================================
  const endSlide = pptx.addSlide();
  endSlide.background = { color: COLOR_PRIMARY };
  endSlide.addText('TERIMA KASIH', {
    x: 0.6, y: 2.8, w: 12.1, h: 1.0, fontSize: 40, color: 'FFFFFF', bold: true, align: 'center', fontFace: 'Arial'
  });
  endSlide.addText(meta.company || 'CHICKEN CRUSH INDONESIA', {
    x: 0.6, y: 3.9, w: 12.1, h: 0.5, fontSize: 18, color: 'FBCFE8', align: 'center', fontFace: 'Arial'
  });
  endSlide.addText(`Dibuat: ${new Date(meta.generated_at || Date.now()).toLocaleString('id-ID')} oleh ${meta.generated_by || '-'}`, {
    x: 0.6, y: 5.5, w: 12.1, h: 0.4, fontSize: 11, color: 'FBCFE8', align: 'center', fontFace: 'Arial'
  });

  // Generate file & trigger download
  const fileName = `Daily_Report_${(meta.period?.start || 'export')}_sd_${(meta.period?.end || '')}.pptx`;
  await pptx.writeFile({ fileName: fileName });
}

// Expose ke window (utk onclick dari HTML)
window.loadPptDivisionCheckboxes = loadPptDivisionCheckboxes;
window.pptSelectAllDivisions = pptSelectAllDivisions;
window.downloadDailyReportPpt = downloadDailyReportPpt;
window.initPptDateDefaults = initPptDateDefaults;
