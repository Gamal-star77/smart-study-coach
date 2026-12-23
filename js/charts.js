/**
 * رسوم بيانية تفاعلية نظيفة باستخدام SVG وبدون أي مكتبات خارجية
 * متوافقة تماماً مع اتجاه RTL وتدعم التلميحات (Tooltips) وتغيير حجم الشاشة
 */

window.AppCharts = (function () {
  const { CLUSTER_PROFILES, SUBJECT_PALETTE } = window.AppData;

  function paletteHex(colorKey) {
    const found = SUBJECT_PALETTE.find((p) => p.key === colorKey);
    return found ? found.hex : "#0E4D64";
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // ===== 1. رسم تشتت مجموعات K-Means =====
  function renderClusterScatter(container, kmeansModel, studentPoint, studentClusterKey, xKey = "studyHours", yKey = "prevGrade") {
    if (!container) return;

    const axisMeta = {
      studyHours: { label: "ساعات المذاكرة الأسبوعية", min: 2, max: 30, ticks: [2, 8, 14, 20, 26, 30], unit: "س" },
      prevGrade: { label: "الدرجة السابقة (%)", min: 30, max: 100, ticks: [30, 45, 60, 75, 90, 100], unit: "%" },
      sleepHours: { label: "ساعات النوم اليومية", min: 4, max: 10, ticks: [4, 5, 6, 7, 8, 9, 10], unit: "س" },
      attendance: { label: "نسبة الحضور (%)", min: 45, max: 100, ticks: [45, 56, 67, 78, 89, 100], unit: "%" }
    };

    const xm = axisMeta[xKey] || axisMeta.studyHours;
    const ym = axisMeta[yKey] || axisMeta.prevGrade;

    const W = 640;
    const H = 330;
    const pad = { top: 24, right: 28, bottom: 48, left: 54 };
    const innerW = W - pad.left - pad.right;
    const innerH = H - pad.top - pad.bottom;

    const sx = (v) => pad.left + ((Math.max(xm.min, Math.min(xm.max, v)) - xm.min) / (xm.max - xm.min)) * innerW;
    const sy = (v) => pad.top + innerH - ((Math.max(ym.min, Math.min(ym.max, v)) - ym.min) / (ym.max - ym.min)) * innerH;

    // خطوط شبكة خفيفة وأنيقة بقيم واضحة ومتباعدة بانتظام
    let gridLines = "";
    ym.ticks.forEach((val) => {
      const y = sy(val);
      gridLines += `
        <line x1="${pad.left}" y1="${y}" x2="${W - pad.right}" y2="${y}" stroke="#EAE5DB" stroke-width="1" />
        <text x="${pad.left - 10}" y="${y + 4}" text-anchor="end" fill="#6E7884" font-size="11">${val}</text>
      `;
    });

    xm.ticks.forEach((val) => {
      const x = sx(val);
      gridLines += `
        <line x1="${x}" y1="${pad.top}" x2="${x}" y2="${H - pad.bottom}" stroke="#F1EDE5" stroke-width="1" />
        <text x="${x}" y="${H - pad.bottom + 18}" text-anchor="middle" fill="#6E7884" font-size="11">${val}</text>
      `;
    });

    // نقاط الطلاب المرجعيين
    const dots = kmeansModel.points
      .map((pt) => {
        const prof = CLUSTER_PROFILES[pt.clusterKey] || CLUSTER_PROFILES.morning;
        const cx = sx(pt[xKey]);
        const cy = sy(pt[yKey]);
        return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4" fill="${prof.badgeColor}" fill-opacity="0.34" stroke="${prof.badgeColor}" stroke-opacity="0.55" stroke-width="0.7">
          <title>طالب مرجعي (${prof.label}) • ${xm.label}: ${pt[xKey]} • ${ym.label}: ${pt[yKey]}</title>
        </circle>`;
      })
      .join("");

    // مراكز المجموعات (Centroids)
    const centroidMarkers = kmeansModel.centroids
      .map((c) => {
        const cx = sx(c.raw[xKey]);
        const cy = sy(c.raw[yKey]);
        const color = c.profile.badgeColor;
        return `
          <g transform="translate(${cx.toFixed(1)}, ${cy.toFixed(1)})">
            <circle r="10" fill="#FFFFFF" stroke="${color}" stroke-width="2" />
            <circle r="4" fill="${color}" />
            <title>مركز نمط «${c.profile.label}» (${c.count} طالباً)</title>
          </g>
        `;
      })
      .join("");

    // موقع الطالب الحالي
    const ux = sx(studentPoint[xKey]);
    const uy = sy(studentPoint[yKey]);
    const uProf = CLUSTER_PROFILES[studentClusterKey] || CLUSTER_PROFILES.morning;
    const labelAnchor = ux > W - 120 ? "end" : "start";

    const studentPin = `
      <g transform="translate(${ux.toFixed(1)}, ${uy.toFixed(1)})">
        <circle r="15" fill="${uProf.badgeColor}" fill-opacity="0.16" />
        <circle r="8.5" fill="#17202A" stroke="#FFFFFF" stroke-width="2.5" />
        <circle r="3" fill="#FFFFFF" />
        <rect x="${labelAnchor === "start" ? 11 : -64}" y="-23" width="53" height="20" rx="5" fill="#17202A" />
        <text x="${labelAnchor === "start" ? 37.5 : -37.5}" y="-9.5" text-anchor="middle" fill="#FFFFFF" font-size="11" font-weight="700">أنت</text>
        <title>موقعك الحالي (${uProf.label}) • ${xm.label}: ${studentPoint[xKey]} • ${ym.label}: ${studentPoint[yKey]}</title>
      </g>
    `;

    const legend = Object.values(CLUSTER_PROFILES)
      .map(
        (p) => `
        <span class="chart-legend-item">
          <i class="legend-dot" style="background:${p.badgeColor}"></i>
          <span>${escapeHtml(p.label)}</span>
        </span>
      `
      )
      .join("");

    container.innerHTML = `
      <div class="svg-chart-wrap" dir="ltr">
        <svg viewBox="0 0 ${W} ${H}" class="chart-svg" role="img" aria-label="توزيع الطلاب حسب خوارزمية K-Means">
          ${gridLines}
          <text x="${pad.left + innerW / 2}" y="${H - 10}" text-anchor="middle" fill="#374151" font-size="12" font-weight="600">${escapeHtml(xm.label)}</text>
          <text x="16" y="${pad.top + innerH / 2}" text-anchor="middle" fill="#374151" font-size="12" font-weight="600" transform="rotate(-90 16 ${pad.top + innerH / 2})">${escapeHtml(ym.label)}</text>
          ${dots}
          ${centroidMarkers}
          ${studentPin}
        </svg>
      </div>
      <div class="chart-legend-row">
        ${legend}
        <span class="chart-legend-item">
          <i class="legend-dot legend-dot-you"></i>
          <span>موقعك الحالي</span>
        </span>
        <span class="chart-legend-item">
          <i class="legend-dot legend-dot-centroid"></i>
          <span>مركز المجموعة</span>
        </span>
      </div>
    `;
  }

  // ===== 2. رسم أعمدة مجمّعة: الدرجة المتوقعة مقابل الفعلية =====
  function renderExpectedVsActualChart(container, subjectAnalyses) {
    if (!container) return;
    if (!subjectAnalyses || subjectAnalyses.length === 0) {
      container.innerHTML = `<div class="chart-empty">أضف مواد دراسية لعرض مقارنة الدرجات.</div>`;
      return;
    }

    const W = 640;
    const H = 290;
    const pad = { top: 28, right: 24, bottom: 62, left: 48 };
    const innerW = W - pad.left - pad.right;
    const innerH = H - pad.top - pad.bottom;

    const sy = (v) => pad.top + innerH - (Math.max(0, Math.min(100, v)) / 100) * innerH;

    let grid = "";
    [0, 25, 50, 75, 100].forEach((val) => {
      const y = sy(val);
      grid += `
        <line x1="${pad.left}" y1="${y}" x2="${W - pad.right}" y2="${y}" stroke="${val === 0 ? "#D5CFC4" : "#ECE7DE"}" stroke-width="1" />
        <text x="${pad.left - 10}" y="${y + 4}" text-anchor="end" fill="#6E7884" font-size="11">${val}</text>
      `;
    });

    const n = subjectAnalyses.length;
    const groupW = innerW / n;
    const barW = Math.min(34, groupW * 0.28);
    const gap = 8;

    const bars = subjectAnalyses
      .map((s, idx) => {
        const centerX = pad.left + groupW * idx + groupW / 2;
        const predH = (s.predicted / 100) * innerH;
        const actH = (s.actual / 100) * innerH;
        const x1 = centerX - barW - gap / 2;
        const x2 = centerX + gap / 2;
        const y1 = sy(s.predicted);
        const y2 = sy(s.actual);

        const shortName = s.name.length > 16 ? s.name.slice(0, 15) + "…" : s.name;
        const diff = s.actual - s.predicted;
        const diffColor = diff >= 0 ? "#1F7A5A" : "#C86D2D";
        const diffLabel = diff > 0 ? `أعلى بـ ${diff}` : diff < 0 ? `أقل بـ ${Math.abs(diff)}` : "مطابق";

        return `
          <g>
            <rect x="${x1}" y="${y1}" width="${barW}" height="${predH}" rx="5" fill="#9BB6C1">
              <title>${escapeHtml(s.name)} — المتوقع (Regression): ${s.predicted}%</title>
            </rect>
            <text x="${x1 + barW / 2}" y="${y1 - 6}" text-anchor="middle" fill="#465A65" font-size="11" font-weight="600">${s.predicted}</text>

            <rect x="${x2}" y="${y2}" width="${barW}" height="${actH}" rx="5" fill="#0E4D64">
              <title>${escapeHtml(s.name)} — الفعلي: ${s.actual}%</title>
            </rect>
            <text x="${x2 + barW / 2}" y="${y2 - 6}" text-anchor="middle" fill="#0E4D64" font-size="11" font-weight="700">${s.actual}</text>

            <text x="${centerX}" y="${H - pad.bottom + 20}" text-anchor="middle" direction="rtl" unicode-bidi="embed" fill="#1F2937" font-size="11.5" font-weight="600">${escapeHtml(shortName)}</text>
            <text x="${centerX}" y="${H - pad.bottom + 38}" text-anchor="middle" direction="rtl" unicode-bidi="embed" fill="${diffColor}" font-size="10.5" font-weight="700">${diffLabel}</text>
          </g>
        `;
      })
      .join("");

    container.innerHTML = `
      <div class="svg-chart-wrap" dir="ltr">
        <svg viewBox="0 0 ${W} ${H}" class="chart-svg" role="img" aria-label="مقارنة الدرجة المتوقعة بالفعلية">
          ${grid}
          ${bars}
        </svg>
      </div>
      <div class="chart-legend-row">
        <span class="chart-legend-item"><i class="legend-dot" style="background:#9BB6C1"></i><span>الدرجة المتوقعة (Regression)</span></span>
        <span class="chart-legend-item"><i class="legend-dot" style="background:#0E4D64"></i><span>الدرجة الفعلية الحالية</span></span>
      </div>
    `;
  }

  // ===== 3. رسم خطي لتتبع التقدّم عبر الأسابيع =====
  function renderProgressTrendChart(container, weeklyHistory, subjects, metric = "grades") {
    if (!container) return;
    if (!weeklyHistory || weeklyHistory.length === 0 || !subjects || subjects.length === 0) {
      container.innerHTML = `<div class="chart-empty">ابدأ بتسجيل نتائج الأسبوع الأول لظهور منحنى التقدّم.</div>`;
      return;
    }

    const W = 640;
    const H = 280;
    const pad = { top: 24, right: 28, bottom: 44, left: 48 };
    const innerW = W - pad.left - pad.right;
    const innerH = H - pad.top - pad.bottom;

    const sy = (v) => pad.top + innerH - (Math.max(0, Math.min(100, v)) / 100) * innerH;
    const sx = (idx) => {
      if (weeklyHistory.length === 1) return pad.left + innerW / 2;
      return pad.left + (idx / (weeklyHistory.length - 1)) * innerW;
    };

    let grid = "";
    [0, 25, 50, 75, 100].forEach((val) => {
      const y = sy(val);
      grid += `
        <line x1="${pad.left}" y1="${y}" x2="${W - pad.right}" y2="${y}" stroke="${val === 0 ? "#D5CFC4" : "#ECE7DE"}" stroke-width="1" />
        <text x="${pad.left - 10}" y="${y + 4}" text-anchor="end" fill="#6E7884" font-size="11">${val}</text>
      `;
    });

    const xLabels = weeklyHistory
      .map((w, i) => `<text x="${sx(i)}" y="${H - pad.bottom + 20}" text-anchor="middle" fill="#4B5563" font-size="11.5" font-weight="600">${escapeHtml(w.label)}</text>`)
      .join("");

    const lines = subjects
      .map((sub) => {
        const color = paletteHex(sub.color);
        const pts = [];
        weeklyHistory.forEach((w, idx) => {
          const map = metric === "quiz" ? w.quizScores : w.grades;
          const val = map && typeof map[sub.id] === "number" ? map[sub.id] : null;
          if (val !== null) pts.push({ x: sx(idx), y: sy(val), val, label: w.label });
        });
        if (pts.length === 0) return "";
        const pathD = pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
        const dots = pts
          .map(
            (p) => `
          <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.5" fill="#FFFFFF" stroke="${color}" stroke-width="2.5">
            <title>${escapeHtml(sub.name)} • ${escapeHtml(p.label)}: ${p.val}%</title>
          </circle>
        `
          )
          .join("");
        return `
          ${pts.length > 1 ? `<path d="${pathD}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" />` : ""}
          ${dots}
        `;
      })
      .join("");

    const legend = subjects
      .map((sub) => `<span class="chart-legend-item"><i class="legend-dot" style="background:${paletteHex(sub.color)}"></i><span>${escapeHtml(sub.name)}</span></span>`)
      .join("");

    container.innerHTML = `
      <div class="svg-chart-wrap" dir="ltr">
        <svg viewBox="0 0 ${W} ${H}" class="chart-svg" role="img" aria-label="منحنى التقدّم عبر الأسابيع">
          ${grid}
          ${xLabels}
          ${lines}
        </svg>
      </div>
      <div class="chart-legend-row">${legend}</div>
    `;
  }

  // ===== 4. رسم حلقي (Donut) لتوزيع ساعات المذاكرة الأسبوعية =====
  function renderHoursAllocationChart(container, allocations, totalHours) {
    if (!container) return;
    if (!allocations || allocations.length === 0) {
      container.innerHTML = `<div class="chart-empty">لا توجد ساعات موزّعة بعد.</div>`;
      return;
    }

    const r = 64;
    const cx = 84;
    const cy = 84;
    const circ = 2 * Math.PI * r;
    const sum = allocations.reduce((s, a) => s + a.hours, 0) || totalHours || 1;

    let offset = 0;
    const segments = allocations
      .map((a) => {
        const frac = a.hours / sum;
        const dash = frac * circ;
        const color = paletteHex(a.color);
        const seg = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${color}" stroke-width="20" stroke-dasharray="${dash.toFixed(2)} ${(circ - dash).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 ${cx} ${cy})">
          <title>${escapeHtml(a.name)}: ${a.hours} ساعة (${Math.round(frac * 100)}%)</title>
        </circle>`;
        offset += dash;
        return seg;
      })
      .join("");

    const list = allocations
      .map((a) => {
        const pct = Math.round((a.hours / sum) * 100);
        return `
          <div class="alloc-bar-item">
            <div class="alloc-bar-top">
              <span class="alloc-dot-label">
                <i class="legend-dot" style="background:${paletteHex(a.color)}"></i>
                <strong>${escapeHtml(a.name)}</strong>
              </span>
              <span class="tabular-nums alloc-hours">${a.hours} س <small>(<bdi dir="ltr">${pct}%</bdi>)</small></span>
            </div>
            <div class="alloc-track">
              <div class="alloc-fill" style="width:${pct}%; background:${paletteHex(a.color)}"></div>
            </div>
          </div>
        `;
      })
      .join("");

    container.innerHTML = `
      <div class="donut-layout">
        <div class="donut-svg-box">
          <svg viewBox="0 0 168 168" width="168" height="168" role="img" aria-label="توزيع ساعات الأسبوع">
            <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#EFECE5" stroke-width="20" />
            ${segments}
            <text x="${cx}" y="${cy - 4}" text-anchor="middle" fill="#17202A" font-size="23" font-weight="800">${totalHours}</text>
            <text x="${cx}" y="${cy + 16}" text-anchor="middle" fill="#6B7280" font-size="11.5" font-weight="600">ساعة / أسبوع</text>
          </svg>
        </div>
        <div class="alloc-list">${list}</div>
      </div>
    `;
  }

  return {
    renderClusterScatter,
    renderExpectedVsActualChart,
    renderProgressTrendChart,
    renderHoursAllocationChart
  };
})();
