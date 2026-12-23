"""
خط أنابيب تدريب مرجعي بلغة Python (scikit-learn) لمشروع "مدرّب المذاكرة الذكي"
يطابق التصميم الموجود في الواجهة الأمامية (K-Means + Multiple Linear Regression)
مع منع تسرّب البيانات (استبعاد G1 و G2 عند التنبؤ بـ G3) واستبعاد وقت التركيز من التدريب.

الاستخدام:
    pip install pandas scikit-learn
    python ml_training/train_models.py --csv path/to/student-por.csv --dataset uci
"""

import argparse
import json
from pathlib import Path

import pandas as pd
from sklearn.cluster import KMeans
from sklearn.linear_model import LinearRegression
from sklearn.metrics import mean_absolute_error, r2_score
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler


def load_uci(csv_path: str) -> pd.DataFrame:
    df = pd.read_csv(csv_path, sep=";")
    # نحول المقياس البرتغالي (0..20) إلى (0..100)، مع تجاهل G1 و G2 تماماً
    clean = pd.DataFrame(
        {
            "studyHours": df["studytime"] * 3.0,  # تقدير ساعات المذاكرة الأسبوعية
            "sleepHours": 7.0,  # غير موجود في UCI لذا نستخدم قيمة افتراضية عند الدمج
            "attendance": (1.0 - df["absences"].clip(0, 30) / 30.0) * 100.0,
            "prevGrade": (100.0 - df["failures"].clip(0, 3) * 18.0).clip(35, 95),
            "finalGrade": (df["G3"] / 20.0) * 100.0,
        }
    )
    return clean.dropna()


def load_generic(csv_path: str) -> pd.DataFrame:
    df = pd.read_csv(csv_path)
    rename_map = {
        "Hours_Studied": "studyHours",
        "Sleep_Hours": "sleepHours",
        "Attendance": "attendance",
        "Previous_Scores": "prevGrade",
        "Exam_Score": "finalGrade",
    }
    df = df.rename(columns=rename_map)
    required = ["studyHours", "sleepHours", "attendance", "prevGrade", "finalGrade"]
    return df[required].dropna()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--csv", required=True, help="Path to open dataset CSV file")
    parser.add_argument("--dataset", choices=["uci", "generic"], default="generic")
    parser.add_argument("--out", default="model_artifacts.json")
    args = parser.parse_args()

    df = load_uci(args.csv) if args.dataset == "uci" else load_generic(args.csv)
    features = ["studyHours", "sleepHours", "attendance", "prevGrade"]

    # 1) نموذج التجميع K-Means (بدون وقت التركيز أو الكويزات)
    scaler = StandardScaler()
    X_scaled = scaler.fit_transform(df[features])
    kmeans = KMeans(n_clusters=4, random_state=42, n_init=10)
    kmeans.fit(X_scaled)

    # 2) نموذج التنبؤ Regression مع تقسيم 80/20
    X_train, X_test, y_train, y_test = train_test_split(
        df[features], df["finalGrade"], test_size=0.2, random_state=42
    )
    reg = LinearRegression()
    reg.fit(X_train, y_train)
    preds = reg.predict(X_test)

    artifacts = {
        "dataset_rows": int(len(df)),
        "features_used": features,
        "kmeans": {
            "k": 4,
            "inertia": round(float(kmeans.inertia_), 2),
            "scaler_mean": [round(float(v), 4) for v in scaler.mean_],
            "scaler_std": [round(float(v), 4) for v in scaler.scale_],
            "centroids_scaled": kmeans.cluster_centers_.round(4).tolist(),
        },
        "regression": {
            "r2": round(float(r2_score(y_test, preds)), 3),
            "mae": round(float(mean_absolute_error(y_test, preds)), 2),
            "intercept": round(float(reg.intercept_), 4),
            "coefficients": {
                f: round(float(c), 4) for f, c in zip(features, reg.coef_)
            },
        },
    }

    Path(args.out).write_text(json.dumps(artifacts, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Saved model artifacts to {args.out}")
    print(f"R2={artifacts['regression']['r2']} | MAE={artifacts['regression']['mae']} | Inertia={artifacts['kmeans']['inertia']}")


if __name__ == "__main__":
    main()
