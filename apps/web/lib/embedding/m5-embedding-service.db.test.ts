import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { createHash } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import {
  createExtractedPage,
  createExtractionBlock,
  createExtractionRun,
  startExtractionRun,
  succeedExtractionRun
} from "@paper-viewer/db/extraction";
import { buildChunkSetFromExtractionRun } from "@paper-viewer/db/chunking";
import { planEmbeddingGeneration } from "@paper-viewer/db/embeddings";
import { computeConfigFingerprint } from "@paper-viewer/db/embedding-identity";
import { createEmbeddingIndexTaskHandler } from "./index-task-handler";
import { InMemoryEmbeddingSink } from "./sink";
import { resolveEmbeddingConfig, resolveEmbeddingContract } from "./config";
import { clearEmbeddingServiceMetadataCache } from "./service-metadata";
import { embedRetrievalQuery } from "../retrieval-v2/query-embedding";

/**
 * M5 end-to-end: a real HTTP embedding service (fake vectors), the real
 * Workspace configuration resolver, the real provider client, the real outbox
 * handler and an in-memory sink. Real PostgreSQL is required.
 *
 * The real BGE-M3 + Qdrant run is recorded separately in the M5 audit; this
 * suite proves the URL-based integration and lifecycle deterministically.
 */
const databaseUrl = process.env.T3_5_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|t3_5|m5/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive M5 tests against "${databaseName}": the database name must contain "test", "t3_5" or "m5".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("T3_5_TEST_DATABASE_URL must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) assertDisposableDatabase(databaseUrl);
const describeDb = databaseUrl ? describe : describe.skip;

const RUN = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const DIMENSIONS = 8;
const API_KEY = "m5-service-key";
const MODEL = "test-model";
const REVISION = "rev-1";

let prisma: PrismaClient;
let sequence = 0;

type FakeService = {
  url: string;
  requests: { health: number; models: number; embeddings: number };
  lastInputs: string[];
  lastModel: string | null;
  server: Server;
  close(): Promise<void>;
};

function deterministicVector(text: string): number[] {
  const values: number[] = [];
  let block = 0;
  while (values.length < DIMENSIONS) {
    const digest = createHash("sha256").update(`${block}:${text}`, "utf8").digest();
    for (const byte of digest) {
      values.push((byte / 255) * 2 - 1);
      if (values.length >= DIMENSIONS) break;
    }
    block += 1;
  }
  const norm = Math.sqrt(values.reduce((sum, value) => sum + value * value, 0));
  return values.map((value) => value / norm);
}

function json(response: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(body)
  });
  response.end(body);
}

async function readBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? (JSON.parse(text) as unknown) : null;
}

async function startFakeService(
  options: { revision?: string; failEmbeddings?: boolean; requireKey?: boolean } = {}
): Promise<FakeService> {
  const revision = options.revision ?? REVISION;
  const requests = { health: 0, models: 0, embeddings: 0 };
  let lastInputs: string[] = [];
  let lastModel: string | null = null;

  const server = createServer(async (request, response) => {
    const path = (request.url ?? "").split("?")[0];
    if (path === "/health") {
      requests.health += 1;
      json(response, 200, {
        status: "ok",
        ready: true,
        model: MODEL,
        revision,
        dimensions: DIMENSIONS,
        api_version: "m5-v1"
      });
      return;
    }
    if (path === "/v1/models") {
      requests.models += 1;
      json(response, 200, {
        object: "list",
        data: [
          {
            id: MODEL,
            object: "model",
            provider: "openai-compatible",
            engine: "fake",
            model: MODEL,
            revision,
            dimensions: DIMENSIONS,
            max_sequence_length: 8192,
            encoding_modes: ["document", "query"],
            normalization: "l2",
            distance_metric: "Cosine",
            api_version: "m5-v1"
          }
        ]
      });
      return;
    }
    if (path === "/v1/embeddings" && request.method === "POST") {
      requests.embeddings += 1;
      if (options.requireKey !== false) {
        const authorization = request.headers.authorization ?? "";
        if (authorization !== `Bearer ${API_KEY}`) {
          json(response, 401, { error: { code: "unauthorized", message: "bad key" } });
          return;
        }
      }
      if (options.failEmbeddings) {
        json(response, 500, { error: { code: "inference_failed", message: "boom" } });
        return;
      }
      let body: unknown;
      try {
        body = await readBody(request);
      } catch {
        json(response, 400, { error: { code: "invalid_request", message: "bad json" } });
        return;
      }
      const input = (body as { input?: unknown } | null)?.input;
      const model = (body as { model?: unknown } | null)?.model;
      if (typeof model !== "string" || model !== MODEL) {
        json(response, 422, { error: { code: "model_mismatch", message: "wrong model" } });
        return;
      }
      if (typeof input !== "string" && !Array.isArray(input)) {
        json(response, 400, { error: { code: "invalid_request", message: "bad input" } });
        return;
      }
      const texts = typeof input === "string" ? [input] : (input as string[]);
      lastInputs = [...texts];
      lastModel = model;
      json(response, 200, {
        object: "list",
        data: texts.map((text, index) => ({
          object: "embedding",
          index,
          embedding: deterministicVector(text),
          dimensions: DIMENSIONS,
          truncated: false
        })),
        model: MODEL,
        model_revision: revision,
        dimensions: DIMENSIONS,
        normalization: "l2",
        distance_metric: "Cosine",
        encoding: "document",
        api_version: "m5-v1"
      });
      return;
    }
    json(response, 404, { error: { code: "not_found", message: "unknown" } });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("fake service failed to bind");
  const url = `http://127.0.0.1:${address.port}`;
  return {
    url,
    requests,
    get lastInputs() {
      return lastInputs;
    },
    get lastModel() {
      return lastModel;
    },
    server,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections?.();
        server.close((error) => (error ? reject(error) : resolve()));
      })
  } as FakeService;
}

