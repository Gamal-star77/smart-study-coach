/**
 * بيانات مرجعية وتدريبية لموقع "مدرّب المذاكرة الذكي"
 * مستوحاة من توزيعات مجموعات البيانات المفتوحة المذكورة في وصف المشروع:
 * UCI Student Performance, Kaggle Student Performance Factors, Kaggle Student Exam Scores.
 * ملاحظة: هذه البيانات مُحاكية لأغراض التدريب المباشر داخل المتصفح وإثبات الفكرة فقط، ولا تُعرض كنتائج علمية نهائية.
 */

window.AppData = (function () {
  // مولد أرقام عشوائية ثابت (Seeded PRNG) لضمان استقرار نتائج النماذج بين الزيارات
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function round1(val) {
    return Math.round(val * 10) / 10;
  }

  // توليد 260 سجل طالب يمثل 4 أنماط مذاكرة واقعية باستخدام الميزات المتاحة فقط:
  // (ساعات المذاكرة الأسبوعية، ساعات النوم، نسبة الحضور، الدرجة السابقة)
  // مع استبعاد أعمدة G1/G2 لمنع تسرّب البيانات المصطنع عند التنبؤ بالدرجة النهائية G3
  function generateTrainingDataset() {
    const rand = mulberry32(20261223);
    const dataset = [];

    function gaussian(mean, std) {
      const u1 = Math.max(1e-7, rand());
      const u2 = rand();
      const z = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
      return mean + z * std;
    }

    const archetypes = [
      // منتظم: مذاكرة عالية، حضور ممتاز، نوم متوازن، درجات مرتفعة
      { count: 65, study: [21, 3.2], sleep: [7.6, 0.55], att: [93, 4.2], prev: [84, 6.2] },
      // صباحي: مذاكرة جيدة، نوم عميق وكافٍ، حضور جيد جداً
      { count: 65, study: [15.5, 2.7], sleep: [8.1, 0.5], att: [87, 5.2], prev: [76, 6.8] },
      // ليلي: مذاكرة متوسطة إلى جيدة لكن ساعات نوم أقل وتذبذب بسيط بالحضور
      { count: 65, study: [16.0, 3.0], sleep: [5.8, 0.55], att: [78, 6.5], prev: [71, 7.6] },
      // مشتت: مذاكرة منخفضة، حضور متقطع، درجات سابقة أضعف
      { count: 65, study: [7.8, 2.4], sleep: [6.4, 0.85], att: [66, 7.5], prev: [56, 8.2] }
    ];

    let id = 1;
    archetypes.forEach((arch) => {
      for (let i = 0; i < arch.count; i++) {
        const studyHours = round1(clamp(gaussian(arch.study[0], arch.study[1]), 3, 30));
        const sleepHours = round1(clamp(gaussian(arch.sleep[0], arch.sleep[1]), 4.5, 9.5));
        const attendance = Math.round(clamp(gaussian(arch.att[0], arch.att[1]), 48, 100));
        const prevGrade = Math.round(clamp(gaussian(arch.prev[0], arch.prev[1]), 32, 97));

        // علاقة خطية واقعية مع ضوضاء محدودة للتنبؤ بالدرجة النهائية (بدون G1/G2)
        const sleepBonus = sleepHours >= 7 && sleepHours <= 8.5 ? 2.5 : sleepHours < 6 ? -2.2 : 0.4;
        const rawFinal =
          10.5 +
          0.56 * prevGrade +
          0.95 * studyHours +
          0.18 * attendance +
          sleepBonus +
          gaussian(0, 4.1);

        const finalGrade = Math.round(clamp(rawFinal, 30, 100));

        dataset.push({
          id: id++,
          studyHours,
          sleepHours,
          attendance,
          prevGrade,
          finalGrade
        });
      }
    });

    return dataset;
  }

  const DAYS = [
    { key: "sat", label: "السبت", short: "سبت" },
    { key: "sun", label: "الأحد", short: "أحد" },
    { key: "mon", label: "الإثنين", short: "إثنين" },
    { key: "tue", label: "الثلاثاء", short: "ثلاثاء" },
    { key: "wed", label: "الأربعاء", short: "أربعاء" },
    { key: "thu", label: "الخميس", short: "خميس" },
    { key: "fri", label: "الجمعة", short: "جمعة" }
  ];

  // أوقات التركيز (تُستخدم في محرك القواعد فقط دون تدريب نموذج ML عليها)
  const FOCUS_WINDOWS = {
    morning: {
      key: "morning",
      label: "صباحي",
      detail: "8:00 – 11:00 صباحاً",
      primarySlot: "الصباح (8:00 – 10:00 ص)",
      secondarySlot: "بعد العشاء (7:30 – 9:00 م)",
      lightSlot: "العصر (4:00 – 5:30 م)"
    },
    afternoon: {
      key: "afternoon",
      label: "بعد الظهر",
      detail: "1:00 – 4:30 عصراً",
      primarySlot: "بعد الظهر (2:00 – 4:00 م)",
      secondarySlot: "الصباح (9:00 – 10:30 ص)",
      lightSlot: "المساء (7:00 – 8:00 م)"
    },
    evening: {
      key: "evening",
      label: "مسائي (بعد العشاء)",
      detail: "7:30 – 10:30 مساءً",
      primarySlot: "بعد العشاء (8:00 – 10:00 م)",
      secondarySlot: "الصباح (9:00 – 10:30 ص)",
      lightSlot: "العصر (4:30 – 5:30 م)"
    },
    night: {
      key: "night",
      label: "ليلي متأخر",
      detail: "10:00 م – 1:00 ص",
      primarySlot: "بالليل (10:00 – 12:00 ص)",
      secondarySlot: "بعد العشاء (8:00 – 9:00 م)",
      lightSlot: "العصر (4:30 – 6:00 م)"
    }
  };

  // ألوان متناسقة مع لوحة التصميم الأكاديمية الدافئة
  const SUBJECT_PALETTE = [
    { key: "teal", hex: "#0E4D64", soft: "#E6F0F4", label: "أزرق بحري" },
    { key: "terracotta", hex: "#C86D2D", soft: "#F9ECE3", label: "طيني دافئ" },
    { key: "sage", hex: "#1F7A5A", soft: "#E6F3EE", label: "أخضر هادئ" },
    { key: "slate", hex: "#4C6085", soft: "#ECEFF5", label: "كحلي رمادي" },
    { key: "ochre", hex: "#A87B1E", soft: "#F8F2E2", label: "عنبر" },
    { key: "plum", hex: "#7A4B63", soft: "#F4ECF0", label: "برقوقي مطفأ" }
  ];

  // وصف الأنماط الأربعة المستخرجة من خوارزمية K-Means
  const CLUSTER_PROFILES = {
    consistent: {
      key: "consistent",
      label: "منتظم",
      badgeColor: "#1F7A5A",
      badgeBg: "#E6F3EE",
      summary: "مذاكرة متواصلة، التزام مرتفع بالحضور، ونوم متوازن يثبّت الفهم على المدى الطويل.",
      advice: "حافظ على نفس الإيقاع، وخصّص وقتاً أطول لحل المسائل الصعبة والكويزات التراكمية بدلاً من الحفظ المكرر."
    },
    morning: {
      key: "morning",
      label: "صباحي",
      badgeColor: "#0E4D64",
      badgeBg: "#E6F0F4",
      summary: "نمط متوازن يجمع بين ساعات نوم كافية ومذاكرة منتظمة؛ يستفيد جداً من الجلسات المركّزة أول اليوم.",
      advice: "ضع المادة الأصعب في بداية الجلسة الصباحية، وأبقِ مراجعة التمارين البسيطة لآخر اليوم."
    },
    night: {
      key: "night",
      label: "ليلي",
      badgeColor: "#4C6085",
      badgeBg: "#ECEFF5",
      summary: "تبذل مجهوداً جيداً في المذاكرة لكن مع ساعات نوم أقل من المتوسط وتفاوت بسيط في الحضور.",
      advice: "ثبّت وقت نوم لا يقل عن 6.5–7 ساعات قبل أيام المحاضرات، واجعل المادة المعرّضة للخطر في جلسة مسائية مركّزة ومحددة المدة."
    },
    distracted: {
      key: "distracted",
      label: "مشتت",
      badgeColor: "#C86D2D",
      badgeBg: "#F9ECE3",
      summary: "ساعات مذاكرة قليلة أو حضور غير منتظم يؤثران على الاستمرارية والدرجة المتوقعة.",
      advice: "ابدأ بجلسات قصيرة (45–50 دقيقة) بدون مشتتات يومياً، وركّز على رفع ساعات المادة الأضعف تدريجياً أسبوعاً بعد أسبوع."
    }
  };

  // بيانات مجموعات البيانات المفتوحة المذكورة في القسم 5 من الملف
  const OPEN_DATASETS = [
    {
      name: "Student Performance",
      source: "UCI Repository",
      size: "649 طالباً × 33 عموداً",
      license: "CC BY 4.0",
      usage: "من مدرستين في البرتغال؛ تشمل ساعات المذاكرة والغياب والرسوب السابق وثلاث فترات درجات. تُعد الداتا الأساسية للتجميع والتنبؤ."
    },
    {
      name: "Student Performance Factors",
      source: "Kaggle",
      size: "6,607 صفوف × 20 عموداً",
      license: "مفتوحة",
      usage: "تضم ساعات المذاكرة والحضور والنوم والدرجات السابقة ودرجة الامتحان. تفيد في التدريب لكون حجمها كبيراً."
    },
    {
      name: "Student Exam Scores",
      source: "Kaggle",
      size: "200 صف × 6 أعمدة",
      license: "مفتوحة",
      usage: "ساعات المذاكرة والنوم والحضور والدرجة السابقة والنهائية. تُستخدم لتجربة أولية سريعة والتحقق من خط الأنابيب."
    }
  ];

  // خارطة الـ 14 أسبوعاً المذكورة في القسم 7 من الملف
  const ROADMAP = [
    { weeks: "1 – 2", phase: "التخطيط، تصميم الشاشات، اختيار الداتا سيتس" },
    { weeks: "3 – 6", phase: "الداتا والتحليل ونموذج التجميع، وبدء الباك إند والفرونت" },
    { weeks: "7 – 10", phase: "نموذج التنبؤ، محرك الخطة، الكويز، وربط الأجزاء" },
    { weeks: "11 – 13", phase: "تجربة التطبيق مع طلاب والإصلاحات" },
    { weeks: "14", phase: "التقرير والعرض النهائي" }
  ];

  // حدود المشروع المذكورة في القسم 8 من الملف
  const LIMITATIONS = [
    "التقدّم يُقاس بما يدخله الطالب بنفسه (درجات، تقييم ذاتي، كويز قصير)، وهو حدّ معروف يجب توضيحه عند عرض النتائج.",
    "مجموعات البيانات المفتوحة الجاهزة قادمة من بيئات مختلفة (مثل مدارس برتغالية)، لذلك قد لا تطابق طلاب الجامعة تماماً.",
    "بعض البيانات المفتوحة تكون تجريبية أو محاكية، لذا نستخدمها للتدريب وإثبات الفكرة ولا نعرضها كنتائج علمية نهائية.",
    "لا تتوفر بيانات عن «وقت التركيز» أو الكويزات الأسبوعية، لذلك يُدخلهما الطالب داخل التطبيق ويستخدمهما محرك القواعد فقط دون تدريب نموذج ML عليهما.",
    "ارتباط ساعات المذاكرة بالدرجات لا يعني بالضرورة أنها السبب الوحيد لتحسن المستوى الدراسي."
  ];

  // حساب تجريبي جاهز مطابق لمثال "أحمد" في الـ PDF
  function createDemoUser() {
    return {
      id: "demo-ahmed",
      name: "أحمد محمود",
      email: "ahmed@university.edu",
      passwordHash: "demo1234",
      isDemo: true,
      major: "علوم البيانات والحاسبات",
      year: "الفرقة الثانية",
      habits: {
        dailyStudyHours: 2.5, // ~15 ساعة على 6 أيام مذاكرة + يوم راحة الجمعة
        sleepHours: 6.0,
        attendance: 80,
        focusWindow: "evening", // يركز بالليل بعد العشاء
        restDay: "fri" // راحة يوم الجمعة
      },
      subjects: [
        {
          id: "sub-stats",
          name: "الإحصاء والاحتمالات",
          quizKey: "stats",
          color: "terracotta",
          prevGrade: 54,
          selfRating: 2,
          currentActual: 58,
          lastQuizScore: 40, // 2 من 5 = 40% مثل مثال الـ PDF
          lastQuizDate: "الأسبوع 2"
        },
        {
          id: "sub-prog",
          name: "البرمجة",
          quizKey: "prog",
          color: "teal",
          prevGrade: 78,
          selfRating: 4,
          currentActual: 82,
          lastQuizScore: 80,
          lastQuizDate: "الأسبوع 2"
        },
        {
          id: "sub-db",
          name: "قواعد البيانات",
          quizKey: "db",
          color: "sage",
          prevGrade: 71,
          selfRating: 3,
          currentActual: 73,
          lastQuizScore: 60,
          lastQuizDate: "الأسبوع 2"
        },
        {
          id: "sub-math",
          name: "الرياضيات المتقطعة",
          quizKey: "math",
          color: "slate",
          prevGrade: 66,
          selfRating: 3,
          currentActual: 68,
          lastQuizScore: 60,
          lastQuizDate: "الأسبوع 2"
        }
      ],
      weeklyHistory: [
        {
          week: 1,
          label: "الأسبوع 1",
          grades: { "sub-stats": 54, "sub-prog": 78, "sub-db": 71, "sub-math": 66 },
          predicted: { "sub-stats": 62, "sub-prog": 76, "sub-db": 71, "sub-math": 69 },
          quizScores: { "sub-stats": 40, "sub-prog": 60, "sub-db": 60, "sub-math": 60 },
          selfRatings: { "sub-stats": 2, "sub-prog": 4, "sub-db": 3, "sub-math": 3 },
          note: "البداية: الإحصاء هي المادة المعرّضة للخطر، فتم تخصيص ساعتين بعد العشاء لها."
        },
        {
          week: 2,
          label: "الأسبوع 2",
          grades: { "sub-stats": 58, "sub-prog": 82, "sub-db": 73, "sub-math": 68 },
          predicted: { "sub-stats": 63, "sub-prog": 77, "sub-db": 72, "sub-math": 69 },
          quizScores: { "sub-stats": 40, "sub-prog": 80, "sub-db": 60, "sub-math": 60 },
          selfRatings: { "sub-stats": 2, "sub-prog": 4, "sub-db": 3, "sub-math": 3 },
          note: "تحسنت البرمجة عن المتوقع (+5 درجات)، بينما ما زال كويز الإحصاء 40% فاستمر التركيز عليها."
        }
      ],
      adjustmentLog: [
        {
          id: "log-1",
          date: "الأسبوع 1",
          subject: "الإحصاء والاحتمالات",
          type: "boost",
          text: "تم تصنيف الإحصاء كمادة معرّضة للخطر (درجة سابقة 54% وتقييم ذاتي 2/5) ووُضعت في وقت التركيز الأساسي بعد العشاء."
        },
        {
          id: "log-2",
          date: "الأسبوع 2",
          subject: "الإحصاء والاحتمالات",
          type: "quiz",
          text: "نتيجة كويز الإحصاء القصير 40% (2 من 5)، لذا أضاف محرك القواعد وقتاً إضافياً لها في جدول الأسبوع القادم."
        },
        {
          id: "log-3",
          date: "الأسبوع 2",
          subject: "البرمجة",
          type: "reduce",
          text: "درجة البرمجة الفعلية (82%) تجاوزت المتوقع (77%) وكويزها 80%، لذا احتُفظ بوقت مراجعة خفيف صباحاً لإتاحة وقت أكبر للإحصاء."
        }
      ]
    };
  }

  return {
    TRAINING_DATASET: generateTrainingDataset(),
    DAYS,
    FOCUS_WINDOWS,
    SUBJECT_PALETTE,
    CLUSTER_PROFILES,
    OPEN_DATASETS,
    ROADMAP,
    LIMITATIONS,
    createDemoUser,
    clamp,
    round1
  };
})();
