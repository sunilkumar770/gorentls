#!/usr/bin/env python3
"""
GoRentls GSC Keyword Discoverer
- Reads latest GSC query export (CSV) or API JSON.
- Picks high-value queries not yet in target_keywords.md.
- Outputs a list of candidates and optionally patches target_keywords.md.
"""
import os
import csv
import sys
import json
from pathlib import Path

# Paths
SCRIPT_DIR = Path(__file__).resolve().parent
WORKSPACE_DIR = SCRIPT_DIR.parent.parent
SEO_DIR = WORKSPACE_DIR / "seo"
GSC_CSV = SEO_DIR / "data" / "gsc_queries.csv"
TARGET_KEYWORDS = SEO_DIR / "target_keywords.md"

def load_target_keywords():
    existing = set()
    if not TARGET_KEYWORDS.exists():
        return existing
    with open(TARGET_KEYWORDS, "r", encoding="utf-8") as f:
        for line in f:
            if "|" in line and "Keyword" not in line and "---" not in line:
                parts = [p.strip() for p in line.split("|")]
                if len(parts) >= 2:
                    existing.add(parts[1].lower())  # keyword column is second parts[1] (starts with | i.e. ['', keyword, ...])
    return existing

def load_gsc_queries(min_impressions=50, min_ctr=1.0):
    queries = []
    if not GSC_CSV.exists():
        return queries
    with open(GSC_CSV, "r", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for row in reader:
            try:
                # Handle different casing in headers
                q = row.get("Query") or row.get("query") or ""
                if not q:
                    continue
                impr_str = row.get("Impressions") or row.get("impressions") or "0"
                impr = float(impr_str)
                ctr_str = row.get("CTR") or row.get("ctr") or "0"
                ctr = float(ctr_str.replace("%", "").strip())
                pos_str = row.get("Position") or row.get("position") or "0"
                pos = float(pos_str)
            except ValueError:
                continue
            if impr >= min_impressions and ctr >= min_ctr and pos <= 50:
                queries.append({"query": q, "impressions": impr, "ctr": ctr, "position": pos})
    return queries

def pick_new_candidates():
    existing = load_target_keywords()
    gsc_queries = load_gsc_queries()
    # Deduplicate GSC query string matches against existing
    candidates = [q for q in gsc_queries if q["query"].lower().strip() not in existing]
    # sort by impressions descending
    candidates.sort(key=lambda x: x["impressions"], reverse=True)
    return candidates[:10]

def main():
    try:
        candidates = pick_new_candidates()
        output = {
            "status": "complete",
            "new_candidates_count": len(candidates),
            "candidates": candidates
        }
    except Exception as e:
        output = {
            "status": "error",
            "error": str(e),
            "new_candidates_count": 0,
            "candidates": []
        }

    print("###SEO_JSON_START###")
    print(json.dumps(output))
    print("###SEO_JSON_END###")

if __name__ == "__main__":
    main()
