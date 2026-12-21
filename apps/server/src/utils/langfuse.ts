import { Langfuse } from "langfuse";
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load apps/server/.env even if this module is evaluated before config/index.ts
// (import order depends on the entry point); otherwise Langfuse is constructed
// without keys and silently drops all traces.
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export const langfuse = new Langfuse({
  publicKey: process.env.LANGFUSE_PUBLIC_KEY,
  secretKey: process.env.LANGFUSE_SECRET_KEY,
  // Default to Langfuse Cloud (documented in README). Self-hosted setups set
  // LANGFUSE_BASE_URL, e.g. http://localhost:3002 with docker-compose (issue #246).
  baseUrl: process.env.LANGFUSE_BASE_URL || "https://cloud.langfuse.com"
});

export default langfuse;