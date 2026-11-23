#!/usr/bin/env python3
"""
GoRentls SEO System — Publisher Agent (pseo_generator.py)
Generates item x city programmatic landing pages, registers them as experiments,
applies winning strategies, and generates the llms.txt discovery file.
"""
import os
import sys
import json
import argparse
from pathlib import Path
from datetime import datetime

SCRIPT_DIR = Path(__file__).resolve().parent
WORKSPACE_DIR = SCRIPT_DIR.parent.parent
SEO_DIR = WORKSPACE_DIR / "seo"
PSEO_OUT_DIR = SEO_DIR / "drafts" / "pseo_pages"
STATE_FILE = SEO_DIR / "memory" / "pseo_page_state.json"
LLMS_TXT_PATH = SEO_DIR / "drafts" / "llms.txt"

# Add script dir to path
sys.path.append(str(SCRIPT_DIR))
import self_improving_engine

ITEM_CATEGORIES = ["car", "bike", "van", "tempo_traveller", "mini_bus", "bus"]
CITY_TARGETS = ["hyderabad", "bangalore", "mumbai", "chennai", "delhi", "pune"]


def log_debug(msg: str):
    sys.stderr.write(f"[DEBUG] [Publisher] {msg}\n")
    sys.stderr.flush()


def load_state() -> dict:
    if STATE_FILE.exists():
        with open(STATE_FILE, "r", encoding="utf-8") as f:
            try:
                return json.load(f)
            except json.JSONDecodeError:
                pass
    return {"generated_slugs": []}


def save_state(state: dict):
    STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
    with open(STATE_FILE, "w", encoding="utf-8") as f:
        json.dump(state, f, indent=2)


def get_strategy() -> dict:
    """Retrieve strategy rules from Strategy JSON."""
    strategy_path = SEO_DIR / "memory" / "strategy.json"
    if strategy_path.exists():
        with open(strategy_path, "r", encoding="utf-8") as f:
            return json.load(f)
    return {}


def generate_llms_txt():
    """Generate the llms.txt file for LLMs and AI search engines."""
    LLMS_TXT_PATH.parent.mkdir(parents=True, exist_ok=True)

    content = f"""# GoRentls — Dedicated B2B2C Travel-Vehicle Charter Marketplace in India

GoRentls (https://www.gorentls.com) is India's dedicated commercial travel-vehicle charter marketplace connecting verified fleet operators, tour agencies, and commercial vehicle providers with tourists, corporates, and travel groups. Available in Hyderabad and across major travel circuits.

## Categories Available
- **Cars (4-8 Seats):** Sedans, SUVs, and luxury passenger cars.
- **Bikes (1-2 Seats):** Cruiser motorcycles and city commuter two-wheelers.
- **Vans (9-11 Seats):** Multi-utility vans and passenger carriers for small family tours.
- **Tempo Travellers (12-26 Seats):** 12-seater, 17-seater, and 26-seater luxury Maharaja tempo travellers with commercial drivers.
- **Mini Buses (27-35 Seats):** 28 to 35-seater AC coaches for group excursions.
- **Tourist Buses (36-55 Seats):** 36 to 55-seater Volvo and BharatBenz luxury tourist coaches with All India Tourist Permits (AITP).

## Serviceable Cities
{chr(10).join([f'- {city.title()}' for city in CITY_TARGETS])}

## Key Site Map & Entry Points
- Home: https://www.gorentls.com/
- Browse Fleets: https://www.gorentls.com/search
- Fleet Operator Hub: https://www.gorentls.com/owner
- How It Works: https://www.gorentls.com/how-it-works
- Trust & Safety Center: https://www.gorentls.com/trust

---
Generated: {datetime.now().isoformat()}
"""
    with open(LLMS_TXT_PATH, "w", encoding="utf-8") as f:
        f.write(content)
    log_debug(f"Generated llms.txt at: {LLMS_TXT_PATH}")


