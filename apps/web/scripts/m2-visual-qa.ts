/**
 * M2 visual QA capture harness.
 *
 * Seeds a disposable Workspace into an explicitly named disposable database
 * and captures the persistent visual-QA matrix for Literature Galaxy and
 * Research Journey from a running ResearchFlow server. No application code,
 * schema, package manifest, or production data is modified.
 *
 * Example (from the repository root):
 *
 *   M2_VISUAL_QA_DATABASE_URL=postgresql://mehd@127.0.0.1:5432/m2_visual_qa_local \
 *   M2_VISUAL_QA_BASE_URL=http://127.0.0.1:3100 \
 *   M2_VISUAL_QA_CHROMIUM_PATH=/snap/bin/chromium \
 *   corepack pnpm --filter @paper-viewer/web exec tsx scripts/m2-visual-qa.ts
 *
 * See docs/product/M2-VISUAL-QA-WORKFLOW.md for prerequisites, state
 * reproduction, naming, comparison and known nondeterministic conditions.
 */
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient, type Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, "../../..");
const DEFAULT_OUTPUT_DIR = path.join(REPO_ROOT, "docs/reports/m2-visual-qa/baseline");
const DESKTOP = { width: 1440, height: 900 } as const;
const TABLET = { width: 768, height: 1024 } as const;
const MOBILE = { width: 390, height: 844 } as const;
const FIXTURE_PASSWORD = "m2-visual-qa-password-123";
const REQUIRED_DIMENSIONS = [
  "initial",
  "overview",
  "focused-selected",
  "dense",
  "camera-transition",
  "desktop",
  "mobile",
  "ltr-en",
  "rtl-fa",
  "loading",
  "empty",
  "error",
  "fallback"
] as const;

type LocaleCode = "en" | "fa";
type Viewport = { readonly width: number; readonly height: number };
type Surface =
  | "galaxy"
  | "journey"
  | "auth"
  | "workstation"
  | "settings"
  | "library"
  | "agent"
  | "viewer"
  | "reports"
  | "tasks";

type CaptureMeta = {
  surface: Surface;
  state: string;
  dimensions: readonly string[];
  viewport: Viewport;
  locale: LocaleCode;
  description: string;
  notes?: string | undefined;
  theme?: "light" | "dark" | "system" | undefined;
};

type CaptureRecord = CaptureMeta & {
  file: string;
  dir: string;
  lang: string;
  url: string;
  resolvedTheme?: string | null;
  overflow: { scrollWidth: number; innerWidth: number };
};

type StoredAuth = Awaited<ReturnType<BrowserContext["storageState"]>>;

type Fixture = {
  run: string;
  email: string;
  workspaceId: string;
  emptyWorkspaceId: string;
  userIds: string[];
  paperIds: string[];
  focalPaperId: string;
  focusNeighborId: string;
  focusNeighborTitle: string;
  primaryJourneyId: string;
  secondJourneyId: string;
  primaryPathIds: string[];
  sharedReportId: string;
  counts: {
    papers: number;
    seededRelationships: number;
    journeys: number;
    primaryPaths: number;
    primaryUniqueResources: number;
    sharedResources: number;
  };
};

function fail(message: string): never {
  throw new Error(message);
}

function assertSafeDatabaseUrl(raw: string): void {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    fail("M2_VISUAL_QA_DATABASE_URL must be a valid PostgreSQL URL.");
  }
  if (!["postgresql:", "postgres:"].includes(parsed.protocol)) {
    fail("M2_VISUAL_QA_DATABASE_URL must use the postgresql:// scheme.");
  }
  if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(parsed.hostname)) {
    fail("Refusing to seed a non-local database; M2 visual QA is local-only.");
  }
  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  if (!/^m2_visual_qa_[a-z0-9_]+$/.test(databaseName)) {
    fail(
      "Refusing to seed: the disposable database name must match m2_visual_qa_[a-z0-9_]+ " +
        "(for example m2_visual_qa_local)."
    );
  }
}

function resolveOutputDir(): string {
  const configured = process.env.M2_VISUAL_QA_OUTPUT_DIR;
  if (!configured) return DEFAULT_OUTPUT_DIR;
  return path.isAbsolute(configured) ? configured : path.resolve(REPO_ROOT, configured);
}

