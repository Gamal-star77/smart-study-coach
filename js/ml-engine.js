/**
 * محرك علوم البيانات داخل المتصفح لموقع "مدرّب المذاكرة الذكي"
 * يضم 3 مكونات حقيقية:
 * 1) نموذج التجميع K-Means (مع تطبيع Z-score وتهيئة k-means++ بدون بيانات وقت التركيز)
 * 2) نموذج التنبؤ Multiple Linear Regression (OLS + تسوية Ridge خفيفة مع تقييم 80/20 وبدون G1/G2)
 * 3) محرك القواعد Rule Engine لتوليد جدول الأسبوع وتعديله حسب الأداء الفعلي والكويز والتقييم الذاتي
 */

window.MLEngine = (function () {
  const { TRAINING_DATASET, DAYS, FOCUS_WINDOWS, CLUSTER_PROFILES, clamp, round1 } = window.AppData;

  const FEATURES = ["studyHours", "sleepHours", "attendance", "prevGrade"];

  function computeStats(rows, keys) {
    const stats = {};
    keys.forEach((k) => {
      const vals = rows.map((r) => r[k]);
      const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
      const variance = vals.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / vals.length;
      stats[k] = { mean, std: Math.sqrt(variance) || 1 };
    });
    return stats;
  }

  function normalizeRow(row, stats, keys) {
    return keys.map((k) => (row[k] - stats[k].mean) / stats[k].std);
  }

  function denormalizePoint(vec, stats, keys) {
    const obj = {};
    keys.forEach((k, i) => {
      obj[k] = vec[i] * stats[k].std + stats[k].mean;
    });
    return obj;
  }

  function sqDist(a, b) {
    let s = 0;
    for (let i = 0; i < a.length; i++) {
      const d = a[i] - b[i];
      s += d * d;
    }
    return s;
  }

  // ===== 1. نموذج التجميع K-Means (حقيقي من الصفر) =====
  function trainKMeans(rows, k = 4) {
    const stats = computeStats(rows, FEATURES);
    const points = rows.map((r) => normalizeRow(r, stats, FEATURES));

    // تهيئة حتمية بأسلوب k-means++ لأفضل تباعد ابتدائي بين المراكز
    const centroids = [points[0].slice()];
    while (centroids.length < k) {
      let bestIdx = 0;
      let bestDist = -1;
      for (let i = 0; i < points.length; i++) {
        let minD = Infinity;
        for (let c = 0; c < centroids.length; c++) {
          const d = sqDist(points[i], centroids[c]);
          if (d < minD) minD = d;
        }
        if (minD > bestDist) {
          bestDist = minD;
          bestIdx = i;
        }
      }
      centroids.push(points[bestIdx].slice());
    }

    const assignments = new Array(points.length).fill(0);
    let iterations = 0;
    for (let iter = 0; iter < 50; iter++) {
      iterations = iter + 1;
      let changed = false;

      for (let i = 0; i < points.length; i++) {
        let minD = Infinity;
        let bestC = 0;
        for (let c = 0; c < k; c++) {
          const d = sqDist(points[i], centroids[c]);
          if (d < minD) {
            minD = d;
            bestC = c;
          }
        }
        if (assignments[i] !== bestC) {
          assignments[i] = bestC;
          changed = true;
        }
      }

      if (!changed && iter > 0) break;

      const sums = Array.from({ length: k }, () => new Array(FEATURES.length).fill(0));
      const counts = new Array(k).fill(0);
      for (let i = 0; i < points.length; i++) {
        const c = assignments[i];
        counts[c]++;
        for (let j = 0; j < FEATURES.length; j++) sums[c][j] += points[i][j];
      }
      for (let c = 0; c < k; c++) {
        if (counts[c] > 0) {
          for (let j = 0; j < FEATURES.length; j++) {
            centroids[c][j] = sums[c][j] / counts[c];
          }
        }
      }
    }

    // حساب الـ Inertia (مجموع مربعات المسافات إلى المراكز)
    let inertia = 0;
    for (let i = 0; i < points.length; i++) {
      inertia += sqDist(points[i], centroids[assignments[i]]);
    }

    // تسمية المراكز دلالياً حسب خصائصها الحقيقية بعد التقارب
    const centroidSummaries = centroids.map((vec, idx) => {
      const raw = denormalizePoint(vec, stats, FEATURES);
      const count = assignments.filter((a) => a === idx).length;
      return { idx, vec, raw, count };
    });

    // 1) المنتظم: أعلى مجموع (مذاكرة + حضور + درجة سابقة) معياري
    const remaining = [...centroidSummaries];
    remaining.sort((a, b) => (b.vec[0] + b.vec[2] + b.vec[3]) - (a.vec[0] + a.vec[2] + a.vec[3]));
    const consistentC = remaining.shift();

    // 2) المشتت: أقل مجموع (مذاكرة + حضور + درجة سابقة)
    remaining.sort((a, b) => (a.vec[0] + a.vec[2] + a.vec[3]) - (b.vec[0] + b.vec[2] + b.vec[3]));
    const distractedC = remaining.shift();

    // 3) الصباحي مقابل الليلي: المركز الأعلى في ساعات النوم هو الصباحي، والأقل نوماً هو الليلي
    remaining.sort((a, b) => b.raw.sleepHours - a.raw.sleepHours);
    const morningC = remaining.shift();
    const nightC = remaining.shift();

    const clusterMap = {};
    clusterMap[consistentC.idx] = "consistent";
    clusterMap[morningC.idx] = "morning";
    clusterMap[nightC.idx] = "night";
    clusterMap[distractedC.idx] = "distracted";

    const labeledPoints = rows.map((r, i) => ({
      ...r,
      clusterKey: clusterMap[assignments[i]]
    }));

    const labeledCentroids = centroidSummaries.map((c) => ({
      clusterKey: clusterMap[c.idx],
      profile: CLUSTER_PROFILES[clusterMap[c.idx]],
      count: c.count,
      vec: c.vec,
      raw: {
        studyHours: round1(c.raw.studyHours),
        sleepHours: round1(c.raw.sleepHours),
        attendance: Math.round(c.raw.attendance),
        prevGrade: Math.round(c.raw.prevGrade)
      }
    }));

    return {
      stats,
      k,
      iterations,
      inertia: round1(inertia),
      datasetSize: rows.length,
      centroids: labeledCentroids,
      points: labeledPoints,
      predict(studentFeatures) {
        const z = normalizeRow(studentFeatures, stats, FEATURES);
        const distances = labeledCentroids.map((c) => {
          const d = Math.sqrt(sqDist(z, c.vec));
          return {
            clusterKey: c.clusterKey,
            profile: c.profile,
            distance: round1(d),
            centroid: c.raw
          };
        });
        distances.sort((a, b) => a.distance - b.distance);
        return {
          clusterKey: distances[0].clusterKey,
          profile: distances[0].profile,
          distances,
          studentVector: z
        };
      }
    };
  }

  // ===== 2. نموذج التنبؤ Multiple Linear Regression (OLS + Ridge) =====
  function solveLinearSystem(A, b) {
    const n = b.length;
    const M = A.map((row, i) => [...row, b[i]]);

    for (let col = 0; col < n; col++) {
      // اختيار أكبر عنصر محوري (Partial Pivoting) للاستقرار العددي
      let pivotRow = col;
      for (let r = col + 1; r < n; r++) {
        if (Math.abs(M[r][col]) > Math.abs(M[pivotRow][col])) pivotRow = r;
      }
      if (pivotRow !== col) {
        [M[col], M[pivotRow]] = [M[pivotRow], M[col]];
      }

      const pivot = M[col][col] || 1e-12;
      for (let j = col; j <= n; j++) M[col][j] /= pivot;

      for (let r = 0; r < n; r++) {
        if (r === col) continue;
        const factor = M[r][col];
        for (let j = col; j <= n; j++) {
          M[r][j] -= factor * M[col][j];
        }
      }
    }
    return M.map((row) => row[n]);
  }

  function fitOLS(rows, lambda = 0.001) {
    const p = FEATURES.length + 1; // + intercept
    const XtX = Array.from({ length: p }, () => new Array(p).fill(0));
    const Xty = new Array(p).fill(0);

    rows.forEach((r) => {
      const x = [1, r.studyHours, r.sleepHours, r.attendance, r.prevGrade];
      const y = r.finalGrade;
      for (let i = 0; i < p; i++) {
        Xty[i] += x[i] * y;
        for (let j = 0; j < p; j++) {
          XtX[i][j] += x[i] * x[j];
        }
      }
    });

    for (let i = 1; i < p; i++) XtX[i][i] += lambda;
    return solveLinearSystem(XtX, Xty);
  }

  function trainRegression(rows) {
    // تقسيم 80/20 للتدريب والاختبار لقياس الدقة الحقيقية خارج عينة التدريب
    const trainRows = [];
    const testRows = [];
    rows.forEach((r, i) => {
      if (i % 5 === 0) testRows.push(r);
      else trainRows.push(r);
    });

    const testWeights = fitOLS(trainRows);
    const meanTestY = testRows.reduce((s, r) => s + r.finalGrade, 0) / testRows.length;
    let ssRes = 0;
    let ssTot = 0;
    let absErrSum = 0;

    testRows.forEach((r) => {
      const pred =
        testWeights[0] +
        testWeights[1] * r.studyHours +
        testWeights[2] * r.sleepHours +
        testWeights[3] * r.attendance +
        testWeights[4] * r.prevGrade;
      const err = r.finalGrade - pred;
      ssRes += err * err;
      ssTot += Math.pow(r.finalGrade - meanTestY, 2);
      absErrSum += Math.abs(err);
    });

    const r2 = 1 - ssRes / (ssTot || 1);
    const mae = absErrSum / testRows.length;
    const rmse = Math.sqrt(ssRes / testRows.length);

    // إعادة التدريب على كامل البيانات لأفضل أوزان عرض وتنبؤ
    const weights = fitOLS(rows);

    return {
      trainSize: trainRows.length,
      testSize: testRows.length,
      r2: Math.round(r2 * 1000) / 1000,
      mae: round1(mae),
      rmse: round1(rmse),
      intercept: Math.round(weights[0] * 1000) / 1000,
      coefficients: {
        studyHours: Math.round(weights[1] * 1000) / 1000,
        sleepHours: Math.round(weights[2] * 1000) / 1000,
        attendance: Math.round(weights[3] * 1000) / 1000,
        prevGrade: Math.round(weights[4] * 1000) / 1000
      },
      predict({ studyHours, sleepHours, attendance, prevGrade }) {
        const raw =
          weights[0] +
          weights[1] * studyHours +
          weights[2] * sleepHours +
          weights[3] * attendance +
          weights[4] * prevGrade;
        return Math.round(clamp(raw, 30, 100));
      }
    };
  }

  // تدريب النموذجين مرة واحدة عند التحميل
  const kmeansModel = trainKMeans(TRAINING_DATASET, 4);
  const regressionModel = trainRegression(TRAINING_DATASET);

  // ===== 3. تحليل الطالب وتوليد جدول الأسبوع (محرك القواعد) =====
  function analyzeStudent(user) {
    const habits = user.habits;
    const studyDays = DAYS.filter((d) => d.key !== habits.restDay);
    const weeklyHours = round1(clamp(habits.dailyStudyHours * studyDays.length, 4, 36));
    const subjects = user.subjects || [];

    const avgPrevGrade =
      subjects.length > 0
        ? subjects.reduce((s, sub) => s + Number(sub.prevGrade || 0), 0) / subjects.length
        : 70;

    // 1) تشغيل K-Means على الميزات المتاحة فقط (بدون وقت التركيز)
    const clusterResult = kmeansModel.predict({
      studyHours: weeklyHours,
      sleepHours: Number(habits.sleepHours),
      attendance: Number(habits.attendance),
      prevGrade: avgPrevGrade
    });

    // 2) تشغيل Regression لكل مادة
    const subjectAnalyses = subjects.map((sub) => {
      const baseGradeForModel =
        typeof sub.currentActual === "number" ? sub.currentActual : Number(sub.prevGrade);
      const predicted = regressionModel.predict({
        studyHours: weeklyHours,
        sleepHours: Number(habits.sleepHours),
        attendance: Number(habits.attendance),
        prevGrade: baseGradeForModel
      });

      const actual =
        typeof sub.currentActual === "number" ? sub.currentActual : Number(sub.prevGrade);
      const quiz = typeof sub.lastQuizScore === "number" ? sub.lastQuizScore : null;
      const selfRating = Number(sub.selfRating || 3);

      // حساب درجة الخطورة / الأولوية لمحرك القواعد
      let riskScore = 100 - predicted; // كلما قلت الدرجة المتوقعة زادت الخطورة
      riskScore += (5 - selfRating) * 6; // التقييم الذاتي (1-5)
      if (quiz !== null) {
        if (quiz <= 50) riskScore += 18;
        else if (quiz <= 65) riskScore += 8;
        else if (quiz >= 85) riskScore -= 10;
      }
      if (actual < predicted - 4) riskScore += 7; // الأداء الفعلي أقل من المتوقع
      if (actual > predicted + 4) riskScore -= 6; // الأداء الفعلي أعلى من المتوقع

      let riskLevel = "safe";
      let riskLabel = "مطمئن";
      if (riskScore >= 46 || predicted < 66 || (quiz !== null && quiz <= 50)) {
        riskLevel = "high";
        riskLabel = "معرّضة للخطر";
      } else if (riskScore >= 30 || predicted < 76) {
        riskLevel = "medium";
        riskLabel = "تحتاج متابعة";
      }

      // تفصيل تأثير كل عامل داخل نموذج الانحدار
      const contribution = {
        prevGrade: round1(regressionModel.coefficients.prevGrade * baseGradeForModel),
        studyHours: round1(regressionModel.coefficients.studyHours * weeklyHours),
        attendance: round1(regressionModel.coefficients.attendance * Number(habits.attendance)),
        sleepHours: round1(regressionModel.coefficients.sleepHours * Number(habits.sleepHours))
      };

      return {
        ...sub,
        predicted,
        actual,
        quiz,
        riskScore: Math.round(clamp(riskScore, 5, 100)),
        riskLevel,
        riskLabel,
        gap: actual - predicted,
        contribution
      };
    });

    // ترتيب المواد من الأعلى أولوية/خطورة إلى الأقل
    const sortedByRisk = [...subjectAnalyses].sort((a, b) => b.riskScore - a.riskScore);
    const atRiskSubject = sortedByRisk[0] || null;

    // 3) محرك القواعد: توزيع الساعات الأسبوعية على المواد
    const weights = sortedByRisk.map((s) => Math.max(0.6, s.riskScore / 22));
    const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
    const focusInfo = FOCUS_WINDOWS[habits.focusWindow] || FOCUS_WINDOWS.evening;

    let allocatedHours = sortedByRisk.map((s, idx) => {
      let hrs = (weights[idx] / totalWeight) * weeklyHours;
      // تطبيق تعديلات الكويز المباشرة من الـ PDF (مثل مثال 40% يزيد، 90% يقلل)
      if (s.quiz !== null && s.quiz <= 50) hrs += 1.0;
      else if (s.quiz !== null && s.quiz >= 85) hrs -= 0.75;
      return Math.max(1.0, hrs);
    });

    // إعادة تحجيم المجموع ليطابق ميزانية الأسبوع بدقة 0.5 ساعة
    const rawTotal = allocatedHours.reduce((a, b) => a + b, 0) || 1;
    allocatedHours = allocatedHours.map((h) => Math.max(1, Math.round((h / rawTotal) * weeklyHours * 2) / 2));

    // ضبط الفرق الصغير على المادة الأعلى أولوية
    const currentSum = allocatedHours.reduce((a, b) => a + b, 0);
    const diff = Math.round((weeklyHours - currentSum) * 2) / 2;
    if (allocatedHours.length > 0 && Math.abs(diff) >= 0.5) {
      allocatedHours[0] = Math.max(1, round1(allocatedHours[0] + diff));
    }

    const allocations = sortedByRisk.map((s, idx) => {
      const hours = allocatedHours[idx];
      const slotLabel =
        idx === 0
          ? focusInfo.primarySlot
          : idx % 2 === 1
          ? focusInfo.secondarySlot
          : focusInfo.lightSlot;

      const absGap = Math.abs(s.gap);
      const degWord = absGap === 1 ? "درجة" : absGap === 2 ? "درجتين" : absGap <= 10 ? "درجات" : "درجة";
      const reasons = [];
      if (idx === 0) reasons.push(`الأضعف/الأعلى أولوية فتم وضعها في وقت تركيزك الأساسي (${focusInfo.label})`);
      if (s.quiz !== null && s.quiz <= 50) reasons.push(`كويزها الأخير \u2066${s.quiz}%\u2069 (أقل من \u206650%\u2069) فزادت ساعاتها`);
      if (s.quiz !== null && s.quiz >= 85) reasons.push(`كويزها الأخير \u2066${s.quiz}%\u2069 (ممتاز) فتم تخفيف وقتها لصالح مواد أخرى`);
      if (s.selfRating <= 2) reasons.push(`تقييمك الذاتي فيها ${s.selfRating} من 5`);
      if (s.gap < -4) reasons.push(`درجتها الفعلية أقل من المتوقع بـ ${absGap} ${degWord}`);
      if (s.gap > 4) reasons.push(`درجتها الفعلية أعلى من المتوقع بـ ${absGap} ${degWord}`);
      if (reasons.length === 0) reasons.push("مستواها متوازن؛ خُصصت لها ساعات تثبيت ومراجعة منتظمة");

      return {
        subjectId: s.id,
        name: s.name,
        color: s.color,
        hours,
        slotLabel,
        isPeak: idx === 0,
        riskLevel: s.riskLevel,
        riskLabel: s.riskLabel,
        predicted: s.predicted,
        actual: s.actual,
        quiz: s.quiz,
        reasons
      };
    });

    // 4) بناء جدول الأيام السبعة (السبت → الجمعة مع يوم راحة)
    const schedule = buildWeeklySchedule(allocations, studyDays, habits.restDay, focusInfo);

    const avgPredicted =
      subjectAnalyses.length > 0
        ? Math.round(subjectAnalyses.reduce((s, x) => s + x.predicted, 0) / subjectAnalyses.length)
        : 0;
    const avgActual =
      subjectAnalyses.length > 0
        ? Math.round(subjectAnalyses.reduce((s, x) => s + x.actual, 0) / subjectAnalyses.length)
        : 0;

    return {
      weeklyHours,
      avgPredicted,
      avgActual,
      focusInfo,
      clusterResult,
      subjectAnalyses,
      sortedByRisk,
      atRiskSubject,
      allocations,
      schedule
    };
  }

  function compactSlotName(slotLabel) {
    return String(slotLabel || "").replace(/\s*\(.*?\)\s*/g, "").trim();
  }

  function buildWeeklySchedule(allocations, studyDays, restDayKey, focusInfo) {
    // تقسيم ساعات كل مادة إلى جلسات متوازنة بدون بقايا 0.5 ساعة منفصلة مزعجة
    const sessionsPool = [];
    allocations.forEach((alloc) => {
      const chunks = [];
      let rem = alloc.hours;
      while (rem > 0.25) {
        if (alloc.isPeak && rem >= 2) {
          chunks.push(2);
          rem = round1(rem - 2);
        } else if (rem >= 1.5) {
          chunks.push(1.5);
          rem = round1(rem - 1.5);
        } else if (rem >= 1) {
          chunks.push(1);
          rem = round1(rem - 1);
        } else {
          if (chunks.length > 0) {
            chunks[chunks.length - 1] = round1(chunks[chunks.length - 1] + rem);
          } else {
            chunks.push(rem);
          }
          rem = 0;
        }
      }
      chunks.forEach((chunk) => {
        sessionsPool.push({
          subjectId: alloc.subjectId,
          name: alloc.name,
          color: alloc.color,
          hours: chunk,
          slotLabel: compactSlotName(alloc.slotLabel),
          slotDetail: alloc.slotLabel,
          isPeak: alloc.isPeak
        });
      });
    });

    // ترتيب الجلسات بالتناوب بحيث لا تتكدس مادة واحدة في يوم واحد
    const dayBuckets = {};
    DAYS.forEach((d) => {
      dayBuckets[d.key] = [];
    });

    const studyKeys = studyDays.map((d) => d.key);
    let cursor = 0;

    // أولاً توزيع الجلسات ذات الأولوية القصوى على أيام مختلفة بدون تكرار
    const peakSessions = sessionsPool.filter((s) => s.isPeak);
    const otherSessions = sessionsPool.filter((s) => !s.isPeak);

    peakSessions.forEach((sess, idx) => {
      // نبحث عن يوم لا يحوي نفس المادة لتفادي التكرار في اليوم الواحد
      let targetDay = studyKeys[(idx * 2) % studyKeys.length];
      if (dayBuckets[targetDay].some((x) => x.subjectId === sess.subjectId)) {
        const freeDay = studyKeys.find((dk) => !dayBuckets[dk].some((x) => x.subjectId === sess.subjectId));
        if (freeDay) targetDay = freeDay;
      }
      dayBuckets[targetDay].push({
        ...sess,
        id: `${targetDay}-${sess.subjectId}-p${idx}`,
        focusNote: `وقت تركيزك الأساسي`
      });
    });

    otherSessions.forEach((sess, idx) => {
      let bestDay = studyKeys[cursor % studyKeys.length];
      let bestScore = Infinity;
      studyKeys.forEach((dk) => {
        const hrs = dayBuckets[dk].reduce((sum, x) => sum + x.hours, 0);
        const dupPenalty = dayBuckets[dk].some((x) => x.subjectId === sess.subjectId) ? 3.5 : 0;
        const score = hrs + dupPenalty;
        if (score < bestScore) {
          bestScore = score;
          bestDay = dk;
        }
      });
      dayBuckets[bestDay].push({
        ...sess,
        id: `${bestDay}-${sess.subjectId}-o${idx}`,
        focusNote: sess.slotDetail.includes(focusInfo.primarySlot.split(" ")[0]) ? "وقت مناسب" : ""
      });
      cursor++;
    });

    return DAYS.map((day) => {
      const isRestDay = day.key === restDayKey;
      const sessions = isRestDay ? [] : dayBuckets[day.key];
      const totalDayHours = round1(sessions.reduce((s, x) => s + x.hours, 0));
      return {
        dayKey: day.key,
        dayLabel: day.label,
        isRestDay,
        totalDayHours,
        sessions
      };
    });
  }

  return {
    kmeansModel,
    regressionModel,
    analyzeStudent
  };
})();
