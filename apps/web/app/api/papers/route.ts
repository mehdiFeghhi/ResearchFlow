import { validatePdfBytes, validatePdfUpload } from "@paper-viewer/core/upload-validation";
import type { CanonicalTopicAssignment } from "@paper-viewer/core/topic-classification";
import { prisma } from "@paper-viewer/db";
import { ensureLibraryResourceForWorkspacePaper } from "@paper-viewer/db/library-resources";
import { createHash, randomUUID } from "node:crypto";
import { fetchArxivMetadata } from "@/lib/arxiv";
import { recordAuditSafe } from "@/lib/audit";
import { requireCurrentUser, type CurrentUser } from "@/lib/auth";
import { getEnv } from "@/lib/env";
import { bindLogContext } from "@/lib/logging/context";
import { createLogger } from "@/lib/logging/logger";
import { withRequestLogging } from "@/lib/logging/http";
import { LOG_EVENTS } from "@/lib/logging/types";
import {
  assertPrivateStorageConfigured,
  storePrivatePdf,
  type StoredPdf
} from "@/lib/private-storage";
import { findLibraryDuplicate } from "@/lib/library-dedup";
import { canonicalizeArxivId } from "@/lib/paper-identity";
import { PaperIdentityConflictError, publishPaperOnce } from "@/lib/paper-publication";
import {
  enqueuePaperFileProcessing,
  type DocumentProcessingResult
} from "@/lib/documents/document-lifecycle";
import { resolveLlmConfig, type LlmRuntimeConfig } from "@/lib/llm-config";
import { getExistingTopics, assignTopics } from "@/lib/topics";
import { syncPaperTopicsInTransaction } from "@/lib/paper-topics";
import { extractPdfText } from "@/lib/pdf-extract";
import { SafeFetchError, safeFetchUrl } from "@/lib/safe-fetch-url";
import { bodyErrorResponse, readFormDataBody, readJsonBody } from "@/lib/http/request-body";
import { SMALL_FORM_MAX_BYTES, maxPdfUploadBytes } from "@/lib/http/body-limits";

const log = createLogger({ category: "DOCUMENT_INGESTION", subsystem: "INGESTION" });

async function auditPaperIngested(
  user: CurrentUser,
  paperId: string,
  metadata: Record<string, string | boolean>
): Promise<void> {
  await recordAuditSafe({
    workspaceId: user.workspaceId,
    workspaceName: user.workspaceName ?? user.workspaceId,
    actor: { id: user.id, name: user.name },
    action: "PAPER_INGESTED",
    targetType: "Paper",
    targetId: paperId,
    subsystem: "INGESTION",
    metadata
  });
}

type PaperMetadata = {
  title: string;
  authors: string[];
  abstract: string;
  summary: string;
  keywords: string[];
};

function parseArxivId(url: string): string | null {
  return canonicalizeArxivId(url);
}

/**
 * Publisher sites whose bot protection rejects every server-side download
 * (403 regardless of user agent — verified against dl.acm.org). A human in a
 * browser can open these fine, so the client turns this into an actionable
 * "download it yourself and upload the file" message instead of a bare 403.
 */
const BLOCKED_PDF_HOSTS = ["dl.acm.org", "ieeexplore.ieee.org"];

function isBlockedPdfHost(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return BLOCKED_PDF_HOSTS.some((blocked) => host === blocked || host.endsWith(`.${blocked}`));
  } catch {
    return false;
  }
}

