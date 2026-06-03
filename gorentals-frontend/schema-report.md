# GoRentls JSON-LD Schema Architecture Report

This report outlines the structured data mapping, consolidation, and validation rules configured in the GoRentls codebase to qualify for Google rich results.

---

## 1. Global Layout Schemas (layout.tsx)
The root layout serves as the single source of truth for global identity schemas. This ensures Google registers consistent branding information across every single page.

### A. Organization Schema
* **Location**: Emitted globally inside `src/app/layout.tsx`.
* **Properties**:
  * `@type`: `Organization`
  * `name`: `'GoRentals'`
  * `alternateName`: `'GoRentls'`
  * `url`: `'https://www.gorentls.com'`
  * `logo`: `'https://www.gorentls.com/logo.png'`
  * `description`: `"India's trusted peer-to-peer rental marketplace..."`
  * `address`: Includes Hyderabad HQ (`PostalAddress`)
  * `contactPoint`: Customer Support details mapping support languages (English, Telugu, Hindi).
  * `sameAs`: Social and reference profiles.

### B. WebSite Schema (Sitelinks Searchbox)
* **Location**: Emitted globally inside `src/app/layout.tsx`.
* **Properties**:
  * `@type`: `WebSite`
  * `name`: `'GoRentals'`
  * `url`: `'https://www.gorentls.com'`
  * `potentialAction`: Declares a `SearchAction` mapping `urlTemplate` to `https://www.gorentls.com/search?q={search_term_string}` with `query-input` set to `required name=search_term_string`.

---

## 2. Dynamic Page Schemas

### A. BreadcrumbList Schema
* **Location**: Emitted on Category Hubs (`/rent/[category]`) and City-Category Pages (`/rent/[category]/[city]`).
* **Structure**:
  1. Home: `https://www.gorentls.com`
  2. Category Hub: `https://www.gorentls.com/rent/[category]`
  3. City Page (Optional): `https://www.gorentls.com/rent/[category]/[city]`
* **Alignment**: The breadcrumb links match the primary alternates canonical URL definitions exactly.

### B. ItemList Schema (Listing Carousels)
* **Location**: Emitted on Category Hubs and City-Category landing pages containing 1 or more active listings.
* **Properties**:
  * `@type`: `ItemList`
  * `itemListElement`: Iterates over the active listings array, outputting the index position (`position`) and URL structure (`https://www.gorentls.com/listings/${id}`).
* **Impact**: Qualifies search listings to render as carousels in search results.

### C. FAQPage Schema
* **Location**: Emitted on City-Category pages if local FAQ Desk copy is retrieved.
* **Validation Guard**: Matches the visible FAQ accordions rendered in the HTML body exactly.
* **Properties**:
  * `@type`: `FAQPage`
  * `mainEntity`: Maps question (`q`) and answer (`a`) fields.

### D. Product Schema
* **Location**: Emitted on Listing Details pages (`/listings/[id]`).
* **Properties**:
  * `@type`: `Product`
  * `name`: Listing Title
  * `image`: Listing Image Array
  * `description`: Raw listing description (truncated for metadata, full for schema)
  * `offers`: Wraps price (per day rate), priceCurrency (`INR`), availability, and URL in an `Offer` object.

---

## 3. Schema Consolidation & Safeguards
1. **Duplicate Removals**: Organization and WebSite tags were removed from the homepage file [page.tsx](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(public)/page.tsx) to prevent Google parser conflict warnings.
2. **Domain Cleanliness**: All schema URL attributes are prefix-standardized to `https://www.gorentls.com` using a shared baseline structure.
3. **Syntax Validation**: Checked output structures to ensure proper brace matching and string mapping. Schema objects are processed using `JSON.stringify()`, eliminating JSON formatting errors.
