import { validatePdfUpload } from "@paper-viewer/core/upload-validation";
import type { CanonicalTopicAssignment } from "@paper-viewer/core/topic-classification";
import { prisma } from "@paper-viewer/db";
import { ensureLibraryResourceForWorkspacePaper } from "@paper-viewer/db/library-resources";
import { createHash } from "node:crypto";
import { fetchArxivMetadata } from "@/lib/arxiv";
import { requireCurrentUser } from "@/lib/auth";
import { getEnv } from "@/lib/env";
import { storePrivatePdf } from "@/lib/private-storage";
import { findLibraryDuplicate } from "@/lib/library-dedup";
import { libraryResourceReadScopeWhere } from "@/lib/library-access";
import { resolveLlmConfig, type LlmRuntimeConfig } from "@/lib/llm-config";
import { getExistingTopics, assignTopics } from "@/lib/topics";
import { syncPaperTopicsInTransaction } from "@/lib/paper-topics";
import { extractPdfText } from "@/lib/pdf-extract";
import { SafeFetchError, safeFetchUrl } from "@/lib/safe-fetch-url";

type PaperMetadata = {
  title: string;
  authors: string[];
  abstract: string;
  summary: string;
  keywords: string[];
};

function parseArxivId(url: string): string | null {
  const m = url.match(/arxiv\.org\/(?:abs|pdf)\/(\d{4}\.\d{4,5}(?:v\d+)?)/);
  return m ? m[1]! : null;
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

/**
 * P1/D-06: all uploaded bytes are PRIVATE and workspace-owned. S3/MinIO objects
 * get an ownerWorkspaceId + composite tenant FK; Blob objects get a workspace-
 * prefixed private pathname stored as an opaque reference on WorkspacePaper.
 * The legacy global Paper.blobUrl is never written again.
 */
async function storePdfBytes(params: {
  workspaceId: string;
  paperId: string;
  bytes: Uint8Array;
  sha256: string;
  fileName: string;
}): Promise<void> {
  const { workspaceId, paperId, bytes, sha256, fileName } = params;
  const stored = await storePrivatePdf({ workspaceId, paperId, sha256, bytes });

  if (stored.backend === "s3") {
    await prisma.paperFile.create({
      data: {
        paperId,
        ownerWorkspaceId: workspaceId,
        objectKey: stored.objectKey,
        fileName,
        contentType: "application/pdf",
        byteLength: bytes.byteLength,
        sha256,
        status: "ready"
      }
    });
    return;
  }

  await prisma.workspacePaper.update({
    where: { workspaceId_paperId: { workspaceId, paperId } },
    data: { blobUrl: stored.reference }
  });
}

export async function POST(request: Request) {
  const user = await requireCurrentUser();
  const env = getEnv();

  const contentType = request.headers.get("content-type") || "";

  let bytes: Uint8Array;
  let fileName: string;
  let arxivId: string | null = null;
  let pdfUrl: string | null = null;

  if (contentType.includes("application/json")) {
    const body = await request.json() as { url?: string };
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

    if (bytes.byteLength > env.MAX_PDF_UPLOAD_MB * 1024 * 1024) {
      return new Response(`PDF exceeds ${env.MAX_PDF_UPLOAD_MB}MB limit`, { status: 400 });
    }
  } else {
    const formData = await request.formData();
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
      maxBytes: env.MAX_PDF_UPLOAD_MB * 1024 * 1024
    });

    if (!validation.ok) {
      return new Response(validation.reason, { status: 400 });
    }
  }

  // If arxiv URL, check for existing paper to avoid duplicates
  if (arxivId) {
    const existing = await prisma.workspacePaper.findFirst({
      where: {
        workspaceId: user.workspaceId,
        paper: { arxivId },
        state: "visible",
        libraryResource: { is: libraryResourceReadScopeWhere(user.id) }
      }
    });
    if (existing) {
      return Response.json({ ok: true, paperId: existing.paperId });
    }
  }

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
    const hasPdf =
      duplicate !== null &&
      (duplicate.pdfUrl !== null ||
        duplicate.arxivId !== null ||
        duplicate.files.length > 0 ||
        Boolean(duplicate.workspacePapers[0]?.blobUrl));
    if (!hasPdf) {
      try {
        await storePdfBytes({ workspaceId: user.workspaceId, paperId: duplicateId, bytes, sha256, fileName });
        if (pdfUrl) {
          await prisma.paper.update({ where: { id: duplicateId }, data: { pdfUrl } });
        }
      } catch (error) {
        // Attaching is best-effort; pointing at the existing row still beats a twin.
        console.error("[upload] attaching pdf to existing paper failed", duplicateId, error);
      }
    }
    return Response.json({ ok: true, paperId: duplicateId, duplicate: true });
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

  const paper = await prisma.$transaction(async (tx) => {
    const created = await tx.paper.create({
      data: {
        title: metadata.title,
        abstract: metadata.abstract || null,
        authors: metadata.authors,
        source: arxivId ? "arxiv" : "manual",
        ...(publishedAt ? { publishedAt } : {}),
        ...(arxivId ? { arxivId } : {}),
        ...(pdfUrl ? { pdfUrl } : {}),
        workspacePapers: {
          create: {
            workspaceId: user.workspaceId,
            importedById: user.id,
            tags: []
          }
        }
      }
    });

    await ensureLibraryResourceForWorkspacePaper(tx, {
      workspaceId: user.workspaceId,
      paperId: created.id,
      syncState: true
    });

    await syncPaperTopicsInTransaction(tx, {
      workspaceId: user.workspaceId,
      paperId: created.id,
      actorId: user.id,
      topicIds: topicAssignment.topicIds,
      newTopicNames: topicAssignment.newTopicNames,
      mode: "replace"
    });

    return created;
  });

  if (metadata.summary) {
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

  try {
    await storePdfBytes({ workspaceId: user.workspaceId, paperId: paper.id, bytes, sha256, fileName });
  } catch (error) {
    // The paper row is already useful without the file (metadata, analysis);
    // the PDF can be re-attached by uploading again.
    console.error("[upload] storing pdf failed", paper.id, error);
  }

  return Response.json({ ok: true, paperId: paper.id });
}