async function fetchPdfFromUrl(url: string): Promise<{ bytes: Uint8Array; fileName: string; arxivId: string | null; sourceUrl: string }> {
  let pdfUrl = url;
  const arxivId = parseArxivId(url);

  if (arxivId) {
    pdfUrl = `https://arxiv.org/pdf/${arxivId}.pdf`;
  }

  // P1-T03: `url` is caller-supplied, so the download runs through the
  // centralized SSRF layer (HTTPS required, every redirect hop re-validated,
  // connection pinned to a validated IP). The body is capped at the same
  // upload limit the handler enforces afterwards, so a hostile server cannot
  // make us buffer an unbounded response.
  const maxBytes = getEnv().MAX_PDF_UPLOAD_MB * 1024 * 1024;
  let res: Response;
  try {
    res = await safeFetchUrl(pdfUrl, { redirect: "follow" }, { timeoutMs: 60_000, maxResponseBytes: maxBytes });
  } catch (error) {
    if (error instanceof SafeFetchError && error.code === "response-too-large") {
      throw new Error(`PDF exceeds ${getEnv().MAX_PDF_UPLOAD_MB}MB limit`);
    }
    throw error;
  }
  if (!res.ok) {
    // Drain rather than leave a half-read body pinning the socket.
    await res.body?.cancel().catch(() => {});
    throw new Error(`Failed to fetch PDF: ${res.status}`);
  }

  const bytes = new Uint8Array(await res.arrayBuffer());
  const fileName = arxivId ? `${arxivId}.pdf` : (pdfUrl.split("/").pop() || "paper.pdf");

  return { bytes, fileName, arxivId, sourceUrl: pdfUrl };
}

async function extractMetadataViaLlm(
  bytes: Uint8Array,
  _fileName: string,
  config: LlmRuntimeConfig
): Promise<PaperMetadata> {
  const fileContent = await extractPdfText(bytes);

  if (!fileContent) {
    throw new Error("Failed to extract text from PDF");
  }

  // P1-T03: credentialed LLM call — pinned destination, redirects rejected.
  const response = await safeFetchUrl(
    `${config.baseUrl}/chat/completions`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${config.apiKey}`
      },
      body: JSON.stringify({
      model: config.model,
      messages: [
        {
          role: "system",
          content: "你是一个学术论文元数据提取助手。始终返回纯 JSON。"
        },
        {
          role: "system",
          content: fileContent.slice(0, 10000)
        },
        {
          role: "user",
          content: `请从上面的论文内容中提取元数据。

重要要求：
1. authors 必须包含论文中列出的所有作者，不要遗漏
2. title 使用论文的英文原标题
3. abstract 使用论文的英文原文摘要

返回 JSON：
{
  "title": "论文完整标题（英文原文）",
  "authors": ["Author1 Full Name", "Author2 Full Name", "...每一个作者"],
  "abstract": "完整的英文摘要",
  "summary": "论文核心内容概述（中文，3-5句话）",
  "keywords": ["english keyword1", "english keyword2", "english keyword3"]
}

注意：keywords 必须用英文，小写，简洁（1-4个词）。`
        }
      ],
      max_tokens: 16000,
      response_format: { type: "json_object" }
    })
    },
    { redirect: "error", timeoutMs: 120_000 }
  );

  if (!response.ok) {
    throw new Error(`LLM API error: ${response.status}`);
  }

  const data = await response.json() as { choices: { message: { content: string } }[] };
  let jsonStr = data.choices[0]!.message.content.trim();
  if (jsonStr.startsWith("```")) {
    jsonStr = jsonStr.replace(/^```(?:json)?\n?/, "").replace(/\n?```$/, "");
  }
  return JSON.parse(jsonStr);
}

type StorageFailureCode = "storage_unavailable" | "storage_failed";

const STORAGE_FAILURE_MESSAGES: Record<StorageFailureCode, string> = {
  storage_unavailable:
    "Private PDF storage is not configured on this deployment. Ask an administrator to configure S3/MinIO or Vercel Blob.",
  storage_failed:
    "The PDF could not be stored privately. Please try again; if the problem persists, contact an administrator."
};

/** Provider error messages can contain endpoints/buckets; log only stable codes. */
function errorContext(error: unknown): { errorName: string; errorCode?: string } {
  if (!(error instanceof Error)) {
    return { errorName: "UnknownError" };
  }
  const code = (error as Error & { code?: unknown }).code;
  return {
    errorName: error.name,
    ...(typeof code === "string" || typeof code === "number" ? { errorCode: String(code) } : {})
  };
}

/**
 * Structured, non-sensitive failure for the client. The correlation id is for
 * server logs only; neither storage endpoints nor provider errors are returned.
 */
