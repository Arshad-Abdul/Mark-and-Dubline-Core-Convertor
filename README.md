# MARC Workbench — MARC21 & DSpace Dublin Core Converter

Browser-based cataloging workbench and institutional repository metadata converter built for academic libraries (Koha, DSpace, Alma, WorldCat) across five active workflows plus an interactive MARC21 Reference Guide:

1. **MARC21 Workbench** — Inspect, validate (MARC21 + Koha framework), batch-edit (Subfields, Quick Fixes, `=LDR` & `=008` visual/batch editors, Koha `952` Holdings & Barcode builder, Task Presets), diff, deduplicate, audit `856$u` links, copy-catalog by ISBN/Title (LoC SRU, Harvard, OpenLibrary, Google Books), enrich metadata, split/join, and convert between `.mrc`, `.mrk`, MARCXML (`.xml`), `.csv` (UTF-8 BOM / No-BOM / Windows-1252 / ASCII), and `.xlsx`.
2. **Scopus → DSpace Dublin Core** — Convert single or merged Scopus `.csv`/`.tsv`/`.xlsx`/`.xls` exports into DSpace batch metadata-import CSV/XLSX or MARC21, with inline editing, custom columns, QA audit, smart deduplication, and Open API enrichment (OpenAlex, Unpaywall, CrossRef retractions, DOAJ).
3. **Web of Science → DSpace Dublin Core** — Convert Clarivate WoS `.xls`/`.xlsx`/UTF-16LE `.txt`/`.tsv`/`.csv` exports into DSpace CSV/XLSX or MARC21 with print+eISSN normalization and configurable `dc.identifier.wos` / `dc.identifier.other`.
4. **Excel/CSV → MARC21** — Visually map vendor spreadsheets (including repeatable multi-item Koha `952` columns) into Koha/RDA-ready `.mrc`, `.mrk`, or `.xml` with Leader material presets, `008` language/country defaults, saved mapping templates, and split-for-Koha ZIP export.
5. **BibTeX / RIS → DSpace & MARC21** — Convert `.bib`/`.ris` reference files OR fetch live without a file via DOIs/URLs/PMIDs/arXiv, Faculty ORCID, Faculty Name (2-step disambiguation), or Institution + Year range into DSpace CSV/XLSX or MARC21.
6. **Interactive Guide & MARC21 Reference** — Built-in searchable manual covering all 5 modules, Koha & DSpace import standards, `=LDR` 24-char ruler, `=008` 40-char ruler, file encodings, 48 MARC21 tags, and FAQs.

## Project Structure

- `backend/` — Express API (`PORT=4000` by default). Automatically loads `backend/.env`, serves `/api/*`, and serves built `frontend/dist` in single-server production deployments.
- `frontend/` — React 19 + TypeScript + Vite + Tailwind CSS v4 (`localhost:5176` in dev/preview, proxying `/api` to `localhost:4000`).
- `ecosystem.config.cjs` — PM2 production config calibrated for a shared 4 GB RAM / 50 GB SSD VPS.
- `nginx.conf.example` — Nginx reverse-proxy template matching the 150 MB batch upload limit and 180s timeouts.

## Local Development

```bash
npm run install:all   # install backend and frontend dependencies
npm run dev           # start backend (:4000) and frontend (:5176, LAN-exposed)
```

For localhost-only dev without LAN binding, run `npm run dev:local`.

## Testing & Verification

```bash
npm test                                  # backend Jest suite
npm --prefix frontend run test -- --pool=threads   # frontend Vitest suite
npm run lint                              # frontend ESLint check
npm run build                             # TypeScript check + Vite production bundle
```

## VPS / Production Deployment

### Single-Server PM2 + Nginx (Recommended for 4 GB VPS)

```bash
cp backend/.env.example backend/.env      # optionally set POLITE_EMAIL & OPENALEX_API_KEY
npm run install:all
npm run build
pm2 start ecosystem.config.cjs && pm2 save
```

Copy `nginx.conf.example` to `/etc/nginx/sites-available/marc-workbench`, update `server_name`, and enable HTTPS with Certbot.

### Key Environment Variables (`backend/.env` or `ecosystem.config.cjs`)

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `4000` | Backend HTTP port |
| `CORS_ORIGIN` | *(same-origin only in prod)* | Comma-separated allowed frontend origins for split hosting |
| `TRUST_PROXY` | `true` (`1`) | Set `false` only if not behind Nginx / a reverse proxy |
| `MAX_FILE_SIZE_MB` | `50` | Maximum single uploaded file size (MB) |
| `MAX_RECORDS` | `50000` | Maximum records per MARC / tabular conversion |
| `MAX_XLSX_RECORDS` | `20000` | Maximum rows for `.xlsx` exports |
| `MAX_BATCH_FILES` | `25` | Maximum files per batch/merge upload |
| `MAX_BATCH_TOTAL_MB` | `150` | Maximum combined size per batch/merge upload (MB) |
| `RATE_LIMIT_PER_MIN` | `180` | Max general `/api` requests per minute per IP |
| `OUTBOUND_RATE_LIMIT_PER_MIN` | `120` | Max external API enrichment/link-check requests per minute per IP |
| `POLITE_EMAIL` | *(optional)* | Contact email for 10× faster CrossRef, OpenAlex & Unpaywall polite pools |
| `OPENALEX_API_KEY` | *(optional)* | Free key from `openalex.org/settings/api` to avoid shared-IP 429 limits |
| `GOOGLE_BOOKS_API_KEY` | *(optional)* | Optional free Google Books key (1,000 req/day fallback) |
| `VITE_API_URL` | `""` (same origin) | Build-time backend URL for split frontend hosting |
