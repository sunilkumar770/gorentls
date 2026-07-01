#!/usr/bin/env python3
import subprocess
import sys
import os
from pathlib import Path

# Paths
SCRIPT_DIR = Path(__file__).resolve().parent
WORKSPACE_DIR = SCRIPT_DIR.parent.parent
SEO_DIR = WORKSPACE_DIR / "seo"
SCRIPTS_DIR = SEO_DIR / "scripts"
PIPELINE_SCRIPT = SCRIPTS_DIR / "seo_pipeline.py"
CRAWLER_SCRIPT = SCRIPTS_DIR / "crawl_competitors.py"

def run_command(cmd, cwd=None):
    print(f"Running command: {' '.join(cmd)}")
    res = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True)
    if res.returncode != 0:
        print(f"Error executing command: {res.stderr}")
    else:
        print(res.stdout)
    return res

def push_to_git():
    print("\n=== Step 3: Checking for Git changes ===")
    status_res = subprocess.run(["git", "status", "--porcelain", "seo/"], capture_output=True, text=True, cwd=str(WORKSPACE_DIR))
    if status_res.returncode == 0 and status_res.stdout.strip():
        print("Changes detected. Committing and pushing to GitHub...")
        subprocess.run(["git", "add", "seo/"], cwd=str(WORKSPACE_DIR))
        subprocess.run(["git", "commit", "-m", "chore(seo): auto-update daily rankings and crawl data"], cwd=str(WORKSPACE_DIR))
        push_res = subprocess.run(["git", "push", "origin", "main"], capture_output=True, text=True, cwd=str(WORKSPACE_DIR))
        if push_res.returncode == 0:
            print("Successfully pushed to GitHub!")
        else:
            print(f"Git push failed: {push_res.stderr}")
    else:
        print("No changes to push.")

def main():
    # 1. Run the Daily Rank Scan
    print("=== Step 1: Running Daily Rank Scan ===")
    res = run_command([sys.executable, str(PIPELINE_SCRIPT)], cwd=str(WORKSPACE_DIR))
    
    # 2. Check if there were drops detected in the output
    output = res.stdout or ""
    drops = []
    
    # Parse drops from output: e.g. "- **local car rentals** (cars): Dropped 11 -> 13"
    for line in output.splitlines():
        if "Dropped" in line and "(" in line and ":" in line:
            try:
                parts = line.split(":")
                left = parts[0].strip("- ")
                kw_part = left.split("**")[1]
                cluster_part = left.split("(")[1].split(")")[0]
                drops.append((kw_part, cluster_part))
            except Exception as e:
                print(f"Error parsing drop line: {line}. Error: {e}")
                
    if drops:
        print(f"\nDetected rank drops: {drops}")
        # Default competitor URLs for crawling in Hyderabad/India
        competitors = {
            "cars": ["https://www.zoomcar.com/hyderabad", "https://www.revv.co.in/car-rental/hyderabad"],
            "bikes": ["https://www.royalbrothers.com/hyderabad", "https://www.ontrack.in"],
            "cameras": ["https://www.rentoclick.com/hyderabad", "https://www.camrent.in"],
            "local": ["https://www.rentickle.com", "https://www.rentmojo.com"]
        }
        
        # Run competitor crawler for each drop
        for kw, cluster in drops:
            urls = competitors.get(cluster.lower(), ["https://www.zoomcar.com/hyderabad"])
            print(f"\n=== Step 2: Crawling competitors for dropped keyword '{kw}' (cluster '{cluster}') ===")
            run_command([
                sys.executable, 
                str(CRAWLER_SCRIPT), 
                "--keyword", kw, 
                "--cluster", cluster, 
                "--urls", ",".join(urls)
            ], cwd=str(WORKSPACE_DIR))
    else:
        print("\nNo rank drops detected. Skipping competitor crawler.")

    # 3. Push to GitHub
    push_to_git()

if __name__ == "__main__":
    main()