function resolveChromiumPath(): string | undefined {
  const explicit =
    process.env.M2_VISUAL_QA_CHROMIUM_PATH ??
    process.env.E2E_CHROMIUM_PATH ??
    process.env.CHROMIUM_PATH;
  if (explicit) {
    if (!existsSync(explicit)) {
      fail(`Chromium executable does not exist: ${explicit}`);
    }
    return explicit;
  }
  for (const candidate of [
    "/snap/bin/chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser"
  ]) {
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

function currentCommit(): string {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { cwd: REPO_ROOT, encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

const PAPER_SEEDS = [
  {
    key: "p0",
    title: "Classical Scholarly Documents in Deep Space: A Visual Grammar for Scientific Discovery",
    authors: ["Ava Kian", "Lina Moradi"],
    venue: "IEEE VIS",
    year: 2026,
    citationCount: 128,
    topics: ["Scholarly visualization", "Human–AI collaboration", "Agentic Workflows"],
    abstract:
      "We examine how archival paper artifacts, typographic hierarchy, and spatial depth can make scientific literature exploration legible without reducing papers to generic nodes or flat dashboard cards."
  },
  {
    key: "p1",
    title: "Retrieval-Augmented Generation for Scientific Discovery",
    authors: ["Ava Kian", "M. Rostami", "J. Chen"],
    venue: "NeurIPS",
    year: 2024,
    citationCount: 342,
    topics: ["Retrieval & Ranking", "Evaluation & Measurement"],
    abstract:
      "A study of retrieval-augmented generation for scientific literature, focusing on evidence selection, citation fidelity, and the cost of long-context reading."
  },
  {
    key: "p2",
    title: "Cross-Lingual Evidence Retrieval in Low-Resource Domains",
    authors: ["Lina Moradi", "S. Haddad", "R. Ahmadi"],
    venue: "ACL Anthology",
    year: 2024,
    citationCount: 96,
    topics: ["Multilingual Knowledge Access", "Retrieval & Ranking"],
    abstract:
      "We evaluate cross-lingual retrieval for Persian and Arabic research questions, showing that lexical normalization materially improves recall without sacrificing precision."
  },
  {
    key: "p3",
    title: "Agentic Workflows for Literature Review",
    authors: ["Noah Kim", "Ava Kian"],
    venue: "arXiv",
    year: 2025,
    citationCount: 74,
    topics: ["Agentic Workflows"],
    abstract:
      "A controlled study of planner-executor research agents that propose literature reviews, retrieve evidence, and request approval before writing canonical findings."
  },
  {
    key: "p4",
    title: "Human-in-the-Loop Evaluation of Research Agents",
    authors: ["Sam Ortega", "Noah Kim", "Lina Moradi"],
    venue: "CHI",
    year: 2024,
    citationCount: 61,
    topics: ["Evaluation & Measurement", "Human–AI collaboration"],
    abstract:
      "We report a mixed-methods evaluation of approval checkpoints in research agents, identifying where reviewers regain trust and where they stop reading."
  },
  {
    key: "p5",
    title: "Sparse and Dense Hybrid Ranking for Scholarly Search",
    authors: ["Ava Kian", "J. Chen"],
    venue: "SIGIR",
    year: 2023,
    citationCount: 188,
    topics: ["Retrieval & Ranking"],
    abstract:
      "Hybrid ranking combines sparse lexical matching with dense semantic evidence for scholarly search and examines calibration across heterogeneous queries."
  },
  {
    key: "p6",
    title: "Persian Manuscripts in the Digital Library: Layout, Script, and Retrieval",
    authors: ["Lina Moradi", "A. Farhadi"],
    venue: "Digital Humanities Quarterly",
    year: 2022,
    citationCount: 47,
    topics: ["Multilingual Knowledge Access", "Digital humanities"],
    abstract:
      "A study of Persian manuscript layout, calligraphic structure, and retrieval interfaces that preserve reading order and visual context."
  },
  {
    key: "p7",
    title: "Evidence Grounding for Collaborative Research Assistants",
    authors: ["Noah Kim", "Sam Ortega"],
    venue: "EMNLP",
    year: 2025,
    citationCount: 58,
    topics: ["Agentic Workflows", "Evaluation & Measurement"],
    abstract:
      "We study evidence grounding in collaborative research assistants, comparing grounded citations with unsupported summaries across realistic review tasks."
  },
  {
    key: "p8",
    title: "Citation Integrity in Automated Literature Reviews",
    authors: ["Sam Ortega", "Ava Kian"],
    venue: "JASIST",
    year: 2024,
    citationCount: 39,
    topics: ["Evaluation & Measurement", "Scholarly communication"],
    abstract:
      "An audit of citation integrity in automated literature reviews, measuring claim support, missing references, and reviewer verification effort."
  },
  {
    key: "p9",
    title: "Knowledge Graphs for Scientific Literature Exploration",
    authors: ["M. Rostami", "Lina Moradi"],
    venue: "ACL Anthology",
    year: 2021,
    citationCount: 211,
    topics: ["Retrieval & Ranking", "Scholarly visualization"],
    abstract:
      "We construct a knowledge graph of scientific literature that connects methods, datasets, and claims for interactive scholarly exploration."
  },
  {
    key: "p10",
    title: "Visual Analytics for Research Trajectories",
    authors: ["Ava Kian", "S. Haddad"],
    venue: "IEEE VIS",
    year: 2023,
    citationCount: 83,
    topics: ["Scholarly visualization", "Human–AI collaboration"],
    abstract:
      "Visual analytics for research trajectories combines temporal views, path ownership cues, and spatial overviews to support collaborative sense-making."
  },
  {
    key: "p11",
    title: "Semantic Similarity and Citation Context in Scholarly Search",
    authors: ["J. Chen", "Noah Kim"],
    venue: "SIGIR",
    year: 2022,
    citationCount: 104,
    topics: ["Retrieval & Ranking", "Evaluation & Measurement"],
    abstract:
      "We compare semantic similarity and citation context as retrieval signals for scholarly search, including evidence-aware ranking and evaluation."
  },
  {
    key: "p12",
    title: "Collaborative Reading Paths in Shared Research Workspaces",
    authors: ["Ava Kian", "Lina Moradi", "Sam Ortega"],
    venue: "CSCW",
    year: 2025,
    citationCount: 31,
    topics: ["Human–AI collaboration", "Collaborative work"],
    abstract:
      "A field study of collaborative reading paths in shared research workspaces, showing how teams coordinate evidence across individual and shared trajectories."
  },
  {
    key: "p13",
    title: "Illuminated Geometry: Persianate Ornament as Spatial Interface",
    authors: ["Lina Moradi", "A. Farhadi"],
    venue: "Design Issues",
    year: 2024,
    citationCount: 18,
    topics: ["Scholarly visualization", "Design"],
    abstract:
      "We analyze Persianate illumination, tilework, and geometric ornament as spatial interface principles for information-rich environments."
  },
  {
    key: "p14",
    title: "Evaluating Retrieval Systems with Evidence-First Benchmarks",
    authors: ["Ava Kian", "M. Rostami"],
    venue: "NeurIPS Datasets and Benchmarks",
    year: 2023,
    citationCount: 145,
    topics: ["Evaluation & Measurement", "Retrieval & Ranking"],
    abstract:
      "We introduce evidence-first benchmarks that score retrieval systems on claim support, provenance completeness, and reviewer utility."
  },
  {
    key: "p15",
    title: "Document Intelligence for Scientific PDFs",
    authors: ["Noah Kim", "J. Chen"],
    venue: "JCDL",
    year: 2024,
    citationCount: 67,
    topics: ["Document intelligence", "Retrieval & Ranking"],
    abstract:
      "Document intelligence for scientific PDFs extracts section structure, figures, and evidence passages while preserving page-level provenance."
  },
  {
    key: "p16",
    title: "Agent Memory and Provenance in Research Workflows",
    authors: ["Sam Ortega", "Noah Kim"],
    venue: "arXiv",
    year: 2025,
    citationCount: 22,
    topics: ["Scholarly visualization", "Agentic Workflows", "Evaluation & Measurement"],
    abstract:
      "We examine persistent agent memory and provenance in research workflows, including how earlier evidence is cited and revised across sessions."
  },
  {
    key: "p17",
    title: "Bilingual Topic Models for Persian and English Corpora",
    authors: ["Lina Moradi", "R. Ahmadi"],
    venue: "LREC",
    year: 2022,
    citationCount: 53,
    topics: ["Multilingual Knowledge Access"],
    abstract:
      "Bilingual topic models align Persian and English research corpora, improving topic coherence and cross-language evidence discovery."
  },
  {
    key: "p18",
    title: "Citation Network Cartography with Layered Depth Cues",
    authors: ["Ava Kian", "S. Haddad"],
    venue: "IEEE VIS",
    year: 2021,
    citationCount: 77,
    topics: ["Scholarly visualization", "Retrieval & Ranking"],
    abstract:
      "Citation network cartography uses layered depth cues, spatial grouping, and typographic anchors to make scholarly networks readable."
  },
  {
    key: "p19",
    title: "Trust Calibration in Human–Agent Research Teams",
    authors: ["Sam Ortega", "Ava Kian"],
    venue: "CHI",
    year: 2025,
    citationCount: 26,
    topics: ["Human–AI collaboration", "Agentic Workflows"],
    abstract:
      "A study of trust calibration in human–agent research teams, identifying when visible evidence and approval steps improve appropriate reliance."
  }
] as const;

type RelationshipType = Prisma.PaperRelationshipCreateManyInput["type"];

async function seedFixture(db: PrismaClient): Promise<Fixture> {
  const run = randomUUID().slice(0, 8);
  const email = `m2-visual-qa-${run}@example.test`;
  const passwordHash = await bcrypt.hash(FIXTURE_PASSWORD, 10);
  const now = new Date();

  const [owner, lina, noah, sam] = await Promise.all([
    db.user.create({
      data: {
        email,
        name: "Dr. Ava Kian",
        passwordHash,
        emailVerifiedAt: now,
        preferredLocale: "en"
      }
    }),
    db.user.create({
      data: {
        email: `m2-visual-qa-lina-${run}@example.test`,
        name: "Dr. Lina Moradi",
        passwordHash,
        emailVerifiedAt: now,
        preferredLocale: "en"
      }
    }),
    db.user.create({
      data: {
        email: `m2-visual-qa-noah-${run}@example.test`,
        name: "Dr. Noah Kim",
        passwordHash,
        emailVerifiedAt: now,
        preferredLocale: "en"
      }
    }),
    db.user.create({
      data: {
        email: `m2-visual-qa-sam-${run}@example.test`,
        name: "Dr. Sam Ortega",
        passwordHash,
        emailVerifiedAt: now,
        preferredLocale: "en"
      }
    })
  ]);

  const workspace = await db.workspace.create({
    data: {
      name: "M2 Visual QA Research Collective",
      createdById: owner.id,
      memberships: {
        create: [
          { userId: owner.id, role: "owner" },
          { userId: lina.id, role: "member" },
          { userId: noah.id, role: "member" },
          { userId: sam.id, role: "member" }
        ]
      }
    }
  });
  const workspaceId = workspace.id;

  const emptyWorkspace = await db.workspace.create({
    data: {
      name: "M2 Visual QA Empty Workspace",
      createdById: owner.id,
      memberships: { create: { userId: owner.id, role: "owner" } }
    }
  });

  const ownerName = "Dr. Ava Kian";
  const linaName = "Dr. Lina Moradi";
  const noahName = "Dr. Noah Kim";
  const samName = "Dr. Sam Ortega";

  const topicRetrieval = await db.topic.create({
    data: {
      workspaceId,
      name: "Retrieval & Ranking",
      slug: `retrieval-ranking-${run}`,
      description: "Evidence selection, hybrid ranking, and citation-aware discovery.",
      sortOrder: 0,
      createdById: owner.id
    }
  });
  const topicMultilingual = await db.topic.create({
    data: {
      workspaceId,
      name: "Multilingual Knowledge Access",
      slug: `multilingual-knowledge-${run}`,
      description: "Cross-lingual retrieval and Persian/Arabic research corpora.",
      sortOrder: 1,
      createdById: lina.id
    }
  });
  const topicEvaluation = await db.topic.create({
    data: {
      workspaceId,
      name: "Evaluation & Measurement",
      slug: `evaluation-measurement-${run}`,
      description: "Benchmarks, reviewer utility, and evidence-grounded evaluation.",
      sortOrder: 2,
      createdById: noah.id
    }
  });

  const papers = new Map<string, { id: string; title: string }>();
  const paperIds: string[] = [];
  for (const seed of PAPER_SEEDS) {
    const doi = `10.5555/m2-${run}-${seed.key}`;
    const paper = await db.paper.create({
      data: {
        title: seed.title,
        authors: [...seed.authors],
        abstract: seed.abstract,
        source: "m2-visual-qa",
        sourceId: `${run}-${seed.key}`,
        doi,
        venue: seed.venue,
        citationCount: seed.citationCount,
        citationCountSource: "openalex",
        publishedAt: new Date(Date.UTC(seed.year, 0, 15))
      }
    });
    paperIds.push(paper.id);
    papers.set(seed.key, { id: paper.id, title: seed.title });

    await db.workspacePaper.create({
      data: { workspaceId, paperId: paper.id, importedById: owner.id }
    });
    await db.libraryResource.create({
      data: {
        workspaceId,
        paperId: paper.id,
        category: "PAPER",
        title: seed.title,
        description: seed.abstract,
        ownerId: owner.id,
        ownerNameSnapshot: ownerName,
        accessScope: "WORKSPACE",
        state: "ACTIVE"
      }
    });

    const firstAuthor = seed.authors[0]?.split(" ").at(-1)?.toLowerCase() ?? null;
    const primaryProvider = seed.key === "p2" || seed.key === "p6" ? "crossref" : "openalex";
    await db.paperExternalIdentity.create({
      data: {
        paperId: paper.id,
        provider: primaryProvider,
        externalId: `m2-${run}-${seed.key}`,
        doi,
        matchMethod: "new_canonical_record",
        confidence: 1,
        provenance: {
          provider: primaryProvider === "openalex" ? "OPENALEX" : "CROSSREF",
          topics: [...seed.topics],
          recordProvenance: "m2.visual.qa.fixture"
        },
        normalizedTitle: seed.title.toLowerCase(),
        publicationYear: seed.year,
        firstAuthor
      }
    });
    if (seed.key === "p0") {
      await db.paperExternalIdentity.create({
        data: {
          paperId: paper.id,
          provider: "crossref",
          externalId: doi,
          doi,
          matchMethod: "doi",
          confidence: 1,
          provenance: {
            provider: "CROSSREF",
            topics: [...seed.topics],
            recordProvenance: "m2.visual.qa.fixture"
          },
          normalizedTitle: seed.title.toLowerCase(),
          publicationYear: seed.year,
          firstAuthor
        }
      });
    }
  }

  const paperId = (key: string): string => {
    const paper = papers.get(key);
    if (!paper) fail(`Unknown fixture paper key: ${key}`);
    return paper.id;
  };

  const relationships: Prisma.PaperRelationshipCreateManyInput[] = [];
  const addRelationship = (
    sourceKey: string,
    targetKey: string,
    type: RelationshipType,
    options: {
      score?: number | null;
      sourceProvider?: string;
      derivationMethod?: string;
      evidence: Prisma.InputJsonValue;
    }
  ): void => {
    let sourcePaperId = paperId(sourceKey);
    let targetPaperId = paperId(targetKey);
    if (type !== "CITES" && sourcePaperId > targetPaperId) {
      [sourcePaperId, targetPaperId] = [targetPaperId, sourcePaperId];
    }
    relationships.push({
      sourcePaperId,
      targetPaperId,
      type,
      score: options.score ?? null,
      sourceProvider: options.sourceProvider ?? "openalex",
      derivationMethod: options.derivationMethod ?? "fixture_seed",
      evidence: options.evidence
    });
  };

  // Focal-paper relationships cover all eight relationship types and load the
  // complete dense neighborhood (20 papers) into the bounded Galaxy view.
  for (const key of ["p1", "p2", "p3", "p4", "p5", "p6"]) {
    addRelationship("p0", key, "CITES", {
      evidence: { provider: "openalex", relation: "references", fixture: run }
    });
  }
  for (const key of ["p7", "p8", "p9"]) {
    addRelationship(key, "p0", "CITES", {
      evidence: { provider: "openalex", relation: "referenced_by", fixture: run }
    });
  }
  addRelationship("p0", "p10", "RELATED", {
    score: 0.78,
    evidence: { provider: "openalex", relation: "related_works", fixture: run }
  });
  addRelationship("p0", "p11", "RELATED", {
    score: 0.74,
    evidence: { provider: "crossref", relation: "related_works", fixture: run }
  });
  addRelationship("p0", "p12", "SEMANTIC_SIMILARITY", {
    score: 0.84,
    sourceProvider: "internal",
    derivationMethod: "lexical_cosine",
    evidence: { method: "lexical_term_cosine", score: 0.84, features: "title+abstract", threshold: 0.2 }
  });
  addRelationship("p0", "p13", "BIBLIOGRAPHIC_COUPLING", {
    score: 4,
    sourceProvider: "derived",
    derivationMethod: "stored_citations",
    evidence: { sharedReferences: 4, sampleReferencePaperIds: [paperId("p1"), paperId("p2")] }
  });
  addRelationship("p0", "p14", "CO_CITATION", {
    score: 5,
    sourceProvider: "derived",
    derivationMethod: "stored_citations",
    evidence: { coCitedBy: 5, sampleCitingPaperIds: [paperId("p7"), paperId("p8")] }
  });
  addRelationship("p0", "p15", "SHARED_AUTHOR", {
    score: 1,
    sourceProvider: "internal",
    derivationMethod: "paper_metadata",
    evidence: { sharedAuthors: ["Ava Kian"], source: "canonical_paper_authors" }
  });
  addRelationship("p0", "p16", "SHARED_TOPIC", {
    score: 1,
    sourceProvider: "internal",
    derivationMethod: "paper_metadata",
    evidence: { sharedTopics: ["Scholarly visualization"], source: "provider_topics_and_keywords" }
  });
  addRelationship("p0", "p17", "RELATED", {
    score: 0.55,
    evidence: { provider: "openalex", relation: "related_works", fixture: run }
  });
  addRelationship("p0", "p18", "SHARED_VENUE", {
    sourceProvider: "internal",
    derivationMethod: "paper_metadata",
    evidence: { venue: "IEEE VIS", source: "canonical_paper_venue" }
  });
  addRelationship("p0", "p19", "SHARED_AUTHOR", {
    score: 1,
    sourceProvider: "internal",
    derivationMethod: "paper_metadata",
    evidence: { sharedAuthors: ["Ava Kian"], source: "canonical_paper_authors" }
  });

  // Cross-neighborhood citations and metadata relationships create a readable
  // dense field rather than a star-shaped hub.
  const crossCitations: Array<[string, string]> = [
    ["p1", "p2"],
    ["p1", "p5"],
    ["p1", "p9"],
    ["p1", "p11"],
    ["p2", "p6"],
    ["p2", "p17"],
    ["p3", "p4"],
    ["p3", "p7"],
    ["p3", "p16"],
    ["p3", "p19"],
    ["p4", "p7"],
    ["p4", "p19"],
    ["p5", "p9"],
    ["p5", "p11"],
    ["p5", "p14"],
    ["p6", "p17"],
    ["p7", "p16"],
    ["p8", "p14"],
    ["p9", "p11"],
    ["p9", "p18"],
    ["p10", "p18"],
    ["p12", "p19"],
    ["p15", "p16"]
  ];
  for (const [sourceKey, targetKey] of crossCitations) {
    addRelationship(sourceKey, targetKey, "CITES", {
      evidence: { provider: "openalex", relation: "references", fixture: run }
    });
  }
  const crossMetadata: Array<[string, string, RelationshipType, Prisma.InputJsonValue]> = [
    ["p1", "p5", "SHARED_AUTHOR", { sharedAuthors: ["Ava Kian"], source: "canonical_paper_authors" }],
    ["p1", "p14", "SHARED_AUTHOR", { sharedAuthors: ["Ava Kian"], source: "canonical_paper_authors" }],
    ["p2", "p6", "SHARED_AUTHOR", { sharedAuthors: ["Lina Moradi"], source: "canonical_paper_authors" }],
    ["p2", "p17", "SHARED_AUTHOR", { sharedAuthors: ["Lina Moradi"], source: "canonical_paper_authors" }],
    ["p3", "p7", "SHARED_AUTHOR", { sharedAuthors: ["Noah Kim"], source: "canonical_paper_authors" }],
    ["p3", "p16", "SHARED_AUTHOR", { sharedAuthors: ["Noah Kim"], source: "canonical_paper_authors" }],
    ["p4", "p7", "SHARED_AUTHOR", { sharedAuthors: ["Sam Ortega"], source: "canonical_paper_authors" }],
    ["p4", "p19", "SHARED_AUTHOR", { sharedAuthors: ["Sam Ortega"], source: "canonical_paper_authors" }],
    ["p5", "p9", "SHARED_TOPIC", { sharedTopics: ["Retrieval & Ranking"], source: "provider_topics_and_keywords" }],
    ["p8", "p14", "SHARED_TOPIC", { sharedTopics: ["Evaluation & Measurement"], source: "provider_topics_and_keywords" }],
    ["p10", "p18", "SHARED_VENUE", { venue: "IEEE VIS", source: "canonical_paper_venue" }],
    ["p15", "p16", "SHARED_TOPIC", { sharedTopics: ["Agentic Workflows"], source: "provider_topics_and_keywords" }]
  ];
  for (const [sourceKey, targetKey, type, evidence] of crossMetadata) {
    addRelationship(sourceKey, targetKey, type, {
      sourceProvider: "internal",
      derivationMethod: "paper_metadata",
      evidence
    });
  }
  await db.paperRelationship.createMany({ data: relationships, skipDuplicates: true });

  await db.galaxyProviderConfig.createMany({
    data: ["openalex", "crossref", "arxiv", "semantic_scholar"].map((provider) => ({
      workspaceId,
      provider,
      enabled: false,
      updatedById: owner.id
    }))
  });

  const report1 = await db.readingReport.create({
    data: {
      workspaceId,
      paperId: paperId("p1"),
      authorId: owner.id,
      authorNameSnapshot: ownerName,
      title: "Retrieval evaluation synthesis",
      body: "Hybrid ranking and evidence-first benchmarks improve reviewer utility.",
      status: "PUBLISHED",
      visibility: "WORKSPACE",
      publishedAt: now
    }
  });
  const report2 = await db.readingReport.create({
    data: {
      workspaceId,
      paperId: paperId("p2"),
      authorId: lina.id,
      authorNameSnapshot: linaName,
      title: "Cross-lingual evidence notes",
      body: "Normalization matters most for Persian and Arabic low-resource queries.",
      status: "DRAFT",
      visibility: "WORKSPACE"
    }
  });
  const report3 = await db.readingReport.create({
    data: {
      workspaceId,
      paperId: paperId("p7"),
      authorId: noah.id,
      authorNameSnapshot: noahName,
      title: "Agent workflow review",
      body: "Approval checkpoints are most useful when evidence stays visible.",
      status: "PUBLISHED",
      visibility: "WORKSPACE",
      publishedAt: now
    }
  });

  const finding1 = await db.researchFinding.create({
    data: {
      workspaceId,
      paperId: paperId("p1"),
      reportId: report1.id,
      authorId: owner.id,
      authorNameSnapshot: ownerName,
      statement: "Hybrid lexical–dense retrieval improves recall under strict citation budgets.",
      detail: "Pooled evaluation across three scholarly retrieval collections.",
      status: "PUBLISHED",
      provenance: "HUMAN",
      visibility: "WORKSPACE",
      publishedAt: now
    }
  });
  const finding2 = await db.researchFinding.create({
    data: {
      workspaceId,
      paperId: paperId("p2"),
      reportId: report2.id,
      authorId: lina.id,
      authorNameSnapshot: linaName,
      statement: "Normalized Persian and Arabic queries recover low-resource evidence without precision loss.",
      detail: "Character and token normalization evaluated on bilingual queries.",
      status: "PUBLISHED",
      provenance: "HUMAN",
      visibility: "WORKSPACE",
      publishedAt: now
    }
  });
  const finding3 = await db.researchFinding.create({
    data: {
      workspaceId,
      paperId: paperId("p7"),
      reportId: report3.id,
      authorId: sam.id,
      authorNameSnapshot: samName,
      statement: "Approval checkpoints restore trust when evidence is visible beside the proposed action.",
      detail: "Mixed-methods review of reviewer trust calibration.",
      status: "DRAFT",
      provenance: "HUMAN",
      visibility: "WORKSPACE"
    }
  });

  const task1 = await db.researchTask.create({
    data: {
      workspaceId,
      title: "Evaluate hybrid retrieval benchmark",
      description: "Compare lexical, dense, and hybrid rankings on the shared evidence set.",
      status: "IN_PROGRESS",
      priority: "HIGH",
      createdById: owner.id,
      createdByNameSnapshot: ownerName
    }
  });
  const task2 = await db.researchTask.create({
    data: {
      workspaceId,
      title: "Audit multilingual query normalization",
      description: "Check Persian and Arabic normalization edge cases.",
      status: "TODO",
      priority: "MEDIUM",
      createdById: lina.id,
      createdByNameSnapshot: linaName
    }
  });
  const task3 = await db.researchTask.create({
    data: {
      workspaceId,
      title: "Publish agent evaluation protocol",
      description: "Finalize the human-in-the-loop evaluation checklist.",
      status: "DONE",
      priority: "MEDIUM",
      completedAt: now,
      createdById: noah.id,
      createdByNameSnapshot: noahName
    }
  });

  const website = await db.websiteResource.create({
    data: {
      workspaceId,
      url: `https://example.org/scholarly-visualization-notes?run=${run}`,
      normalizedUrl: `https://example.org/scholarly-visualization-notes?run=${run}`,
      title: "Scholarly Visualization Field Notes",
      domain: "example.org",
      resourceType: "ARTICLE",
      description: "Field notes on classical scholarly documents and Persianate spatial interfaces.",
      extractionStatus: "READY",
      accessStatus: "PUBLIC",
      lastFetchedAt: now,
      lastCheckedAt: now,
      createdById: owner.id,
      createdByNameSnapshot: ownerName
    }
  });

  const basePathTime = new Date("2026-01-01T00:00:00.000Z").getTime();
  const primaryJourney = await db.journey.create({
    data: {
      workspaceId,
      name: "Adaptive Retrieval Systems",
      description: "Collaborative investigation of retrieval, evidence grounding, and evaluation.",
      createdById: owner.id,
      createdByNameSnapshot: ownerName,
      createdAt: new Date(basePathTime)
    }
  });
  const secondJourney = await db.journey.create({
    data: {
      workspaceId,
      name: "Multilingual Knowledge Access",
      description: "Independent Journey for cross-lingual evidence and normalization.",
      createdById: lina.id,
      createdByNameSnapshot: linaName,
      createdAt: new Date(basePathTime + 60_000)
    }
  });

  const createPath = (
    journeyId: string,
    ownerId: string,
    ownerNameSnapshot: string,
    name: string,
    colorKey: "indigo" | "teal" | "rose" | "amber" | "violet" | "cyan" | "olive" | "slate",
    order: number
  ) =>
    db.journeyPath.create({
      data: {
        workspaceId,
        journeyId,
        ownerId,
        ownerNameSnapshot,
        name,
        colorKey,
        createdAt: new Date(basePathTime + 100_000 + order * 1000)
      }
    });

  const pathA = await createPath(
    primaryJourney.id,
    owner.id,
    ownerName,
    "Ava · Retrieval & Evaluation",
    "teal",
    0
  );
  const pathB = await createPath(
    primaryJourney.id,
    lina.id,
    linaName,
    "Lina · Multilingual Evidence",
    "rose",
    1
  );
  const pathC = await createPath(
    primaryJourney.id,
    noah.id,
    noahName,
    "Noah · Agent Workflows",
    "violet",
    2
  );
  const pathD = await createPath(
    primaryJourney.id,
    sam.id,
    samName,
    "Sam · Human Evaluation",
    "amber",
    3
  );
  const secondPath = await createPath(
    secondJourney.id,
    owner.id,
    ownerName,
    "Ava · Multilingual Follow-up",
    "cyan",
    4
  );

  type NodeSeed = {
    entityType: "TOPIC" | "PAPER" | "FINDING" | "REPORT" | "TASK" | "WEBSITE";
    entityId: string;
    status: "PLANNED" | "ACTIVE" | "COMPLETED" | "BLOCKED" | "ABANDONED";
  };
  const nodesFor = (
    seeds: readonly NodeSeed[]
  ): Array<Omit<Prisma.JourneyPathNodeCreateManyInput, "workspaceId" | "pathId">> =>
    seeds.map((node, position) => ({ ...node, position }));

  const primaryNodes: Array<{ pathId: string; seeds: readonly NodeSeed[] }> = [
    {
      pathId: pathA.id,
      seeds: [
        { entityType: "TOPIC", entityId: topicRetrieval.id, status: "ACTIVE" },
        { entityType: "PAPER", entityId: paperId("p0"), status: "ACTIVE" },
        { entityType: "PAPER", entityId: paperId("p1"), status: "COMPLETED" },
        { entityType: "FINDING", entityId: finding1.id, status: "COMPLETED" },
        { entityType: "PAPER", entityId: paperId("p5"), status: "ACTIVE" },
        { entityType: "REPORT", entityId: report1.id, status: "COMPLETED" },
        { entityType: "PAPER", entityId: paperId("p14"), status: "ACTIVE" },
        { entityType: "TASK", entityId: task1.id, status: "ACTIVE" },
        { entityType: "PAPER", entityId: paperId("p18"), status: "PLANNED" },
        { entityType: "REPORT", entityId: report3.id, status: "PLANNED" }
      ]
    },
    {
      pathId: pathB.id,
      seeds: [
        { entityType: "TOPIC", entityId: topicMultilingual.id, status: "ACTIVE" },
        { entityType: "PAPER", entityId: paperId("p0"), status: "COMPLETED" },
        { entityType: "PAPER", entityId: paperId("p2"), status: "COMPLETED" },
        { entityType: "FINDING", entityId: finding2.id, status: "COMPLETED" },
        { entityType: "PAPER", entityId: paperId("p6"), status: "ACTIVE" },
        { entityType: "REPORT", entityId: report2.id, status: "ACTIVE" },
        { entityType: "PAPER", entityId: paperId("p17"), status: "ACTIVE" },
        { entityType: "TASK", entityId: task2.id, status: "PLANNED" },
        { entityType: "PAPER", entityId: paperId("p1"), status: "ACTIVE" }
      ]
    },
    {
      pathId: pathC.id,
      seeds: [
        { entityType: "PAPER", entityId: paperId("p3"), status: "ACTIVE" },
        { entityType: "PAPER", entityId: paperId("p7"), status: "COMPLETED" },
        { entityType: "FINDING", entityId: finding3.id, status: "ACTIVE" },
        { entityType: "REPORT", entityId: report3.id, status: "COMPLETED" },
        { entityType: "PAPER", entityId: paperId("p16"), status: "ACTIVE" },
        { entityType: "PAPER", entityId: paperId("p15"), status: "COMPLETED" },
        { entityType: "TASK", entityId: task3.id, status: "COMPLETED" },
        { entityType: "WEBSITE", entityId: website.id, status: "PLANNED" },
        { entityType: "PAPER", entityId: paperId("p4"), status: "BLOCKED" }
      ]
    },
    {
      pathId: pathD.id,
      seeds: [
        { entityType: "TOPIC", entityId: topicEvaluation.id, status: "ACTIVE" },
        { entityType: "PAPER", entityId: paperId("p4"), status: "COMPLETED" },
        { entityType: "PAPER", entityId: paperId("p7"), status: "ACTIVE" },
        { entityType: "PAPER", entityId: paperId("p8"), status: "COMPLETED" },
        { entityType: "FINDING", entityId: finding3.id, status: "COMPLETED" },
        { entityType: "PAPER", entityId: paperId("p19"), status: "ACTIVE" },
        { entityType: "PAPER", entityId: paperId("p10"), status: "ACTIVE" },
        { entityType: "REPORT", entityId: report3.id, status: "ACTIVE" },
        { entityType: "TASK", entityId: task1.id, status: "COMPLETED" }
      ]
    }
  ];
  for (const entry of primaryNodes) {
    await db.journeyPathNode.createMany({
      data: nodesFor(entry.seeds).map((node) => ({
        ...node,
        workspaceId,
        pathId: entry.pathId
      }))
    });
  }
  await db.journeyPathNode.createMany({
    data: nodesFor([
      { entityType: "TOPIC", entityId: topicMultilingual.id, status: "ACTIVE" },
      { entityType: "PAPER", entityId: paperId("p17"), status: "ACTIVE" },
      { entityType: "PAPER", entityId: paperId("p2"), status: "COMPLETED" },
      { entityType: "TASK", entityId: task2.id, status: "PLANNED" }
    ]).map((node) => ({ ...node, workspaceId, pathId: secondPath.id }))
  });

  const uniquePrimaryKeys = new Set<string>();
  const membershipCounts = new Map<string, number>();
  for (const entry of primaryNodes) {
    for (const node of entry.seeds) {
      const key = `${node.entityType}:${node.entityId}`;
      uniquePrimaryKeys.add(key);
      membershipCounts.set(key, (membershipCounts.get(key) ?? 0) + 1);
    }
  }
  const sharedResources = [...membershipCounts.values()].filter((count) => count > 1).length;

  return {
    run,
    email,
    workspaceId,
    emptyWorkspaceId: emptyWorkspace.id,
    userIds: [owner.id, lina.id, noah.id, sam.id],
    paperIds,
    focalPaperId: paperId("p0"),
    focusNeighborId: paperId("p1"),
    focusNeighborTitle: PAPER_SEEDS[1].title,
    primaryJourneyId: primaryJourney.id,
    secondJourneyId: secondJourney.id,
    primaryPathIds: [pathA.id, pathB.id, pathC.id, pathD.id],
    sharedReportId: report3.id,
    counts: {
      papers: PAPER_SEEDS.length,
      seededRelationships: relationships.length,
      journeys: 2,
      primaryPaths: primaryNodes.length,
      primaryUniqueResources: uniquePrimaryKeys.size,
      sharedResources
    }
  };
}

async function cleanupFixture(db: PrismaClient, fixture: Fixture): Promise<void> {
  await db.workspace
    .deleteMany({ where: { id: { in: [fixture.workspaceId, fixture.emptyWorkspaceId] } } })
    .catch(() => undefined);
  await db.paper.deleteMany({ where: { id: { in: fixture.paperIds } } }).catch(() => undefined);
  await db.user.deleteMany({ where: { id: { in: fixture.userIds } } }).catch(() => undefined);
}

const DISABLE_WEBGL_SCRIPT = `(() => {
  const original = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function(type, ...args) {
    if (typeof type === "string" && type.toLowerCase().startsWith("webgl")) return null;
    return original.call(this, type, ...args);
  };
})();`;

const DELAY_JOURNEY_RSC_SCRIPT = `(() => {
  const originalFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const headers = new Headers(init && init.headers ? init.headers : (input instanceof Request ? input.headers : undefined));
    const isRsc = headers.get("RSC") === "1" || url.includes("_rsc=");
    if (isRsc && url.includes("/journey")) {
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
    return originalFetch(input, init);
  };
})();`;

async function login(
  browser: Browser,
  baseUrl: string,
  fixture: Fixture,
  cookieDomain: string
): Promise<StoredAuth> {
  const context = await browser.newContext({
    viewport: DESKTOP,
    locale: "en-US",
    colorScheme: "dark"
  });
  try {
    await context.addCookies([
      { name: "NEXT_LOCALE", value: "en", domain: cookieDomain, path: "/" }
    ]);
    const page = await context.newPage();
    await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded" });
    await page.locator('input[name="email"]').fill(fixture.email);
    await page.locator('input[name="password"]').fill(FIXTURE_PASSWORD);
    await Promise.all([
      page.waitForURL((url) => url.pathname !== "/login", { timeout: 30_000 }),
      page.locator('button[type="submit"]').click()
    ]);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    const workspaceIds = await page.evaluate(async () => {
      const response = await fetch("/api/workspaces", { headers: { accept: "application/json" } });
      if (!response.ok) return [] as string[];
      const payload = (await response.json()) as { workspaces?: Array<{ id: string }> };
      return (payload.workspaces ?? []).map((workspace) => workspace.id);
    });
    if (!workspaceIds.includes(fixture.workspaceId)) {
      throw new Error(
        "Fixture Workspace is not visible from the running server. " +
          "Confirm the server DATABASE_URL targets M2_VISUAL_QA_DATABASE_URL."
      );
    }
    return await context.storageState();
  } finally {
    await context.close();
  }
}

type PageOptions = {
  viewport: Viewport;
  locale: LocaleCode;
  scenario: string;
  reducedMotion?: "reduce" | "no-preference" | undefined;
  initScript?: string | undefined;
  colorScheme?: "light" | "dark";
  theme?: "light" | "dark" | "system";
  authenticated?: boolean;
};

type PageSession = {
  context: BrowserContext;
  page: Page;
  errors: string[];
};

async function withPage(
  browser: Browser,
  baseUrl: string,
  storageState: StoredAuth,
  cookieDomain: string,
  options: PageOptions,
  fn: (session: PageSession) => Promise<void>,
  allErrors: Array<{ scenario: string; message: string }>
): Promise<void> {
  const context = await browser.newContext({
    viewport: options.viewport,
    locale: options.locale === "fa" ? "fa-IR" : "en-US",
    colorScheme: options.colorScheme ?? "dark",
    storageState: options.authenticated === false ? { cookies: [], origins: [] } : storageState,
    ...(options.reducedMotion ? { reducedMotion: options.reducedMotion } : {})
  });
  const errors: string[] = [];
  try {
    const cookies: Array<{ name: string; value: string; domain: string; path: string }> = [
      { name: "NEXT_LOCALE", value: options.locale, domain: cookieDomain, path: "/" }
    ];
    if (options.theme) {
      cookies.push({ name: "RF_THEME", value: options.theme, domain: cookieDomain, path: "/" });
    }
    await context.addCookies(cookies);
    const page = await context.newPage();
    await page.addInitScript("window.__name = window.__name || ((fn) => fn);");
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(`console: ${message.text()}`);
    });
    page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
    if (options.initScript) await page.addInitScript(options.initScript);
    await fn({ context, page, errors });
  } finally {
    for (const message of errors) {
      allErrors.push({ scenario: options.scenario, message });
    }
    await context.close().catch(() => undefined);
  }
}

async function waitForGalaxy(page: Page): Promise<void> {
  await page.locator('[data-testid="galaxy-explorer"]').first().waitFor({ state: "visible", timeout: 30_000 });
  await page.waitForFunction(() => {
    const explorer = document.querySelector('[data-testid="galaxy-explorer"]');
    return Boolean(explorer && explorer.getAttribute("data-paper-id"));
  });
  await page.locator('[data-testid="galaxy-stage"]').waitFor({ state: "visible", timeout: 30_000 });
  await page
    .locator('[data-testid="galaxy-canvas"] canvas, [data-testid="galaxy-fallback"] svg')
    .first()
    .waitFor({ state: "visible", timeout: 30_000 });
  await page.waitForTimeout(2200);
}

async function waitForJourney(page: Page): Promise<void> {
  await page.locator('[data-testid="journey-experience"]').first().waitFor({ state: "visible", timeout: 30_000 });
  await page.locator('[data-testid="journey-atlas"]').first().waitFor({ state: "visible", timeout: 30_000 });
  await page.locator('[data-testid="journey-atlas"] canvas').first().waitFor({ state: "attached", timeout: 30_000 });
  await page.waitForTimeout(2600);
}

async function probeWebGLRenderer(page: Page): Promise<string> {
  try {
    return await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      const gl = (canvas.getContext("webgl2") ?? canvas.getContext("webgl")) as WebGLRenderingContext | null;
      if (!gl) return "unavailable";
      const extension = gl.getExtension("WEBGL_debug_renderer_info");
      const renderer = extension
        ? String(gl.getParameter(extension.UNMASKED_RENDERER_WEBGL) ?? "")
        : String(gl.getParameter(gl.RENDERER) ?? "");
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      return renderer || "unknown";
    });
  } catch {
    return "unknown";
  }
}

