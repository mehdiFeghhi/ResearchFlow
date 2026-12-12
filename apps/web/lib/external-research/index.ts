/**
 * Stable internal surface for M10-C.
 *
 * `server.ts` is intentionally not re-exported: only the service process and
 * its tests construct the HTTP listener. The Tool Gateway imports the typed
 * client and contracts from here.
 */

export * from "./types";
export * from "./errors";
export * from "./config";
export * from "./client";
export * from "./service";