type Seeded = {
  userId: string;
  workspaceId: string;
  documentId: string;
  documentVersionId: string;
  extractionRunId: string;
  chunkSetId: string;
  chunkCount: number;
};

async function seed(): Promise<Seeded> {
  sequence += 1;
  const user = await prisma.user.create({
    data: { email: `m5-e2e-${RUN}-${sequence}@example.com`, passwordHash: "test" }
  });
  const workspace = await prisma.workspace.create({
    data: { name: `M5 e2e ${RUN} ${sequence}`, createdById: user.id }
  });
  await prisma.workspaceMembership.create({
    data: { workspaceId: workspace.id, userId: user.id, role: "owner" }
  });
  const paper = await prisma.paper.create({
    data: {
      title: `M5 e2e paper ${sequence}`,
      authors: [],
      source: "test",
      sourceId: `m5-e2e-${RUN}-${sequence}`
    }
  });
  await prisma.workspacePaper.create({ data: { workspaceId: workspace.id, paperId: paper.id } });
  const paperFile = await prisma.paperFile.create({
    data: {
      paperId: paper.id,
      ownerWorkspaceId: workspace.id,
      objectKey: `m5/${RUN}/${sequence}.pdf`,
      fileName: `paper-${sequence}.pdf`,
      contentType: "application/pdf",
      byteLength: 64,
      sha256: `m5-e2e-${RUN}-${sequence}`
    }
  });
  const document = await prisma.document.create({
    data: { workspaceId: workspace.id, paperId: paper.id }
  });
  const version = await prisma.documentVersion.create({
    data: {
      workspaceId: workspace.id,
      documentId: document.id,
      paperId: paper.id,
      paperFileId: paperFile.id,
      version: 1,
      sha256: `m5-e2e-${RUN}-${sequence}`
    }
  });

  const run = await createExtractionRun(prisma, {
    workspaceId: workspace.id,
    documentVersionId: version.id,
    engine: "unpdf",
    engineVersion: "1.6.2"
  });
  await startExtractionRun(prisma, { workspaceId: workspace.id, extractionRunId: run.id });
  const pages = [
    "graph retrieval canonical evidence",
    "machine learning dense vectors",
    "citation page geometry and offsets"
  ];
  let ord = 0;
  for (const [index, text] of pages.entries()) {
    const page = await createExtractedPage(prisma, {
      workspaceId: workspace.id,
      extractionRunId: run.id,
      pageNumber: index + 1,
      widthPt: 612,
      heightPt: 792,
      text,
      textSha256: `m5-e2e-page-${RUN}-${sequence}-${index}`
    });
    await createExtractionBlock(prisma, {
      workspaceId: workspace.id,
      extractionRunId: run.id,
      pageId: page.id,
      ord: ord++,
      kind: "PARAGRAPH",
      text,
      charStart: 0,
      charEnd: Array.from(text).length
    });
  }
  await succeedExtractionRun(prisma, { workspaceId: workspace.id, extractionRunId: run.id });
  const built = await buildChunkSetFromExtractionRun(prisma, {
    workspaceId: workspace.id,
    documentVersionId: version.id,
    extractionRunId: run.id,
    activate: false
  });

  await prisma.embeddingConfig.create({
    data: {
      workspaceId: workspace.id,
      provider: "openai-compatible",
      // The deployment-level URL/key override this endpoint in M5. The row
      // remains the model/vector identity anchor.
      baseUrl: "https://workspace.example/v1",
      model: MODEL,
      modelRevision: REVISION,
      dimensions: DIMENSIONS,
      distanceMetric: "Cosine",
      normalization: "l2",
      apiKeyEnvelope: "unused-when-embedding-service-url-is-set",
      apiKeyDestination: "https://workspace.example/v1",
      batchSize: 2,
      timeoutMs: 5_000
    }
  });

  return {
    userId: user.id,
    workspaceId: workspace.id,
    documentId: document.id,
    documentVersionId: version.id,
    extractionRunId: run.id,
    chunkSetId: built.chunkSet.id,
    chunkCount: built.chunkCount
  };
}

