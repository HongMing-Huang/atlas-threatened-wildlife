// Load .env before any module reads process.env. Imported first by entry points.
try {
  process.loadEnvFile?.();
} catch {
  // .env is optional; hosted environments inject variables directly.
}
