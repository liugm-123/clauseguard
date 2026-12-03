import argparse
import hashlib
import json
import os
import sys
from collections import Counter, defaultdict
from pathlib import Path


HERE = Path(__file__).resolve().parent
PUBLIC_CASES = HERE / "annotated_cases.json"
PUBLIC_LABELS = HERE / "annotated_labels.json"
CATEGORIES = ("rental", "internship", "tripartite", "training_loan")


def read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def case_ids(cases: list[dict]) -> set[str]:
    ids = {case["id"] for case in cases}
    if not ids or len(ids) != len(cases) or any(not isinstance(key, str) or not key for key in ids):
        raise ValueError("样本 ID 必须非空且唯一")
    return ids


def predict(cases: list[dict]) -> list[dict]:
    case_ids(cases)
    os.environ.pop("CLAUSEGUARD_API_KEY", None)
    sys.path.insert(0, str(HERE.parent))
    import engine

    predictions = []
    for case in cases:
        if not case["title"].strip() or not case["clauses"] or not all(
            isinstance(body, str) and body.strip() for body in case["clauses"]
        ):
            raise ValueError(f"{case['id']}：标题和条款正文均不能为空")
        expected = [f"第{i}条 {body.strip()}" for i, body in enumerate(case["clauses"], 1)]
        text = "\n".join([case["title"].strip(), *expected])
        result = engine.review(text)
        if result["engine_mode"] != "rule":
            raise ValueError(f"{case['id']}：未进入规则模式")
        clauses = [c for c in result["clauses"] if not c["is_preamble"]]
        if [c["text"] for c in clauses] != expected:
            raise ValueError(f"{case['id']}：引擎切分与样本条款不一致")
        numbers = {c["index"]: i for i, c in enumerate(clauses, 1)}
        predictions.append({
            "id": case["id"],
            "category": result["category"],
            "clauses": case["clauses"],
            "findings": [{"article": numbers[f["clause_index"]], "scenario": f["scenario"],
                          "risk_level": f["risk_level"]} for f in result["findings"]],
        })
    return predictions


def ratio(numerator: int, denominator: int) -> float | None:
    return numerator / denominator if denominator else None


def summarize(counts: Counter) -> dict:
    tp, fp, fn, tn = (counts[key] for key in ("tp", "fp", "fn", "tn"))
    return {"tp": tp, "fp": fp, "fn": fn, "tn": tn,
            "precision": ratio(tp, tp + fp), "recall": ratio(tp, tp + fn),
            "false_positive_rate": ratio(fp, fp + tn), "false_negative_rate": ratio(fn, fn + tp)}


def score(predictions: list[dict], labels: dict) -> dict:
    if case_ids(predictions) != set(labels):
        raise ValueError("预测与标注的样本 ID 不完全一致")
    totals, by_category = Counter(), defaultdict(Counter)
    errors, category_mismatches = [], []
    for row in predictions:
        case_id = row["id"]
        label = labels[case_id]
        category, reasons = label["category"], label["reasons"]
        articles = row["clauses"]
        if category not in CATEGORIES or len(reasons) != len(articles) or not reasons or any(
            reason is not None and (not isinstance(reason, str) or not reason.strip()) for reason in reasons
        ):
            raise ValueError(f"{case_id}：类别、标注理由或条款数量不合法")
        if row["category"] != category:
            category_mismatches.append({"id": case_id, "expected": category, "actual": row["category"]})
        findings = defaultdict(list)
        for finding in row["findings"]:
            number = finding["article"]
            if type(number) is not int or not 1 <= number <= len(articles):
                raise ValueError(f"{case_id}：风险发现指向无效条款 {number}")
            findings[number].append(finding)
        for number, (body, reason) in enumerate(zip(articles, reasons), 1):
            actual = findings.get(number, [])
            outcome = ("tp" if actual else "fn") if reason is not None else ("fp" if actual else "tn")
            totals[outcome] += 1
            by_category[category][outcome] += 1
            if outcome in ("fp", "fn"):
                errors.append({"id": case_id, "category": category, "article": number, "text": body,
                               "kind": outcome, "expected_risk_reason": reason, "findings": actual})
    return {"samples": len(predictions), "overall": summarize(totals),
            "by_category": {key: summarize(by_category[key]) for key in CATEGORIES},
            "category_mismatches": category_mismatches, "errors": errors}


def main() -> None:
    parser = argparse.ArgumentParser(description="四类合同的规则模式小样本评测")
    commands = parser.add_subparsers(dest="command", required=True)
    predict_parser = commands.add_parser("predict", help="只读合同样本，输出预测快照")
    predict_parser.add_argument("--cases", type=Path, default=PUBLIC_CASES)
    predict_parser.add_argument("--out", type=Path, required=True)
    score_parser = commands.add_parser("score", help="用单独保管的标注对预测快照评分")
    score_parser.add_argument("--predictions", type=Path, required=True)
    score_parser.add_argument("--labels", type=Path)
    args = parser.parse_args()

    try:
        if args.command == "predict":
            raw = args.cases.read_bytes()
            cases = json.loads(raw.decode("utf-8"))
            public_texts = {(case["title"], tuple(case["clauses"])) for case in read_json(PUBLIC_CASES)}
            supplied_texts = {(case["title"], tuple(case["clauses"])) for case in cases}
            if supplied_texts <= public_texts:
                dataset = "public"
            elif supplied_texts & public_texts:
                raise ValueError("输入混有公开样本，请分开评测")
            else:
                dataset = "external_unverified"
            snapshot = {"dataset": dataset, "engine_mode": "rule",
                        "cases_sha256": hashlib.sha256(raw).hexdigest(), "predictions": predict(cases)}
            with args.out.open("x", encoding="utf-8") as output:
                json.dump(snapshot, output, ensure_ascii=False, indent=2)
                output.write("\n")
        else:
            raw = args.predictions.read_bytes()
            snapshot = json.loads(raw.decode("utf-8"))
            if args.labels is None and snapshot["dataset"] != "public":
                raise ValueError("外部样本评分必须指定 --labels")
            label_bytes = (args.labels or PUBLIC_LABELS).read_bytes()
            report = score(snapshot["predictions"], json.loads(label_bytes.decode("utf-8")))
            report.update(dataset=snapshot["dataset"], engine_mode=snapshot["engine_mode"],
                          cases_sha256=snapshot["cases_sha256"], predictions_sha256=hashlib.sha256(raw).hexdigest(),
                          labels_sha256=hashlib.sha256(label_bytes).hexdigest())
            print(json.dumps(report, ensure_ascii=True, indent=2))
    except (OSError, ValueError, KeyError, TypeError) as exc:
        parser.exit(1, f"评测失败：{exc}\n")


if __name__ == "__main__":
    main()