async function plan(seeded: Seeded) {
  const contract = await resolveEmbeddingContract(seeded.workspaceId, prisma);
  if (!contract) throw new Error("contract missing");
  return planEmbeddingGeneration(prisma, {
    workspaceId: seeded.workspaceId,
    documentVersionId: seeded.documentVersionId,
    chunkSetId: seeded.chunkSetId,
    createdById: seeded.userId,
    compatibility: contract
  });
}

function context(seeded: Seeded, taskId: string) {
  return {
    taskId,
    workspaceId: seeded.workspaceId,
    type: "embedding.index",
    payload: {},
    reportProgress: async () => undefined
  };
}

function handlerWith(sink: InMemoryEmbeddingSink) {
  return createEmbeddingIndexTaskHandler({
    db: prisma,
    resolveContract: (workspaceId) => resolveEmbeddingContract(workspaceId, prisma),
    resolveRuntimeConfig: (workspaceId) => resolveEmbeddingConfig(workspaceId, prisma),
    createSink: () => sink,
    batchSize: 2
  });
}

function configureEnv(url: string): void {
  process.env.EMBEDDING_SERVICE_URL = url;
  process.env.EMBEDDING_SERVICE_API_KEY = API_KEY;
  process.env.EMBEDDING_SERVICE_TIMEOUT_MS = "5000";
  process.env.EMBEDDING_SERVICE_API_VERSION = "m5-v1";
  process.env.EMBEDDING_SERVICE_ALLOW_PRIVATE_NETWORK = "true";
  process.env.EMBEDDING_SERVICE_TRUSTED_HOSTS = "127.0.0.1";
  process.env.EMBEDDING_SERVICE_MODEL = MODEL;
  process.env.EMBEDDING_SERVICE_MODEL_REVISION = REVISION;
  process.env.EMBEDDING_SERVICE_DIMENSIONS = String(DIMENSIONS);
  process.env.EMBEDDING_SERVICE_DISTANCE_METRIC = "Cosine";
  process.env.EMBEDDING_SERVICE_NORMALIZATION = "l2";
  clearEmbeddingServiceMetadataCache();
}

const ENV_KEYS = [
  "EMBEDDING_SERVICE_URL",
  "EMBEDDING_SERVICE_API_KEY",
  "EMBEDDING_SERVICE_TIMEOUT_MS",
  "EMBEDDING_SERVICE_API_VERSION",
  "EMBEDDING_SERVICE_ALLOW_PRIVATE_NETWORK",
  "EMBEDDING_SERVICE_TRUSTED_HOSTS",
  "EMBEDDING_SERVICE_MODEL",
  "EMBEDDING_SERVICE_MODEL_REVISION",
  "EMBEDDING_SERVICE_DIMENSIONS",
  "EMBEDDING_SERVICE_DISTANCE_METRIC",
  "EMBEDDING_SERVICE_NORMALIZATION"
];
const savedEnv = new Map<string, string | undefined>();

beforeAll(async () => {
  if (!databaseUrl) return;
  for (const key of ENV_KEYS) savedEnv.set(key, process.env[key]);
  prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  await prisma.$connect();
});

