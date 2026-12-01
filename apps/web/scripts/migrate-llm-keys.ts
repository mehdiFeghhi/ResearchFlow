/**
 * Explicit maintenance runner for stored credentials (P1-T02 / P1-T06).
 *
 *   pnpm llm:keys:migrate   # legacy plaintext -> versioned envelope (idempotent, LLM only)
 *   pnpm llm:keys:rotate    # re-encrypt old key versions under the active KEK (LLM + embedding)
 *
 * Prints aggregate counts only — never a key, envelope, or row id. Requires the
 * same env as the app (the root scripts load `.env` via dotenv).
 */

import { prisma } from "@paper-viewer/db";
import { getActiveEncryptionKey } from "../lib/encryption";
import {
  countEnvelopesNeedingHistoricalKeys,
  migrateLegacyLlmApiKeys,
  rotateEmbeddingApiKeys,
  rotateLlmApiKeys
} from "../lib/llm-key-store";

async function main(): Promise<void> {
  const command = process.argv[2] ?? "migrate";
  if (command === "migrate") {
    const summary = await migrateLegacyLlmApiKeys(prisma);
    console.log(`llm key migration: ${JSON.stringify(summary)}`);
    return;
  }
  if (command === "rotate") {
    const activeKey = getActiveEncryptionKey();
    const llm = await rotateLlmApiKeys(prisma, { activeKey });
    const embedding = await rotateEmbeddingApiKeys(prisma, { activeKey });
    const readiness = await countEnvelopesNeedingHistoricalKeys(prisma, activeKey.version);
    console.log(`llm key rotation: ${JSON.stringify(llm)}`);
    console.log(`embedding key rotation: ${JSON.stringify(embedding)}`);
    console.log(`rotation readiness: ${JSON.stringify(readiness)}`);
    // Fail loudly so automation cannot remove the historical KEK while any
    // credential (LLM or embedding) still depends on it.
    if (readiness.total > 0) {
      console.error(
        "Historical KEK still required: do not remove LLM_KEY_ENCRYPTION_SECRET_<version> until rotation readiness reports total = 0."
      );
      process.exitCode = 1;
    }
    return;
  }
  console.error("Usage: migrate-llm-keys [migrate|rotate]");
  process.exitCode = 1;
}

main()
  .catch((error: unknown) => {
    // Encryption errors are generic by design; do not print objects or stacks
    // that might carry configuration, and never echo the failing key.
    console.error("LLM key maintenance failed:", error instanceof Error ? error.message : "unknown error");
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
