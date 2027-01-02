// PM2 production configuration calibrated for a shared 4 GB RAM / 50 GB SSD VPS
// Run: pm2 start ecosystem.config.cjs && pm2 save
module.exports = {
  apps: [
    {
      name: 'marc-workbench',
      script: './backend/src/index.js',
      cwd: __dirname,
      // Keep single instance so in-memory Upload-Once session cache works consistently
      instances: 1,
      exec_mode: 'fork',
      // Cap Node heap at 1 GB so heavy 50k-record conversions never starve co-hosted apps
      node_args: '--max-old-space-size=1024',
      max_memory_restart: '1200M',
      env: {
        NODE_ENV: 'production',
        PORT: 4000,
        TRUST_PROXY: 'true',
        MAX_FILE_SIZE_MB: '50',
        MAX_RECORDS: '50000',
        MAX_XLSX_RECORDS: '20000',
        MAX_BATCH_FILES: '25',
        MAX_BATCH_TOTAL_MB: '150',
        RATE_LIMIT_PER_MIN: '180',
        OUTBOUND_RATE_LIMIT_PER_MIN: '120',
        SESSION_CACHE_TTL_MIN: '20',
        SESSION_CACHE_MAX_MB: '500',
        // Optional free bibliographic API settings (recommended in production; or configure in backend/.env)
        // POLITE_EMAIL: 'library@yourdomain.edu',
        // OPENALEX_API_KEY: '',
        // GOOGLE_BOOKS_API_KEY: '',
      },
    },
  ],
};
