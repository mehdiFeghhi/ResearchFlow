"use client";

import dynamic from "next/dynamic";

/**
 * Client-only boundary for the read-only PDF.js viewer. Importing pdf.js at
 * module scope from a Server Component evaluated browser globals on the server
 * (the paper-route `window/document is not defined` warning); dynamic ssr:false
 * keeps that bundle out of server evaluation while preserving the same viewer.
 */
const LoadedPdfReader = dynamic(() => import("./pdf-reader").then((module) => module.PdfReader), {
  ssr: false,
  loading: () => (
    <div className="flex h-[calc(100vh-3rem)] items-center justify-center rounded border border-border bg-surface text-sm text-muted">
      Loading PDF…
    </div>
  )
});

export function PdfReaderClient({ url, title }: { url: string; title: string }) {
  return <LoadedPdfReader title={title} url={url} />;
}
