# Catalog Convertor

Web utility for converting library and institutional repository metadata across four workflows:

1. **MARC21 Conversion** — convert single files or multi-file batches between Binary MARC (`.mrc`), MarcEdit Mnemonic (`.mrk`), MARCXML (`.xml`), CSV (`.csv`), and Excel (`.xlsx`, `.xls` input) with tag filtering, validation warnings, and full UTF-8 preservation.
2. **Scopus → DSpace Dublin Core** — convert Elsevier Scopus CSV/TSV/Excel exports into DSpace 5–8 batch metadata-import CSV (`id`, `collection`, and 14 Dublin Core fields).
3. **Web of Science → DSpace Dublin Core** — convert Clarivate Web of Science `.xls`, `.xlsx`, UTF-16LE `.txt`/`.tsv`, and `.csv` exports into DSpace Dublin Core CSV (combining print `ISSN` and `eISSN`, normalizing DOIs, and supporting `dc.identifier.wos` or `dc.identifier.other`).
4. **Catalog → Standard Book CSV** — map any `.mrc`, `.mrk`, `.xml`, `.csv`, `.tsv`, or Excel file into a 12-column Book Catalog CSV (`title`, `author`, `isbn`, `publisher`, `year`, `subject` + split subject columns, `description`, `coverUrl`, `category`, `pages`, `url`, `price`), with manual field overrides, fallback values, Excel-safe hyphenated ISBN formatting, and check-digit-validated ISBN recovery from DOI/URL fields.

## Project Structure

- `backend/` — Express API (`PORT=4000` by default). Serves `/api/*` endpoints and automatically serves `frontend/dist` in single-server production deployments.
- `frontend/` — React + TypeScript + Vite + Tailwind UI (`localhost:5176` in dev and preview, proxying `/api` to `localhost:4000`).

## Local Development

```bash
npm run install:all   # install backend and frontend dependencies
npm run dev           # start backend (:4000) and frontend (:5176, LAN-exposed)
```

For localhost-only dev without LAN binding, run `npm run dev:local`.

## Testing & Verification

```bash
npm test              # backend Jest suite
npm run lint          # frontend ESLint check
npm run build         # TypeScript check + Vite production bundle
```

## Hosting & Production Deployment

### Option A: Single-Server Hosting (Render, Railway, Fly.io, VPS, Docker)

Build the frontend and start the Express server — Express automatically serves `frontend/dist` alongside `/api`:

```bash
npm run install:all
npm run build
npm start
```

### Option B: Split Hosting (e.g. Vercel / Netlify + Backend Server)

1. Deploy `backend/` with `CORS_ORIGIN` set to your frontend origin (comma-separated if multiple).
2. Deploy `frontend/` with `VITE_API_URL=https://your-api-domain.example` set at build time.

### Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `4000` | Backend HTTP port |
| `CORS_ORIGIN` | `*` (reflected) | Comma-separated allowed frontend origins |
| `MAX_FILE_SIZE_MB` | `50` | Maximum upload size per file (MB) |
| `MAX_BATCH_FILES` | `50` | Maximum files per MARC batch upload |
| `RATE_LIMIT_PER_MIN` | `180` | Max API requests per minute per IP |
| `TRUST_PROXY` | `true` (`1`) | Set to `false` only if not behind a reverse proxy |
| `VITE_API_URL` | `""` (same origin) | Optional backend base URL for split frontend hosting |