function storageFailureResponse(params: {
  code: StorageFailureCode;
  correlationId: string;
  workspaceId: string;
  paperId?: string;
  error: unknown;
}): Response {
  const context = errorContext(params.error);
  log.error(params.code === "storage_unavailable" ? LOG_EVENTS.STORAGE_CONFIGURATION_MISSING : LOG_EVENTS.PRIVATE_PDF_STORAGE_FAILED, {
    message: "PDF ingestion failed at private storage",
    error: params.error,
    workspaceId: params.workspaceId,
    ...(params.paperId ? { resourceType: "Paper", resourceId: params.paperId } : {}),
    metadata: { code: params.code, correlationId: params.correlationId, ...context }
  });
  log.error(LOG_EVENTS.INGESTION_FAILED, {
    message: "PDF ingestion failed",
    error: params.error,
    workspaceId: params.workspaceId,
    ...(params.paperId ? { resourceType: "Paper", resourceId: params.paperId } : {}),
    metadata: { code: params.code, correlationId: params.correlationId }
  });

  return Response.json(
    {
      error: params.code,
      message: STORAGE_FAILURE_MESSAGES[params.code],
      correlationId: params.correlationId
    },
    { status: params.code === "storage_unavailable" ? 503 : 502 }
  );
}

/** Preflight so a missing backend fails before any Paper row is created. */
function requirePrivateStorage(workspaceId: string): Response | null {
  try {
    assertPrivateStorageConfigured();
    return null;
  } catch (error) {
    return storageFailureResponse({
      code: "storage_unavailable",
      correlationId: randomUUID(),
      workspaceId,
      error
    });
  }
}

/**
 * The private object is already durable, but the database rows that make it
 * usable were not. Never delete the object here: another in-flight writer may
 * have the same content-addressed key, and a zero-reference snapshot cannot
 * prove the absence of an in-flight reference. The object is retained for
 * deferred reconciliation; no Paper was published by this request.
 */
function paperPersistFailureResponse(params: {
  correlationId: string;
  workspaceId: string;
  paperId?: string;
  error: unknown;
}): Response {
  log.error(LOG_EVENTS.STORAGE_METADATA_PERSISTENCE_FAILED, {
    message: "PDF object was stored but its paper metadata could not be saved",
    error: params.error,
    workspaceId: params.workspaceId,
    ...(params.paperId ? { resourceType: "Paper", resourceId: params.paperId } : {}),
    metadata: { correlationId: params.correlationId, ...errorContext(params.error) }
  });
  log.error(LOG_EVENTS.INGESTION_FAILED, {
    message: "PDF ingestion failed while persisting paper metadata",
    error: params.error,
    workspaceId: params.workspaceId,
    ...(params.paperId ? { resourceType: "Paper", resourceId: params.paperId } : {}),
    metadata: { correlationId: params.correlationId }
  });

  return Response.json(
    {
      error: "paper_persist_failed",
      message:
        "The PDF was stored, but the paper record could not be saved. Please try again; if the problem persists, contact an administrator.",
      correlationId: params.correlationId
    },
    { status: 500 }
  );
}

function paperFileCreateData(params: {
  workspaceId: string;
  paperId: string;
  fileName: string;
  byteLength: number;
  sha256: string;
  objectKey: string;
}) {
  return {
    paperId: params.paperId,
    ownerWorkspaceId: params.workspaceId,
    objectKey: params.objectKey,
    fileName: params.fileName,
    contentType: "application/pdf",
    byteLength: params.byteLength,
    sha256: params.sha256,
    status: "ready" as const
  };
}

/**
 * T3-6 — one canonical processing handoff for every ingestion branch.
 *
 * A storage or enqueue failure never fails the upload itself; the paper and its
 * durable bytes remain valid, and bounded backfill can pick the version up
 * later. The response carries only a stable state, never provider details.
 */
