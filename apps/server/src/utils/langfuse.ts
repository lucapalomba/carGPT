import { Langfuse } from "langfuse";
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Ensure env vars are loaded (though they should be already)
dotenv.config({ path: path.join(__dirname, '../../../.env') });

export const langfuse = new Langfuse({
  publicKey: process.env.LANGFUSE_PUBLIC_KEY,
  secretKey: process.env.LANGFUSE_SECRET_KEY,
  // Default to Langfuse Cloud (documented in README). Self-hosted setups set
  // LANGFUSE_BASE_URL, e.g. http://localhost:3002 with docker-compose (issue #246).
  baseUrl: process.env.LANGFUSE_BASE_URL || "https://cloud.langfuse.com"
});

export default langfuse;