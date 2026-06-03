# GoRentls Internal Linking & Crawl Map

This document maps out the crawl paths and link distributions implemented to resolve the "Orphan Page" issue, distributing PageRank efficiently from the homepage down to individual listings.

---

## 1. Crawl Path Hierarchy

The website crawl structure is mapped below, establishing clear crawl loops between parent hubs, location pages, and listings:

```
[ Homepage (https://www.gorentls.com) ]
  ├── Header Nav: Browse All (/search) | Owner Stores (/stores) | Help (/help)
  ├── Category Grid links: /rent/cars | /rent/bikes | /rent/cameras | /rent/electronics | /rent/event-equipment
  └── Footer Link Matrix: Direct crawl paths to Category Hubs & Local Money Pages
        │
        ▼
[ Category Hubs (e.g. /rent/cars) ]
  ├── Breadcrumb: Home (/)
  ├── Geo-Targeted link matrix: Links to all 10 cities (e.g. /rent/cars/hyderabad, /rent/cars/bengaluru)
  └── Listings Grid cards: Links to individual listings (/listings/[id])
        │
        ▼
[ City-Category Pages (e.g. /rent/cars/hyderabad) ]
  ├── Breadcrumb Nav: Home (/) | Category Hub (/rent/cars)
  └── Listings Grid cards: Links to individual listings (/listings/[id])
        │
        ▼
[ Listings Detail Pages (/listings/[id]) ]
  ├── Breadcrumb / Back Navigation
  └── Owner Link: Points back to Owner Store Profile (/stores/[owner-id])
        │
        ▲
        ▼
[ Owner Store Pages (/stores/[id]) ]
  ├── Breadcrumb Nav: Home (/) | Stores (/stores)
  └── Product Grid cards: Links back to active listings (/listings/[id])
```

---

## 2. Priority Page Classes & Crawl Equity

### A. Money Pages (Highest Priority)
These pages target primary high-intent keywords and receive direct link support from the global footer:
1. `/rent/cars/hyderabad` (Geo-intent: "Cars in Hyderabad")
2. `/rent/bikes/hyderabad` (Geo-intent: "Bikes in Hyderabad")
3. `/rent/cameras/hyderabad` (Geo-intent: "Cameras in Hyderabad")
4. `/rent/cars/bengaluru` (Geo-intent: "Cars in Bengaluru")
5. `/rent/bikes/bengaluru` (Geo-intent: "Bikes in Bengaluru")
6. `/rent/cameras/bengaluru` (Geo-intent: "Cameras in Bengaluru")
7. `/rent/cars/mumbai` (Geo-intent: "Cars in Mumbai")
8. `/rent/bikes/mumbai` (Geo-intent: "Bikes in Mumbai")
9. `/rent/cameras/mumbai` (Geo-intent: "Cameras in Mumbai")

### B. Category Hubs (Marketplace Core)
These pages rank for broad search intent and distribute PageRank downward to city landing pages:
* `/rent/cars`
* `/rent/bikes`
* `/rent/cameras`
* `/rent/electronics`
* `/rent/event-equipment`

---

## 3. Orphan URL Resolution Details
Before these changes, sitemap URLs like `/rent/cars/hyderabad` had **0 incoming internal links** in the codebase, preventing search bots from discovering them.

### Resolution Steps Deployed:
1. **Footer Matrix**: Injected a direct link grid inside [Footer.tsx](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/layout/Footer.tsx) containing links to Category Hubs and the 9 main Money Pages. This guarantees that Google's crawler registers a link path from the Homepage to the dynamic location pages within 2 clicks.
2. **Hub Location Grid**: Created a "Rent by Location" link module in [CategoryHubPage](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/rent/[category]/page.tsx). It lists all 10 cities, creating 50 inter-linked pathways to location landing pages.
3. **Breadcrumbs Routing**: Modified the breadcrumb header on city pages to point directly back to `/rent/[category]` hubs instead of search filters, creating clear upward loops.
