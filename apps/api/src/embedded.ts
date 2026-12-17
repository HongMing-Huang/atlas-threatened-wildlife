// Imported before ./server.js so the API module does not start a second HTTP
// listener: prod-server.ts owns the process and mounts the Hono app itself.
process.env.ATLAS_EMBEDDED = "1";
