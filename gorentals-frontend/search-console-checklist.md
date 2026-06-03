# GoRentls Google Search Console Crawl Recovery & Validation Checklist

This document acts as an operational verification manual to monitor indexing health, crawl diagnostics, and canonical alignment in Google Search Console (GSC) after deploying the technical SEO updates.

---

## 1. Post-Deployment Immediate Verification Checklist

Complete these verification checks within 24–48 hours of deploying the code changes:

- `[ ]` **Sitemap Re-Submission**
  * Navigate to *Indexing > Sitemaps*.
  * Submit the standardized URL path: `https://www.gorentls.com/sitemap.xml`.
  * Confirm that Google successfully reads and processes the sitemap without errors.
- `[ ]` **Live URL Inspection Test**
  * Input a city-category URL (e.g., `https://www.gorentls.com/rent/cars/hyderabad`) in the Search Console search bar.
  * Click **Test Live URL**.
  * Verify that the *User-declared canonical* is matching `https://www.gorentls.com/rent/cars/hyderabad`.
  * Confirm that the Breadcrumbs and LocalBusiness JSON-LD block parses with **0 errors**.
- `[ ]` **Non-WWW Redirection Audit**
  * Input a non-www path (e.g., `https://gorentls.com/rent/bikes/hyderabad`) in URL inspection.
  * Confirm that the test reports a 301 redirect pointing to `https://www.gorentls.com/rent/bikes/hyderabad`.
- `[ ]` **Zero-Inventory Dynamic Noindex Test**
  * Pick a long-tail city-category combination with 0 listings in the database (e.g., Cycles in Surat).
  * Inspect the URL and click **Test Live URL**.
  * Confirm that Google registers the tag `<meta name="robots" content="noindex, follow">` under HTML tag inspections.

---

## 2. Weekly Indexing Coverage Diagnostic Tracker

Monitor the *Indexing > Pages* report once a week to detect anomalies early:

### A. Excluded by 'noindex' tag
* **Expected Trend**: Should rise gradually, matching the number of empty long-tail city-category pages.
* **Warning Sign**: If core cities (Hyderabad, Bengaluru, Mumbai, Delhi) show up in this category, it indicates an issue in the tiered indexability code logic.

### B. Duplicate, Google chose different canonical than user
* **Expected Trend**: Should remain near 0.
* **Warning Sign**: If this count increases, it suggests a conflict where canonical tags point to `www.` but schema elements or inline references point to non-`www.` variations. Inspect affected URLs to resolve.

### C. Soft 404
* **Expected Trend**: Should decline toward 0.
* **Warning Sign**: If city pages show up here, it means Google crawled a page with 0 listings that was not properly no-indexed, and flagged it as thin content. Confirm that tiered indexing is active for that path.

### D. Crawled - currently not indexed
* **Expected Trend**: Should stabilize.
* **Warning Sign**: If category hubs or core city pages are marked as "Crawled - currently not indexed" for more than 14 days, verify that they are linked from the global footer and contain at least 300 words of unique, non-fallback text content.

---

## 3. Rich Results Enhancement Auditing

Check *Experience > Enhancements* to verify schema parsing:

- `[ ]` **Merchant Listings / Product Snippets**: Check for errors in product pricing, currencies (INR), and availability. Address missing fields (`aggregateRating` or returns policy) where applicable.
- `[ ]` **Breadcrumbs**: Confirm that the breadcrumb path parses correctly and maps exactly to whitelisted parent directories.
- `[ ]` **Local Business**: Verify that local listings for Hyderabad are successfully detected with no coordinate or address formatting errors.