async function capture(
  page: Page,
  outputDir: string,
  file: string,
  meta: CaptureMeta,
  records: CaptureRecord[]
): Promise<CaptureRecord> {
  await page.waitForTimeout(200);
  const destination = path.join(outputDir, file);
  await page.screenshot({ path: destination, fullPage: false });
  const info = await page.evaluate(() => ({
    dir: document.documentElement.dir || "ltr",
    lang: document.documentElement.lang || "",
    url: `${window.location.pathname}${window.location.search}`,
    resolvedTheme: document.documentElement.getAttribute("data-theme"),
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth
  }));
  const record: CaptureRecord = {
    ...meta,
    file,
    dir: info.dir,
    lang: info.lang,
    url: info.url,
    resolvedTheme: info.resolvedTheme,
    overflow: { scrollWidth: info.scrollWidth, innerWidth: info.innerWidth }
  };
  records.push(record);
  console.log(`captured ${file}`);
  return record;
}

type JourneyMetrics = {
  state: string | null;
  quality: string | null;
  renderer: string | null;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  initMs: number;
  cameraElevation: number;
  cameraDistance: number;
  nodeCount: number;
  visibleNodes: number;
  visibleRatio: number;
  transition: string | null;
  context: string | null;
  canvas: { width: number; height: number } | null;
};

