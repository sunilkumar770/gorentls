#!/usr/bin/env python3
import os
import sys
import argparse
import asyncio
from datetime import datetime
from pathlib import Path
from urllib.parse import urlparse
import re

# Paths relative to script directory
SCRIPT_DIR = Path(__file__).resolve().parent
WORKSPACE_DIR = SCRIPT_DIR.parent.parent
SEO_DIR = WORKSPACE_DIR / "seo"

async def crawl_url_crawl4ai(url):
    """Crawl a URL using Crawl4AI's AsyncWebCrawler."""
    from crawl4ai import AsyncWebCrawler
    
    # Use AsyncWebCrawler context manager
    async with AsyncWebCrawler() as crawler:
        result = await crawler.arun(url=url, markdown=True)
        if result.success:
            return result.markdown or "No content crawled."
        else:
            raise Exception(result.error_message or "Crawl4AI execution failed.")

async def crawl_url_fallback(url):
    """Fallback crawl using standard requests for HTML and a basic extractor."""
    import requests
    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
    }
    
    # Run request in executor to avoid blocking the loop
    loop = asyncio.get_event_loop()
    def fetch():
        resp = requests.get(url, headers=headers, timeout=10)
        resp.raise_for_status()
        return resp.text
        
    html = await loop.run_in_executor(None, fetch)
    
    # Extremely basic HTML to markdown fallback
    # In a real environment, Crawl4AI handles this, but we want this to be robust
    import re
    
    # Extract title
    title_match = re.search(r"<title>(.*?)</title>", html, re.IGNORECASE)
    title = title_match.group(1) if title_match else "No Title"
    
    # Extract headers and paragraphs roughly
    body_content = []
    body_content.append(f"# {title}\n")
    body_content.append(f"Crawl source: {url} (Fallback HTTP Fetch)\n")
    
    # Extract H1s
    h1s = re.findall(r"<h1.*?>(.*?)</h1>", html, re.IGNORECASE)
    if h1s:
        body_content.append("## Headings (H1)\n")
        for h in h1s:
            clean_h = re.sub(r"<[^>]*>", "", h).strip()
            body_content.append(f"- {clean_h}")
        body_content.append("")
        
    # Extract H2s
    h2s = re.findall(r"<h2.*?>(.*?)</h2>", html, re.IGNORECASE)
    if h2s:
        body_content.append("## Headings (H2)\n")
        for h in h2s:
            clean_h = re.sub(r"<[^>]*>", "", h).strip()
            body_content.append(f"- {clean_h}")
        body_content.append("")
        
    # Extract some meta tags
    desc_match = re.search(r'<meta\s+name=["\']description["\']\s+content=["\'](.*?)["\']', html, re.IGNORECASE)
    if not desc_match:
        desc_match = re.search(r'<meta\s+content=["\'](.*?)["\']\s+name=["\']description["\']', html, re.IGNORECASE)
    if desc_match:
        body_content.append(f"**Meta Description**: {desc_match.group(1)}\n")
        
    # Simple text extraction for demonstration/LLM input
    text_content = re.sub(r"<script.*?>.*?</script>", "", html, flags=re.DOTALL | re.IGNORECASE)
    text_content = re.sub(r"<style.*?>.*?</style>", "", text_content, flags=re.DOTALL | re.IGNORECASE)
    text_content = re.sub(r"<[^>]*>", " ", text_content)
    text_content = re.sub(r"\s+", " ", text_content).strip()
    
    # Add a preview of the text
    body_content.append("## Content Snippet\n")
    body_content.append(text_content[:2000] + "...\n")
    
    return "\n".join(body_content)

async def main():
    parser = argparse.ArgumentParser(description="Crawl competitor pages using Crawl4AI or fallback.")
    parser.add_argument("--keyword", required=True, help="Target keyword")
    parser.add_argument("--cluster", required=True, help="Target keyword cluster")
    parser.add_argument("--urls", required=True, help="Comma-separated competitor URLs")
    
    args = parser.parse_args()
    
    urls = [u.strip() for u in args.urls.split(",") if u.strip()]
    if not urls:
        print("No valid URLs provided.")
        sys.exit(1)
        
    today = datetime.now().strftime("%Y-%m-%d")
    # Clean keyword folder name
    clean_keyword = re.sub(r"[^a-zA-Z0-9_-]", "_", args.keyword.lower().strip())
    
    out_dir = SEO_DIR / "competitors" / args.cluster / clean_keyword / today
    out_dir.mkdir(parents=True, exist_ok=True)
    
    # Check if crawl4ai is installed
    use_crawl4ai = False
    try:
        import crawl4ai
        use_crawl4ai = True
        print("Crawl4AI is available. Using AsyncWebCrawler.")
    except ImportError:
        print("Crawl4AI is not available. Falling back to HTTP request extraction.")
        
    for url in urls:
        parsed_url = urlparse(url)
        hostname = parsed_url.hostname or "unknown_host"
        # Sanitize hostname for filename
        hostname = re.sub(r"[^a-zA-Z0-9.-]", "_", hostname)
        
        out_path = out_dir / f"{hostname}.md"
        print(f"Crawling {url} ...")
        
        try:
            content = ""
            if use_crawl4ai:
                try:
                    content = await crawl_url_crawl4ai(url)
                except Exception as e:
                    print(f"Crawl4AI failed for {url}: {e}. Trying fallback.")
                    content = await crawl_url_fallback(url)
            else:
                content = await crawl_url_fallback(url)
                
            with open(out_path, "w", encoding="utf-8") as f:
                f.write(content)
            print(f"Successfully saved to {out_path}")
            
        except Exception as e:
            print(f"Failed to crawl {url}: {e}")
            # Write a failed log file so the downstream optimizer knows about it
            with open(out_path, "w", encoding="utf-8") as f:
                f.write(f"# Crawl Failed: {url}\n\nError: {e}\nTimestamp: {datetime.now().isoformat()}\n")

if __name__ == "__main__":
    asyncio.run(main())
