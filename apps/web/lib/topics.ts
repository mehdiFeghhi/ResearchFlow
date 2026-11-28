import { prisma } from "@paper-viewer/db";
import {
  parseTopicClassification,
  type CanonicalTopicAssignment,
  type CanonicalTopicCandidate
} from "@paper-viewer/core/topic-classification";
import { listTopics } from "./topic-service";
import type { LlmRuntimeConfig } from "./llm-config";
import { safeFetchUrl } from "./safe-fetch-url";

function fallbackAssignment(keywords: readonly string[]): CanonicalTopicAssignment {
  return { topicIds: [], newTopicNames: keywords.slice(0, 3) };
}

/**
 * P2-T05 — canonical candidates for classification. Each entry carries the
 * stable Topic id and the root-to-topic path the prompt shows the model. Only
 * active topics are candidates; archived topics are not attached to new papers.
 */
export async function getExistingTopics(workspaceId: string): Promise<CanonicalTopicCandidate[]> {
  const topics = await listTopics(prisma, { workspaceId });
  const byId = new Map(topics.map((topic) => [topic.id, topic] as const));
  return topics.map((topic) => {
    const names: string[] = [];
    const seen = new Set<string>();
    let current: (typeof topics)[number] | undefined = topic;
    while (current && !seen.has(current.id)) {
      seen.add(current.id);
      names.unshift(current.name);
      current = current.parentId === null ? undefined : byId.get(current.parentId);
    }
    return { id: topic.id, name: topic.name, path: names.join(" / ") };
  });
}

export async function assignTopics(params: {
  config: LlmRuntimeConfig;
  title: string;
  abstract: string;
  keywords: string[];
  existingTopics: CanonicalTopicCandidate[];
}): Promise<CanonicalTopicAssignment> {
  const { config, title, abstract, keywords, existingTopics } = params;
  const fallback = fallbackAssignment(keywords);

  // P1-T03: same policy as lib/llm.ts — DNS-validated, connection-pinned
  // destination, no redirects (this request carries the API key). The timeout
  // matches llm.ts's per-request ceiling: a non-streaming chat call only
  // receives headers once generation finishes, so it must not be cut off early.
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
          content: "You are a research paper topic classifier. Always respond with pure JSON."
        },
        {
          role: "user",
          content: `Assign 1-3 topics to this paper using the canonical workspace topic list.

Paper title: ${title}
Abstract: ${abstract.slice(0, 500)}
Paper keywords: ${keywords.join(", ")}

Canonical topics (id | path):
${existingTopics.map((topic) => `- ${topic.id} | ${topic.path}`).join("\n") || "- (none yet)"}

Rules:
1. Prefer reusing a topic by its exact id from the list above.
2. Only suggest a newTopicNames entry when no canonical topic matches. A new topic must be a ROOT topic name (English, lowercase, concise, 1-4 words); never invent a parent.
3. Do NOT suggest synonyms of an existing topic (e.g. don't suggest "LLM inference" if "LLM serving" exists).
4. Return 1-3 topics total across both arrays.
5. Use this exact shape: {"topicIds": ["existing-id"], "newTopicNames": ["new root topic"]}`,
        }
      ],
      max_tokens: 16000,
      response_format: { type: "json_object" }
    })
    },
    { redirect: "error", timeoutMs: 120_000 }
  );

  if (!response.ok) return fallback;

  const data = await response.json() as { choices: { message: { content: string } }[] };
  try {
    const parsed = JSON.parse(data.choices[0]!.message.content) as unknown;
    const validated = parseTopicClassification(parsed, existingTopics);
    if (validated.topicIds.length === 0 && validated.newTopicNames.length === 0) {
      return fallback;
    }
    return {
      topicIds: validated.topicIds,
      newTopicNames: validated.newTopicNames
    };
  } catch {
    return fallback;
  }
}
