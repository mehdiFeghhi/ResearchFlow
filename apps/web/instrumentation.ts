/**
 * Next.js instrumentation entry.
 *
 * This file is compiled for both the Node.js and Edge runtimes. It must stay
 * runtime-neutral: Next.js/webpack replaces `process.env.NEXT_RUNTIME` at build
 * time, so the Node-only module below is removed from the Edge instrumentation
 * bundle. All filesystem-dependent logging lives in `instrumentation.node.ts`
 * and must only be loaded from this branch.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { registerNodeInstrumentation } = await import("./instrumentation.node");
    await registerNodeInstrumentation();
  }
}
