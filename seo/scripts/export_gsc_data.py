#!/usr/bin/env python3
"""
Auto-export GSC query data to seo/data/gsc_queries.csv
Uses the same service account JSON configured for SerpBear.
"""

import csv
import json
from datetime import datetime, timedelta
from pathlib import Path
from google.oauth2 import service_account
from googleapiclient.discovery import build

SEO_DIR = Path(__file__).resolve().parent.parent
CSV_PATH = SEO_DIR / "data" / "gsc_queries.csv"
SERVICE_ACCOUNT_FILE = SEO_DIR / "data" / "gsc-service-account.json"
SCOPES = ["https://www.googleapis.com/auth/webmasters.readonly"]
SITE_URL = "sc-domain:gorentls.com"

def export_gsc():
    if not SERVICE_ACCOUNT_FILE.exists():
        print("###SEO_JSON_START###")
        print(json.dumps({"status": "error", "error": "Service account JSON not found at " + str(SERVICE_ACCOUNT_FILE)}))
        print("###SEO_JSON_END###")
        return

    try:
        credentials = service_account.Credentials.from_service_account_file(
            str(SERVICE_ACCOUNT_FILE), scopes=SCOPES
        )
        service = build("searchconsole", "v1", credentials=credentials)

        end_date = datetime.now().date()
        start_date = end_date - timedelta(days=28)

        request = {
            "startDate": start_date.isoformat(),
            "endDate": end_date.isoformat(),
            "dimensions": ["query"],
            "rowLimit": 1000,
        }

        response = service.searchanalytics().query(siteUrl=SITE_URL, body=request).execute()

        CSV_PATH.parent.mkdir(parents=True, exist_ok=True)
        with open(CSV_PATH, "w", newline="", encoding="utf-8") as f:
            writer = csv.writer(f)
            writer.writerow(["Query", "Impressions", "CTR", "Position"])
            for row in response.get("rows", []):
                writer.writerow([
                    row["keys"][0],
                    row["impressions"],
                    f"{row['ctr'] * 100:.2f}%",
                    f"{row['position']:.1f}",
                ])

        output = {
            "status": "complete",
            "rows_exported": len(response.get("rows", [])),
            "date_range": f"{start_date} to {end_date}",
            "csv_path": str(CSV_PATH),
        }
    except Exception as e:
        output = {
            "status": "error",
            "error": str(e)
        }

    print("###SEO_JSON_START###")
    print(json.dumps(output))
    print("###SEO_JSON_END###")

if __name__ == "__main__":
    export_gsc()