async function readJourneyMetrics(page: Page): Promise<JourneyMetrics> {
  return page.evaluate(() => {
    const host = document.querySelector('[data-testid="journey-atlas-host"]') as HTMLElement | null;
    const data = host?.dataset ?? {};
    const canvas = host?.querySelector("canvas");
    const rect = canvas?.getBoundingClientRect();
    return {
      state: data.journeyState ?? null,
      quality: data.journeyQuality ?? null,
      renderer: data.journeyRenderer ?? null,
      drawCalls: Number(data.journeyDrawCalls ?? 0),
      triangles: Number(data.journeyTriangles ?? 0),
      geometries: Number(data.journeyGeometries ?? 0),
      textures: Number(data.journeyTextures ?? 0),
      initMs: Number(data.journeyInitMs ?? 0),
      cameraElevation: Number(data.journeyCameraElevation ?? 0),
      cameraDistance: Number(data.journeyCameraDistance ?? 0),
      nodeCount: Number(data.journeyNodeCount ?? 0),
      visibleNodes: Number(data.journeyVisibleNodes ?? 0),
      visibleRatio: Number(data.journeyVisibleRatio ?? 0),
      transition: data.journeyTransition ?? null,
      context: data.journeyContext ?? null,
      canvas: rect ? { width: Math.round(rect.width), height: Math.round(rect.height) } : null
    };
  });
}

async function measureJourneyFrames(
  page: Page,
  durationMs = 5000
): Promise<{
  frames: number;
  durationMs: number;
  avgFrameMs: number;
  fps: number;
  p95FrameMs: number;
  maxFrameMs: number;
}> {
  return page.evaluate(
    (duration) =>
      new Promise((resolve) => {
        const samples: number[] = [];
        let last = performance.now();
        const start = last;
        const tick = (now: number) => {
          const delta = now - last;
          last = now;
          if (now - start > 40) samples.push(delta);
          if (now - start < duration) {
            requestAnimationFrame(tick);
            return;
          }
          samples.sort((a, b) => a - b);
          const average =
            samples.reduce((total, value) => total + value, 0) / Math.max(samples.length, 1);
          resolve({
            frames: samples.length,
            durationMs: Math.round(now - start),
            avgFrameMs: Number(average.toFixed(2)),
            fps: Number((1000 / Math.max(average, 0.001)).toFixed(2)),
            p95FrameMs: Number(
              (samples[Math.floor(samples.length * 0.95)] ?? average).toFixed(2)
            ),
            maxFrameMs: Number((samples[samples.length - 1] ?? average).toFixed(2))
          });
        };
        requestAnimationFrame(tick);
      }),
    durationMs
  );
}

async function runJourneyAxe(
  page: Page,
  label: string
): Promise<Array<{ id: string; impact: string | null; help: string; nodes: string[] }>> {
  const source = await readFile(
    path.join(REPO_ROOT, "apps/web/node_modules/axe-core/axe.min.js"),
    "utf8"
  );
  await page.addScriptTag({ content: source });
  const violations = await page.evaluate(async () => {
    const axe = (
      window as unknown as {
        axe: {
          run: (
            context: Document,
            options: unknown
          ) => Promise<{
            violations: Array<{
              id: string;
              impact: string | null;
              help: string;
              nodes: Array<{ target: string[] }>;
            }>;
          }>;
        };
      }
    ).axe;
    const report = await axe.run(document, {
      runOnly: {
        type: "tag",
        values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]
      }
    });
    return report.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      help: violation.help,
      nodes: violation.nodes.slice(0, 5).map((node) => node.target.join(" "))
    }));
  });
  console.log(`AXE ${label}: ${violations.length} violation type(s)`);
  for (const violation of violations) {
    console.log(`  - ${violation.id} [${violation.impact}] ${violation.help}`);
    for (const node of violation.nodes) console.log(`      ${node}`);
  }
  return violations;
}

