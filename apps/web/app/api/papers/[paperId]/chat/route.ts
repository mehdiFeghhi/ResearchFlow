import { prisma } from "@paper-viewer/db";
import { requireCurrentUser } from "@/lib/auth";
import { bindLogContext } from "@/lib/logging/context";
import { withApiCorrelation, withRequestLogging } from "@/lib/logging/http";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";
import { libraryResourceReadScopeWhere } from "@/lib/library-access";
import { canMutatePaperForUser } from "@/lib/paper-access";
import { resolveLlmConfig, type LlmRuntimeConfig } from "@/lib/llm-config";
import { requestChatCompletions } from "@/lib/llm";
import { getPaperText } from "@/lib/paper-text";
import { z } from "zod";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";
import { SMALL_FORM_MAX_BYTES } from "@/lib/http/body-limits";

// Streaming a full answer over a large paper context takes minutes; the
// default function time limit would cut the stream off mid-sentence.
export const maxDuration = 300;

const chatSchema = z.object({
  message: z.string().min(1).max(5000)
});

const log = createLogger({ category: "AI_AND_LLM", subsystem: "LLM" });

async function chatHandler(request: Request, { params }: { params: Promise<{ paperId: string }> }) {
  const user = await requireCurrentUser();
  const { paperId } = await params;
  const startedAt = Date.now();
  bindLogContext({
    userId: user.id,
    workspaceId: user.workspaceId,
    resourceType: "Paper",
    resourceId: paperId,
    operation: "paperChat"
  });

  if (!(await canMutatePaperForUser(user.id, user.workspaceId, paperId))) {
    log.warn(LOG_EVENTS.AUTHZ_ACCESS_DENIED, {
      message: "Paper chat denied: paper is not accessible in this workspace",
      outcome: "DENIED"
    });
    return Response.json({ error: "Paper not found" }, { status: 404 });
  }

  let llm: LlmRuntimeConfig;
  try {
    llm = await resolveLlmConfig(user.workspaceId);
  } catch {
    return Response.json({ error: "LLM 未配置，请在设置页配置" }, { status: 502 });
  }

  // Verify access and load the paper text source.
  const wp = await prisma.workspacePaper.findUnique({
    where: {
      workspaceId_paperId: {
        workspaceId: user.workspaceId,
        paperId
      },
      libraryResource: { is: libraryResourceReadScopeWhere(user.id) }
    },
    include: { paper: true }
  });

  if (!wp) {
    return Response.json({ error: "Paper not found" }, { status: 404 });
  }

  const jsonBody = await readJsonBody(request, { maxBytes: SMALL_FORM_MAX_BYTES });
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsedBody = chatSchema.safeParse(jsonBody.value);
  if (!parsedBody.success) {
    return Response.json({ error: "Validation failed", details: parsedBody.error.issues }, { status: 400 });
  }
  const { message } = parsedBody.data;
  log.info(LOG_EVENTS.LLM_REQUEST_STARTED, {
    message: "Paper chat request started",
    metadata: { messageCharacters: message.length, historyRequested: 20 }
  });

  // Get paper text content (prefer the full text, falling back to the abstract/title when it cannot be fetched)
  const paperContent = (await getPaperText(paperId, user.workspaceId)) ?? wp.paper.abstract ?? wp.paper.title;

  // Save user message (workspace-scoped: chat history is personal but tenant-owned)
  await prisma.paperChatMessage.create({
    data: { paperId, workspaceId: user.workspaceId, userId: user.id, role: "user", content: message }
  });

  // Last 20 messages for context — fetched newest-first then flipped, since
  // asc+take would keep the OLDEST 20 and drop recent turns as the chat grows.
  const history = (
    await prisma.paperChatMessage.findMany({
      where: { paperId, workspaceId: user.workspaceId, userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 20
    })
  ).reverse();

  // Build messages for LLM
  const messages = [
    {
      role: "system",
      // Chat is the one generated surface with no fixed language: it is a
      // conversation, so it answers in whichever language the question was
      // asked in. (Intros and the daily overview are stored artefacts the whole
      // workspace reads, which is why those follow the workspace setting.)
      //
      // The instruction is written in English on purpose: a prompt written in
      // one language pulls the reply towards that language, which is exactly
      // what must not happen here.
      content: `You are a research-paper reading assistant. Below is the full text of the paper the user is reading. Answer their questions from the paper's own content, in plain language. If the paper does not answer the question, say so honestly rather than guessing.

Always reply in the same language the user wrote their question in.

Title: ${wp.paper.title}

Full text:
${paperContent.slice(0, 60000)}`
    },
    ...history.map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content
    }))
  ];

  // Stream response from LLM; retries briefly on 429 — a low-tier Kimi org
  // allows one concurrent request, so chatting while the digest pipeline runs
  // is otherwise rejected instantly.
  const response = await requestChatCompletions(
    llm,
    { model: llm.model, messages, max_tokens: 16000, stream: true },
    { streaming: true }
  );

  if (!response.ok || !response.body) {
    const detail = (await response.text().catch(() => "")).slice(0, 200);
    const failed = new Error(`LLM API error ${response.status}: ${detail}`);
    log.error(response.status === 429 ? LOG_EVENTS.LLM_RATE_LIMITED : LOG_EVENTS.LLM_REQUEST_FAILED, {
      message: "Paper chat LLM request failed",
      durationMs: Date.now() - startedAt,
      error: failed,
      metadata: { status: response.status }
    });
    // 429 after retries = the org's single slot is still busy (digest run or a
    // teammate's analysis); tell the client so it can say so instead of a
    // generic failure.
    if (response.status === 429) {
      return Response.json({ error: "llm_busy" }, { status: 502 });
    }
    return Response.json({ error: "llm_error", detail }, { status: 502 });
  }

  // Transform SSE stream and collect full response
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let fullContent = "";

  const stream = new ReadableStream({
    async start(controller) {
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          const chunk = decoder.decode(value, { stream: true });
          const lines = chunk.split("\n").filter((l) => l.startsWith("data: "));

          for (const line of lines) {
            const data = line.slice(6).trim();
            if (data === "[DONE]") continue;

            try {
              const parsed = JSON.parse(data) as {
                choices: { delta: { content?: string; reasoning_content?: string } }[];
              };
              const content = parsed.choices[0]?.delta?.content;
              if (content) {
                fullContent += content;
                controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ content })}\n\n`));
              }
            } catch {
              // skip unparseable chunks
            }
          }
        }

        // Save assistant message
        if (fullContent) {
          await prisma.paperChatMessage.create({
            data: {
              paperId,
              workspaceId: user.workspaceId,
              userId: user.id,
              role: "assistant",
              content: fullContent
            }
          });
        }

        log.info(LOG_EVENTS.LLM_REQUEST_COMPLETED, {
          message: "Paper chat response streamed",
          durationMs: Date.now() - startedAt,
          metadata: { responseCharacters: fullContent.length }
        });
        controller.enqueue(new TextEncoder().encode("data: [DONE]\n\n"));
        controller.close();
      } catch (err) {
        log.error(LOG_EVENTS.LLM_REQUEST_FAILED, {
          message: "Paper chat stream failed",
          durationMs: Date.now() - startedAt,
          error: err
        });
        controller.error(err);
      }
    }
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      "Connection": "keep-alive"
    }
  });
}

export const POST = withRequestLogging(chatHandler, {
  route: "/api/papers/[paperId]/chat",
  operation: "paperChat"
});

// GET: fetch chat history
async function GETHandler(_request: Request, { params }: { params: Promise<{ paperId: string }> }) {
  const user = await requireCurrentUser();
  const { paperId } = await params;

  const messages = await prisma.paperChatMessage.findMany({
    where: { paperId, workspaceId: user.workspaceId, userId: user.id },
    orderBy: { createdAt: "asc" }
  });

  return Response.json({ messages });
}

export const GET = withApiCorrelation(GETHandler);