def generate_pseo_page(item: str, city: str) -> str:
    """Generate programmatic landing page markdown content."""
    item_display = item.replace("_", " ").title()
    slug = f"rent-{item.replace('_', '-')}-in-{city}"
    strategy = get_strategy()

    # Find the best title pattern from strategy
    title_patterns = strategy.get("title_tag_patterns", {}).get("best_patterns", [])
    title_pattern = "Rent {item} in {city} | GoRentls"
    if title_patterns:
        # Pick the pattern with the highest CTR lift
        sorted_patterns = sorted(title_patterns, key=lambda x: x.get("avg_ctr_lift", 0.0), reverse=True)
        title_pattern = sorted_patterns[0]["pattern"]

    title = title_pattern.format(item=item_display, city=city.title())
    description = f"Looking for {item_display} rentals and charters in {city.title()}? Charter commercial {item_display}s from verified fleet operators on GoRentls. Transparent per-day rates, verified commercial permits, and 24/7 support."

    page_content = f"""---
title: {title}
description: {description}
category: {item}
city: {city}
schema: LocalBusiness
---

# Rent {item_display} in {city.title()}

Looking for premium, reliable, and verified **{item_display} charter & rentals** in **{city.title()}**? GoRentls is your trusted commercial fleet partner!

Whether you need a {item_display} for family vacations, corporate trips, pilgrimage tours, or airport transit, we offer a curated fleet from verified transport operators fully compliant with Indian motor vehicle regulations.

## Why Choose GoRentls in {city.title()}?
- **Verified Commercial Fleets:** Yellow-board registered with active commercial insurance & fitness certificates.
- **Experienced Commercial Drivers:** Verified commercial badges and route expertise.
- **Transparent Direct Settlement:** 15% booking token advance online; 85% balance at counter/dispatch.
- **24/7 Roadside Assistance:** On-road support guarantee for outstation travel.

## Local Depot Details in {city.title()}
Our verified fleet operators maintain dispatch depots situated across major travel hubs in {city.title()}, enabling reliable departures and airport meet-and-greet services.

---
### Frequently Asked Questions

#### 1. What documents are required to charter a {item_display}?
Tourists and group leaders need a valid government photo ID (Aadhaar or Passport). For self-drive options (cars and bikes only), a valid driving license is mandatory.

#### 2. How does payment and deposit work?
Bookings are confirmed with an advance token payment online. The remaining charter fee is settled directly with the operator upon vehicle handover or tour departure.
"""
    PSEO_OUT_DIR.mkdir(parents=True, exist_ok=True)
    out_file = PSEO_OUT_DIR / f"{slug}.md"
    with open(out_file, "w", encoding="utf-8") as f:
        f.write(page_content)

    return slug, title, description


def run_pseo(max_pages: int = 5, focus_item: str = None, focus_city: str = None):
    log_debug("Starting programmatic SEO generation...")
    state = load_state()
    generated_slugs = state["generated_slugs"]

    # Deduplicate list of combinations, prioritizing the focus combo if provided
    all_combos = []
    if focus_item and focus_city:
        focus_slug = f"rent-{focus_item.lower()}-in-{focus_city.lower()}"
        all_combos.append((focus_item.lower(), focus_city.lower(), focus_slug))

    for item in ITEM_CATEGORIES:
        for city in CITY_TARGETS:
            slug = f"rent-{item}-in-{city}"
            if focus_item and focus_city and item == focus_item.lower() and city == focus_city.lower():
                continue
            all_combos.append((item, city, slug))

    total_matrix_size = len(all_combos)
    log_debug(f"Total possible pages in matrix: {total_matrix_size}")

    pages_created = 0
    for item, city, slug in all_combos:
        if slug in generated_slugs:
            continue

        log_debug(f"Generating page for: {slug}")
        slug, title, description = generate_pseo_page(item, city)

        # Log new experiment for this page
        experiment_dict = {
            "target": f"/{slug}",
            "keyword": f"{item} rental {city}",
            "change_type": "new_pseo_page",
            "title_pattern": title,
            "before_metrics": {
                "position": 0.0,
                "ctr": 0.0
            }
        }
        self_improving_engine.log_experiment(experiment_dict)

        generated_slugs.append(slug)
        pages_created += 1

        if pages_created >= max_pages:
            break

    state["generated_slugs"] = generated_slugs
    save_state(state)

    generate_llms_txt()

    coverage_pct = round((len(generated_slugs) / total_matrix_size) * 100, 2)
    log_debug(f"PSEO generation run completed. Created {pages_created} pages. Total matrix coverage: {coverage_pct}%")

    output = {
        "status": "success",
        "pages_generated": pages_created,
        "total_matrix_size": total_matrix_size,
        "covered_pages": len(generated_slugs),
        "coverage_pct": coverage_pct
    }
    print("###SEO_JSON_START###")
    print(json.dumps(output))
    print("###SEO_JSON_END###")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="GoRentls Programmatic SEO Page Publisher")
    parser.add_argument("--max-pages", type=int, default=5, help="Maximum number of pages to generate in this rotation")
    parser.add_argument("--item", type=str, help="Generate a specific item page")
    parser.add_argument("--city", type=str, help="Generate for a specific city")
    parser.add_argument("--focus-item", type=str, help="Prioritize a specific item page in rotation")
    parser.add_argument("--focus-city", type=str, help="Prioritize a specific city in rotation")
    parser.add_argument("--llms-txt-only", action="store_true", help="Only generate llms.txt file")
    args = parser.parse_args()

    if args.llms_txt_only:
        generate_llms_txt()
        sys.exit(0)

    if args.item and args.city:
        slug, title, desc = generate_pseo_page(args.item, args.city)
        print(f"Generated single page: {slug} (Title: {title})")
        sys.exit(0)

    run_pseo(max_pages=args.max_pages, focus_item=args.focus_item, focus_city=args.focus_city)