async function main(): Promise<void> {
  const databaseUrl = process.env.M2_VISUAL_QA_DATABASE_URL;
  if (!databaseUrl) {
    fail(
      "Set M2_VISUAL_QA_DATABASE_URL to a disposable local database named m2_visual_qa_* " +
        "(for example postgresql://mehd@127.0.0.1:5432/m2_visual_qa_local)."
    );
  }
  assertSafeDatabaseUrl(databaseUrl);

  const baseUrl = (
    process.env.M2_VISUAL_QA_BASE_URL ??
    process.env.E2E_BASE_URL ??
    "http://127.0.0.1:3100"
  ).replace(/\/$/, "");
  const cookieDomain = new URL(baseUrl).hostname;
  const outputDir = resolveOutputDir();
  const chromiumPath = resolveChromiumPath();

  const db = new PrismaClient({ datasourceUrl: databaseUrl });
  let browser: Browser | undefined;
  let fixture: Fixture | undefined;
  const records: CaptureRecord[] = [];
  const allErrors: Array<{ scenario: string; message: string }> = [];
  const journeyEvidence: Record<string, unknown> = { captures: {}, axe: {} };
  const extendedJourney =
    process.env.M2_VISUAL_QA_JOURNEY_EXTENDED === "1" ||
    process.env.M2_VISUAL_QA_MILESTONE === "M2-2";
  const themeMilestone = process.env.M2_VISUAL_QA_MILESTONE === "M2-3";
  const themeEvidence: Record<string, unknown> = { captures: {}, axe: {}, themeSwitch: {} };
  const coverage: Record<string, Record<string, string[]>> = { galaxy: {}, journey: {} };
  let rendererInfo = "unknown";

  try {
    const seededFixture = await seedFixture(db);
    fixture = seededFixture;
    console.log(
      `seeded workspace=${seededFixture.workspaceId} papers=${seededFixture.counts.papers} ` +
        `paths=${seededFixture.counts.primaryPaths} resources=${seededFixture.counts.primaryUniqueResources}`
    );
    await mkdir(outputDir, { recursive: true });

    browser = await chromium.launch({
      headless: true,
      ...(chromiumPath ? { executablePath: chromiumPath } : {}),
      args: [
        "--no-sandbox",
        "--disable-dev-shm-usage",
        "--use-gl=swiftshader",
        "--enable-webgl",
        "--ignore-gpu-blocklist"
      ]
    });
    const storageState = await login(browser, baseUrl, seededFixture, cookieDomain);

    const galaxyUrl =
      `/w/${encodeURIComponent(seededFixture.workspaceId)}/galaxy` +
      `?paperId=${encodeURIComponent(seededFixture.focalPaperId)}&origin=library`;
    const emptyGalaxyUrl = `/w/${encodeURIComponent(seededFixture.emptyWorkspaceId)}/galaxy`;
    const journeyUrl =
      `/w/${encodeURIComponent(seededFixture.workspaceId)}/journey` +
      `?journeyId=${encodeURIComponent(seededFixture.primaryJourneyId)}&layout=shared`;
    const journeySelectedUrl =
      `${journeyUrl}&entityType=PAPER&entityId=${encodeURIComponent(seededFixture.focalPaperId)}`;
    const emptyJourneyUrl = `/w/${encodeURIComponent(seededFixture.emptyWorkspaceId)}/journey`;

    if (!themeMilestone) {
    // Desktop English LTR: primary visual states and camera choreography.
    await withPage(
      browser,
      baseUrl,
      storageState,
      cookieDomain,
      { viewport: DESKTOP, locale: "en", scenario: "desktop-en" },
      async ({ page }) => {
        await page.goto(`${baseUrl}${galaxyUrl}`, { waitUntil: "domcontentloaded" });
        await waitForGalaxy(page);
        rendererInfo = await probeWebGLRenderer(page);
        await capture(
          page,
          outputDir,
          "galaxy-initial-desktop-en.png",
          {
            surface: "galaxy",
            state: "initial",
            dimensions: ["initial", "desktop", "ltr-en"],
            viewport: DESKTOP,
            locale: "en",
            description:
              "Initial Literature Galaxy with dense canonical neighborhood, focal paper selected, inspector and paper list open."
          },
          records
        );

        await page.locator(`[data-testid="galaxy-list-node-${seededFixture.focusNeighborId}"]`).click();
        await page
          .locator('[data-testid="galaxy-inspector-title"]', { hasText: seededFixture.focusNeighborTitle })
          .waitFor({ state: "visible", timeout: 10_000 });
        await page.waitForTimeout(200);
        await page.locator('[data-testid="galaxy-inspector-center"]').click();
        await page.waitForTimeout(220);
        await capture(
          page,
          outputDir,
          "galaxy-camera-transition-desktop-en.png",
          {
            surface: "galaxy",
            state: "camera-transition",
            dimensions: ["camera-transition", "focused-selected", "desktop", "ltr-en"],
            viewport: DESKTOP,
            locale: "en",
            description:
              "Mid-transition capture while the camera approaches the selected neighbor paper; transient by design.",
            notes:
              "Captured at a fixed 220 ms offset after the focus command; frame timing varies under software WebGL."
          },
          records
        );
        await page.waitForTimeout(900);
        await capture(
          page,
          outputDir,
          "galaxy-focused-selected-desktop-en.png",
          {
            surface: "galaxy",
            state: "focused-selected",
            dimensions: ["focused-selected", "desktop", "ltr-en"],
            viewport: DESKTOP,
            locale: "en",
            description:
              "Focused neighbor paper after camera settle, with updated inspector metadata and provenance."
          },
          records
        );

        await page.keyboard.press("Escape");
        await page.waitForTimeout(150);
        await page.locator('[data-testid="galaxy-reset-view"]').click();
        await page.waitForTimeout(900);
        await capture(
          page,
          outputDir,
          "galaxy-overview-dense-desktop-en.png",
          {
            surface: "galaxy",
            state: "overview",
            dimensions: ["overview", "dense", "desktop", "ltr-en"],
            viewport: DESKTOP,
            locale: "en",
            description:
              `Dense overview with ${seededFixture.counts.papers} canonical papers, all relationship families, and inspector closed after camera reset.`
          },
          records
        );

        await page.goto(`${baseUrl}${journeyUrl}`, { waitUntil: "domcontentloaded" });
        await waitForJourney(page);
        await capture(
          page,
          outputDir,
          "journey-initial-overview-desktop-en.png",
          {
            surface: "journey",
            state: "initial-overview",
            dimensions: ["initial", "overview", "dense", "desktop", "ltr-en"],
            viewport: DESKTOP,
            locale: "en",
            description:
              `Initial elevated Research Journey with ${seededFixture.counts.primaryPaths} researcher paths, ` +
              `${seededFixture.counts.primaryUniqueResources} unique canonical resources, and ` +
              `${seededFixture.counts.sharedResources} shared resources.`
          },
          records
        );
        journeyEvidence.initial = await readJourneyMetrics(page);

        await page
          .locator(`button[data-node-key="PAPER:${seededFixture.focalPaperId}"]`)
          .first()
          .evaluate((element) => (element as HTMLElement).click());
        await page.waitForTimeout(300);
        await capture(
          page,
          outputDir,
          "journey-camera-transition-desktop-en.png",
          {
            surface: "journey",
            state: "camera-transition",
            dimensions: ["camera-transition", "desktop", "ltr-en"],
            viewport: DESKTOP,
            locale: "en",
            description:
              "Mid-approach capture after selecting the shared focal paper on the active researcher path.",
            notes:
              "Captured at a fixed 300 ms offset after selection; easing progress varies under software WebGL."
          },
          records
        );
        await page.waitForTimeout(1300);
        await capture(
          page,
          outputDir,
          "journey-focused-selected-desktop-en.png",
          {
            surface: "journey",
            state: "focused-selected",
            dimensions: ["focused-selected", "desktop", "ltr-en"],
            viewport: DESKTOP,
            locale: "en",
            description:
              "Focused shared paper after camera settle, with selected node label, connection context and details panel."
          },
          records
        );
        journeyEvidence.focused = await readJourneyMetrics(page);

        await page.goto(`${baseUrl}${journeyUrl}`, { waitUntil: "domcontentloaded" });
        await waitForJourney(page);
        await page.locator('[data-testid="camera-controls"] button').nth(0).click();
        await page.waitForTimeout(1400);
        await capture(
          page,
          outputDir,
          "journey-camera-top-overview-desktop-en.png",
          {
            surface: "journey",
            state: "camera-top-overview",
            dimensions: ["overview", "camera-perspective", "desktop", "ltr-en"],
            viewport: DESKTOP,
            locale: "en",
            description: "Top-down camera preset showing the carpet's radial structure and researcher paths."
          },
          records
        );
        await page.locator('[data-testid="camera-controls"] button').nth(1).click();
        await page.waitForTimeout(1400);
        await capture(
          page,
          outputDir,
          "journey-camera-angled-overview-desktop-en.png",
          {
            surface: "journey",
            state: "camera-angled-overview",
            dimensions: ["overview", "camera-perspective", "desktop", "ltr-en"],
            viewport: DESKTOP,
            locale: "en",
            description: "Angled camera preset showing woven depth and the active path network."
          },
          records
        );
      },
      allErrors
    );

    // M2-2 extended Journey evidence: path focus, shared-resource selection,
    // Escape return, context loss/restore, tablet, reduced-motion focus and axe.
    if (extendedJourney) {
      const sharedSelectedUrl =
        `${journeyUrl}&entityType=REPORT&entityId=${encodeURIComponent(seededFixture.sharedReportId)}`;

      await withPage(
        browser,
        baseUrl,
        storageState,
        cookieDomain,
        { viewport: DESKTOP, locale: "en", scenario: "journey-extended-desktop" },
        async ({ page }) => {
          await page.goto(`${baseUrl}${journeyUrl}`, { waitUntil: "domcontentloaded" });
          await waitForJourney(page);
          const initial = await readJourneyMetrics(page);
          const frameStats = await measureJourneyFrames(page, 5000);
          journeyEvidence.performance = {
            ...initial,
            frameStats,
            note: "Local headless Chromium software WebGL (SwiftShader/llvmpipe); not a hardware-GPU benchmark."
          };

          // Escape returns from focused selection to the elevated overview.
          await page
            .locator(`button[data-node-key="PAPER:${seededFixture.focalPaperId}"]`)
            .first()
            .evaluate((element) => (element as HTMLElement).click());
          await page.waitForTimeout(1100);
          await page.keyboard.press("Escape");
          await page.waitForTimeout(1100);
          journeyEvidence.escapeReturn = {
            ...(await readJourneyMetrics(page)),
            selectionCleared: (await page.locator('[data-testid="journey-selected-label"]').evaluate((element) => (element as HTMLElement).style.opacity)) === "0"
          };

          // Focus one researcher-owned path.
          const pathFocusButton = page.locator("[data-path-id] button[aria-pressed]").first();
          await pathFocusButton.click();
          await page.waitForTimeout(300);
          const transitionDuringPathFocus = await page.evaluate(() => {
            const host = document.querySelector('[data-testid="journey-atlas-host"]') as HTMLElement | null;
            return host?.dataset.journeyTransition ?? null;
          });
          await page.waitForTimeout(1100);
          await capture(
            page,
            outputDir,
            "journey-path-focused-desktop-en.png",
            {
              surface: "journey",
              state: "path-focused",
              dimensions: ["overview", "path-focus", "desktop", "ltr-en"],
              viewport: DESKTOP,
              locale: "en",
              description:
                "Focused individual researcher path with surrounding overlapping and diverging paths kept in context."
            },
            records
          );
          journeyEvidence.pathFocus = {
            ...(await readJourneyMetrics(page)),
            transitionObserved: transitionDuringPathFocus,
            focusedPathCount: await page.locator('[data-path-id][data-focused="true"]').count()
          };

          // Shared canonical resource selected with all participating paths.
          await page.goto(`${baseUrl}${sharedSelectedUrl}`, { waitUntil: "domcontentloaded" });
          await waitForJourney(page);
          await page.waitForTimeout(1200);
          await capture(
            page,
            outputDir,
            "journey-shared-resource-selected-desktop-en.png",
            {
              surface: "journey",
              state: "shared-resource-selected",
              dimensions: ["focused-selected", "shared-resource", "desktop", "ltr-en"],
              viewport: DESKTOP,
              locale: "en",
              description:
                "Shared canonical report selected with one object, multiple path ports and all participants listed in the inspector."
            },
            records
          );
          journeyEvidence.sharedResource = {
            ...(await readJourneyMetrics(page)),
            participantCount: await page
              .locator('[data-testid="node-participants"]:visible li')
              .count()
          };

          // WebGL context loss -> interactive fallback -> context restore.
          await page.goto(`${baseUrl}${journeyUrl}`, { waitUntil: "domcontentloaded" });
          await waitForJourney(page);
          const contextLossSupported = await page.evaluate(() => {
            const canvas = document.querySelector(
              '[data-testid="journey-atlas-host"] canvas'
            ) as HTMLCanvasElement | null;
            const gl = (canvas?.getContext("webgl2") ?? canvas?.getContext("webgl")) as
              | WebGLRenderingContext
              | null;
            const extension = gl?.getExtension("WEBGL_lose_context");
            if (!extension) return false;
            (window as unknown as { __rfLoseContext?: WEBGL_lose_context }).__rfLoseContext =
              extension;
            extension.loseContext();
            return true;
          });
          if (contextLossSupported) {
            await page
              .locator('[data-testid="journey-fallback"]')
              .waitFor({ state: "visible", timeout: 10_000 });
            await page.waitForTimeout(300);
            await capture(
              page,
              outputDir,
              "journey-context-loss-fallback-desktop-en.png",
              {
                surface: "journey",
                state: "context-loss",
                dimensions: ["fallback", "context-loss", "desktop", "ltr-en"],
                viewport: DESKTOP,
                locale: "en",
                description:
                  "WebGL context-loss fallback showing the interactive 2D carpet map over the same canonical data."
              },
              records
            );
            const lossMetrics = await readJourneyMetrics(page);
            await page.evaluate(() => {
              (window as unknown as { __rfLoseContext?: WEBGL_lose_context }).__rfLoseContext?.restoreContext();
            });
            await page.waitForFunction(
              () => {
                const host = document.querySelector(
                  '[data-testid="journey-atlas-host"]'
                ) as HTMLElement | null;
                return (
                  host?.dataset.journeyState === "ready" &&
                  host?.dataset.journeyContext === "ok" &&
                  Number(host?.dataset.journeyDrawCalls ?? "0") > 0
                );
              },
              undefined,
              { timeout: 20_000 }
            );
            await page.waitForTimeout(900);
            await capture(
              page,
              outputDir,
              "journey-context-restored-desktop-en.png",
              {
                surface: "journey",
                state: "context-restored",
                dimensions: ["overview", "context-restored", "desktop", "ltr-en"],
                viewport: DESKTOP,
                locale: "en",
                description:
                  "Three.js scene restored after WebGL context return, with canonical nodes and paths re-rendered."
              },
              records
            );
            journeyEvidence.contextLoss = {
              supported: true,
              lossMetrics,
              restored: await readJourneyMetrics(page)
            };
          } else {
            journeyEvidence.contextLoss = {
              supported: false,
              reason: "WEBGL_lose_context extension unavailable"
            };
          }
        },
        allErrors
      );

      await withPage(
        browser,
        baseUrl,
        storageState,
        cookieDomain,
        { viewport: TABLET, locale: "en", scenario: "journey-tablet" },
        async ({ page }) => {
          await page.goto(`${baseUrl}${journeyUrl}`, { waitUntil: "domcontentloaded" });
          await waitForJourney(page);
          await capture(
            page,
            outputDir,
            "journey-tablet-overview-en.png",
            {
              surface: "journey",
              state: "overview",
              dimensions: ["overview", "tablet", "ltr-en"],
              viewport: TABLET,
              locale: "en",
              description: "Tablet 768×1024 Research Journey elevated overview."
            },
            records
          );
          journeyEvidence.tabletOverview = await readJourneyMetrics(page);
          await page.goto(`${baseUrl}${journeySelectedUrl}`, { waitUntil: "domcontentloaded" });
          await waitForJourney(page);
          await page.waitForTimeout(1300);
          await capture(
            page,
            outputDir,
            "journey-tablet-focused-selected-en.png",
            {
              surface: "journey",
              state: "focused-selected",
              dimensions: ["focused-selected", "tablet", "ltr-en"],
              viewport: TABLET,
              locale: "en",
              description: "Tablet 768×1024 Journey with the shared focal paper selected and details open."
            },
            records
          );
          journeyEvidence.tabletFocused = await readJourneyMetrics(page);
        },
        allErrors
      );

      await withPage(
        browser,
        baseUrl,
        storageState,
        cookieDomain,
        {
          viewport: DESKTOP,
          locale: "en",
          scenario: "journey-reduced-motion-focused",
          reducedMotion: "reduce"
        },
        async ({ page }) => {
          await page.goto(`${baseUrl}${journeySelectedUrl}`, { waitUntil: "domcontentloaded" });
          await waitForJourney(page);
          await capture(
            page,
            outputDir,
            "journey-reduced-motion-focused-desktop-en.png",
            {
              surface: "journey",
              state: "focused-selected",
              dimensions: ["focused-selected", "reduced-motion", "desktop", "ltr-en"],
              viewport: DESKTOP,
              locale: "en",
              description:
                "Focused selection under prefers-reduced-motion: reduce; framing lands immediately without camera travel."
            },
            records
          );
          journeyEvidence.reducedMotionFocused = await readJourneyMetrics(page);
        },
        allErrors
      );

      const axeCases: Array<{
        key: string;
        url: string;
        viewport: Viewport;
        locale: LocaleCode;
        disableWebGL?: boolean;
      }> = [
        { key: "journey-overview-desktop-en", url: journeyUrl, viewport: DESKTOP, locale: "en" },
        {
          key: "journey-focused-desktop-en",
          url: journeySelectedUrl,
          viewport: DESKTOP,
          locale: "en"
        },
        { key: "journey-overview-mobile-en", url: journeyUrl, viewport: MOBILE, locale: "en" },
        { key: "journey-overview-desktop-fa", url: journeyUrl, viewport: DESKTOP, locale: "fa" },
        {
          key: "journey-fallback-desktop-en",
          url: journeyUrl,
          viewport: DESKTOP,
          locale: "en",
          disableWebGL: true
        }
      ];
      for (const testCase of axeCases) {
        await withPage(
          browser,
          baseUrl,
          storageState,
          cookieDomain,
          {
            viewport: testCase.viewport,
            locale: testCase.locale,
            scenario: `axe-${testCase.key}`,
            ...(testCase.disableWebGL ? { initScript: DISABLE_WEBGL_SCRIPT } : {})
          },
          async ({ page }) => {
            await page.goto(`${baseUrl}${testCase.url}`, { waitUntil: "domcontentloaded" });
            if (testCase.disableWebGL) {
              await page.locator('[data-testid="journey-experience"]').first().waitFor({ state: "visible", timeout: 30_000 });
              await page.locator('[data-testid="journey-fallback"]').waitFor({ state: "visible", timeout: 30_000 });
              await page.waitForTimeout(500);
            } else {
              await waitForJourney(page);
            }
            (journeyEvidence.axe as Record<string, unknown>)[testCase.key] = await runJourneyAxe(
              page,
              testCase.key
            );
          },
          allErrors
        );
      }
      journeyEvidence.captures = {
        pathFocused: "journey-path-focused-desktop-en.png",
        sharedResourceSelected: "journey-shared-resource-selected-desktop-en.png",
        contextLossFallback: "journey-context-loss-fallback-desktop-en.png",
        contextRestored: "journey-context-restored-desktop-en.png",
        tabletOverview: "journey-tablet-overview-en.png",
        tabletFocused: "journey-tablet-focused-selected-en.png",
        reducedMotionFocused: "journey-reduced-motion-focused-desktop-en.png"
      };
    }

    // Galaxy loading state (delayed neighborhood fetch).
    await withPage(
      browser,
      baseUrl,
      storageState,
      cookieDomain,
      { viewport: DESKTOP, locale: "en", scenario: "galaxy-loading" },
      async ({ page }) => {
        const pattern = `**/api/w/${seededFixture.workspaceId}/galaxy?*`;
        await page.route(pattern, async (route) => {
          await new Promise((resolve) => setTimeout(resolve, 2500));
          await route.continue();
        });
        await page.goto(`${baseUrl}${galaxyUrl}`, { waitUntil: "domcontentloaded" });
        await page.locator('[data-testid="galaxy-explorer"]').first().waitFor({ state: "visible", timeout: 30_000 });
        await page
          .locator('[data-testid="galaxy-explorer"] [role="status"]')
          .first()
          .waitFor({ state: "visible", timeout: 10_000 });
        await capture(
          page,
          outputDir,
          "galaxy-loading-desktop-en.png",
          {
            surface: "galaxy",
            state: "loading",
            dimensions: ["loading", "desktop", "ltr-en"],
            viewport: DESKTOP,
            locale: "en",
            description: "Galaxy loading state while the canonical neighborhood request is pending."
          },
          records
        );
      },
      allErrors
    );

    // Galaxy empty state.
    await withPage(
      browser,
      baseUrl,
      storageState,
      cookieDomain,
      { viewport: DESKTOP, locale: "en", scenario: "galaxy-empty" },
      async ({ page }) => {
        await page.goto(`${baseUrl}${emptyGalaxyUrl}`, { waitUntil: "domcontentloaded" });
        await page.locator('[data-testid="galaxy-explorer"]').first().waitFor({ state: "visible", timeout: 30_000 });
        await page.locator('[data-testid="galaxy-search-panel"]').waitFor({ state: "visible", timeout: 30_000 });
        await page.waitForTimeout(500);
        await capture(
          page,
          outputDir,
          "galaxy-empty-desktop-en.png",
          {
            surface: "galaxy",
            state: "empty",
            dimensions: ["empty", "desktop", "ltr-en"],
            viewport: DESKTOP,
            locale: "en",
            description: "Direct Galaxy entry without a focal paper in an empty Workspace."
          },
          records
        );
      },
      allErrors
    );

    // Galaxy error state (injected HTTP failure).
    await withPage(
      browser,
      baseUrl,
      storageState,
      cookieDomain,
      { viewport: DESKTOP, locale: "en", scenario: "galaxy-error" },
      async ({ page }) => {
        await page.route(`**/api/w/${seededFixture.workspaceId}/galaxy?*`, (route) =>
          route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ error: "M2 visual QA injected failure" })
          })
        );
        await page.goto(`${baseUrl}${galaxyUrl}`, { waitUntil: "domcontentloaded" });
        await page.locator('[data-testid="galaxy-explorer"]').first().waitFor({ state: "visible", timeout: 30_000 });
        await page.getByText("The galaxy could not be loaded.").first().waitFor({ state: "visible", timeout: 10_000 });
        await capture(
          page,
          outputDir,
          "galaxy-error-desktop-en.png",
          {
            surface: "galaxy",
            state: "error",
            dimensions: ["error", "desktop", "ltr-en"],
            viewport: DESKTOP,
            locale: "en",
            description: "Galaxy error state with retry affordance after an injected neighborhood failure.",
            notes: "The HTTP 500 response is deliberately injected by this harness."
          },
          records
        );
      },
      allErrors
    );

    // Galaxy 2D fallback state (WebGL unavailable).
    await withPage(
      browser,
      baseUrl,
      storageState,
      cookieDomain,
      {
        viewport: DESKTOP,
        locale: "en",
        scenario: "galaxy-fallback",
        initScript: DISABLE_WEBGL_SCRIPT
      },
      async ({ page }) => {
        await page.goto(`${baseUrl}${galaxyUrl}`, { waitUntil: "domcontentloaded" });
        await waitForGalaxy(page);
        await page.locator('[data-testid="galaxy-fallback"]').waitFor({ state: "visible", timeout: 30_000 });
        await page
          .locator('[data-testid="galaxy-fallback-notice"]')
          .waitFor({ state: "visible", timeout: 30_000 });
        await capture(
          page,
          outputDir,
          "galaxy-fallback-2d-desktop-en.png",
          {
            surface: "galaxy",
            state: "fallback-2d",
            dimensions: ["fallback", "desktop", "ltr-en"],
            viewport: DESKTOP,
            locale: "en",
            description: "Accessible 2D SVG Galaxy fallback when WebGL context creation is unavailable."
          },
          records
        );
      },
      allErrors
    );

    // Galaxy reduced-motion state.
    await withPage(
      browser,
      baseUrl,
      storageState,
      cookieDomain,
      {
        viewport: DESKTOP,
        locale: "en",
        scenario: "galaxy-reduced-motion",
        reducedMotion: "reduce"
      },
      async ({ page }) => {
        await page.goto(`${baseUrl}${galaxyUrl}`, { waitUntil: "domcontentloaded" });
        await waitForGalaxy(page);
        await capture(
          page,
          outputDir,
          "galaxy-reduced-motion-overview-desktop-en.png",
          {
            surface: "galaxy",
            state: "overview",
            dimensions: ["overview", "reduced-motion", "desktop", "ltr-en"],
            viewport: DESKTOP,
            locale: "en",
            description: "Galaxy overview under prefers-reduced-motion: reduce."
          },
          records
        );
      },
      allErrors
    );

    // Journey loading state (delayed client RSC navigation to the route).
    await withPage(
      browser,
      baseUrl,
      storageState,
      cookieDomain,
      {
        viewport: DESKTOP,
        locale: "en",
        scenario: "journey-loading",
        initScript: DELAY_JOURNEY_RSC_SCRIPT
      },
      async ({ page }) => {
        await page.goto(`${baseUrl}/today`, { waitUntil: "domcontentloaded" });
        const journeyLink = page.locator(`a[href="/w/${seededFixture.workspaceId}/journey"]`).first();
        await journeyLink.waitFor({ state: "visible", timeout: 30_000 });
        await page.waitForTimeout(600);
        await journeyLink.click();
        await page.locator('[aria-busy="true"]').first().waitFor({ state: "visible", timeout: 3000 });
        await page.waitForTimeout(250);
        await capture(
          page,
          outputDir,
          "journey-loading-desktop-en.png",
          {
            surface: "journey",
            state: "loading",
            dimensions: ["loading", "desktop", "ltr-en"],
            viewport: DESKTOP,
            locale: "en",
            description: "Journey route loading skeleton while the client navigation request is pending."
          },
          records
        );
      },
      allErrors
    );

    // Journey empty state.
    await withPage(
      browser,
      baseUrl,
      storageState,
      cookieDomain,
      { viewport: DESKTOP, locale: "en", scenario: "journey-empty" },
      async ({ page }) => {
        await page.goto(`${baseUrl}${emptyJourneyUrl}`, { waitUntil: "domcontentloaded" });
        await page.locator('[data-testid="journey-experience"]').first().waitFor({ state: "visible", timeout: 30_000 });
        await page.locator('[data-testid="journey-atlas"]').first().waitFor({ state: "visible", timeout: 30_000 });
        await page
          .getByText("No research paths yet.", { exact: false })
          .first()
          .waitFor({ state: "visible", timeout: 30_000 });
        await page.waitForTimeout(1800);
        await capture(
          page,
          outputDir,
          "journey-empty-desktop-en.png",
          {
            surface: "journey",
            state: "empty",
            dimensions: ["empty", "desktop", "ltr-en"],
            viewport: DESKTOP,
            locale: "en",
            description: "Research Journey in an empty Workspace with no research paths."
          },
          records
        );
      },
      allErrors
    );

    // Journey route error state (deliberately invalid Journey id).
    await withPage(
      browser,
      baseUrl,
      storageState,
      cookieDomain,
      { viewport: DESKTOP, locale: "en", scenario: "journey-error" },
      async ({ page }) => {
        await page.goto(
          `${baseUrl}/w/${encodeURIComponent(seededFixture.workspaceId)}/journey?journeyId=missing-${seededFixture.run}`,
          { waitUntil: "domcontentloaded" }
        );
        await page.getByRole("alert").first().waitFor({ state: "visible", timeout: 30_000 });
        await page.getByText("The Journey could not be loaded").first().waitFor({ state: "visible", timeout: 10_000 });
        await page.waitForTimeout(400);
        await capture(
          page,
          outputDir,
          "journey-error-desktop-en.png",
          {
            surface: "journey",
            state: "error",
            dimensions: ["error", "desktop", "ltr-en"],
            viewport: DESKTOP,
            locale: "en",
            description: "Journey route error boundary with retry after a deliberately invalid Journey id."
          },
          records
        );
      },
      allErrors
    );

    // Journey WebGL failure fallback state.
    await withPage(
      browser,
      baseUrl,
      storageState,
      cookieDomain,
      {
        viewport: DESKTOP,
        locale: "en",
        scenario: "journey-fallback",
        initScript: DISABLE_WEBGL_SCRIPT
      },
      async ({ page }) => {
        await page.goto(`${baseUrl}${journeyUrl}`, { waitUntil: "domcontentloaded" });
        await page.locator('[data-testid="journey-experience"]').first().waitFor({ state: "visible", timeout: 30_000 });
        await page
          .getByText("3D rendering is unavailable on this device", { exact: false })
          .first()
          .waitFor({ state: "visible", timeout: 30_000 });
        await page.waitForTimeout(500);
        await capture(
          page,
          outputDir,
          "journey-fallback-webgl-desktop-en.png",
          {
            surface: "journey",
            state: "fallback-webgl",
            dimensions: ["fallback", "desktop", "ltr-en"],
            viewport: DESKTOP,
            locale: "en",
            description:
              "Journey spatial view fallback message when WebGL context creation is unavailable; the 2D views remain available."
          },
          records
        );
      },
      allErrors
    );

    // Journey reduced-motion state.
    await withPage(
      browser,
      baseUrl,
      storageState,
      cookieDomain,
      {
        viewport: DESKTOP,
        locale: "en",
        scenario: "journey-reduced-motion",
        reducedMotion: "reduce"
      },
      async ({ page }) => {
        await page.goto(`${baseUrl}${journeyUrl}`, { waitUntil: "domcontentloaded" });
        await waitForJourney(page);
        await capture(
          page,
          outputDir,
          "journey-reduced-motion-overview-desktop-en.png",
          {
            surface: "journey",
            state: "overview",
            dimensions: ["overview", "reduced-motion", "desktop", "ltr-en"],
            viewport: DESKTOP,
            locale: "en",
            description: "Journey elevated overview under prefers-reduced-motion: reduce."
          },
          records
        );
      },
      allErrors
    );

    // Mobile English LTR.
    await withPage(
      browser,
      baseUrl,
      storageState,
      cookieDomain,
      { viewport: MOBILE, locale: "en", scenario: "mobile-en" },
      async ({ page }) => {
        await page.goto(`${baseUrl}${galaxyUrl}`, { waitUntil: "domcontentloaded" });
        await waitForGalaxy(page);
        await capture(
          page,
          outputDir,
          "galaxy-mobile-initial-en.png",
          {
            surface: "galaxy",
            state: "initial",
            dimensions: ["initial", "mobile", "ltr-en"],
            viewport: MOBILE,
            locale: "en",
            description: "Mobile 390×844 Galaxy initial view with on-canvas controls and bottom panel navigation."
          },
          records
        );
        await page.locator('[data-testid="galaxy-mobile-tab-list"]').click();
        await page.locator('[data-testid="galaxy-left-panel"]').waitFor({ state: "visible", timeout: 10_000 });
        await page.waitForTimeout(400);
        await capture(
          page,
          outputDir,
          "galaxy-mobile-panel-en.png",
          {
            surface: "galaxy",
            state: "initial",
            dimensions: ["initial", "mobile", "ltr-en"],
            viewport: MOBILE,
            locale: "en",
            description: "Mobile Galaxy paper-list panel opened over the scene."
          },
          records
        );

        await page.goto(`${baseUrl}${journeyUrl}`, { waitUntil: "domcontentloaded" });
        await waitForJourney(page);
        await capture(
          page,
          outputDir,
          "journey-mobile-overview-en.png",
          {
            surface: "journey",
            state: "overview",
            dimensions: ["overview", "mobile", "ltr-en"],
            viewport: MOBILE,
            locale: "en",
            description: "Mobile 390×844 Research Journey elevated overview."
          },
          records
        );

        await page.goto(`${baseUrl}${journeySelectedUrl}`, { waitUntil: "domcontentloaded" });
        await waitForJourney(page);
        await page.waitForTimeout(1400);
        await capture(
          page,
          outputDir,
          "journey-mobile-focused-selected-en.png",
          {
            surface: "journey",
            state: "focused-selected",
            dimensions: ["focused-selected", "mobile", "ltr-en"],
            viewport: MOBILE,
            locale: "en",
            description: "Mobile Journey with the shared focal paper selected and the details sheet open."
          },
          records
        );
      },
      allErrors
    );

    // Persian RTL desktop.
    await withPage(
      browser,
      baseUrl,
      storageState,
      cookieDomain,
      { viewport: DESKTOP, locale: "fa", scenario: "desktop-fa-rtl" },
      async ({ page }) => {
        await page.goto(`${baseUrl}${galaxyUrl}`, { waitUntil: "domcontentloaded" });
        await page.locator('html[dir="rtl"]').waitFor({ state: "attached", timeout: 30_000 });
        await waitForGalaxy(page);
        await capture(
          page,
          outputDir,
          "galaxy-rtl-overview-desktop-fa.png",
          {
            surface: "galaxy",
            state: "overview",
            dimensions: ["overview", "desktop", "rtl-fa"],
            viewport: DESKTOP,
            locale: "fa",
            description: "Persian RTL Literature Galaxy overview at 1440×900."
          },
          records
        );

        await page.goto(`${baseUrl}${journeyUrl}`, { waitUntil: "domcontentloaded" });
        await page.locator('html[dir="rtl"]').waitFor({ state: "attached", timeout: 30_000 });
        await waitForJourney(page);
        await capture(
          page,
          outputDir,
          "journey-rtl-overview-desktop-fa.png",
          {
            surface: "journey",
            state: "overview",
            dimensions: ["overview", "desktop", "rtl-fa"],
            viewport: DESKTOP,
            locale: "fa",
            description: "Persian RTL Research Journey elevated overview at 1440×900."
          },
          records
        );
      },
      allErrors
    );

    for (const surface of ["galaxy", "journey"] as const) {
      for (const dimension of REQUIRED_DIMENSIONS) {
        coverage[surface]![dimension] = records
          .filter((record) => record.surface === surface && record.dimensions.includes(dimension))
          .map((record) => record.file);
      }
    }
    for (const surface of ["galaxy", "journey"] as const) {
      for (const dimension of REQUIRED_DIMENSIONS) {
        if ((coverage[surface]?.[dimension]?.length ?? 0) === 0) {
          fail(`Capture matrix incomplete: ${surface} is missing "${dimension}".`);
        }
      }
    }

    if (extendedJourney) {
      const initialMetrics = journeyEvidence.initial as JourneyMetrics | undefined;
      if (!initialMetrics) fail("Journey evidence is missing the initial metrics.");
      if (initialMetrics.cameraElevation < 45) {
        fail(`Journey establishing elevation ${initialMetrics.cameraElevation}° is below 45°.`);
      }
      if (initialMetrics.visibleRatio < 0.65 || initialMetrics.visibleNodes < 6) {
        fail(
          `Journey establishing view shows ${initialMetrics.visibleNodes}/${initialMetrics.nodeCount} ` +
            `nodes (${initialMetrics.visibleRatio}); expected ≥65% and ≥6.`
        );
      }
      const shared = journeyEvidence.sharedResource as
        | { participantCount?: number }
        | undefined;
      if ((shared?.participantCount ?? 0) < 2) {
        fail("Journey shared-resource selection did not list multiple participants.");
      }
      const pathFocus = journeyEvidence.pathFocus as
        | { transitionObserved?: string | null; focusedPathCount?: number; cameraDistance?: number }
        | undefined;
      if (pathFocus?.transitionObserved !== "active") {
        fail("Journey path focus did not use the eased camera transition.");
      }
      if ((pathFocus?.focusedPathCount ?? 0) < 1) {
        fail("Journey path focus did not mark the selected researcher path.");
      }
      if ((pathFocus?.cameraDistance ?? initialMetrics.cameraDistance) >= initialMetrics.cameraDistance) {
        fail("Journey path focus did not approach the focused researcher path.");
      }
      const contextLoss = journeyEvidence.contextLoss as
        | { supported?: boolean; restored?: { context?: string; drawCalls?: number } }
        | undefined;
      if (
        contextLoss?.supported &&
        (contextLoss.restored?.context !== "ok" || (contextLoss.restored?.drawCalls ?? 0) < 1)
      ) {
        fail("Journey WebGL context did not restore the canonical scene.");
      }
      const axeResults = journeyEvidence.axe as Record<string, Array<{ id: string }>>;
      const axeCount = Object.values(axeResults).reduce(
        (total, violations) => total + violations.length,
        0
      );
      if (axeCount > 0) fail(`Journey axe scans reported ${axeCount} violation type(s).`);
    }
    } // end legacy (non-M2-3) capture matrix

    if (themeMilestone) {
      const themes: Array<"light" | "dark"> = ["light", "dark"];
      const workspaceId = encodeURIComponent(seededFixture.workspaceId);
      const emptyWorkspaceId = encodeURIComponent(seededFixture.emptyWorkspaceId);
      const todayUrl = `${baseUrl}/today`;
      const settingsUrl = `${baseUrl}/settings/general`;
      const tasksUrl = `${baseUrl}/w/${workspaceId}/work/tasks`;
      const libraryUrl = `${baseUrl}/library`;
      const reportsUrl = `${baseUrl}/reports?workspaceId=${workspaceId}`;
      const agentUrl = `${baseUrl}/w/${workspaceId}/agent`;
      const viewerUrl = `${baseUrl}/papers/${encodeURIComponent(seededFixture.focalPaperId)}?workspaceId=${workspaceId}`;
      const sharedJourneyUrl = `${journeyUrl}&entityType=REPORT&entityId=${encodeURIComponent(seededFixture.sharedReportId)}`;
      const errorJourneyUrl = `${baseUrl}/w/${workspaceId}/journey?journeyId=missing-${seededFixture.run}`;

      // Authentication: unauthenticated sign-in and sign-up in both themes.
      for (const theme of themes) {
        await withPage(
          browser,
          baseUrl,
          storageState,
          cookieDomain,
          {
            viewport: DESKTOP,
            locale: "en",
            scenario: `m2-3-auth-${theme}`,
            theme,
            colorScheme: theme,
            authenticated: false
          },
          async ({ page }) => {
            await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded" });
            await page.locator('[data-testid="auth-experience"]').waitFor({ state: "visible", timeout: 30_000 });
            await page.waitForTimeout(1700);
            await capture(
              page,
              outputDir,
              `auth-signin-desktop-en-${theme}.png`,
              {
                surface: "auth",
                state: "signin",
                dimensions: ["auth", "desktop", "ltr-en", `theme-${theme}`],
                viewport: DESKTOP,
                locale: "en",
                theme,
                description: `Authentication sign-in threshold and form in ${theme} mode.`
              },
              records
            );
            await page.goto(`${baseUrl}/signup`, { waitUntil: "domcontentloaded" });
            await page.locator('[data-testid="auth-experience"]').waitFor({ state: "visible", timeout: 30_000 });
            await page.waitForTimeout(1700);
            await capture(
              page,
              outputDir,
              `auth-signup-desktop-en-${theme}.png`,
              {
                surface: "auth",
                state: "signup",
                dimensions: ["auth", "desktop", "ltr-en", `theme-${theme}`],
                viewport: DESKTOP,
                locale: "en",
                theme,
                description: `Authentication sign-up threshold and form in ${theme} mode.`
              },
              records
            );
          },
          allErrors
        );
      }

      // Authenticated product-wide surfaces in both themes.
      for (const theme of themes) {
        await withPage(
          browser,
          baseUrl,
          storageState,
          cookieDomain,
          {
            viewport: DESKTOP,
            locale: "en",
            scenario: `m2-3-desktop-${theme}`,
            theme,
            colorScheme: theme
          },
          async ({ page }) => {
            await page.goto(todayUrl, { waitUntil: "domcontentloaded" });
            await page.locator("h1").first().waitFor({ state: "visible", timeout: 30_000 });
            await page.waitForLoadState("networkidle").catch(() => undefined);
            await page.waitForTimeout(500);
            await capture(
              page,
              outputDir,
              `workstation-overview-desktop-en-${theme}.png`,
              {
                surface: "workstation",
                state: "overview",
                dimensions: ["workstation", "overview", "desktop", "ltr-en", `theme-${theme}`],
                viewport: DESKTOP,
                locale: "en",
                theme,
                description: `Main application shell and workspace overview in ${theme} mode.`
              },
              records
            );

            await page.keyboard.press("Control+k");
            await page.locator('[role="dialog"]').first().waitFor({ state: "visible", timeout: 10_000 });
            await page.waitForTimeout(300);
            await capture(
              page,
              outputDir,
              `command-dialog-desktop-en-${theme}.png`,
              {
                surface: "workstation",
                state: "command-dialog",
                dimensions: ["workstation", "dialog", "desktop", "ltr-en", `theme-${theme}`],
                viewport: DESKTOP,
                locale: "en",
                theme,
                description: `Global command dialog and form controls in ${theme} mode.`
              },
              records
            );
            await page.keyboard.press("Escape");

            await page.goto(settingsUrl, { waitUntil: "domcontentloaded" });
            await page.locator('[data-testid="appearance-settings"]').waitFor({ state: "visible", timeout: 30_000 });
            await page.waitForTimeout(500);
            await capture(
              page,
              outputDir,
              `settings-general-desktop-en-${theme}.png`,
              {
                surface: "settings",
                state: "general-appearance",
                dimensions: ["settings", "appearance", "desktop", "ltr-en", `theme-${theme}`],
                viewport: DESKTOP,
                locale: "en",
                theme,
                description: `Settings → General with the authoritative Light/Dark/System appearance control in ${theme} mode.`
              },
              records
            );

            // Theme switch latency / no-reload check through the real control.
            const targetTheme = theme === "dark" ? "light" : "dark";
            const navigationBefore = await page.evaluate(
              () => performance.getEntriesByType("navigation").length
            );
            const switchStart = Date.now();
            await page.locator(`[data-testid="appearance-option-${targetTheme}"]`).check();
            await page.waitForFunction(
              (target) => document.documentElement.getAttribute("data-theme") === target,
              targetTheme,
              { timeout: 5_000 }
            );
            const switchMs = Date.now() - switchStart;
            await page.waitForTimeout(150);
            const switchState = await page.evaluate(() => ({
              theme: document.documentElement.getAttribute("data-theme"),
              preference: document.documentElement.getAttribute("data-theme-preference"),
              navigationEntries: performance.getEntriesByType("navigation").length,
              currentText:
                document.querySelector('[data-testid="appearance-current"]')?.textContent?.trim() ?? ""
            }));
            (themeEvidence.themeSwitch as Record<string, unknown>)[theme] = {
              targetTheme,
              elapsedMs: switchMs,
              ...switchState,
              reloaded: switchState.navigationEntries !== navigationBefore
            };
            // Return to the capture theme before the remaining surfaces.
            await page.locator(`[data-testid="appearance-option-${theme}"]`).check();
            await page.waitForFunction(
              (target) => document.documentElement.getAttribute("data-theme") === target,
              theme,
              { timeout: 5_000 }
            );
            await page.waitForTimeout(200);

            const simpleSurfaces: Array<{
              key: string;
              url: string;
              file: string;
              surface: Surface;
              state: string;
              waitSelector?: string;
              description: string;
            }> = [
              {
                key: "tasks",
                url: tasksUrl,
                file: `tasks-desktop-en-${theme}.png`,
                surface: "tasks",
                state: "management",
                description: `Project/task management surface in ${theme} mode.`
              },
              {
                key: "library",
                url: libraryUrl,
                file: `library-desktop-en-${theme}.png`,
                surface: "library",
                state: "overview",
                description: `Library overview in ${theme} mode.`
              },
              {
                key: "reports",
                url: reportsUrl,
                file: `reports-desktop-en-${theme}.png`,
                surface: "reports",
                state: "overview",
                description: `Reports and deliverables surface in ${theme} mode.`
              },
              {
                key: "agent",
                url: agentUrl,
                file: `agent-desktop-en-${theme}.png`,
                surface: "agent",
                state: "console",
                description: `Agent interface in ${theme} mode.`
              },
              {
                key: "document-viewer",
                url: viewerUrl,
                file: `document-viewer-desktop-en-${theme}.png`,
                surface: "viewer",
                state: "document",
                description: `Document viewer and research content surface in ${theme} mode.`
              }
            ];
            for (const item of simpleSurfaces) {
              await page.goto(item.url, { waitUntil: "domcontentloaded" });
              await page.waitForLoadState("networkidle").catch(() => undefined);
              await page.locator("h1, main").first().waitFor({ state: "visible", timeout: 30_000 });
              await page.waitForTimeout(700);
              if (item.key === "document-viewer") {
                // The fixture has no LLM configured, so on-demand intro
                // generation can surface a transient error toast; dismiss it
                // before capturing the viewer chrome itself.
                const dismiss = page.getByRole("button", { name: "Dismiss" });
                if ((await dismiss.count()) > 0) {
                  await dismiss.first().click().catch(() => undefined);
                  await page.waitForTimeout(200);
                }
              }
              await capture(
                page,
                outputDir,
                item.file,
                {
                  surface: item.surface,
                  state: item.state,
                  dimensions: [item.surface, "desktop", "ltr-en", `theme-${theme}`],
                  viewport: DESKTOP,
                  locale: "en",
                  theme,
                  description: item.description
                },
                records
              );
            }

            // Galaxy overview and focused selection.
            await page.goto(`${baseUrl}${galaxyUrl}`, { waitUntil: "domcontentloaded" });
            await waitForGalaxy(page);
            rendererInfo = await probeWebGLRenderer(page);
            await capture(
              page,
              outputDir,
              `galaxy-overview-desktop-en-${theme}.png`,
              {
                surface: "galaxy",
                state: "overview",
                dimensions: ["galaxy", "overview", "desktop", "ltr-en", `theme-${theme}`],
                viewport: DESKTOP,
                locale: "en",
                theme,
                description: `Galaxy classical atlas overview in ${theme} mode.`
              },
              records
            );
            await page
              .locator(`[data-testid="galaxy-list-node-${seededFixture.focusNeighborId}"]`)
              .click();
            await page
              .locator('[data-testid="galaxy-inspector-title"]', {
                hasText: seededFixture.focusNeighborTitle
              })
              .waitFor({ state: "visible", timeout: 10_000 });
            await page.waitForTimeout(200);
            await page.locator('[data-testid="galaxy-inspector-center"]').click();
            await page.waitForTimeout(1000);
            await capture(
              page,
              outputDir,
              `galaxy-focused-selected-desktop-en-${theme}.png`,
              {
                surface: "galaxy",
                state: "focused-selected",
                dimensions: ["galaxy", "focused-selected", "desktop", "ltr-en", `theme-${theme}`],
                viewport: DESKTOP,
                locale: "en",
                theme,
                description: `Galaxy focused paper selection and inspector in ${theme} mode.`
              },
              records
            );

            // Journey overview, focused path and shared-resource intersection.
            await page.goto(`${baseUrl}${journeyUrl}`, { waitUntil: "domcontentloaded" });
            await waitForJourney(page);
            await capture(
              page,
              outputDir,
              `journey-overview-desktop-en-${theme}.png`,
              {
                surface: "journey",
                state: "overview",
                dimensions: ["journey", "overview", "desktop", "ltr-en", `theme-${theme}`],
                viewport: DESKTOP,
                locale: "en",
                theme,
                description: `Research Journey living carpet overview in ${theme} mode.`
              },
              records
            );
            (themeEvidence.captures as Record<string, unknown>)[`journey-${theme}`] =
              await readJourneyMetrics(page);

            await page.locator("[data-path-id] button[aria-pressed]").first().click();
            await page.waitForTimeout(1300);
            await capture(
              page,
              outputDir,
              `journey-focused-path-desktop-en-${theme}.png`,
              {
                surface: "journey",
                state: "focused-path",
                dimensions: ["journey", "focused-path", "desktop", "ltr-en", `theme-${theme}`],
                viewport: DESKTOP,
                locale: "en",
                theme,
                description: `Research Journey focused researcher path in ${theme} mode.`
              },
              records
            );
            await page.goto(`${baseUrl}${sharedJourneyUrl}`, { waitUntil: "domcontentloaded" });
            await waitForJourney(page);
            await page.waitForTimeout(1300);
            await capture(
              page,
              outputDir,
              `journey-shared-resource-desktop-en-${theme}.png`,
              {
                surface: "journey",
                state: "shared-resource",
                dimensions: ["journey", "shared-resource", "desktop", "ltr-en", `theme-${theme}`],
                viewport: DESKTOP,
                locale: "en",
                theme,
                description: `Research Journey shared canonical resource intersection in ${theme} mode.`
              },
              records
            );

            // Empty and error states.
            await page.goto(`${baseUrl}/w/${emptyWorkspaceId}/journey`, { waitUntil: "domcontentloaded" });
            await page.locator('[data-testid="journey-experience"]').first().waitFor({ state: "visible", timeout: 30_000 });
            await page.waitForTimeout(900);
            await capture(
              page,
              outputDir,
              `journey-empty-desktop-en-${theme}.png`,
              {
                surface: "journey",
                state: "empty",
                dimensions: ["journey", "empty", "desktop", "ltr-en", `theme-${theme}`],
                viewport: DESKTOP,
                locale: "en",
                theme,
                description: `Research Journey empty state in ${theme} mode.`
              },
              records
            );
            await page.goto(errorJourneyUrl, { waitUntil: "domcontentloaded" });
            await page.locator('[role="alert"]').first().waitFor({ state: "visible", timeout: 30_000 });
            await page.waitForTimeout(500);
            await capture(
              page,
              outputDir,
              `journey-error-desktop-en-${theme}.png`,
              {
                surface: "journey",
                state: "error",
                dimensions: ["journey", "error", "desktop", "ltr-en", `theme-${theme}`],
                viewport: DESKTOP,
                locale: "en",
                theme,
                description: `Research Journey route error state in ${theme} mode.`
              },
              records
            );
          },
          allErrors
        );
      }

      // Mobile navigation and RTL layouts in both themes.
      for (const theme of themes) {
        await withPage(
          browser,
          baseUrl,
          storageState,
          cookieDomain,
          { viewport: MOBILE, locale: "en", scenario: `m2-3-mobile-${theme}`, theme, colorScheme: theme },
          async ({ page }) => {
            await page.goto(todayUrl, { waitUntil: "domcontentloaded" });
            await page.locator("h1").first().waitFor({ state: "visible", timeout: 30_000 });
            await page.waitForTimeout(500);
            await page.locator('button[aria-label="Navigation"]:visible').click();
            await page.waitForTimeout(350);
            await capture(
              page,
              outputDir,
              `mobile-navigation-mobile-en-${theme}.png`,
              {
                surface: "workstation",
                state: "mobile-navigation",
                dimensions: ["workstation", "mobile", "ltr-en", `theme-${theme}`],
                viewport: MOBILE,
                locale: "en",
                theme,
                description: `Mobile navigation slide-over in ${theme} mode.`
              },
              records
            );
          },
          allErrors
        );

        await withPage(
          browser,
          baseUrl,
          storageState,
          cookieDomain,
          { viewport: DESKTOP, locale: "fa", scenario: `m2-3-rtl-${theme}`, theme, colorScheme: theme },
          async ({ page }) => {
            await page.goto(todayUrl, { waitUntil: "domcontentloaded" });
            await page.locator('html[dir="rtl"]').waitFor({ state: "attached", timeout: 30_000 });
            await page.locator("h1").first().waitFor({ state: "visible", timeout: 30_000 });
            await page.waitForLoadState("networkidle").catch(() => undefined);
            await page.waitForTimeout(500);
            await capture(
              page,
              outputDir,
              `workstation-rtl-desktop-fa-${theme}.png`,
              {
                surface: "workstation",
                state: "overview-rtl",
                dimensions: ["workstation", "rtl-fa", "desktop", `theme-${theme}`],
                viewport: DESKTOP,
                locale: "fa",
                theme,
                description: `Persian RTL workstation overview in ${theme} mode.`
              },
              records
            );
            await page.goto(`${baseUrl}${journeyUrl}`, { waitUntil: "domcontentloaded" });
            await page.locator('html[dir="rtl"]').waitFor({ state: "attached", timeout: 30_000 });
            await waitForJourney(page);
            await capture(
              page,
              outputDir,
              `journey-rtl-desktop-fa-${theme}.png`,
              {
                surface: "journey",
                state: "overview-rtl",
                dimensions: ["journey", "rtl-fa", "desktop", `theme-${theme}`],
                viewport: DESKTOP,
                locale: "fa",
                theme,
                description: `Persian RTL Research Journey overview in ${theme} mode.`
              },
              records
            );
          },
          allErrors
        );
      }

      // System mode under light and dark OS preferences.
      for (const osTheme of ["light", "dark"] as const) {
        await withPage(
          browser,
          baseUrl,
          storageState,
          cookieDomain,
          {
            viewport: DESKTOP,
            locale: "en",
            scenario: `m2-3-system-${osTheme}`,
            theme: "system",
            colorScheme: osTheme
          },
          async ({ page }) => {
            await page.goto(todayUrl, { waitUntil: "domcontentloaded" });
            await page.locator("h1").first().waitFor({ state: "visible", timeout: 30_000 });
            await page.waitForLoadState("networkidle").catch(() => undefined);
            await page.waitForTimeout(500);
            await capture(
              page,
              outputDir,
              `workstation-system-os-${osTheme}-desktop-en.png`,
              {
                surface: "workstation",
                state: `system-os-${osTheme}`,
                dimensions: ["workstation", "system", "desktop", "ltr-en", `theme-${osTheme}`],
                viewport: DESKTOP,
                locale: "en",
                theme: "system",
                description: `System appearance preference resolving from ${osTheme} OS preference.`
              },
              records
            );
          },
          allErrors
        );
      }

      // OS preference change while System is selected must update visualizations
      // in place without losing camera/selection state or reloading.
      await withPage(
        browser,
        baseUrl,
        storageState,
        cookieDomain,
        {
          viewport: DESKTOP,
          locale: "en",
          scenario: "m2-3-system-os-change",
          theme: "system",
          colorScheme: "light"
        },
        async ({ page }) => {
          await page.goto(`${baseUrl}${journeySelectedUrl}`, { waitUntil: "domcontentloaded" });
          await waitForJourney(page);
          await page.waitForTimeout(1400);
          const readJourneyState = () =>
            page.evaluate(() => {
              const host = document.querySelector('[data-testid="journey-atlas-host"]') as HTMLElement | null;
              const label = document.querySelector('[data-testid="journey-selected-label"]') as HTMLElement | null;
              return {
                theme: document.documentElement.getAttribute("data-theme"),
                preference: document.documentElement.getAttribute("data-theme-preference"),
                cameraDistance: host?.dataset.journeyCameraDistance ?? null,
                context: host?.dataset.journeyContext ?? null,
                state: host?.dataset.journeyState ?? null,
                selectedLabelOpacity: label?.style.opacity ?? null,
                selectedLabelText: label?.textContent?.trim() ?? "",
                url: window.location.href
              };
            });
          const journeyBefore = await readJourneyState();
          await page.emulateMedia({ colorScheme: "dark" });
          await page.waitForFunction(
            () => document.documentElement.getAttribute("data-theme") === "dark",
            undefined,
            { timeout: 10_000 }
          );
          await page.waitForTimeout(1400);
          const journeyAfter = await readJourneyState();
          await capture(
            page,
            outputDir,
            "journey-os-switch-dark-desktop-en.png",
            {
              surface: "journey",
              state: "system-os-switch",
              dimensions: ["journey", "system", "desktop", "ltr-en", "theme-dark"],
              viewport: DESKTOP,
              locale: "en",
              theme: "system",
              description:
                "Journey after System mode followed an OS light→dark change without reload, preserving the selected resource and camera pose."
            },
            records
          );

          await page.goto(`${baseUrl}${galaxyUrl}`, { waitUntil: "domcontentloaded" });
          await waitForGalaxy(page);
          await page
            .locator(`[data-testid="galaxy-list-node-${seededFixture.focusNeighborId}"]`)
            .click();
          await page
            .locator('[data-testid="galaxy-inspector-title"]', {
              hasText: seededFixture.focusNeighborTitle
            })
            .waitFor({ state: "visible", timeout: 10_000 });
          await page.locator('[data-testid="galaxy-inspector-center"]').click();
          await page.waitForTimeout(900);
          const readGalaxyState = () =>
            page.evaluate(() => ({
              theme: document.documentElement.getAttribute("data-theme"),
              preference: document.documentElement.getAttribute("data-theme-preference"),
              paperId:
                document.querySelector('[data-testid="galaxy-explorer"]')?.getAttribute("data-paper-id") ?? null,
              inspectorTitle:
                document.querySelector('[data-testid="galaxy-inspector-title"]')?.textContent?.trim() ?? "",
              canvasVisible: Boolean(document.querySelector('[data-testid="galaxy-canvas"] canvas')),
              url: window.location.href
            }));
          const galaxyBefore = await readGalaxyState();
          await page.emulateMedia({ colorScheme: "light" });
          await page.waitForFunction(
            () => document.documentElement.getAttribute("data-theme") === "light",
            undefined,
            { timeout: 10_000 }
          );
          await page.waitForTimeout(1100);
          const galaxyAfter = await readGalaxyState();
          themeEvidence.osThemeSwitch = { journeyBefore, journeyAfter, galaxyBefore, galaxyAfter };
        },
        allErrors
      );

      // Accessibility scans independently in both themes.
      const axeCases: Array<{
        key: string;
        url: string;
        authenticated: boolean;
        disableWebGL?: boolean;
      }> = [
        { key: "auth-signin", url: `${baseUrl}/login`, authenticated: false },
        { key: "workstation", url: todayUrl, authenticated: true },
        { key: "settings", url: settingsUrl, authenticated: true },
        { key: "galaxy", url: `${baseUrl}${galaxyUrl}`, authenticated: true },
        { key: "journey", url: `${baseUrl}${journeyUrl}`, authenticated: true },
        {
          key: "journey-fallback",
          url: `${baseUrl}${journeyUrl}`,
          authenticated: true,
          disableWebGL: true
        }
      ];
      for (const theme of themes) {
        for (const testCase of axeCases) {
          await withPage(
            browser,
            baseUrl,
            storageState,
            cookieDomain,
            {
              viewport: DESKTOP,
              locale: "en",
              scenario: `axe-m2-3-${theme}-${testCase.key}`,
              theme,
              colorScheme: theme,
              authenticated: testCase.authenticated,
              ...(testCase.disableWebGL ? { initScript: DISABLE_WEBGL_SCRIPT } : {})
            },
            async ({ page }) => {
              await page.goto(testCase.url, { waitUntil: "domcontentloaded" });
              if (testCase.key === "auth-signin") {
                await page.locator('[data-testid="auth-experience"]').waitFor({ state: "visible", timeout: 30_000 });
                await page.waitForTimeout(1700);
              } else if (testCase.key === "galaxy") {
                await waitForGalaxy(page);
              } else if (testCase.key === "journey") {
                await waitForJourney(page);
              } else if (testCase.key === "journey-fallback") {
                await page.locator('[data-testid="journey-experience"]').first().waitFor({ state: "visible", timeout: 30_000 });
                await page.locator('[data-testid="journey-fallback"]').waitFor({ state: "visible", timeout: 30_000 });
                await page.waitForTimeout(500);
              } else if (testCase.key === "settings") {
                await page.locator('[data-testid="appearance-settings"]').waitFor({ state: "visible", timeout: 30_000 });
                await page.waitForTimeout(400);
              } else {
                await page.locator("h1").first().waitFor({ state: "visible", timeout: 30_000 });
                await page.waitForLoadState("networkidle").catch(() => undefined);
                await page.waitForTimeout(400);
              }
              const result = await runJourneyAxe(page, `M2-3 ${theme} ${testCase.key}`);
              ((themeEvidence.axe as Record<string, Record<string, unknown>>)[theme] ??= {})[
                testCase.key
              ] = result;
            },
            allErrors
          );
        }
      }

      themeEvidence.captures = {
        ...(themeEvidence.captures as Record<string, unknown>),
        total: records.length,
        themes: themes,
        matrix: "M2-3 product-wide Light/Dark + System coverage"
      };

      // Assertions: both themes present, system resolution, state preservation, axe clean.
      for (const theme of themes) {
        const themeCaptures = records.filter((record) => record.theme === theme);
        if (themeCaptures.length < 15) {
          fail(`M2-3 ${theme} capture matrix incomplete (${themeCaptures.length} captures).`);
        }
        if (themeCaptures.some((record) => record.resolvedTheme !== theme)) {
          fail(`M2-3 ${theme} captures did not resolve to data-theme="${theme}".`);
        }
      }
      const systemLight = records.find((record) => record.state === "system-os-light");
      const systemDark = records.find((record) => record.state === "system-os-dark");
      if (systemLight?.resolvedTheme !== "light" || systemDark?.resolvedTheme !== "dark") {
        fail("M2-3 System mode did not resolve from the OS color scheme.");
      }
      const osSwitch = themeEvidence.osThemeSwitch as
        | {
            journeyBefore?: { cameraDistance?: string | null; selectedLabelOpacity?: string | null };
            journeyAfter?: { cameraDistance?: string | null; selectedLabelOpacity?: string | null; theme?: string | null };
            galaxyBefore?: { paperId?: string | null; inspectorTitle?: string };
            galaxyAfter?: { paperId?: string | null; inspectorTitle?: string; theme?: string | null };
          }
        | undefined;
      if (
        osSwitch?.journeyAfter?.theme !== "dark" ||
        osSwitch.journeyAfter.selectedLabelOpacity === "0" ||
        osSwitch.journeyBefore?.cameraDistance !== osSwitch.journeyAfter?.cameraDistance
      ) {
        fail("M2-3 Journey theme change did not preserve selection/camera state.");
      }
      if (
        osSwitch?.galaxyAfter?.theme !== "light" ||
        osSwitch.galaxyBefore?.paperId !== osSwitch.galaxyAfter?.paperId ||
        osSwitch.galaxyBefore?.inspectorTitle !== osSwitch.galaxyAfter?.inspectorTitle
      ) {
        fail("M2-3 Galaxy theme change did not preserve selected paper/inspector state.");
      }
      const axeByTheme = themeEvidence.axe as Record<string, Record<string, Array<{ id: string }>>>;
      for (const theme of themes) {
        for (const [caseKey, violations] of Object.entries(axeByTheme[theme] ?? {})) {
          if (violations.length > 0) {
            fail(
              `M2-3 axe (${theme}/${caseKey}) reported ${violations.length} violation type(s): ` +
                violations.map((violation) => violation.id).join(", ")
            );
          }
        }
      }
    }

    const manifest = {
      schemaVersion: 1,
      milestone: process.env.M2_VISUAL_QA_MILESTONE ?? "M2-0",
      purpose:
        process.env.M2_VISUAL_QA_PURPOSE ??
        "Persistent before-state visual QA baseline for the M2 visual redesign",
      commit: currentCommit(),
      capturedAt: new Date().toISOString(),
      baseUrl,
      outputDir: path.relative(REPO_ROOT, outputDir) || ".",
      chromium: {
        version: browser.version(),
        executablePath: chromiumPath ?? "playwright-default",
        webglRenderer: rendererInfo,
        headless: true
      },
      viewports: { desktop: DESKTOP, tablet: TABLET, mobile: MOBILE, deviceScaleFactor: 1 },
      fixture: {
        workspace: "M2 Visual QA Research Collective (disposable)",
        emptyWorkspace: "M2 Visual QA Empty Workspace (disposable)",
        passwordPolicy: "synthetic fixture password; deleted after capture",
        counts: seededFixture.counts
      },
      requiredDimensions: REQUIRED_DIMENSIONS,
      coverage,
      captures: records,
      consoleErrors: allErrors,
      journeyEvidence,
      themeEvidence
    };
    await writeFile(
      path.join(outputDir, "manifest.json"),
      `${JSON.stringify(manifest, null, 2)}\n`,
      "utf8"
    );
    console.log(`wrote ${path.join(path.relative(REPO_ROOT, outputDir), "manifest.json")}`);
    console.log(
      `captured ${records.length} images across ${REQUIRED_DIMENSIONS.length} required dimensions; ` +
        `console/page errors observed: ${allErrors.length}`
    );
    for (const entry of allErrors) {
      console.log(`  [${entry.scenario}] ${entry.message}`);
    }
  } finally {
    await browser?.close().catch(() => undefined);
    if (fixture) {
      await cleanupFixture(db, fixture).catch((error: unknown) => {
        console.warn("Fixture cleanup failed; disposable database can be dropped manually.", error);
      });
    }
    await db.$disconnect().catch(() => undefined);
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
