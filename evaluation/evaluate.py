import argparse
import json
import os
import statistics
import time

import requests

FIELDS = ["invoice_number", "invoice_date", "supplier_name", "customer_name", "subtotal", "tax", "total", "currency"]
NUMERIC = {"subtotal", "tax", "total"}


def norm(v):
    return None if v in (None, "") else " ".join(str(v).lower().split())


def same(f, a, b):
    if a is None or b is None:
        return a is None and b is None
    if f in NUMERIC:
        try:
            return abs(float(a) - float(b)) <= 0.01
        except (TypeError, ValueError):
            return False
    return norm(a) == norm(b)


def items_hit(exp, pred):
    pool = [round(float(i.get("amount") or 0), 2) for i in pred]
    hit = 0
    for i in exp:
        a = round(float(i.get("amount") or 0), 2)
        if a in pool:
            pool.remove(a)
            hit += 1
    return hit, len(exp)


def pct(a, b):
    return round(100 * a / b, 2) if b else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dataset", required=True)
    ap.add_argument("--api", default="http://localhost:4000/api")
    ap.add_argument("--out", default="evaluation/report.json")
    ap.add_argument("--timeout", type=int, default=3600)
    a = ap.parse_args()

    labels = json.load(open(os.path.join(a.dataset, "labels.json"), encoding="utf-8"))
    ids = {}
    for name in labels:
        with open(os.path.join(a.dataset, name), "rb") as fh:
            r = requests.post(f"{a.api}/documents", files={"files": (name, fh)})
            r.raise_for_status()
        ids[name] = r.json()[0]["id"]
    print(f"Uploaded {len(ids)} files, waiting for processing...")

    t0, final, pending = time.time(), {}, dict(ids)
    while pending and time.time() - t0 < a.timeout:
        for name, id_ in list(pending.items()):
            s = requests.get(f"{a.api}/documents/{id_}/status").json()
            if s["status"] not in ("queued", "processing"):
                final[name] = s
                del pending[name]
        time.sleep(2)
    wall = time.time() - t0

    correct = {f: 0 for f in FIELDS}
    total = {f: 0 for f in FIELDS}
    halluc = missed = extra = inv_exact = inv_total = hit_items = all_items = 0
    times, failed, processed, needs_review = [], [], 0, 0

    for name, id_ in ids.items():
        expected = labels[name]["invoices"]
        s = final.get(name)
        ok = s is not None and s["status"] in ("completed", "needs_review")
        if not ok:
            failed.append({"file": name, "error": (s or {}).get("error", "timeout")})
        else:
            processed += 1
            needs_review += s["status"] == "needs_review"
            if s.get("processingMs"):
                times.append(s["processingMs"])
        pred = []
        if ok:
            pred = requests.get(f"{a.api}/documents/{id_}").json().get("result", {}).get("invoices", [])
        pred_map = {norm(p.get("invoice_number")): p for p in pred}
        matched = set()
        for e in expected:
            inv_total += 1
            p = pred_map.get(norm(e.get("invoice_number")))
            if p is None and len(expected) == 1 and len(pred) == 1:
                p = pred[0]
             
            if p is None:
                missed += 1
                for f in FIELDS:
                    total[f] += 1
                all_items += len(e.get("line_items", []))
                continue
            matched.add(norm(p.get("invoice_number")))
            all_ok = True
            
            for f in FIELDS:
                total[f] += 1
                if same(f, e.get(f), p.get(f)):
                    correct[f] += 1
                else:
                    all_ok = False
                    if e.get(f) is None and p.get(f) is not None:
                        halluc += 1
            inv_exact += all_ok
            h, n = items_hit(e.get("line_items", []), p.get("line_items", []))
            hit_items += h
            all_items += n
        extra += len([k for k in pred_map if k not in matched])

    n_docs = len(ids)
    report = {
        "documents": n_docs,
        "success_rate_pct": pct(processed, n_docs),
        "failure_rate_pct": pct(len(failed), n_docs),
        "needs_review_pct": pct(needs_review, n_docs),
        "failed_documents": failed,
        "processing_time_ms": {
            "avg": round(statistics.mean(times)) if times else None,
            "median": round(statistics.median(times)) if times else None,
            "p95": sorted(times)[int(0.95 * (len(times) - 1))] if times else None,
        },
        "total_wall_time_s": round(wall, 1),
        "invoices_expected": inv_total,
        "invoice_exact_match_pct": pct(inv_exact, inv_total),
        "missed_invoices": missed,
        "extra_invoices": extra,
        "field_accuracy_pct": {f: pct(correct[f], total[f]) for f in FIELDS},
        "overall_field_accuracy_pct": pct(sum(correct.values()), sum(total.values())),
        "line_item_recall_pct": pct(hit_items, all_items),
        "hallucinated_values": halluc,
    }
    os.makedirs(os.path.dirname(a.out), exist_ok=True)
    json.dump(report, open(a.out, "w"), indent=2)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()