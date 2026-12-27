"""Trains the two fail-risk models used by Insights and writes lib/risk-model.json.

    pip install scikit-learn pandas
    python ml/train.py            # downloads both public Kaggle datasets

Only inputs the site really has are used: the average grade so far, and the share of lectures missed.
"""
import io, json, pathlib, sys, urllib.request, zipfile

import numpy as np, pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, balanced_accuracy_score, precision_score, recall_score, roc_auc_score
from sklearn.model_selection import StratifiedKFold, cross_val_predict, train_test_split

ROOT = pathlib.Path(__file__).resolve().parent.parent


def load(slug):
    if len(sys.argv) > 1:  # optional folder holding <slug name>.zip files
        raw = (pathlib.Path(sys.argv[1]) / (slug.split("/")[1] + ".zip")).read_bytes()
    else:
        raw = urllib.request.urlopen("https://www.kaggle.com/api/v1/datasets/download/" + slug, timeout=60).read()
    z = zipfile.ZipFile(io.BytesIO(raw))
    return pd.read_csv(z.open(z.infolist()[0]))


def fit(name, x, y, about):
    X = np.asarray(x, float).reshape(-1, 1)
    y = np.asarray(y, int)
    # The 20% test split is never used for fitting. The shipped weights are the ones it measured.
    Xtr, Xte, ytr, yte = train_test_split(X, y, test_size=0.2, stratify=y, random_state=42)
    m = LogisticRegression(C=1e4, max_iter=1000).fit(Xtr, ytr)
    p = m.predict_proba(Xte)[:, 1]
    q = p >= 0.5
    cv = cross_val_predict(LogisticRegression(C=1e4, max_iter=1000), X, y, cv=StratifiedKFold(5, shuffle=True, random_state=42))
    r = lambda v: round(float(v), 4)
    metrics = {
        "test_students": len(yte), "accuracy": r(accuracy_score(yte, q)), "majority_baseline": r(max(yte.mean(), 1 - yte.mean())),
        "balanced_accuracy": r(balanced_accuracy_score(yte, q)), "recall": r(recall_score(yte, q)), "precision": r(precision_score(yte, q)),
        "auc": r(roc_auc_score(yte, p)), "cv5_accuracy": r(accuracy_score(y, cv)),
    }
    print(name, json.dumps(metrics))
    assert metrics["accuracy"] >= 0.8 and metrics["accuracy"] > metrics["majority_baseline"], "model is not good enough to ship"
    w, b = float(m.coef_[0][0]), float(m.intercept_[0])
    return {**about, "train_students": len(ytr), "weight": w, "bias": b, "metrics": metrics,
            "check": [[v, float(m.predict_proba([[v]])[0, 1])] for v in (0.0, 0.25, 0.5, 0.75, 1.0)]}


uci = load("larsen0966/student-performance-data-set")
syn = load("rabieelkharoua/students-performance-dataset")
out = {
    "grade": fit("grade", (uci.G1 + uci.G2) / 40, uci.G3 < 10, {
        "input": "average grade so far, 0 to 1", "target": "final grade below 50%", "synthetic": False,
        "dataset": "https://www.kaggle.com/datasets/larsen0966/student-performance-data-set", "licence": "CC0"}),
    "absence": fit("absence", syn.Absences / 30, syn.GPA < 2, {
        "input": "share of lectures missed, 0 to 1 (absences out of the dataset's 0-30 range)", "target": "GPA below 2.0", "synthetic": True,
        "dataset": "https://www.kaggle.com/datasets/rabieelkharoua/students-performance-dataset", "licence": "CC BY 4.0, Rabie El Kharoua"}),
}
(ROOT / "lib" / "risk-model.json").write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8", newline="\n")
