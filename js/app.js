/**
 * التطبيق الرئيسي لموقع "مدرّب المذاكرة الذكي"
 * يدير الحسابات والتخزين المحلي (LocalStorage) والتنقل بين الصفحات الـ 6،
 * ويربط نماذج K-Means و Regression ومحرك القواعد وبنك الكويز والرسوم البيانية.
 */

(function () {
  const STORAGE_KEY = "smart_study_coach_state_v1";
  const { DAYS, FOCUS_WINDOWS, SUBJECT_PALETTE, OPEN_DATASETS, ROADMAP, LIMITATIONS, createDemoUser, clamp, round1 } =
    window.AppData;
  const { kmeansModel, regressionModel, analyzeStudent } = window.MLEngine;
  const QuizBank = window.QuizBank;
  const Charts = window.AppCharts;

  // ===== الحالة العامة =====
  let state = loadState();
  let currentView = "results";
  let scatterAxes = { x: "studyHours", y: "prevGrade" };
  let trendMetric = "grades";
  let activeQuiz = null; // { subjectId, quizKey, subjectName, questions, index, answers, finished, impactMessage }
  let modalRating = 3;
  let modalColor = "teal";

  const VIEW_META = {
    results: {
      title: "النتيجة والتحليل",
      subtitle: "نمط مذاكرتك (K-Means) وتوقعات الدرجات (Regression) والمادة المعرّضة للخطر"
    },
    schedule: {
      title: "جدول الأسبوع",
      subtitle: "توزيع الساعات حسب الأولوية ووقت تركيزك المفضّل مع يوم راحة"
    },
    profile: {
      title: "المواد والعادات",
      subtitle: "إدارة موادك الدراسية، درجاتك السابقة، التقييم الذاتي، وعاداتك اليومية"
    },
    quiz: {
      title: "الكويز الأسبوعي القصير",
      subtitle: "5 أسئلة عشوائية من كل مادة لقياس الفهم السريع وتعديل خطة الأسبوع القادم"
    },
    progress: {
      title: "التقدّم والرسوم البيانية",
      subtitle: "مقارنة المتوقع بالفعلي وتحديث درجاتك الأسبوعية وسجل قرارات محرك القواعد"
    },
    models: {
      title: "البيانات والنماذج",
      subtitle: "شفافية الخوارزميات المستخدمة، مصادر الداتا المفتوحة، وحدود المشروع"
    }
  };

  function defaultState() {
    const demo = createDemoUser();
    return {
      users: { [demo.email]: demo },
      activeEmail: null,
      completedSessions: {}, // { [email]: { [sessionId]: true } }
      customQuestions: { stats: [], prog: [], db: [], math: [] }
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      if (!parsed.users || typeof parsed.users !== "object") return defaultState();
      if (!parsed.customQuestions) parsed.customQuestions = { stats: [], prog: [], db: [], math: [] };
      if (!parsed.completedSessions) parsed.completedSessions = {};
      return parsed;
    } catch {
      return defaultState();
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // تجاهل أخطاء التخزين عند امتلاء المساحة
    }
  }

  function getActiveUser() {
    if (!state.activeEmail) return null;
    return state.users[state.activeEmail] || null;
  }

  function getUserCompletedMap(email) {
    if (!state.completedSessions[email]) state.completedSessions[email] = {};
    return state.completedSessions[email];
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function paletteInfo(colorKey) {
    return SUBJECT_PALETTE.find((p) => p.key === colorKey) || SUBJECT_PALETTE[0];
  }

  function dayLabel(key) {
    const d = DAYS.find((x) => x.key === key);
    return d ? d.label : "الجمعة";
  }

  function showToast(msg, kind = "") {
    const wrap = document.getElementById("toast-container");
    const el = document.createElement("div");
    el.className = `toast ${kind}`;
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.25s ease";
      setTimeout(() => el.remove(), 260);
    }, 3400);
  }

  function renderRatingDots(val) {
    let html = '<span class="rating-dots" aria-label="' + val + ' من 5">';
    for (let i = 1; i <= 5; i++) {
      html += `<i class="rating-dot ${i <= val ? "filled" : ""}"></i>`;
    }
    html += `</span> <span class="tabular-nums" style="font-size:.8rem;color:var(--ink-muted)">(${val}/5)</span>`;
    return html;
  }

  function riskBadge(level, label) {
    const cls = level === "high" ? "tag-high" : level === "medium" ? "tag-medium" : "tag-safe";
    return `<span class="status-tag ${cls}">${escapeHtml(label)}</span>`;
  }

  // ===== المصادقة =====
  function setupAuth() {
    const tabLogin = document.getElementById("tab-login");
    const tabRegister = document.getElementById("tab-register");
    const loginForm = document.getElementById("login-form");
    const registerForm = document.getElementById("register-form");
    const errBox = document.getElementById("auth-error");

    function showErr(msg) {
      errBox.textContent = msg;
      errBox.classList.remove("hidden");
    }
    function clearErr() {
      errBox.classList.add("hidden");
      errBox.textContent = "";
    }

    tabLogin.addEventListener("click", () => {
      clearErr();
      tabLogin.classList.add("active");
      tabRegister.classList.remove("active");
      loginForm.classList.remove("hidden");
      registerForm.classList.add("hidden");
    });

    tabRegister.addEventListener("click", () => {
      clearErr();
      tabRegister.classList.add("active");
      tabLogin.classList.remove("active");
      registerForm.classList.remove("hidden");
      loginForm.classList.add("hidden");
    });

    loginForm.addEventListener("submit", (e) => {
      e.preventDefault();
      clearErr();
      const email = document.getElementById("login-email").value.trim().toLowerCase();
      const pass = document.getElementById("login-password").value;
      const user = state.users[email];
      if (!user || user.passwordHash !== pass) {
        showErr("البريد الإلكتروني أو كلمة المرور غير صحيحة. يمكنك الدخول السريع بحساب أحمد التجريبي.");
        return;
      }
      state.activeEmail = email;
      saveState();
      enterApp("results");
      showToast(`أهلاً بعودتك يا ${user.name.split(" ")[0]}!`, "success");
    });

    registerForm.addEventListener("submit", (e) => {
      e.preventDefault();
      clearErr();
      const name = document.getElementById("reg-name").value.trim();
      const email = document.getElementById("reg-email").value.trim().toLowerCase();
      const major = document.getElementById("reg-major").value.trim() || "طالب جامعي";
      const pass = document.getElementById("reg-password").value;
      if (state.users[email]) {
        showErr("هذا البريد مسجّل بالفعل. جرّب تسجيل الدخول.");
        return;
      }
      const newUser = {
        id: "u-" + Date.now(),
        name,
        email,
        passwordHash: pass,
        isDemo: false,
        major,
        year: "الفرقة الدراسية",
        habits: {
          dailyStudyHours: 2.5,
          sleepHours: 7.0,
          attendance: 85,
          focusWindow: "morning",
          restDay: "fri"
        },
        subjects: [
          {
            id: "sub-" + Date.now() + "-1",
            name: "الإحصاء والاحتمالات",
            quizKey: "stats",
            color: "terracotta",
            prevGrade: 62,
            selfRating: 2,
            currentActual: 62,
            lastQuizScore: null
          },
          {
            id: "sub-" + Date.now() + "-2",
            name: "البرمجة",
            quizKey: "prog",
            color: "teal",
            prevGrade: 75,
            selfRating: 4,
            currentActual: 75,
            lastQuizScore: null
          },
          {
            id: "sub-" + Date.now() + "-3",
            name: "قواعد البيانات",
            quizKey: "db",
            color: "sage",
            prevGrade: 70,
            selfRating: 3,
            currentActual: 70,
            lastQuizScore: null
          }
        ],
        weeklyHistory: [
          {
            week: 1,
            label: "الأسبوع 1",
            grades: {},
            predicted: {},
            quizScores: {},
            selfRatings: {},
            note: "بداية الخطة الجديدة؛ عدّل درجاتك وموادك من صفحة «المواد والعادات»."
          }
        ],
        adjustmentLog: [
          {
            id: "log-init-" + Date.now(),
            date: "اليوم",
            subject: "بداية الحساب",
            type: "boost",
            text: "تم إنشاء حسابك مع 3 مواد افتراضية لتجربة التحليل فوراً؛ يمكنك تعديلها أو إضافة موادك الفعلية."
          }
        ]
      };
      // تعبئة قيم الأسبوع الأول
      const analysis = analyzeStudent(newUser);
      analysis.subjectAnalyses.forEach((sa) => {
        newUser.weeklyHistory[0].grades[sa.id] = sa.actual;
        newUser.weeklyHistory[0].predicted[sa.id] = sa.predicted;
        newUser.weeklyHistory[0].selfRatings[sa.id] = sa.selfRating;
      });

      state.users[email] = newUser;
      state.activeEmail = email;
      saveState();
      enterApp("profile");
      showToast("تم إنشاء حسابك بنجاح! عدّل موادك وعاداتك ليُحدَّث الجدول.", "success");
    });

    document.getElementById("btn-demo-login").addEventListener("click", () => {
      if (!state.users["ahmed@university.edu"]) {
        const demo = createDemoUser();
        state.users[demo.email] = demo;
      }
      state.activeEmail = "ahmed@university.edu";
      saveState();
      enterApp("results");
      showToast("تم الدخول بحساب أحمد التجريبي (مثال وصف المشروع).", "success");
    });
  }

  function enterApp(view = "results") {
    document.getElementById("auth-screen").classList.add("hidden");
    document.getElementById("app-shell").classList.remove("hidden");
    updateSidebarUser();
    switchView(view);
  }

  function logout() {
    state.activeEmail = null;
    activeQuiz = null;
    saveState();
    document.getElementById("app-shell").classList.add("hidden");
    document.getElementById("auth-screen").classList.remove("hidden");
  }

  function updateSidebarUser() {
    const user = getActiveUser();
    if (!user) return;
    document.getElementById("sidebar-user-name").textContent = user.name;
    document.getElementById("sidebar-user-major").textContent = user.major || "طالب جامعي";
    document.getElementById("sidebar-avatar").textContent = user.name.trim().charAt(0) || "ط";
    const latestWeek = user.weeklyHistory.length || 1;
    document.getElementById("topbar-week-pill").textContent = `الأسبوع ${latestWeek} • راحة: ${dayLabel(user.habits.restDay)}`;
  }

  function switchView(view) {
    currentView = view;
    const meta = VIEW_META[view] || VIEW_META.results;
    document.getElementById("page-title").textContent = meta.title;
    document.getElementById("page-subtitle").textContent = meta.subtitle;

    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === view);
    });

    document.querySelectorAll(".view-panel").forEach((panel) => {
      panel.classList.toggle("hidden", panel.id !== `view-${view}`);
    });

    // إغلاق القائمة الجانبية في الجوال والرجوع لأعلى الصفحة
    document.getElementById("sidebar").classList.remove("open");
    document.getElementById("sidebar-backdrop").classList.remove("open");
    window.scrollTo(0, 0);

    renderCurrentView();
  }

  function renderCurrentView() {
    const user = getActiveUser();
    if (!user) return;
    updateSidebarUser();
    const analysis = analyzeStudent(user);

    if (currentView === "results") renderResultsView(user, analysis);
    else if (currentView === "schedule") renderScheduleView(user, analysis);
    else if (currentView === "profile") renderProfileView(user, analysis);
    else if (currentView === "quiz") renderQuizView(user, analysis);
    else if (currentView === "progress") renderProgressView(user, analysis);
    else if (currentView === "models") renderModelsView(user, analysis);
  }

  // ===== 1. صفحة النتيجة والتحليل =====
  function renderResultsView(user, analysis) {
    const el = document.getElementById("view-results");
    const cluster = analysis.clusterResult;
    const prof = cluster.profile;
    const atRisk = analysis.atRiskSubject;
    const restDayName = dayLabel(user.habits.restDay);

    const rowsHtml = analysis.subjectAnalyses
      .map((s) => {
        const pal = paletteInfo(s.color);
        const gapText = s.gap > 0 ? `+${s.gap}` : `${s.gap}`;
        const gapColor = s.gap >= 0 ? "var(--success)" : "var(--accent)";
        const quizText = s.quiz !== null ? `<bdi dir="ltr">${s.quiz}%</bdi>` : "لم يُحل";
        return `
          <tr>
            <td>
              <span class="subject-cell">
                <i class="subject-swatch" style="background:${pal.hex}"></i>
                <span>${escapeHtml(s.name)}</span>
              </span>
            </td>
            <td class="tabular-nums"><bdi dir="ltr">${s.prevGrade}%</bdi></td>
            <td class="tabular-nums"><strong><bdi dir="ltr">${s.predicted}%</bdi></strong></td>
            <td class="tabular-nums"><bdi dir="ltr">${s.actual}%</bdi> <small style="color:${gapColor};font-weight:700">(<bdi dir="ltr">${gapText}</bdi>)</small></td>
            <td class="tabular-nums">${quizText}</td>
            <td>${renderRatingDots(s.selfRating)}</td>
            <td>${riskBadge(s.riskLevel, s.riskLabel)}</td>
            <td>
              <button type="button" class="btn btn-ghost btn-sm" data-action="start-quiz-for" data-sub-id="${s.id}">كويز سريع</button>
            </td>
          </tr>
        `;
      })
      .join("");

    const distHtml = cluster.distances
      .map((d, idx) => {
        const isTop = idx === 0;
        return `
          <div class="cluster-dist-item ${isTop ? "is-match" : ""}">
            <div class="cluster-dist-head">
              <span>${escapeHtml(d.profile.label)} ${isTop ? "← نمطك الأقرب" : ""}</span>
              <span class="tabular-nums" style="color:var(--primary)">مسافة ${d.distance}</span>
            </div>
            <div class="cluster-dist-meta">
              متوسط المجموعة: ${d.centroid.studyHours} س/أسبوع • نوم ${d.centroid.sleepHours} س • حضور <bdi dir="ltr">${d.centroid.attendance}%</bdi> • درجة <bdi dir="ltr">${d.centroid.prevGrade}%</bdi>
            </div>
          </div>
        `;
      })
      .join("");

    el.innerHTML = `
      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">نمط المذاكرة (K-Means)</div>
          <div class="kpi-value" style="color:${prof.badgeColor}">${escapeHtml(prof.label)}</div>
          <div class="kpi-meta">وقت تركيزك المُدخل: <strong>${escapeHtml(analysis.focusInfo.label)}</strong></div>
        </div>

        <div class="kpi-card">
          <div class="kpi-label">متوسط الدرجة المتوقعة</div>
          <div class="kpi-value tabular-nums"><bdi dir="ltr">${analysis.avgPredicted}%</bdi></div>
          <div class="kpi-meta">المتوسط الفعلي الحالي: <strong class="tabular-nums"><bdi dir="ltr">${analysis.avgActual}%</bdi></strong></div>
        </div>

        <div class="kpi-card">
          <div class="kpi-label">ساعات الأسبوع المخططة</div>
          <div class="kpi-value tabular-nums">${analysis.weeklyHours} <small style="font-size:0.95rem;font-weight:600;color:var(--ink-muted)">ساعة</small></div>
          <div class="kpi-meta">على 6 أيام مذاكرة • راحة: <strong>${escapeHtml(restDayName)}</strong></div>
        </div>

        <div class="kpi-card ${atRisk && atRisk.riskLevel === "high" ? "is-alert" : ""}">
          <div class="kpi-label">المادة الأعلى أولوية / خطورة</div>
          <div class="kpi-value">${atRisk ? escapeHtml(atRisk.name) : "لا توجد"}</div>
          <div class="kpi-meta">${atRisk ? `درجة متوقعة <bdi dir="ltr">${atRisk.predicted}%</bdi> • ${atRisk.riskLabel}` : "أضف موادك لبدء التحليل"}</div>
        </div>
      </div>

      ${
        atRisk
          ? `
        <div class="notice-strip">
          <p>
            <strong>توصية محرك القواعد:</strong>
            المادة «<strong>${escapeHtml(atRisk.name)}</strong>» تحتاج أكبر تركيز حالياً (درجة متوقعة <bdi dir="ltr">${atRisk.predicted}%</bdi>${atRisk.quiz !== null ? `، وآخر كويز <bdi dir="ltr">${atRisk.quiz}%</bdi>` : ""}). تم وضعها في وقت تركيزك الأساسي: <strong style="white-space:nowrap">${escapeHtml(analysis.focusInfo.primarySlot)}</strong>.
          </p>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn btn-primary btn-sm" data-goto="schedule">عرض جدول الأسبوع</button>
            <button type="button" class="btn btn-secondary btn-sm" data-action="start-quiz-for" data-sub-id="${atRisk.id}">اختبر نفسك فيها</button>
          </div>
        </div>
      `
          : ""
      }

      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">موقعك بين الطلبة (نموذج التجميع K-Means)</h2>
              <p class="card-subtitle">مقارنة ساعات المذاكرة والنوم والحضور والدرجات دون استخدام وقت التركيز في التدريب</p>
            </div>
            <div class="segmented-toggle" role="group" aria-label="اختيار المحور">
              <button type="button" class="${scatterAxes.y === "prevGrade" ? "active" : ""}" data-scatter-y="prevGrade">مع الدرجة</button>
              <button type="button" class="${scatterAxes.y === "sleepHours" ? "active" : ""}" data-scatter-y="sleepHours">مع النوم</button>
              <button type="button" class="${scatterAxes.y === "attendance" ? "active" : ""}" data-scatter-y="attendance">مع الحضور</button>
            </div>
          </div>
          <div id="scatter-chart-container"></div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">تفسير نمطك والمسافات للمجموعات</h2>
              <p class="card-subtitle">${escapeHtml(prof.summary)}</p>
            </div>
          </div>
          <p style="margin:0;font-size:0.86rem;color:var(--ink-secondary);padding:10px 12px;border-radius:var(--radius-sm);background:${prof.badgeBg}">
            <strong>نصيحة عملية:</strong> ${escapeHtml(prof.advice)}
          </p>
          <div class="cluster-distance-list">${distHtml}</div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">الدرجات المتوقعة لكل مادة (نموذج Regression)</h2>
            <p class="card-subtitle">تم التدريب باستبعاد G1 و G2 لتجنّب التنبؤ المصطنع • خطأ مطلق متوسط (MAE) = ${regressionModel.mae} درجة</p>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" data-goto="profile">تعديل المواد والدرجات</button>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>المادة</th>
                <th>الدرجة السابقة</th>
                <th>المتوقعة</th>
                <th>الفعلية (الفرق)</th>
                <th>آخر كويز</th>
                <th>التقييم الذاتي</th>
                <th>الحالة</th>
                <th></th>
              </tr>
            </thead>
            <tbody>${rowsHtml || `<tr><td colspan="8" class="chart-empty">لا توجد مواد مضافة بعد.</td></tr>`}</tbody>
          </table>
        </div>
      </div>
    `;

    const avgPrev =
      user.subjects.length > 0
        ? Math.round(user.subjects.reduce((s, x) => s + Number(x.prevGrade), 0) / user.subjects.length)
        : 70;

    Charts.renderClusterScatter(
      document.getElementById("scatter-chart-container"),
      kmeansModel,
      {
        studyHours: analysis.weeklyHours,
        sleepHours: Number(user.habits.sleepHours),
        attendance: Number(user.habits.attendance),
        prevGrade: avgPrev
      },
      cluster.clusterKey,
      scatterAxes.x,
      scatterAxes.y
    );

    el.querySelectorAll("[data-scatter-y]").forEach((btn) => {
      btn.addEventListener("click", () => {
        scatterAxes.y = btn.dataset.scatterY;
        renderResultsView(user, analysis);
      });
    });

    bindQuickNavAndActions(el, user);
  }

  // ===== 2. صفحة جدول الأسبوع =====
  function renderScheduleView(user, analysis) {
    const el = document.getElementById("view-schedule");
    const completed = getUserCompletedMap(user.email);

    let totalSessions = 0;
    let doneSessions = 0;
    let doneHours = 0;
    analysis.schedule.forEach((day) => {
      day.sessions.forEach((s) => {
        totalSessions++;
        if (completed[s.id]) {
          doneSessions++;
          doneHours += s.hours;
        }
      });
    });
    const pct = totalSessions > 0 ? Math.round((doneSessions / totalSessions) * 100) : 0;

    const daysHtml = analysis.schedule
      .map((day) => {
        if (day.isRestDay) {
          return `
            <div class="day-col is-rest">
              <strong style="font-size:1rem">${escapeHtml(day.dayLabel)}</strong>
              <span class="rest-day-badge">يوم راحة</span>
              <p class="rest-day-note">استراحة لتجديد التركيز ومنع الإرهاق قبل الأسبوع القادم.</p>
            </div>
          `;
        }
        const sessionsHtml = day.sessions
          .map((s) => {
            const pal = paletteInfo(s.color);
            const isDone = !!completed[s.id];
            return `
              <div class="session-card ${isDone ? "is-done" : ""}" data-toggle-session="${s.id}" role="checkbox" aria-checked="${isDone}" tabindex="0" style="border-right: 3px solid ${pal.hex}">
                <div class="session-top">
                  <span class="session-name">${escapeHtml(s.name)}</span>
                  <span class="session-check">${isDone ? "✓" : ""}</span>
                </div>
                <div class="session-meta tabular-nums">${s.hours === 2 ? "ساعتان" : s.hours === 1.5 ? "ساعة ونصف" : s.hours === 1 ? "ساعة واحدة" : s.hours === 0.5 ? "نصف ساعة" : `${s.hours} ساعات`}</div>
                <div class="session-slot">${escapeHtml(s.slotLabel)}</div>
              </div>
            `;
          })
          .join("");

        return `
          <div class="day-col">
            <div class="day-head">
              <strong>${escapeHtml(day.dayLabel)}</strong>
              <span class="tabular-nums">${day.totalDayHours} س</span>
            </div>
            ${sessionsHtml || `<p class="rest-day-note" style="margin:auto 0;text-align:center">مراجعة خفيفة</p>`}
          </div>
        `;
      })
      .join("");

    const rulesHtml = analysis.allocations
      .map((a) => {
        const pal = paletteInfo(a.color);
        return `
          <div class="rule-item">
            <div class="rule-item-head">
              <span class="subject-cell">
                <i class="subject-swatch" style="background:${pal.hex}"></i>
                <span>${escapeHtml(a.name)}</span>
              </span>
              <span class="status-tag ${a.isPeak ? "tag-high" : "tag-primary"} tabular-nums">${a.hours} س / أسبوع</span>
            </div>
            <ul>
              ${a.reasons.map((r) => `<li>${escapeHtml(r)}</li>`).join("")}
            </ul>
          </div>
        `;
      })
      .join("");

    const focusOptions = Object.values(FOCUS_WINDOWS)
      .map((f) => `<option value="${f.key}" ${user.habits.focusWindow === f.key ? "selected" : ""}>${escapeHtml(f.label)} (${escapeHtml(f.detail)})</option>`)
      .join("");

    const restOptions = DAYS.map(
      (d) => `<option value="${d.key}" ${user.habits.restDay === d.key ? "selected" : ""}>${escapeHtml(d.label)}</option>`
    ).join("");

    el.innerHTML = `
      <div class="schedule-summary-bar">
        <div class="schedule-progress">
          <div>
            <strong class="tabular-nums">إنجاز الأسبوع: ${doneSessions} من ${totalSessions} جلسات (${pct}%)</strong>
            <div style="font-size:0.78rem;color:var(--ink-muted)">تم إنجاز ${round1(doneHours)} من أصل ${analysis.weeklyHours} ساعة • انقر على أي جلسة لتعليمها كمكتملة</div>
          </div>
          <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
        </div>

        <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
          <label style="font-size:0.8rem;color:var(--ink-secondary);display:flex;align-items:center;gap:6px">
            وقت التركيز:
            <select id="sched-focus-select" style="padding:5px 8px;border:1px solid var(--border-strong);border-radius:6px;background:#fff">${focusOptions}</select>
          </label>
          <label style="font-size:0.8rem;color:var(--ink-secondary);display:flex;align-items:center;gap:6px">
            يوم الراحة:
            <select id="sched-rest-select" style="padding:5px 8px;border:1px solid var(--border-strong);border-radius:6px;background:#fff">${restOptions}</select>
          </label>
          <button type="button" id="btn-reset-checks" class="btn btn-secondary btn-sm">تصفير العلامات</button>
        </div>
      </div>

      <div class="schedule-grid">${daysHtml}</div>

      <div class="grid-equal-2">
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">توزيع ساعات الأسبوع على المواد</h2>
              <p class="card-subtitle">إجمالي ${analysis.weeklyHours} ساعة موزّعة تلقائياً على 6 أيام مذاكرة</p>
            </div>
          </div>
          <div id="hours-donut-container"></div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">لماذا اقترح النظام هذا الجدول؟</h2>
              <p class="card-subtitle">قرارات محرك القواعد (Rule Engine) مبنية على التنبؤ والكويز والتقييم الذاتي</p>
            </div>
          </div>
          <div class="rules-list" style="grid-template-columns:1fr">${rulesHtml}</div>
        </div>
      </div>
    `;

    Charts.renderHoursAllocationChart(
      document.getElementById("hours-donut-container"),
      analysis.allocations,
      analysis.weeklyHours
    );

    el.querySelectorAll("[data-toggle-session]").forEach((card) => {
      const toggle = () => {
        const sid = card.dataset.toggleSession;
        const map = getUserCompletedMap(user.email);
        if (map[sid]) delete map[sid];
        else map[sid] = true;
        saveState();
        renderScheduleView(user, analysis);
      };
      card.addEventListener("click", toggle);
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          toggle();
        }
      });
    });

    document.getElementById("sched-focus-select").addEventListener("change", (e) => {
      user.habits.focusWindow = e.target.value;
      saveState();
      renderCurrentView();
      showToast("تم تحديث وقت التركيز وإعادة ترتيب الجدول!", "success");
    });

    document.getElementById("sched-rest-select").addEventListener("change", (e) => {
      user.habits.restDay = e.target.value;
      saveState();
      renderCurrentView();
      showToast(`تم تعيين يوم الراحة: ${dayLabel(user.habits.restDay)}`, "success");
    });

    document.getElementById("btn-reset-checks").addEventListener("click", () => {
      state.completedSessions[user.email] = {};
      saveState();
      renderScheduleView(user, analysis);
      showToast("تم تصفير علامات إنجاز جلسات الأسبوع.");
    });
  }

  // ===== 3. صفحة المواد والعادات =====
  function renderProfileView(user, analysis) {
    const el = document.getElementById("view-profile");
    const h = user.habits;

    const focusOptions = Object.values(FOCUS_WINDOWS)
      .map((f) => `<option value="${f.key}" ${h.focusWindow === f.key ? "selected" : ""}>${escapeHtml(f.label)} (${escapeHtml(f.detail)})</option>`)
      .join("");

    const restOptions = DAYS.map(
      (d) => `<option value="${d.key}" ${h.restDay === d.key ? "selected" : ""}>${escapeHtml(d.label)}</option>`
    ).join("");

    const subRows = analysis.subjectAnalyses
      .map((s) => {
        const pal = paletteInfo(s.color);
        return `
          <tr>
            <td>
              <span class="subject-cell">
                <i class="subject-swatch" style="background:${pal.hex}"></i>
                <span>${escapeHtml(s.name)}</span>
              </span>
            </td>
            <td class="tabular-nums">${s.prevGrade}%</td>
            <td>${renderRatingDots(s.selfRating)}</td>
            <td class="tabular-nums"><strong>${s.predicted}%</strong></td>
            <td>${riskBadge(s.riskLevel, s.riskLabel)}</td>
            <td style="white-space:nowrap">
              <button type="button" class="btn btn-ghost btn-sm" data-edit-sub="${s.id}">تعديل</button>
              <button type="button" class="btn btn-danger-ghost btn-sm" data-del-sub="${s.id}">حذف</button>
            </td>
          </tr>
        `;
      })
      .join("");

    el.innerHTML = `
      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">موادك الدراسية والدرجات السابقة</h2>
              <p class="card-subtitle">أضف موادك وقيم نفسك من 1 (ضعيف) إلى 5 (ممتاز) في كل مادة</p>
            </div>
            <button type="button" id="btn-add-subject" class="btn btn-primary btn-sm">+ إضافة مادة</button>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>المادة</th>
                  <th>الدرجة السابقة</th>
                  <th>التقييم الذاتي</th>
                  <th>التوقع الحالي</th>
                  <th>الحالة</th>
                  <th>إجراءات</th>
                </tr>
              </thead>
              <tbody>${subRows || `<tr><td colspan="6" class="chart-empty">لم تضف مواد بعد. اضغط «+ إضافة مادة».</td></tr>`}</tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">عادات المذاكرة اليومية</h2>
              <p class="card-subtitle">تُستخدم ساعات المذاكرة والنوم والحضور في نماذج K-Means و Regression</p>
            </div>
          </div>

          <form id="habits-form">
            <div class="form-grid-2">
              <div class="field">
                <label for="hab-daily-hours">ساعات المذاكرة اليومية</label>
                <input type="number" id="hab-daily-hours" min="0.5" max="6" step="0.5" value="${h.dailyStudyHours}" required />
                <span class="field-hint">≈ ${round1(h.dailyStudyHours * 6)} ساعة / أسبوع (على 6 أيام)</span>
              </div>
              <div class="field">
                <label for="hab-sleep">متوسط ساعات النوم يومياً</label>
                <input type="number" id="hab-sleep" min="4" max="10" step="0.5" value="${h.sleepHours}" required />
                <span class="field-hint">النوم المتوازن (7–8 س) يرفع الدرجة المتوقعة</span>
              </div>
            </div>

            <div class="field">
              <label for="hab-attendance">نسبة الحضور في المحاضرات (%)</label>
              <input type="range" id="hab-attendance" min="45" max="100" step="1" value="${h.attendance}" />
              <div style="display:flex;justify-content:space-between;font-size:0.82rem;color:var(--ink-secondary)">
                <span>45%</span>
                <strong id="hab-att-val" class="tabular-nums">${h.attendance}%</strong>
                <span>100%</span>
              </div>
            </div>

            <div class="form-grid-2">
              <div class="field">
                <label for="hab-focus">وقت التركيز المفضّل</label>
                <select id="hab-focus">${focusOptions}</select>
                <span class="field-hint">يُستخدم في محرك القواعد فقط</span>
              </div>
              <div class="field">
                <label for="hab-rest">يوم الراحة الأسبوعي</label>
                <select id="hab-rest">${restOptions}</select>
              </div>
            </div>

            <button type="submit" class="btn btn-primary btn-block">حفظ العادات وإعادة التحليل</button>
          </form>
        </div>
      </div>
    `;

    const attRange = document.getElementById("hab-attendance");
    const attVal = document.getElementById("hab-att-val");
    attRange.addEventListener("input", () => {
      attVal.textContent = attRange.value + "%";
    });

    document.getElementById("habits-form").addEventListener("submit", (e) => {
      e.preventDefault();
      user.habits.dailyStudyHours = clamp(parseFloat(document.getElementById("hab-daily-hours").value) || 2, 0.5, 6);
      user.habits.sleepHours = clamp(parseFloat(document.getElementById("hab-sleep").value) || 7, 4, 10);
      user.habits.attendance = clamp(parseInt(attRange.value, 10) || 80, 45, 100);
      user.habits.focusWindow = document.getElementById("hab-focus").value;
      user.habits.restDay = document.getElementById("hab-rest").value;
      saveState();
      renderCurrentView();
      showToast("تم حفظ عادات المذاكرة وإعادة حساب النماذج وجدول الأسبوع!", "success");
    });

    document.getElementById("btn-add-subject").addEventListener("click", () => openSubjectModal(null));

    el.querySelectorAll("[data-edit-sub]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sub = user.subjects.find((x) => x.id === btn.dataset.editSub);
        if (sub) openSubjectModal(sub);
      });
    });

    el.querySelectorAll("[data-del-sub]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (user.subjects.length <= 1) {
          showToast("يجب أن تبقى مادة واحدة على الأقل في خطتك.", "accent");
          return;
        }
        const sub = user.subjects.find((x) => x.id === btn.dataset.delSub);
        user.subjects = user.subjects.filter((x) => x.id !== btn.dataset.delSub);
        saveState();
        renderCurrentView();
        showToast(`تم حذف مادة «${sub ? sub.name : ""}».`);
      });
    });
  }

  // ===== 4. صفحة الكويز الأسبوعي =====
  function renderQuizView(user, analysis) {
    const el = document.getElementById("view-quiz");

    // إذا كان هناك كويز نشط قيد الحل أو عرض النتيجة
    if (activeQuiz) {
      if (activeQuiz.finished) {
        renderQuizSummary(el, user);
      } else {
        renderQuizQuestion(el);
      }
      return;
    }

    const cardsHtml = analysis.subjectAnalyses
      .map((s) => {
        const pal = paletteInfo(s.color);
        const qKey = s.quizKey || QuizBank.inferQuizKey(s.name);
        const baseCount = (QuizBank[qKey] && QuizBank[qKey].questions.length) || 0;
        const customCount = (state.customQuestions[qKey] || []).length;
        const totalBank = baseCount + customCount;
        const lastQuizHtml =
          s.quiz !== null
            ? `<span class="status-tag ${s.quiz <= 50 ? "tag-high" : s.quiz >= 80 ? "tag-safe" : "tag-medium"} tabular-nums">آخر نتيجة: ${s.quiz}%</span>`
            : `<span class="status-tag tag-neutral">لم يُحل بعد</span>`;

        return `
          <div class="quiz-subject-card">
            <div class="quiz-card-top">
              <div>
                <span class="subject-cell" style="font-size:1.05rem">
                  <i class="subject-swatch" style="background:${pal.hex};width:12px;height:12px"></i>
                  <span>${escapeHtml(s.name)}</span>
                </span>
                <p style="margin:4px 0 0;font-size:0.82rem;color:var(--ink-muted)">قياس سريع للفهم • 5 أسئلة عشوائية اختيار من متعدد</p>
              </div>
              ${lastQuizHtml}
            </div>
            <div class="quiz-card-stats">
              <span>حجم البنك: <strong class="tabular-nums">${totalBank} سؤالاً</strong></span>
              <span>الدرجة المتوقعة: <strong class="tabular-nums">${s.predicted}%</strong></span>
              <span>الحالة: <strong>${escapeHtml(s.riskLabel)}</strong></span>
            </div>
            <div style="margin-top:auto;display:flex;gap:8px;flex-wrap:wrap">
              <button type="button" class="btn btn-primary btn-sm" data-start-quiz="${s.id}">ابدأ كويز الأسبوع (5 أسئلة)</button>
            </div>
          </div>
        `;
      })
      .join("");

    el.innerHTML = `
      <div class="notice-strip">
        <p>
          <strong>كيف يؤثر الكويز على جدولك؟</strong>
          الكويز قياس سريع لفهمك وليس امتحاناً رسمياً. إذا حصلت على <strong>50% أو أقل</strong> يزيد محرك القواعد وقت المادة الأسبوع القادم، وإذا حصلت على <strong>85% أو أكثر</strong> يقلل وقتها لصالح مواد أخرى أضعف.
        </p>
        <button type="button" id="btn-open-q-modal" class="btn btn-secondary btn-sm">+ إضافة سؤال للبنك</button>
      </div>
      <div class="quiz-subject-grid">${cardsHtml}</div>
    `;

    el.querySelectorAll("[data-start-quiz]").forEach((btn) => {
      btn.addEventListener("click", () => startQuizForSubject(user, btn.dataset.startQuiz));
    });

    document.getElementById("btn-open-q-modal").addEventListener("click", openQuestionModal);
  }

  function startQuizForSubject(user, subjectId) {
    const sub = user.subjects.find((s) => s.id === subjectId);
    if (!sub) return;
    const quizKey = sub.quizKey || QuizBank.inferQuizKey(sub.name);
    const custom = state.customQuestions[quizKey] || [];
    const questions = QuizBank.pickRandomQuiz(quizKey, custom, 5);
    activeQuiz = {
      subjectId: sub.id,
      quizKey,
      subjectName: sub.name,
      questions,
      index: 0,
      selected: null,
      revealed: false,
      answers: [],
      finished: false,
      impactMessage: ""
    };
    switchView("quiz");
  }

  function renderQuizQuestion(el) {
    const q = activeQuiz.questions[activeQuiz.index];
    const total = activeQuiz.questions.length;
    const pct = Math.round(((activeQuiz.index + (activeQuiz.revealed ? 1 : 0)) / total) * 100);
    const letters = ["أ", "ب", "ج", "د"];

    const optsHtml = q.options
      .map((opt, idx) => {
        let cls = "";
        if (activeQuiz.revealed) {
          if (idx === q.correctIndex) cls = "correct";
          else if (idx === activeQuiz.selected && idx !== q.correctIndex) cls = "wrong";
        } else if (activeQuiz.selected === idx) {
          cls = "selected";
        }
        return `
          <button type="button" class="quiz-option ${cls}" data-pick-opt="${idx}" ${activeQuiz.revealed ? "disabled" : ""}>
            <span class="opt-letter">${letters[idx]}</span>
            <span>${escapeHtml(opt)}</span>
          </button>
        `;
      })
      .join("");

    el.innerHTML = `
      <div class="quiz-runner card">
        <div class="quiz-progress-head">
          <strong>${escapeHtml(activeQuiz.subjectName)}</strong>
          <span class="tabular-nums">سؤال ${activeQuiz.index + 1} من ${total}</span>
        </div>
        <div class="quiz-progress-bar"><div style="width:${pct}%"></div></div>

        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <span class="status-tag tag-primary">${escapeHtml(q.topic)}</span>
          <span class="status-tag tag-neutral">الصعوبة: ${escapeHtml(q.difficulty)}</span>
        </div>

        <h2 class="quiz-question-text">${escapeHtml(q.question)}</h2>

        <div class="quiz-options">${optsHtml}</div>

        ${
          activeQuiz.revealed
            ? `
          <div class="quiz-explanation">
            <strong>${activeQuiz.selected === q.correctIndex ? "إجابة صحيحة!" : "إجابة غير صحيحة:"}</strong>
            ${escapeHtml(q.explanation || "تم التحقق من الإجابة الصحيحة.")}
          </div>
        `
            : ""
        }

        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:20px;gap:10px;flex-wrap:wrap">
          <button type="button" id="btn-quit-quiz" class="btn btn-ghost btn-sm" style="padding-right:4px">إلغاء الكويز</button>
          ${
            !activeQuiz.revealed
              ? `<button type="button" id="btn-check-answer" class="btn btn-primary" ${activeQuiz.selected === null ? "disabled" : ""}>تأكيد الإجابة</button>`
              : `<button type="button" id="btn-next-q" class="btn btn-primary">${activeQuiz.index + 1 < total ? "السؤال التالي" : "عرض النتيجة وتعديل الخطة"}</button>`
          }
        </div>
      </div>
    `;

    el.querySelectorAll("[data-pick-opt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeQuiz.selected = parseInt(btn.dataset.pickOpt, 10);
        renderQuizQuestion(el);
      });
    });

    document.getElementById("btn-quit-quiz").addEventListener("click", () => {
      activeQuiz = null;
      renderCurrentView();
    });

    const checkBtn = document.getElementById("btn-check-answer");
    if (checkBtn) {
      checkBtn.addEventListener("click", () => {
        if (activeQuiz.selected === null) return;
        activeQuiz.revealed = true;
        activeQuiz.answers.push({
          questionId: q.id,
          topic: q.topic,
          chosen: activeQuiz.selected,
          correct: q.correctIndex,
          isCorrect: activeQuiz.selected === q.correctIndex
        });
        renderQuizQuestion(el);
      });
    }

    const nextBtn = document.getElementById("btn-next-q");
    if (nextBtn) {
      nextBtn.addEventListener("click", () => {
        if (activeQuiz.index + 1 < total) {
          activeQuiz.index++;
          activeQuiz.selected = null;
          activeQuiz.revealed = false;
          renderQuizQuestion(el);
        } else {
          finalizeQuiz();
        }
      });
    }
  }

  function finalizeQuiz() {
    const user = getActiveUser();
    const correctCount = activeQuiz.answers.filter((a) => a.isCorrect).length;
    const total = activeQuiz.questions.length;
    const pct = Math.round((correctCount / total) * 100);

    const sub = user.subjects.find((s) => s.id === activeQuiz.subjectId);
    let impact = "";
    let logType = "quiz";

    if (sub) {
      sub.lastQuizScore = pct;
      const latestW = user.weeklyHistory[user.weeklyHistory.length - 1];
      if (latestW) {
        if (!latestW.quizScores) latestW.quizScores = {};
        latestW.quizScores[sub.id] = pct;
      }

      if (pct <= 50) {
        impact = `حصلت على ${pct}% (${correctCount} من ${total}). قام محرك القواعد بزيادة أولوية وساعات «${sub.name}» في جدول الأسبوع القادم.`;
        logType = "boost";
      } else if (pct >= 85) {
        impact = `ممتاز! حصلت على ${pct}% (${correctCount} من ${total}). قام محرك القواعد بتخفيف ساعات «${sub.name}» لصالح مواد أخرى تحتاج تركيزاً أكبر.`;
        logType = "reduce";
      } else {
        impact = `أداء جيد (${pct}% — ${correctCount} من ${total}). احتفظ النظام بتخصيص متوازن لمادة «${sub.name}» مع متابعة المواضيع التي أخطأت فيها.`;
      }

      user.adjustmentLog.unshift({
        id: "log-q-" + Date.now(),
        date: `الأسبوع ${user.weeklyHistory.length}`,
        subject: sub.name,
        type: logType,
        text: `نتيجة الكويز القصير: ${correctCount}/${total} (${pct}%). ${
          pct <= 50
            ? "تمت زيادة ساعات المادة الأسبوع القادم."
            : pct >= 85
            ? "تم تقليل ساعاتها وإتاحتها لمواد أضعف."
            : "تم الإبقاء على وتيرة المذاكرة الحالية."
        }`
      });
    }

    activeQuiz.finished = true;
    activeQuiz.correctCount = correctCount;
    activeQuiz.pct = pct;
    activeQuiz.impactMessage = impact;
    saveState();
    renderQuizSummary(document.getElementById("view-quiz"), user);
    showToast(`تم تسجيل نتيجة الكويز (${pct}%) وتحديث جدول الأسبوع!`, pct >= 80 ? "success" : "accent");
  }

  function renderQuizSummary(el) {
    const pct = activeQuiz.pct;
    const total = activeQuiz.questions.length;
    const color = pct >= 80 ? "var(--success)" : pct <= 50 ? "var(--accent)" : "var(--primary)";
    const bg = pct >= 80 ? "var(--success-soft)" : pct <= 50 ? "var(--accent-soft)" : "var(--primary-soft)";

    const reviewHtml = activeQuiz.answers
      .map(
        (a, i) => `
        <div class="timeline-item">
          <i class="timeline-dot ${a.isCorrect ? "reduce" : "boost"}"></i>
          <div class="timeline-content">
            <div class="timeline-meta">
              <strong>سؤال ${i + 1}: ${escapeHtml(a.topic)}</strong>
              <span>${a.isCorrect ? "صحيحة" : "تحتاج مراجعة"}</span>
            </div>
            <p>${escapeHtml(activeQuiz.questions[i].question)}</p>
          </div>
        </div>
      `
      )
      .join("");

    el.innerHTML = `
      <div class="quiz-runner card">
        <div class="quiz-result-score">
          <div class="score-circle" style="border-color:${color};background:${bg}">
            <strong class="tabular-nums" style="color:${color}">${pct}%</strong>
            <span class="tabular-nums">${activeQuiz.correctCount} من ${total}</span>
          </div>
          <h2 style="margin:0 0 4px">انتهى كويز ${escapeHtml(activeQuiz.subjectName)}</h2>
          <p style="margin:0;color:var(--ink-muted);font-size:0.9rem">تم حفظ النتيجة وتحديث خطتك الأسبوعية فوراً</p>
        </div>

        <div class="quiz-impact-box">
          <strong>أثر النتيجة على خطة الأسبوع:</strong> ${escapeHtml(activeQuiz.impactMessage)}
        </div>

        <h3 style="margin:0 0 10px;font-size:0.98rem">ملخص الإجابات</h3>
        <div class="timeline">${reviewHtml}</div>

        <div style="display:flex;gap:10px;justify-content:center;margin-top:22px;flex-wrap:wrap">
          <button type="button" id="btn-see-updated-schedule" class="btn btn-primary">مشاهدة الجدول بعد التعديل</button>
          <button type="button" id="btn-back-quizzes" class="btn btn-secondary">العودة لقائمة الكويزات</button>
        </div>
      </div>
    `;

    document.getElementById("btn-see-updated-schedule").addEventListener("click", () => {
      activeQuiz = null;
      switchView("schedule");
    });

    document.getElementById("btn-back-quizzes").addEventListener("click", () => {
      activeQuiz = null;
      renderCurrentView();
    });
  }

  // ===== 5. صفحة التقدّم والرسوم البيانية =====
  function renderProgressView(user, analysis) {
    const el = document.getElementById("view-progress");
    const subOptions = user.subjects
      .map((s) => `<option value="${s.id}">${escapeHtml(s.name)} (المتوقع: ${analysis.subjectAnalyses.find((x) => x.id === s.id)?.predicted ?? s.prevGrade}%)</option>`)
      .join("");

    const logsHtml = (user.adjustmentLog || [])
      .slice(0, 10)
      .map(
        (log) => `
        <div class="timeline-item">
          <i class="timeline-dot ${escapeHtml(log.type || "")}"></i>
          <div class="timeline-content">
            <div class="timeline-meta">
              <strong>${escapeHtml(log.subject)}</strong>
              <span>• ${escapeHtml(log.date)}</span>
            </div>
            <p>${escapeHtml(log.text)}</p>
          </div>
        </div>
      `
      )
      .join("");

    el.innerHTML = `
      <div class="grid-equal-2">
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">الدرجة المتوقعة مقابل الفعلية</h2>
              <p class="card-subtitle">مقارنة مخرجات نموذج الانحدار بأدائك الفعلي الحالي</p>
            </div>
          </div>
          <div id="expected-actual-chart"></div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">منحنى التقدّم عبر الأسابيع</h2>
              <p class="card-subtitle">تابع تطوّر مستواك مع كل تحديث أو كويز جديد</p>
            </div>
            <div class="segmented-toggle">
              <button type="button" class="${trendMetric === "grades" ? "active" : ""}" data-trend="grades">الدرجات</button>
              <button type="button" class="${trendMetric === "quiz" ? "active" : ""}" data-trend="quiz">الكويزات</button>
            </div>
          </div>
          <div id="progress-trend-chart"></div>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">سجل التعديلات الأسبوعية لمحرك القواعد</h2>
              <p class="card-subtitle">كيف غيّر النظام ساعات المذاكرة استجابةً لتقدّمك</p>
            </div>
          </div>
          <div class="timeline">${logsHtml || `<p class="chart-empty">لا توجد تعديلات مسجّلة بعد.</p>`}</div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">تسجيل تقدّم الأسبوع الجديد</h2>
              <p class="card-subtitle">أدخل درجتك الجديدة وسيقارنها النظام بالمتوقع ويعدّل خطتك</p>
            </div>
          </div>
          <form id="weekly-update-form">
            <div class="field">
              <label for="upd-subject">المادة</label>
              <select id="upd-subject">${subOptions}</select>
            </div>
            <div class="form-grid-2">
              <div class="field">
                <label for="upd-grade">الدرجة الفعلية الجديدة (%)</label>
                <input type="number" id="upd-grade" min="0" max="100" value="72" required />
              </div>
              <div class="field">
                <label for="upd-rating">تقييمك الذاتي الآن (1-5)</label>
                <select id="upd-rating">
                  <option value="1">1 — ضعيف جداً</option>
                  <option value="2">2 — ضعيف</option>
                  <option value="3" selected>3 — متوسط</option>
                  <option value="4">4 — جيد</option>
                  <option value="5">5 — ممتاز</option>
                </select>
              </div>
            </div>
            <div class="field">
              <label for="upd-note">ملاحظة اختيارية</label>
              <input type="text" id="upd-note" placeholder="مثال: أنهيت شابتر الاحتمالات وحليت تمارين" />
            </div>
            <button type="submit" class="btn btn-primary btn-block">تسجيل الأسبوع وتعديل الجدول</button>
          </form>
        </div>
      </div>
    `;

    Charts.renderExpectedVsActualChart(document.getElementById("expected-actual-chart"), analysis.subjectAnalyses);
    Charts.renderProgressTrendChart(document.getElementById("progress-trend-chart"), user.weeklyHistory, user.subjects, trendMetric);

    el.querySelectorAll("[data-trend]").forEach((btn) => {
      btn.addEventListener("click", () => {
        trendMetric = btn.dataset.trend;
        renderProgressView(user, analysis);
      });
    });

    document.getElementById("weekly-update-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const subId = document.getElementById("upd-subject").value;
      const newGrade = clamp(parseInt(document.getElementById("upd-grade").value, 10) || 0, 0, 100);
      const newRating = clamp(parseInt(document.getElementById("upd-rating").value, 10) || 3, 1, 5);
      const note = document.getElementById("upd-note").value.trim();

      const sa = analysis.subjectAnalyses.find((x) => x.id === subId);
      const sub = user.subjects.find((x) => x.id === subId);
      if (!sub || !sa) return;

      const oldActual = sub.currentActual ?? sub.prevGrade;
      const diffFromPred = newGrade - sa.predicted;

      sub.currentActual = newGrade;
      sub.selfRating = newRating;

      const nextWeekNum = user.weeklyHistory.length + 1;
      const gradesMap = {};
      const predMap = {};
      const quizMap = {};
      const ratingMap = {};
      user.subjects.forEach((s) => {
        gradesMap[s.id] = s.currentActual ?? s.prevGrade;
        const foundSa = analysis.subjectAnalyses.find((x) => x.id === s.id);
        predMap[s.id] = foundSa ? foundSa.predicted : s.prevGrade;
        if (typeof s.lastQuizScore === "number") quizMap[s.id] = s.lastQuizScore;
        ratingMap[s.id] = s.selfRating;
      });

      user.weeklyHistory.push({
        week: nextWeekNum,
        label: `الأسبوع ${nextWeekNum}`,
        grades: gradesMap,
        predicted: predMap,
        quizScores: quizMap,
        selfRatings: ratingMap,
        note: note || `تحديث درجة ${sub.name} إلى ${newGrade}%`
      });

      let logType = "boost";
      let decision = "";
      if (newGrade > oldActual + 4 || diffFromPred >= 4) {
        logType = "reduce";
        decision = `تحسنت «${sub.name}» من ${oldActual}% إلى ${newGrade}% (${diffFromPred >= 0 ? `أعلى من المتوقع بـ ${diffFromPred}` : `فارق ${diffFromPred}`}). أعاد النظام توزيع جزء من وقتها لصالح مواد أخرى.`;
      } else if (diffFromPred < -4 || newGrade < oldActual) {
        logType = "boost";
        decision = `درجة «${sub.name}» (${newGrade}%) أقل من المتوقع (${sa.predicted}%). زاد النظام أولويتها ووقتها في جدول الأسبوع القادم.`;
      } else {
        logType = "quiz";
        decision = `تطابق أداء «${sub.name}» (${newGrade}%) مع التوقع (${sa.predicted}%). استمرت الخطة بوتيرة ثابتة.`;
      }

      user.adjustmentLog.unshift({
        id: "log-w-" + Date.now(),
        date: `الأسبوع ${nextWeekNum}`,
        subject: sub.name,
        type: logType,
        text: note ? `${decision} (${note})` : decision
      });

      saveState();
      renderCurrentView();
      showToast(`تم تسجيل الأسبوع ${nextWeekNum} وتعديل جدول المذاكرة!`, "success");
    });
  }

  // ===== 6. صفحة البيانات والنماذج =====
  function renderModelsView(user) {
    const el = document.getElementById("view-models");
    const c = regressionModel.coefficients;

    const dsRows = OPEN_DATASETS.map(
      (ds) => `
      <tr>
        <td><strong>${escapeHtml(ds.name)}</strong></td>
        <td><span class="status-tag tag-primary">${escapeHtml(ds.source)}</span></td>
        <td class="tabular-nums">${escapeHtml(ds.size)}</td>
        <td>${escapeHtml(ds.usage)}</td>
      </tr>
    `
    ).join("");

    const centroidsRows = kmeansModel.centroids
      .map(
        (cen) => `
      <tr>
        <td><span class="status-tag" style="background:${cen.profile.badgeBg};color:${cen.profile.badgeColor}">${escapeHtml(cen.profile.label)}</span></td>
        <td class="tabular-nums">${cen.count}</td>
        <td class="tabular-nums">${cen.raw.studyHours} س</td>
        <td class="tabular-nums">${cen.raw.sleepHours} س</td>
        <td class="tabular-nums">${cen.raw.attendance}%</td>
        <td class="tabular-nums">${cen.raw.prevGrade}%</td>
      </tr>
    `
      )
      .join("");

    const roadmapHtml = ROADMAP.map(
      (r) => `
      <div class="roadmap-row">
        <span class="roadmap-week tabular-nums">أسبوع ${escapeHtml(r.weeks)}</span>
        <span>${escapeHtml(r.phase)}</span>
      </div>
    `
    ).join("");

    const limitsHtml = LIMITATIONS.map((l) => `<li>${escapeHtml(l)}</li>`).join("");

    el.innerHTML = `
      <div class="notice-strip">
        <p>
          <strong>ملاحظة شفافية علمية:</strong>
          النماذج أدناه تعمل فعلياً داخل المتصفح (خوارزمية K-Means حقيقية + انحدار خطي متعدد OLS مع تقسيم تدريب/اختبار 80/20)، ومدرَّبة على <strong>${kmeansModel.datasetSize} سجلاً محاكياً</strong> لتوزيعات الداتا المفتوحة المذكورة في وصف المشروع لإثبات الفكرة.
        </p>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" id="btn-export-json" class="btn btn-secondary btn-sm">تصدير بياناتي (JSON)</button>
          <button type="button" id="btn-reset-demo" class="btn btn-danger-ghost btn-sm">استعادة مثال أحمد</button>
        </div>
      </div>

      <div class="grid-equal-2">
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">نموذج التنبؤ (Multiple Linear Regression)</h2>
              <p class="card-subtitle">يتوقع الدرجة النهائية بدون أعمدة G1/G2 لمنع تسرّب البيانات</p>
            </div>
          </div>
          <div class="metric-row">
            <div class="metric-chip"><span>معامل التحديد R²</span><strong class="tabular-nums">${regressionModel.r2}</strong></div>
            <div class="metric-chip"><span>الخطأ المطلق MAE</span><strong class="tabular-nums">${regressionModel.mae}</strong></div>
            <div class="metric-chip"><span>جذر الخطأ RMSE</span><strong class="tabular-nums">${regressionModel.rmse}</strong></div>
            <div class="metric-chip"><span>حجم الاختبار</span><strong class="tabular-nums">${regressionModel.testSize}</strong></div>
          </div>
          <div style="background:var(--surface-tint);border:1px solid var(--border);border-radius:var(--radius-sm);padding:12px 14px;font-size:0.84rem;direction:ltr;text-align:left;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--ink)">
            ŷ = ${regressionModel.intercept} + (${c.prevGrade})·prevGrade + (${c.studyHours})·studyHours + (${c.attendance})·attendance + (${c.sleepHours})·sleepHours
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">نموذج التجميع (K-Means Clustering)</h2>
              <p class="card-subtitle">تطبيع Z-score وتهيئة k-means++ على الميزات المتاحة فقط</p>
            </div>
          </div>
          <div class="metric-row">
            <div class="metric-chip"><span>عدد المجموعات K</span><strong class="tabular-nums">${kmeansModel.k}</strong></div>
            <div class="metric-chip"><span>عدد الدورات</span><strong class="tabular-nums">${kmeansModel.iterations}</strong></div>
            <div class="metric-chip"><span>Inertia</span><strong class="tabular-nums">${kmeansModel.inertia}</strong></div>
            <div class="metric-chip"><span>عدد الطلاب</span><strong class="tabular-nums">${kmeansModel.datasetSize}</strong></div>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr><th>النمط</th><th>العدد</th><th>المذاكرة</th><th>النوم</th><th>الحضور</th><th>الدرجة</th></tr>
              </thead>
              <tbody>${centroidsRows}</tbody>
            </table>
          </div>
        </div>
      </div>

      <div class="card" style="margin-bottom:20px">
        <div class="card-header">
          <div>
            <h2 class="card-title">مصادر الداتا المفتوحة (بدون استبيان)</h2>
            <p class="card-subtitle">مجموعات البيانات المرجعية المعتمدة في تصميم المشروع</p>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>الداتا سيت</th><th>المصدر</th><th>الحجم</th><th>الاستخدام في المشروع</th></tr>
            </thead>
            <tbody>${dsRows}</tbody>
          </table>
        </div>
      </div>

      <div class="grid-equal-2">
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">حدود المشروع</h2>
              <p class="card-subtitle">نقاط منهجية يجب ذكرها بوضوح عند تقييم النتائج</p>
            </div>
          </div>
          <ul class="limitation-list">${limitsHtml}</ul>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">خطة التنفيذ (14 أسبوعاً)</h2>
              <p class="card-subtitle">توزيع مراحل العمل لفريق المشروع</p>
            </div>
          </div>
          <div class="roadmap-list">${roadmapHtml}</div>
        </div>
      </div>
    `;

    document.getElementById("btn-export-json").addEventListener("click", () => {
      const payload = JSON.stringify({ user, analysis: analyzeStudent(user) }, null, 2);
      const blob = new Blob([payload], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `study-plan-${user.id}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast("تم تصدير بيانات خطتك كملف JSON.", "success");
    });

    document.getElementById("btn-reset-demo").addEventListener("click", () => {
      const demo = createDemoUser();
      state.users[demo.email] = demo;
      state.activeEmail = demo.email;
      state.completedSessions[demo.email] = {};
      saveState();
      activeQuiz = null;
      renderCurrentView();
      showToast("تمت استعادة بيانات مثال أحمد الافتراضية.", "success");
    });
  }

  // ===== النوافذ المنبثقة (إضافة مادة / سؤال) =====
  function renderModalPickers() {
    const ratingWrap = document.getElementById("sub-rating-picker");
    ratingWrap.innerHTML = [1, 2, 3, 4, 5]
      .map((n) => `<button type="button" class="rating-btn ${modalRating === n ? "active" : ""}" data-mrating="${n}">${n}</button>`)
      .join("");
    ratingWrap.querySelectorAll("[data-mrating]").forEach((btn) => {
      btn.addEventListener("click", () => {
        modalRating = parseInt(btn.dataset.mrating, 10);
        renderModalPickers();
      });
    });

    const colorWrap = document.getElementById("sub-color-picker");
    colorWrap.innerHTML = SUBJECT_PALETTE.map(
      (p) => `<button type="button" class="color-choice ${modalColor === p.key ? "active" : ""}" style="background:${p.hex}" data-mcolor="${p.key}" title="${escapeHtml(p.label)}" aria-label="${escapeHtml(p.label)}"></button>`
    ).join("");
    colorWrap.querySelectorAll("[data-mcolor]").forEach((btn) => {
      btn.addEventListener("click", () => {
        modalColor = btn.dataset.mcolor;
        renderModalPickers();
      });
    });
  }

  function openSubjectModal(existing) {
    const modal = document.getElementById("subject-modal");
    document.getElementById("subject-modal-title").textContent = existing ? "تعديل مادة دراسية" : "إضافة مادة دراسية";
    document.getElementById("sub-edit-id").value = existing ? existing.id : "";
    document.getElementById("sub-name").value = existing ? existing.name : "";
    document.getElementById("sub-prev-grade").value = existing ? existing.prevGrade : 65;
    document.getElementById("sub-quiz-key").value = existing ? (existing.quizKey || QuizBank.inferQuizKey(existing.name)) : "stats";
    modalRating = existing ? existing.selfRating : 3;
    modalColor = existing ? existing.color : SUBJECT_PALETTE[Math.floor(Math.random() * SUBJECT_PALETTE.length)].key;
    renderModalPickers();
    modal.classList.remove("hidden");
  }

  function closeSubjectModal() {
    document.getElementById("subject-modal").classList.add("hidden");
  }

  function openQuestionModal() {
    document.getElementById("question-form").reset();
    document.getElementById("question-modal").classList.remove("hidden");
  }

  function closeQuestionModal() {
    document.getElementById("question-modal").classList.add("hidden");
  }

  function bindQuickNavAndActions(root, user) {
    root.querySelectorAll("[data-goto]").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.goto));
    });
    root.querySelectorAll("[data-action='start-quiz-for']").forEach((btn) => {
      btn.addEventListener("click", () => startQuizForSubject(user, btn.dataset.subId));
    });
  }

  // ===== التهيئة الأولية وربط الأحداث =====
  function init() {
    setupAuth();

    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeQuiz = null;
        switchView(btn.dataset.view);
      });
    });

    document.getElementById("btn-logout").addEventListener("click", logout);

    document.getElementById("btn-quick-quiz").addEventListener("click", () => {
      const user = getActiveUser();
      if (!user || user.subjects.length === 0) return;
      const analysis = analyzeStudent(user);
      const target = analysis.atRiskSubject || user.subjects[0];
      startQuizForSubject(user, target.id);
    });

    // قائمة الجوال
    const sidebar = document.getElementById("sidebar");
    const backdrop = document.getElementById("sidebar-backdrop");
    document.getElementById("btn-mobile-menu").addEventListener("click", () => {
      sidebar.classList.toggle("open");
      backdrop.classList.toggle("open");
    });
    backdrop.addEventListener("click", () => {
      sidebar.classList.remove("open");
      backdrop.classList.remove("open");
    });

    // مودال المواد
    document.getElementById("btn-close-subject-modal").addEventListener("click", closeSubjectModal);
    document.getElementById("btn-cancel-subject").addEventListener("click", closeSubjectModal);
    document.getElementById("subject-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const user = getActiveUser();
      if (!user) return;
      const editId = document.getElementById("sub-edit-id").value;
      const name = document.getElementById("sub-name").value.trim();
      const prevGrade = clamp(parseInt(document.getElementById("sub-prev-grade").value, 10) || 60, 0, 100);
      const quizKey = document.getElementById("sub-quiz-key").value;

      if (editId) {
        const sub = user.subjects.find((x) => x.id === editId);
        if (sub) {
          sub.name = name;
          sub.prevGrade = prevGrade;
          sub.currentActual = prevGrade;
          sub.quizKey = quizKey;
          sub.selfRating = modalRating;
          sub.color = modalColor;
        }
        showToast(`تم تحديث مادة «${name}» وإعادة التحليل!`, "success");
      } else {
        user.subjects.push({
          id: "sub-" + Date.now(),
          name,
          quizKey,
          color: modalColor,
          prevGrade,
          currentActual: prevGrade,
          selfRating: modalRating,
          lastQuizScore: null
        });
        showToast(`تمت إضافة مادة «${name}» وتحديث الجدول!`, "success");
      }
      saveState();
      closeSubjectModal();
      renderCurrentView();
    });

    // مودال إضافة سؤال
    document.getElementById("btn-close-q-modal").addEventListener("click", closeQuestionModal);
    document.getElementById("btn-cancel-q").addEventListener("click", closeQuestionModal);
    document.getElementById("question-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const subj = document.getElementById("q-subject").value;
      const newQ = {
        id: "cust-" + Date.now(),
        topic: document.getElementById("q-topic").value.trim(),
        difficulty: document.getElementById("q-diff").value,
        question: document.getElementById("q-text").value.trim(),
        options: [
          document.getElementById("q-opt-0").value.trim(),
          document.getElementById("q-opt-1").value.trim(),
          document.getElementById("q-opt-2").value.trim(),
          document.getElementById("q-opt-3").value.trim()
        ],
        correctIndex: parseInt(document.getElementById("q-correct").value, 10),
        explanation: document.getElementById("q-expl").value.trim() || "سؤال مضاف من بنك الطالب/الفريق."
      };
      if (!state.customQuestions[subj]) state.customQuestions[subj] = [];
      state.customQuestions[subj].push(newQ);
      saveState();
      closeQuestionModal();
      renderCurrentView();
      showToast("تمت إضافة السؤال الجديد إلى بنك الكويز!", "success");
    });

    // فتح التطبيق تلقائياً إذا كان هناك مستخدم مسجّل، أو عرض شاشة الدخول
    if (getActiveUser()) {
      enterApp("results");
    }
  }

  init();
})();