async function startDocumentProcessing(params: {
  workspaceId: string;
  paperId: string;
  paperFileId: string;
  createdById: string;
}): Promise<DocumentProcessingResult | { state: "ENQUEUE_FAILED" }> {
  try {
    return await enqueuePaperFileProcessing(prisma, params);
  } catch (error) {
    log.error(LOG_EVENTS.DOCUMENT_PROCESSING_FAILED, {
      workspaceId: params.workspaceId,
      resourceType: "Paper",
      resourceId: params.paperId,
      operation: "ingestPaper",
      error,
      outcome: "FAILURE",
      metadata: { paperId: params.paperId, paperFileId: params.paperFileId }
    });
    return { state: "ENQUEUE_FAILED" };
  }
}

async function ingestPaperHandler(request: Request) {
  const user = await requireCurrentUser();
  const env = getEnv();
  const startedAt = Date.now();

  const contentType = request.headers.get("content-type") || "";
  const source = contentType.includes("application/json") ? "url" : "upload";

  bindLogContext({
    userId: user.id,
    workspaceId: user.workspaceId,
    operation: "ingestPaper",
    resourceType: "Paper"
  });
  log.info(LOG_EVENTS.INGESTION_STARTED, {
    message: "PDF ingestion started",
    metadata: { source }
  });

  let bytes: Uint8Array;
  let fileName: string;
  let arxivId: string | null = null;
  let pdfUrl: string | null = null;

  if (contentType.includes("application/json")) {
    const jsonBody = await readJsonBody(request, { maxBytes: SMALL_FORM_MAX_BYTES });
    if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
    const body = jsonBody.value as { url?: string };
    const url = body.url?.trim();
    if (!url) {
      return new Response("URL is required", { status: 400 });
    }

    if (isBlockedPdfHost(url)) {
      return Response.json({ error: "publisher_blocked" }, { status: 400 });
    }

    try {
      const result = await fetchPdfFromUrl(url);
      bytes = result.bytes;
      fileName = result.fileName;
      arxivId = result.arxivId;
      pdfUrl = result.sourceUrl;
    } catch (e) {
      return new Response(e instanceof Error ? e.message : "Failed to fetch PDF", { status: 400 });
    }

    const validation = validatePdfBytes({
      bytes,
      maxBytes: env.MAX_PDF_UPLOAD_MB * 1024 * 1024
    });
    if (!validation.ok) {
      return new Response(validation.reason, { status: 400 });
    }
  } else {
    const formResult = await readFormDataBody(request, {
      maxBytes: maxPdfUploadBytes(env.MAX_PDF_UPLOAD_MB)
    });
    if (!formResult.ok) return bodyErrorResponse(formResult);
    const formData = formResult.value;
    const file = formData.get("pdf");

    if (!(file instanceof File)) {
      return new Response("PDF file is required", { status: 400 });
    }

    bytes = new Uint8Array(await file.arrayBuffer());
    fileName = file.name;

    const validation = validatePdfUpload({
      fileName: file.name,
      contentType: file.type,
      byteLength: bytes.byteLength,
      maxBytes: env.MAX_PDF_UPLOAD_MB * 1024 * 1024,
      bytes
    });

    if (!validation.ok) {
      return new Response(validation.reason, { status: 400 });
    }
  }

  if (pdfUrl) {
    log.info(LOG_EVENTS.INGESTION_DOWNLOAD_COMPLETED, {
      message: "PDF downloaded from its source",
      metadata: { source, byteLength: bytes.byteLength, arxiv: Boolean(arxivId) }
    });
  }
  log.info(LOG_EVENTS.INGESTION_PDF_VALIDATED, {
    message: "PDF bytes validated",
    metadata: { source, byteLength: bytes.byteLength, arxiv: Boolean(arxivId) }
  });

  // Resolve the LLM configuration once (DB first, env as fallback); it is null when
  // unconfigured, and metadata and topics each degrade softly on their own.
  const llm = await resolveLlmConfig(user.workspaceId).catch(() => null);

  // arXiv papers prefer metadata from the official API (free, authoritative, no LLM
  // needed); LLM extraction only serves non-arXiv PDFs.
  let metadata: PaperMetadata;
  let publishedAt: Date | null = null;
  const arxivMeta = arxivId ? await fetchArxivMetadata(arxivId).catch(() => null) : null;
  if (arxivMeta) {
    metadata = {
      title: arxivMeta.title,
      authors: arxivMeta.authors,
      abstract: arxivMeta.abstract,
      summary: "",
      keywords: []
    };
    publishedAt = arxivMeta.publishedAt ? new Date(arxivMeta.publishedAt) : null;
  } else {
    try {
      if (!llm) throw new Error("LLM not configured");
      metadata = await extractMetadataViaLlm(bytes, fileName, llm);
    } catch {
      metadata = {
        title: fileName.replace(/\.pdf$/i, ""),
        authors: [],
        abstract: "",
        summary: "",
        keywords: []
      };
    }
  }

  const sha256 = createHash("sha256").update(bytes).digest("hex");

  // The same article must never enter the library twice, whichever door it
  // comes through — this mirrors the save button's check. When the duplicate
  // sits in the library WITHOUT a PDF (a saved conference row, typically),
  // uploading its PDF really means "give that paper the file": attach the
  // bytes to the existing row instead of creating a twin.
  const duplicateId = await findLibraryDuplicate(user.id, user.workspaceId, {
    title: metadata.title,
    arxivId
  });
  if (duplicateId) {
    const duplicate = await prisma.paper.findUnique({
      where: { id: duplicateId },
      select: {
        pdfUrl: true,
        arxivId: true,
        // P1/D-06: only workspace-owned bytes count. The legacy global
        // Paper.blobUrl is a public URL and is deliberately ignored.
        files: {
          where: { ownerWorkspaceId: user.workspaceId },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: { id: true },
          take: 1
        },
        workspacePapers: {
          where: { workspaceId: user.workspaceId },
          select: { blobUrl: true },
          take: 1
        }
      }
    });
    const hasStoredBytes =
      duplicate !== null &&
      (duplicate.files.length > 0 || Boolean(duplicate.workspacePapers[0]?.blobUrl));
    if (hasStoredBytes) {
      const existingPaperFileId = duplicate?.files[0]?.id ?? null;
      const documentProcessing = existingPaperFileId
        ? await startDocumentProcessing({
            workspaceId: user.workspaceId,
            paperId: duplicateId,
            paperFileId: existingPaperFileId,
            createdById: user.id
          })
        : { state: "STORAGE_UNSUPPORTED" as const };
      await auditPaperIngested(user, duplicateId, {
        source,
        duplicate: true,
        reusedExistingBytes: true
      });
      log.info(LOG_EVENTS.INGESTION_COMPLETED, {
        message: "Duplicate paper already has durable workspace-owned bytes",
        resourceType: "Paper",
        resourceId: duplicateId,
        durationMs: Date.now() - startedAt,
        metadata: { source, duplicate: true, reusedExistingBytes: true }
      });
      return Response.json({ ok: true, paperId: duplicateId, duplicate: true, documentProcessing });
    }

    // Remote provenance is not durable storage: arxivId/pdfUrl only let the
    // viewer re-fetch. An explicit upload must still persist its bytes.
    const unavailable = requirePrivateStorage(user.workspaceId);
    if (unavailable) {
      return unavailable;
    }

    let stored: StoredPdf;
    try {
      stored = await storePrivatePdf({
        workspaceId: user.workspaceId,
        paperId: duplicateId,
        sha256,
        bytes
      });
    } catch (error) {
      return storageFailureResponse({
        code: "storage_failed",
        correlationId: randomUUID(),
        workspaceId: user.workspaceId,
        paperId: duplicateId,
        error
      });
    }

    try {
      let attachedPaperFileId: string | null = null;
      await prisma.$transaction(async (tx) => {
        if (stored.backend === "s3") {
          const createdFile = await tx.paperFile.create({
            data: paperFileCreateData({
              workspaceId: user.workspaceId,
              paperId: duplicateId,
              fileName,
              byteLength: bytes.byteLength,
              sha256,
              objectKey: stored.objectKey
            })
          });
          attachedPaperFileId = createdFile.id;
        } else {
          await tx.workspacePaper.update({
            where: { workspaceId_paperId: { workspaceId: user.workspaceId, paperId: duplicateId } },
            data: { blobUrl: stored.reference }
          });
        }

        if (pdfUrl) {
          await tx.paper.update({ where: { id: duplicateId }, data: { pdfUrl } });
        }
      });
      const documentProcessing = attachedPaperFileId
        ? await startDocumentProcessing({
            workspaceId: user.workspaceId,
            paperId: duplicateId,
            paperFileId: attachedPaperFileId,
            createdById: user.id
          })
        : { state: "STORAGE_UNSUPPORTED" as const };
      await auditPaperIngested(user, duplicateId, {
        source,
        duplicate: true,
        attachedBytes: true
      });
      log.info(LOG_EVENTS.INGESTION_COMPLETED, {
        message: "Bytes attached to an existing paper",
        resourceType: "Paper",
        resourceId: duplicateId,
        durationMs: Date.now() - startedAt,
        metadata: { source, duplicate: true, attachedBytes: true, backend: stored.backend }
      });
      return Response.json({
        ok: true,
        paperId: duplicateId,
        duplicate: true,
        documentProcessing
      });
    } catch (error) {
      // The existing Paper and its metadata are untouched; the just-written
      // object is retained rather than risk deleting a concurrent reference.
      return paperPersistFailureResponse({
        correlationId: randomUUID(),
        workspaceId: user.workspaceId,
        paperId: duplicateId,
        error
      });
    }
  }

  // Storage is a hard prerequisite for a new local/URL paper. Check before the
  // topic LLM call and, critically, before the Paper transaction.
  const unavailable = requirePrivateStorage(user.workspaceId);
  if (unavailable) {
    return unavailable;
  }

  const existingTopics = await getExistingTopics(user.workspaceId);
  let topicAssignment: CanonicalTopicAssignment;
  try {
    if (!llm) throw new Error("LLM not configured");
    topicAssignment = await assignTopics({
      config: llm,
      title: metadata.title,
      abstract: metadata.abstract,
      keywords: metadata.keywords,
      existingTopics
    });
  } catch {
    topicAssignment = {
      topicIds: [],
      newTopicNames: metadata.keywords.slice(0, 3)
    };
  }

  // Write the private object before publishing any Paper row. The id is
  // generated locally, so no other request can discover/adopt the Paper until
  // the bytes are already durable. If the following transaction fails, the
  // object is retained as an orphan; there is no Paper to roll back and no
  // object deletion that could race a concurrent writer.
  const paperId = randomUUID();
  let stored: StoredPdf;
  try {
    stored = await storePrivatePdf({
      workspaceId: user.workspaceId,
      paperId,
      sha256,
      bytes
    });
  } catch (error) {
    return storageFailureResponse({
      code: "storage_failed",
      correlationId: randomUUID(),
      workspaceId: user.workspaceId,
      paperId,
      error
    });
  }

  log.info(LOG_EVENTS.INGESTION_STORAGE_PERSISTED, {
    message: "PDF object persisted before publishing the paper row",
    resourceType: "Paper",
    resourceId: paperId,
    metadata: { source, backend: stored.backend, byteLength: bytes.byteLength }
  });

  let publication;
  let publishedPaperFileId: string | null = null;
  try {
    publication = await publishPaperOnce({
      db: prisma,
      userId: user.id,
      workspaceId: user.workspaceId,
      identity: {
        title: metadata.title,
        arxivId,
        source: arxivId ? "arxiv" : "manual"
      },
      metadata: {
        id: paperId,
        abstract: metadata.abstract || null,
        authors: metadata.authors,
        ...(publishedAt ? { publishedAt } : {}),
        ...(pdfUrl ? { pdfUrl } : {})
      },
      // The service owns the global Paper row. This callback only creates
      // Workspace-owned rows; a reused global Paper still gets this
      // Workspace's association, file metadata and catalog entry.
      publish: async (tx, resolved) => {
        const resolvedPaperId = resolved.paper.id;
        await tx.workspacePaper.create({
          data: {
            workspaceId: user.workspaceId,
            paperId: resolvedPaperId,
            importedById: user.id,
            tags: [],
            ...(stored.backend === "blob" ? { blobUrl: stored.reference } : {})
          }
        });

        if (stored.backend === "s3") {
          const createdFile = await tx.paperFile.create({
            data: paperFileCreateData({
              workspaceId: user.workspaceId,
              paperId: resolvedPaperId,
              fileName,
              byteLength: bytes.byteLength,
              sha256,
              objectKey: stored.objectKey
            })
          });
          publishedPaperFileId = createdFile.id;
        }

        // A newly created Paper already carries pdfUrl in its create data; a
        // reused global Paper learns the new remote provenance here.
        if (pdfUrl && !resolved.paperCreated) {
          await tx.paper.update({
            where: { id: resolvedPaperId },
            data: { pdfUrl }
          });
        }

        await ensureLibraryResourceForWorkspacePaper(tx, {
          workspaceId: user.workspaceId,
          paperId: resolvedPaperId,
          syncState: true
        });

        await syncPaperTopicsInTransaction(tx, {
          workspaceId: user.workspaceId,
          paperId: resolvedPaperId,
          actorId: user.id,
          topicIds: topicAssignment.topicIds,
          newTopicNames: topicAssignment.newTopicNames,
          mode: "replace"
        });

        return { id: resolvedPaperId };
      }
    });
  } catch (error) {
    if (error instanceof PaperIdentityConflictError) {
      return Response.json(
        {
          error: "paper_identity_conflict",
          message: "This paper's DOI and arXiv identifiers point at different records.",
          correlationId: randomUUID()
        },
        { status: 409 }
      );
    }
    return paperPersistFailureResponse({
      correlationId: randomUUID(),
      workspaceId: user.workspaceId,
      paperId,
      error
    });
  }

  if (publication.kind === "duplicate") {
    // A concurrent request won the publication race. Its Paper is already
    // published with durable bytes, so this request adopts that identity and
    // leaves the object it wrote as a retained orphan (never deletes it).
    const adoptedFile = await prisma.paperFile.findFirst({
      where: { ownerWorkspaceId: user.workspaceId, paperId: publication.paperId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { id: true }
    });
    const documentProcessing = adoptedFile
      ? await startDocumentProcessing({
          workspaceId: user.workspaceId,
          paperId: publication.paperId,
          paperFileId: adoptedFile.id,
          createdById: user.id
        })
      : { state: "STORAGE_UNSUPPORTED" as const };
    await auditPaperIngested(user, publication.paperId, {
      source,
      duplicate: true,
      racedPublication: true
    });
    log.info(LOG_EVENTS.INGESTION_COMPLETED, {
      message: "Concurrent ingestion adopted the published paper identity",
      resourceType: "Paper",
      resourceId: publication.paperId,
      durationMs: Date.now() - startedAt,
      metadata: { source, duplicate: true, racedPublication: true, backend: stored.backend }
    });
    return Response.json({
      ok: true,
      paperId: publication.paperId,
      duplicate: true,
      documentProcessing
    });
  }

  const paper = publication.value;
  if (metadata.summary && publication.paperCreated) {
    await prisma.paperAnalysis.create({
      data: {
        paperId: paper.id,
        workspaceId: user.workspaceId,
        summary: metadata.summary,
        keywords: metadata.keywords,
        model: "deepseek"
      }
    });
  }

  await auditPaperIngested(user, paper.id, {
    source,
    duplicate: false,
    arxiv: Boolean(arxivId)
  });
  const documentProcessing = publishedPaperFileId
    ? await startDocumentProcessing({
        workspaceId: user.workspaceId,
        paperId: paper.id,
        paperFileId: publishedPaperFileId,
        createdById: user.id
      })
    : { state: "STORAGE_UNSUPPORTED" as const };
  log.info(LOG_EVENTS.INGESTION_COMPLETED, {
    message: "PDF ingestion completed",
    resourceType: "Paper",
    resourceId: paper.id,
    durationMs: Date.now() - startedAt,
    metadata: { source, duplicate: false, backend: stored.backend, byteLength: bytes.byteLength }
  });
  return Response.json({ ok: true, paperId: paper.id, documentProcessing });
}

export const POST = withRequestLogging(ingestPaperHandler, {
  route: "/api/papers",
  operation: "ingestPaper"
});