afterAll(async () => {
  if (!databaseUrl) return;
  await prisma?.$disconnect();
  for (const key of ENV_KEYS) {
    const value = savedEnv.get(key);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

beforeEach(() => {
  clearEmbeddingServiceMetadataCache();
});

describeDb("M5 URL-based embedding service lifecycle", () => {
  it("runs the full outbox lifecycle through the configured HTTP service", async () => {
    const service = await startFakeService();
    configureEnv(service.url);
    try {
      const seeded = await seed();
      const planned = await plan(seeded);
      const sink = new InMemoryEmbeddingSink();
      const handler = handlerWith(sink);

      const result = await handler({
        ...context(seeded, planned.taskId),
        payload: { embeddingGenerationId: planned.generation.id }
      });
      expect(result).toMatchObject({ outcome: "READY", chunks: seeded.chunkCount });
      expect(service.requests.models).toBeGreaterThanOrEqual(1);
      expect(service.requests.embeddings).toBeGreaterThanOrEqual(1);
      expect(service.lastModel).toBe(MODEL);
      expect(service.lastInputs.length).toBeGreaterThan(0);

      const generation = await prisma.embeddingGeneration.findUniqueOrThrow({
        where: {
          workspaceId_id: {
            workspaceId: seeded.workspaceId,
            id: planned.generation.id
          }
        }
      });
      expect(generation.status).toBe("READY");
      expect(generation.configFingerprint).toBe(
        computeConfigFingerprint({
          provider: "openai-compatible",
          model: MODEL,
          modelRevision: REVISION,
          dimensions: DIMENSIONS,
          distanceMetric: "Cosine",
          normalization: "l2",
          representationType: "chunk"
        })
      );

      const embeddings = await prisma.embedding.findMany({
        where: { workspaceId: seeded.workspaceId, embeddingGenerationId: generation.id }
      });
      expect(embeddings).toHaveLength(seeded.chunkCount);
      expect(embeddings.every((row) => row.syncStatus === "UPSERTED")).toBe(true);
      const points = sink.points.get(generation.collectionName);
      expect(points?.size).toBe(seeded.chunkCount);
      for (const point of points?.values() ?? []) {
        expect(point.vector).toHaveLength(DIMENSIONS);
        expect(point.payload).toMatchObject({
          workspaceId: seeded.workspaceId,
          model: MODEL,
          modelRevision: REVISION,
          dimensions: DIMENSIONS,
          normalization: "l2",
          distanceMetric: "Cosine",
          schemaVersion: 2
        });
      }

      // A second worker run on a READY generation is idempotent.
      const again = await handler({
        ...context(seeded, planned.taskId),
        payload: { embeddingGenerationId: planned.generation.id }
      });
      expect(again).toMatchObject({ outcome: "SKIPPED", reason: "READY" });
      expect(await prisma.embedding.count({
        where: { workspaceId: seeded.workspaceId, embeddingGenerationId: generation.id }
      })).toBe(seeded.chunkCount);
    } finally {
      await service.close();
    }
  });

  it("embeds a retrieval query through the same service", async () => {
    const service = await startFakeService();
    configureEnv(service.url);
    try {
      const seeded = await seed();
      const contract = await resolveEmbeddingContract(seeded.workspaceId, prisma);
      if (!contract) throw new Error("contract missing");
      const fingerprint = computeConfigFingerprint(contract);
      const vector = await embedRetrievalQuery(
        {
          workspaceId: seeded.workspaceId,
          query: "graph retrieval",
          contract,
          configFingerprint: fingerprint,
          timeoutMs: 5_000
        },
        prisma
      );
      expect(vector).toHaveLength(DIMENSIONS);
      expect(vector.every((value) => Number.isFinite(value))).toBe(true);
      expect(service.requests.embeddings).toBeGreaterThanOrEqual(1);
      expect(service.lastInputs).toEqual(["graph retrieval"]);
    } finally {
      await service.close();
    }
  });

  it("switches endpoints by changing EMBEDDING_SERVICE_URL only", async () => {
    const first = await startFakeService();
    const second = await startFakeService();
    try {
      configureEnv(first.url);
      const seeded = await seed();
      const firstPlan = await plan(seeded);
      const firstSink = new InMemoryEmbeddingSink();
      await handlerWith(firstSink)({
        ...context(seeded, firstPlan.taskId),
        payload: { embeddingGenerationId: firstPlan.generation.id }
      });
      expect(first.requests.embeddings).toBeGreaterThanOrEqual(1);
      expect(second.requests.embeddings).toBe(0);

      // Same model identity, new endpoint, new document generation.
      configureEnv(second.url);
      const secondSeeded = await seed();
      const secondPlan = await plan(secondSeeded);
      const secondSink = new InMemoryEmbeddingSink();
      await handlerWith(secondSink)({
        ...context(secondSeeded, secondPlan.taskId),
        payload: { embeddingGenerationId: secondPlan.generation.id }
      });
      expect(second.requests.models).toBeGreaterThanOrEqual(1);
      expect(second.requests.embeddings).toBeGreaterThanOrEqual(1);
      expect(first.requests.embeddings).toBeGreaterThanOrEqual(1);

      // Query embedding also uses the new endpoint.
      const contract = await resolveEmbeddingContract(secondSeeded.workspaceId, prisma);
      if (!contract) throw new Error("contract missing");
      await embedRetrievalQuery(
        {
          workspaceId: secondSeeded.workspaceId,
          query: "graph retrieval",
          contract,
          configFingerprint: computeConfigFingerprint(contract),
          timeoutMs: 5_000
        },
        prisma
      );
      expect(second.lastInputs).toEqual(["graph retrieval"]);
    } finally {
      await first.close();
      await second.close();
    }
  });

  it("rejects an incompatible endpoint instead of mixing vectors", async () => {
    const incompatible = await startFakeService({ revision: "rev-2" });
    configureEnv(incompatible.url);
    try {
      const seeded = await seed();
      const planned = await plan(seeded);
      const sink = new InMemoryEmbeddingSink();
      await expect(
        handlerWith(sink)({
          ...context(seeded, planned.taskId),
          payload: { embeddingGenerationId: planned.generation.id }
        })
      ).rejects.toMatchObject({ code: "service-incompatible" });
      const generation = await prisma.embeddingGeneration.findUniqueOrThrow({
        where: {
          workspaceId_id: {
            workspaceId: seeded.workspaceId,
            id: planned.generation.id
          }
        }
      });
      expect(generation.status).toBe("FAILED");
      expect(
        await prisma.embedding.count({
          where: {
            workspaceId: seeded.workspaceId,
            embeddingGenerationId: generation.id,
            syncStatus: "UPSERTED"
          }
        })
      ).toBe(0);
      expect(sink.points.get(generation.collectionName)?.size ?? 0).toBe(0);
    } finally {
      await incompatible.close();
    }
  });

  it("recovers after a service failure without duplicating canonical embeddings", async () => {
    const failing = await startFakeService({ failEmbeddings: true });
    configureEnv(failing.url);
    const seeded = await seed();
    const planned = await plan(seeded);
    const sink = new InMemoryEmbeddingSink();
    try {
      await expect(
        handlerWith(sink)({
          ...context(seeded, planned.taskId),
          payload: { embeddingGenerationId: planned.generation.id }
        })
      ).rejects.toBeTruthy();
      const failed = await prisma.embeddingGeneration.findUniqueOrThrow({
        where: {
          workspaceId_id: {
            workspaceId: seeded.workspaceId,
            id: planned.generation.id
          }
        }
      });
      expect(failed.status).toBe("FAILED");
      expect(
        await prisma.embedding.count({
          where: {
            workspaceId: seeded.workspaceId,
            embeddingGenerationId: failed.id,
            syncStatus: "UPSERTED"
          }
        })
      ).toBe(0);
      expect(sink.points.get(failed.collectionName)?.size ?? 0).toBe(0);
    } finally {
      await failing.close();
    }

    const recovered = await startFakeService();
    configureEnv(recovered.url);
    try {
      const result = await handlerWith(sink)({
        ...context(seeded, planned.taskId),
        payload: { embeddingGenerationId: planned.generation.id }
      });
      expect(result).toMatchObject({ outcome: "READY", chunks: seeded.chunkCount });
      expect(
        await prisma.embedding.count({
          where: {
            workspaceId: seeded.workspaceId,
            embeddingGenerationId: planned.generation.id
          }
        })
      ).toBe(seeded.chunkCount);
      expect(
        await prisma.embedding.count({
          where: {
            workspaceId: seeded.workspaceId,
            embeddingGenerationId: planned.generation.id,
            syncStatus: "UPSERTED"
          }
        })
      ).toBe(seeded.chunkCount);
      expect(sink.points.get(planned.generation.collectionName)?.size).toBe(seeded.chunkCount);
    } finally {
      await recovered.close();
    }
  });
});
