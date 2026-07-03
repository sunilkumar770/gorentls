#!/usr/bin/env python3
"""
Check which experiments are old enough for evaluation and show their status.
"""

import json
from datetime import datetime, timedelta
from pathlib import Path

SEO_DIR = Path(__file__).resolve().parent.parent
EXPERIMENTS_PATH = SEO_DIR / "memory" / "experiments.json"
MIN_DAYS = 14

def check_experiments():
    if not EXPERIMENTS_PATH.exists():
        print("No experiments file found.")
        return

    with open(EXPERIMENTS_PATH, "r", encoding="utf-8") as f:
        experiments = json.load(f)

    now = datetime.now()
    ready = []
    not_ready = []
    completed = []

    for exp in experiments:
        started_str = exp.get("started_at", "")
        status = exp.get("status", "unknown")
        if status == "completed":
            completed.append(exp)
            continue
        try:
            started = datetime.fromisoformat(started_str.replace("Z", ""))
        except ValueError:
            started = now
        age_days = (now - started).days
        if age_days >= MIN_DAYS:
            ready.append({**exp, "age_days": age_days})
        else:
            not_ready.append({**exp, "age_days": age_days, "days_until_ready": MIN_DAYS - age_days})

    print(f"Total experiments: {len(experiments)}")
    print(f"Ready for evaluation (>= {MIN_DAYS} days old): {len(ready)}")
    print(f"Not yet ready: {len(not_ready)}")
    print(f"Already completed: {len(completed)}")
    print()
    if ready:
        print("Experiments ready for evaluation:")
        for exp in ready:
            print(f"  - ID: {exp.get('id', '?')} | Keyword: {exp.get('keyword', '?')} | URL: {exp.get('url', '?')} | Age: {exp.get('age_days')} days")
    if not_ready:
        print()
        print("Experiments still maturing:")
        for exp in not_ready[:5]:
            print(f"  - Keyword: {exp.get('keyword', '?')} | URL: {exp.get('url', '?')} | Days until ready: {exp.get('days_until_ready')}")

if __name__ == "__main__":
    check_experiments()
