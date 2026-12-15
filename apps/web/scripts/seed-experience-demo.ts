/**
 * Development-only demonstration data for the ResearchFlow experience audit.
 *
 * This script is intentionally not part of the application runtime. It refuses
 * to run unless the database name contains `experience_demo` and the explicit
 * guard variable is set, so it can never seed a production or personal
 * Workspace by accident.
 *
 *   ALLOW_EXPERIENCE_DEMO_SEED=1 \
 *   DATABASE_URL=postgresql://…/researchflow_experience_demo \
 *   pnpm --filter @paper-viewer/db exec tsx ../../apps/web/scripts/seed-experience-demo.ts
 */
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

function assertSafeTarget() {
  if (process.env.ALLOW_EXPERIENCE_DEMO_SEED !== "1") {
    throw new Error("Set ALLOW_EXPERIENCE_DEMO_SEED=1 to seed the demonstration Workspace.");
  }
  if (!process.env.DATABASE_URL?.includes("experience_demo")) {
    throw new Error("Refusing to seed: DATABASE_URL must target a *_experience_demo database.");
  }
}

const DEMO_PASSWORD = "researchflow-demo";
const daysAgo = (days: number, hours = 0) =>
  new Date(Date.now() - days * 86_400_000 - hours * 3_600_000);
const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000);

async function main() {
  assertSafeTarget();
  const existing = await prisma.workspace.findFirst({
    where: { name: "Aurora Research Collective" }
  });
  if (existing) {
    console.log("Demo Workspace already exists; nothing to do.");
    return;
  }

  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const [ava, lina, noah, sam] = await Promise.all([
    prisma.user.create({
      data: {
        email: "ava@aurora.example",
        name: "Dr. Ava Kian",
        passwordHash,
        emailVerifiedAt: new Date(),
        platformRole: "PLATFORM_ADMIN",
        preferredLocale: "en"
      }
    }),
    prisma.user.create({
      data: {
        email: "lina@aurora.example",
        name: "Dr. Lina Moradi",
        passwordHash
      }
    }),
    prisma.user.create({
      data: {
        email: "noah@aurora.example",
        name: "Dr. Noah Kim",
        passwordHash
      }
    }),
    prisma.user.create({
      data: {
        email: "sam@aurora.example",
        name: "Sam Ortega",
        passwordHash
      }
    })
  ]);

  const workspace = await prisma.workspace.create({
    data: {
      name: "Aurora Research Collective",
      createdById: ava.id,
      memberships: {
        create: [
          { userId: ava.id, role: "owner" },
          { userId: lina.id, role: "member" },
          { userId: noah.id, role: "member" },
          { userId: sam.id, role: "admin" }
        ]
      }
    },
    include: { memberships: true }
  });
  const workspaceId = workspace.id;
  await prisma.researchPreferences.create({
    data: {
      workspaceId,
      topics: ["retrieval", "multilingual NLP", "agentic workflows"],
      keywords: ["evidence grounding", "citation integrity"],
      outputLanguage: "en",
      pushHour: 9
    }
  });
  const membershipOf = (userId: string) =>
    workspace.memberships.find((membership) => membership.userId === userId)!;

  const topicRows = await Promise.all(
    [
      "Retrieval & Ranking",
      "Multilingual NLP",
      "Agentic Workflows",
      "Human–AI Collaboration",
      "Evaluation & Measurement"
    ].map((name, index) =>
      prisma.topic.create({
        data: {
          workspaceId,
          name,
          slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
          description: null,
          sortOrder: index,
          createdById: ava.id
        }
      })
    )
  );
  const retrieval = topicRows[0]!;
  const multilingual = topicRows[1]!;
  const agents = topicRows[2]!;
  const collaboration = topicRows[3]!;
  const evaluation = topicRows[4]!;

  const projects = await Promise.all([
    prisma.project.create({
      data: {
        workspaceId,
        name: "Adaptive Retrieval Systems",
        description:
          "Hybrid lexical and dense retrieval for scientific literature, with calibrated evidence selection.",
        createdById: ava.id,
        leadMembershipId: membershipOf(ava.id).id,
        leadNameSnapshot: ava.name
      }
    }),
    prisma.project.create({
      data: {
        workspaceId,
        name: "Multilingual Knowledge Access",
        description:
          "Cross-lingual retrieval and topic organization for Persian, Arabic, and low-resource research corpora.",
        createdById: lina.id,
        leadMembershipId: membershipOf(lina.id).id,
        leadNameSnapshot: lina.name,
        sortOrder: 1
      }
    }),
    prisma.project.create({
      data: {
        workspaceId,
        name: "Evidence-Grounded Agents",
        description:
          "Research agents that retrieve, verify, and cite canonical sources before proposing changes.",
        createdById: noah.id,
        leadMembershipId: membershipOf(noah.id).id,
        leadNameSnapshot: noah.name,
        sortOrder: 2
      }
    })
  ]);

  const paperSeeds = [
    {
      title: "Retrieval-Augmented Generation for Scientific Discovery",
      source: "arXiv",
      sourceId: "demo-2401.00001",
      authors: ["A. Kian", "M. Rostami", "J. Chen"],
      abstract:
        "A study of retrieval-augmented generation for scientific literature, focusing on evidence selection, citation fidelity, and the cost of long-context reading.",
      doi: "10.48550/demo.2401.00001",
      days: 120,
      topics: [retrieval, evaluation],
      project: projects[0]!
    },
    {
      title: "Cross-Lingual Evidence Retrieval in Low-Resource Domains",
      source: "ACL Anthology",
      sourceId: "demo-2024.acl.101",
      authors: ["L. Moradi", "S. Haddad", "R. Ahmadi"],
      abstract:
        "We evaluate cross-lingual retrieval for Persian and Arabic research questions, showing that lexical normalization materially improves recall without sacrificing precision.",
      doi: "10.48550/demo.2024.acl.101",
      days: 96,
      topics: [multilingual, retrieval],
      project: projects[1]!
    },
    {
      title: "Agentic Workflows for Literature Review",
      source: "arXiv",
      sourceId: "demo-2402.00003",
      authors: ["N. Kim", "A. Kian"],
      abstract:
        "A controlled study of planner-executor research agents. The system proposes literature reviews, retrieves evidence, and requests approval before writing canonical findings.",
      doi: "10.48550/demo.2402.00003",
      days: 84,
      topics: [agents, collaboration],
      project: projects[2]!
    },
    {
      title: "Human-in-the-Loop Evaluation of Research Agents",
      source: "CHI",
      sourceId: "demo-2024.chi.204",
      authors: ["S. Ortega", "N. Kim", "L. Moradi"],
      abstract:
        "We report a mixed-methods evaluation of approval checkpoints in research agents, identifying where reviewers regain trust and where they stop reading.",
      doi: "10.48550/demo.2024.chi.204",
      days: 72,
      topics: [collaboration, evaluation, agents],
      project: projects[2]!
    },
    {
      title: "Sparse and Dense Hybrid Ranking for Scholarly Search",
      source: "SIGIR",
      sourceId: "demo-2024.sigir.55",
      authors: ["A. Kian", "T. Nakamura"],
      abstract:
        "A fusion model that combines BM25 and dense representations for scholarly search, with query-dependent weighting learned from click data.",
      doi: "10.48550/demo.2024.sigir.55",
      days: 64,
      topics: [retrieval, evaluation],
      project: projects[0]!
    },
    {
      title: "Citation Integrity in Large Language Models",
      source: "arXiv",
      sourceId: "demo-2403.00006",
      authors: ["M. Rostami", "N. Kim", "A. Kian"],
      abstract:
        "We audit citation validity in generated research summaries and propose a verifier that rejects unsupported claims before publication.",
      doi: "10.48550/demo.2403.00006",
      days: 51,
      topics: [agents, evaluation],
      project: projects[2]!
    },
    {
      title: "Multilingual Topic Modeling for Research Portfolios",
      source: "EMNLP",
      sourceId: "demo-2024.emnlp.77",
      authors: ["L. Moradi", "R. Ahmadi"],
      abstract:
        "A multilingual topic model for organizing heterogeneous research portfolios, evaluated on Persian, Arabic, English, and Chinese abstracts.",
      doi: "10.48550/demo.2024.emnlp.77",
      days: 44,
      topics: [multilingual, evaluation],
      project: projects[1]!
    },
    {
      title: "Benchmarking Evidence Grounding in Scientific QA",
      source: "NeurIPS Datasets",
      sourceId: "demo-2024.neurips.88",
      authors: ["T. Nakamura", "S. Ortega", "L. Moradi"],
      abstract:
        "A benchmark of scientific question answering that scores each answer against retrieved passages, including abstention and citation precision.",
      doi: "10.48550/demo.2024.neurips.88",
      days: 38,
      topics: [evaluation, retrieval],
      project: projects[0]!
    },
    {
      title: "Collaborative Knowledge Graphs for Laboratory Teams",
      source: "CSCW",
      sourceId: "demo-2024.cscw.19",
      authors: ["S. Ortega", "A. Kian"],
      abstract:
        "Field study of shared knowledge graphs in laboratory teams, showing how provenance and ownership shape contribution and reuse.",
      doi: "10.48550/demo.2024.cscw.19",
      days: 30,
      topics: [collaboration],
      project: projects[0]!
    },
    {
      title: "Uncertainty-Aware Claim Verification",
      source: "ACL Anthology",
      sourceId: "demo-2024.acl.210",
      authors: ["N. Kim", "M. Rostami"],
      abstract:
        "We model claim verification as calibrated uncertainty estimation, allowing research assistants to abstain when evidence is insufficient.",
      doi: "10.48550/demo.2024.acl.210",
      days: 24,
      topics: [evaluation, agents],
      project: projects[2]!
    },
    {
      title: "Designing Trustworthy Research Assistants",
      source: "CHI Extended Abstracts",
      sourceId: "demo-2024.chiea.41",
      authors: ["S. Ortega", "L. Moradi", "A. Kian"],
      abstract:
        "Design patterns for research assistants that foreground provenance, uncertainty, and reversible actions.",
      doi: "10.48550/demo.2024.chiea.41",
      days: 16,
      topics: [collaboration, agents],
      project: projects[2]!
    },
    {
      title: "Persian and Arabic Information Retrieval: A Survey",
      source: "ACM Computing Surveys",
      sourceId: "demo-2024.cs.301",
      authors: ["L. Moradi", "S. Haddad"],
      abstract:
        "A survey of normalization, stemming, and evaluation resources for Persian and Arabic information retrieval.",
      doi: "10.48550/demo.2024.cs.301",
      days: 9,
      topics: [multilingual, retrieval],
      project: projects[1]!
    }
  ];

  const papers: Array<{ paperId: string; resourceId: string; title: string }> = [];
  for (const seed of paperSeeds) {
    const paper = await prisma.paper.create({
      data: {
        title: seed.title,
        abstract: seed.abstract,
        authors: seed.authors,
        source: seed.source,
        sourceId: seed.sourceId,
        doi: seed.doi,
        publishedAt: daysAgo(seed.days)
      }
    });
    await prisma.workspacePaper.create({
      data: {
        workspaceId,
        paperId: paper.id,
        importedById: ava.id,
        projectId: seed.project.id,
        createdAt: daysAgo(seed.days),
        topicLinks: {
          create: seed.topics.map((topic) => ({
            topicId: topic.id,
            createdById: ava.id
          }))
        }
      }
    });
    const resource = await prisma.libraryResource.create({
      data: {
        workspaceId,
        category: "PAPER",
        title: seed.title,
        description: seed.abstract.slice(0, 280),
        ownerId: ava.id,
        ownerNameSnapshot: ava.name ?? ava.email,
        accessScope: "WORKSPACE",
        paperId: paper.id,
        createdAt: daysAgo(seed.days)
      }
    });
    await prisma.libraryResourceProject.create({
      data: {
        workspaceId,
        resourceId: resource.id,
        projectId: seed.project.id,
        createdById: ava.id,
        createdByNameSnapshot: ava.name ?? ava.email
      }
    });
    papers.push({ paperId: paper.id, resourceId: resource.id, title: seed.title });
  }

  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  await prisma.dailyDigest.create({
    data: {
      workspaceId,
      date: today,
      overviewSummary:
        "## Today's research frontier\n\nThree threads are converging this week. **Hybrid retrieval** keeps producing measurable recall gains, but the evaluation story is still thin on long technical queries. **Cross-lingual normalization** is the clearest near-term win for the multilingual project, provided the team freezes a shared evaluation set. **Evidence-grounded agents** remain the highest-risk thread: citation verification works, but approval checkpoints are not yet earning sustained reviewer attention.\n\n- Read the hybrid fusion study before Thursday's retrieval review.\n- The Persian normalization report is ready for a methods critique.\n- The agent approval study needs two more sessions before the interim note is publishable.",
      paperIds: [papers[0]!.paperId, papers[1]!.paperId, papers[5]!.paperId, papers[3]!.paperId],
      pendingPaperIds: []
    }
  });
  await prisma.dailyDigest.create({
    data: {
      workspaceId,
      date: new Date(today.getTime() - 86_400_000),
      overviewSummary:
        "## Yesterday\n\nThe evidence-grounding benchmark and the multilingual topic model both moved forward. The team flagged citation precision as the shared blocker.",
      paperIds: [papers[7]!.paperId, papers[6]!.paperId, papers[9]!.paperId],
      pendingPaperIds: []
    }
  });

  const taskSeeds = [
    { title: "Calibrate hybrid ranker on the 2024 query set", status: "IN_PROGRESS", priority: "HIGH", project: projects[0]!, assignee: ava, days: 2 },
    { title: "Audit citation verifier false positives", status: "BLOCKED", priority: "URGENT", project: projects[2]!, assignee: noah, days: -2 },
    { title: "Normalize Persian abstracts before indexing", status: "DONE", priority: "MEDIUM", project: projects[1]!, assignee: lina, days: 12 },
    { title: "Draft approval-checkpoint study protocol", status: "IN_PROGRESS", priority: "HIGH", project: projects[2]!, assignee: sam, days: 5 },
    { title: "Compare BM25 variants on multilingual corpus", status: "TODO", priority: "MEDIUM", project: projects[1]!, assignee: lina, days: 20 },
    { title: "Review evidence-grounding benchmark design", status: "TODO", priority: "HIGH", project: projects[0]!, assignee: ava, days: 9 },
    { title: "Extract provenance metadata for shared graph", status: "DONE", priority: "LOW", project: projects[0]!, assignee: sam, days: 26 },
    { title: "Write uncertainty calibration section", status: "IN_PROGRESS", priority: "MEDIUM", project: projects[2]!, assignee: noah, days: 7 },
    { title: "Prepare Arabic evaluation queries", status: "TODO", priority: "URGENT", project: projects[1]!, assignee: lina, days: 4 },
    { title: "Document retrieval latency budget", status: "DONE", priority: "MEDIUM", project: projects[0]!, assignee: ava, days: 40 },
    { title: "Interview two lab coordinators", status: "DONE", priority: "HIGH", project: projects[2]!, assignee: sam, days: 33 },
    { title: "Fix topic merge regression", status: "CANCELLED", priority: "LOW", project: projects[1]!, assignee: lina, days: 50 }
  ] as const;

  const tasks: Array<{ id: string; title: string }> = [];
  for (const seed of taskSeeds) {
    const task = await prisma.researchTask.create({
      data: {
        workspaceId,
        title: seed.title,
        description: `${seed.title}. Demonstration data for the ResearchFlow experience audit.`,
        status: seed.status,
        priority: seed.priority,
        projectId: seed.project.id,
        createdById: ava.id,
        createdByNameSnapshot: ava.name ?? ava.email,
        dueAt: daysAgo(seed.days * -1),
        createdAt: daysAgo(seed.days + 6),
        ...(seed.status === "DONE"
          ? { completedAt: daysAgo(Math.max(seed.days - 1, 0)) }
          : {}),
        assignments: {
          create: {
            assigneeId: seed.assignee.id,
            assigneeMembershipId: membershipOf(seed.assignee.id).id,
            assigneeNameSnapshot: seed.assignee.name ?? seed.assignee.email,
            assignedById: ava.id,
            assignedByNameSnapshot: ava.name ?? ava.email
          }
        }
      }
    });
    tasks.push({ id: task.id, title: task.title });
  }

  const reportSeeds = [
    {
      title: "Retrieval quality after hybrid fusion",
      body:
        "Hybrid fusion improves recall@20 by 8.4 points on the scientific query set. The gain is concentrated in queries with long technical noun phrases; short queries show no reliable improvement. Citation precision remains governed by the verifier rather than the retriever.",
      status: "PUBLISHED",
      visibility: "WORKSPACE",
      paper: papers[0]!,
      author: ava
    },
    {
      title: "Cross-lingual normalization findings",
      body:
        "Persian normalization improves recall by 11 points on the low-resource evaluation set. Arabic diacritic removal is neutral on this corpus and should not be applied unconditionally. A shared evaluation set is the next dependency.",
      status: "PUBLISHED",
      visibility: "WORKSPACE",
      paper: papers[1]!,
      author: lina
    },
    {
      title: "Agent approval checkpoints: interim observations",
      body:
        "Reviewers read the first two approval requests closely and then begin approving by pattern. The interface must surface the changed claim, not the tool name, to keep review meaningful.",
      status: "DRAFT",
      visibility: "WORKSPACE",
      paper: papers[3]!,
      author: sam
    },
    {
      title: "Private note: uncertainty calibration",
      body:
        "Personal working note. Calibration curves look promising but the sample is too small to publish.",
      status: "DRAFT",
      visibility: "PERSONAL",
      paper: papers[9]!,
      author: noah
    }
  ] as const;

  const reportSections: Record<string, Record<string, string>> = {
    "Retrieval quality after hybrid fusion": {
      summary:
        "Hybrid lexical+dense retrieval improves recall on long scientific queries, while short exact-term queries remain dominated by sparse signals.",
      objectives:
        "Quantify recall, citation precision, and cost of hybrid fusion on the 2024 scientific query set.",
      methodology:
        "BM25 and dense embedding candidates were fused with reciprocal rank fusion; 1,200 queries were graded against a pooled relevance set.",
      findings:
        "Recall@20 improved by 8.4 points overall. Long technical noun-phrase queries captured most of the gain; short queries showed no reliable change.",
      evidence:
        "Evaluation table E2 (p. 7), ablation Table 4, and the verifier precision analysis in section 5.2.",
      limitations:
        "Single corpus, English-only judgments, and a small pool of 14 assessors. Query length was not stratified prospectively.",
      conclusions:
        "Keep both sparse and dense signals; improve the citation verifier next because precision is bounded by claim verification, not retrieval.",
      nextSteps:
        "Replicate with Persian and Arabic evaluation queries and freeze a shared evaluation set before the next sprint."
    },
    "Agent approval checkpoints: interim observations": {
      summary:
        "Reviewers begin pattern-approving after the second request; the approval surface must surface the changed claim rather than the tool name.",
      objectives: "Understand how reviewers read approval checkpoints during agent runs.",
      findings:
        "Six of eight observed sessions skipped detail after two approvals; reviewers asked for claim-level diffs and explicit citations.",
      evidence: "Session notes from the approval study (6 sessions) and two follow-up interviews.",
      limitations: "Small sample; observer effect likely; no comparison with a claim-diff interface yet.",
      conclusions: "Approval UI needs a claim-first presentation with traceable evidence.",
      nextSteps: "Prototype a claim-diff approval card and run four more sessions."
    }
  };
  const reports = [];
  for (const seed of reportSeeds) {
    const sections = reportSections[seed.title];
    reports.push(
      await prisma.readingReport.create({
        data: {
          workspaceId,
          paperId: seed.paper.paperId,
          subjectType: "PAPER",
          subjectId: seed.paper.paperId,
          authorId: seed.author.id,
          authorNameSnapshot: seed.author.name ?? seed.author.email,
          title: seed.title,
          body: seed.body,
          ...(sections ? { sections } : {}),
          status: seed.status,
          visibility: seed.visibility,
          createdAt: daysAgo(18),
          updatedAt: daysAgo(3),
          ...(seed.status === "PUBLISHED" ? { publishedAt: daysAgo(10) } : {})
        }
      })
    );
  }

  const findingSeeds = [
    { statement: "Hybrid fusion improves recall@20 by 8.4 points.", detail: "Measured on 1,200 scientific queries; the gain is concentrated in long technical queries.", kind: "EVIDENCE" as const, status: "PUBLISHED" as const, provenance: "HUMAN" as const, paper: papers[0]!, report: reports[0]!, author: ava, confidence: 0.86 },
    { statement: "Persian normalization improves cross-lingual recall.", detail: "Recall improves by 11 points after character normalization and stemming.", kind: "EVIDENCE" as const, status: "PUBLISHED" as const, provenance: "AI_ASSISTED" as const, paper: papers[1]!, report: reports[1]!, author: lina, confidence: 0.78 },
    { statement: "Reviewers stop reading after the second approval.", detail: "Observed in six of eight sessions; needs a larger sample.", kind: "INTERPRETATION" as const, status: "DRAFT" as const, provenance: "HUMAN" as const, paper: papers[3]!, report: reports[2]!, author: sam, confidence: 0.54 },
    { statement: "Citation verifiers must reject unsupported claims.", detail: "A verifier that only warns leaves unsupported claims in the published record.", kind: "INTERPRETATION" as const, status: "PUBLISHED" as const, provenance: "HUMAN" as const, paper: papers[5]!, report: reports[0]!, author: noah, confidence: 0.72 },
    { statement: "Dense retrieval alone is insufficient for scientific search.", detail: "Sparse signals dominate on exact terminology and numeric conditions.", kind: "EVIDENCE" as const, status: "PUBLISHED" as const, provenance: "HUMAN" as const, paper: papers[4]!, report: reports[0]!, author: ava, confidence: 0.81 },
    { statement: "Shared knowledge graphs need explicit provenance.", detail: "Teams reused nodes more when ownership and source were visible.", kind: "EVIDENCE" as const, status: "DRAFT" as const, provenance: "HUMAN" as const, paper: papers[8]!, report: reports[2]!, author: sam, confidence: 0.66 },
    { statement: "Uncertainty calibration can justify abstention.", detail: "Calibrated models abstain on 14% of unanswerable questions with low false abstention.", kind: "HYPOTHESIS" as const, status: "DRAFT" as const, provenance: "AI_ASSISTED" as const, paper: papers[9]!, report: reports[3]!, author: noah, confidence: 0.48 },
    { statement: "Multilingual topic models improve portfolio navigation.", detail: "Participants found cross-lingual topics faster, but the sample is small.", kind: "INTERPRETATION" as const, status: "DRAFT" as const, provenance: "HUMAN" as const, paper: papers[6]!, report: reports[1]!, author: lina, confidence: 0.58 }
  ];

  const findings = [];
  for (const seed of findingSeeds) {
    findings.push(
      await prisma.researchFinding.create({
        data: {
          workspaceId,
          reportId: seed.report.id,
          paperId: seed.paper.paperId,
          authorId: seed.author.id,
          authorNameSnapshot: seed.author.name ?? seed.author.email,
          statement: seed.statement,
          detail: seed.detail,
          status: seed.status,
          provenance: seed.provenance,
          claimKind: seed.kind,
          confidence: seed.confidence,
          visibility: "WORKSPACE",
          createdAt: daysAgo(14),
          updatedAt: daysAgo(2),
          ...(seed.status === "PUBLISHED" ? { publishedAt: daysAgo(9) } : {})
        }
      })
    );
  }

  await prisma.findingRelation.create({
    data: {
      workspaceId,
      fromFindingId: findings[0]!.id,
      toFindingId: findings[4]!.id,
      kind: "SUPPORTS",
      provenance: "HUMAN",
      confidence: 0.7,
      createdById: ava.id,
      createdByNameSnapshot: ava.name ?? ava.email
    }
  });

  const primaryJourney = await prisma.journey.create({
    data: {
      workspaceId,
      name: "Evidence & Retrieval Atlas",
      description:
        "Collaborative journey tracing retrieval, multilingual access, and evidence-grounded agents.",
      createdById: ava.id,
      createdByNameSnapshot: ava.name ?? ava.email,
      createdAt: daysAgo(90),
      updatedAt: daysAgo(6)
    }
  });
  const sprintJourney = await prisma.journey.create({
    data: {
      workspaceId,
      name: "Citation Integrity Sprint",
      description:
        "A second independent Journey with its own researchers and paths over the shared canonical Library.",
      createdById: sam.id,
      createdByNameSnapshot: sam.name ?? sam.email,
      createdAt: daysAgo(12)
    }
  });
  const paths = await Promise.all([
    prisma.journeyPath.create({
      data: {
        workspaceId,
        journeyId: primaryJourney.id,
        ownerId: ava.id,
        ownerNameSnapshot: ava.name ?? ava.email,
        name: "Retrieval foundations",
        colorKey: "teal",
        createdAt: daysAgo(90)
      }
    }),
    prisma.journeyPath.create({
      data: {
        workspaceId,
        journeyId: primaryJourney.id,
        ownerId: lina.id,
        ownerNameSnapshot: lina.name ?? lina.email,
        name: "Multilingual access",
        colorKey: "rose",
        createdAt: daysAgo(74)
      }
    }),
    prisma.journeyPath.create({
      data: {
        workspaceId,
        journeyId: primaryJourney.id,
        ownerId: noah.id,
        ownerNameSnapshot: noah.name ?? noah.email,
        name: "Agent evidence",
        colorKey: "violet",
        createdAt: daysAgo(60)
      }
    }),
    prisma.journeyPath.create({
      data: {
        workspaceId,
        journeyId: primaryJourney.id,
        ownerId: ava.id,
        ownerNameSnapshot: ava.name ?? ava.email,
        name: "Evaluation methods",
        colorKey: "amber",
        createdAt: daysAgo(120),
        archivedAt: daysAgo(30)
      }
    })
  ]);

  const nodeSpecs: Array<{
    path: (typeof paths)[number];
    entityType: "PAPER" | "TASK" | "TOPIC" | "REPORT" | "FINDING";
    entityId: string;
    status: "PLANNED" | "ACTIVE" | "COMPLETED" | "BLOCKED" | "ABANDONED";
    days: number;
  }> = [
    { path: paths[0]!, entityType: "TOPIC", entityId: retrieval.id, status: "COMPLETED", days: 88 },
    { path: paths[0]!, entityType: "PAPER", entityId: papers[0]!.paperId, status: "ACTIVE", days: 86 },
    { path: paths[0]!, entityType: "PAPER", entityId: papers[4]!.paperId, status: "COMPLETED", days: 72 },
    { path: paths[0]!, entityType: "FINDING", entityId: findings[4]!.id, status: "COMPLETED", days: 60 },
    { path: paths[0]!, entityType: "TASK", entityId: tasks[0]!.id, status: "ACTIVE", days: 38 },
    { path: paths[0]!, entityType: "REPORT", entityId: reports[0]!.id, status: "COMPLETED", days: 20 },
    { path: paths[0]!, entityType: "PAPER", entityId: papers[7]!.paperId, status: "PLANNED", days: 8 },

    { path: paths[1]!, entityType: "TOPIC", entityId: multilingual.id, status: "COMPLETED", days: 70 },
    { path: paths[1]!, entityType: "PAPER", entityId: papers[1]!.paperId, status: "COMPLETED", days: 66 },
    { path: paths[1]!, entityType: "PAPER", entityId: papers[0]!.paperId, status: "ACTIVE", days: 62 },
    { path: paths[1]!, entityType: "FINDING", entityId: findings[1]!.id, status: "COMPLETED", days: 54 },
    { path: paths[1]!, entityType: "PAPER", entityId: papers[11]!.paperId, status: "COMPLETED", days: 44 },
    { path: paths[1]!, entityType: "TASK", entityId: tasks[2]!.id, status: "COMPLETED", days: 30 },
    { path: paths[1]!, entityType: "TASK", entityId: tasks[8]!.id, status: "ACTIVE", days: 12 },

    { path: paths[2]!, entityType: "TOPIC", entityId: agents.id, status: "COMPLETED", days: 58 },
    { path: paths[2]!, entityType: "PAPER", entityId: papers[2]!.paperId, status: "ACTIVE", days: 56 },
    { path: paths[2]!, entityType: "PAPER", entityId: papers[3]!.paperId, status: "ACTIVE", days: 50 },
    { path: paths[2]!, entityType: "FINDING", entityId: findings[0]!.id, status: "ACTIVE", days: 40 },
    { path: paths[2]!, entityType: "PAPER", entityId: papers[5]!.paperId, status: "BLOCKED", days: 34 },
    { path: paths[2]!, entityType: "TASK", entityId: tasks[1]!.id, status: "BLOCKED", days: 22 },
    { path: paths[2]!, entityType: "REPORT", entityId: reports[2]!.id, status: "ACTIVE", days: 10 },
    { path: paths[2]!, entityType: "PAPER", entityId: papers[9]!.paperId, status: "PLANNED", days: 4 },

    { path: paths[3]!, entityType: "PAPER", entityId: papers[7]!.paperId, status: "COMPLETED", days: 110 },
    { path: paths[3]!, entityType: "FINDING", entityId: findings[3]!.id, status: "ABANDONED", days: 100 }
  ];

  const pathPositions = new Map<string, number>();
  for (const spec of nodeSpecs) {
    const next = (pathPositions.get(spec.path.id) ?? 0) + 1;
    pathPositions.set(spec.path.id, next);
    await prisma.journeyPathNode.create({
      data: {
        workspaceId,
        pathId: spec.path.id,
        entityType: spec.entityType,
        entityId: spec.entityId,
        status: spec.status,
        position: next,
        createdAt: daysAgo(spec.days),
        updatedAt: daysAgo(Math.max(spec.days - 3, 0))
      }
    });
  }

  // Second independent Journey: different collaborators, independent paths,
  // and shared canonical resources that remain a single node.
  const sprintPaths = await Promise.all([
    prisma.journeyPath.create({
      data: {
        workspaceId,
        journeyId: sprintJourney.id,
        ownerId: sam.id,
        ownerNameSnapshot: sam.name ?? sam.email,
        name: "Verifier evidence trail",
        colorKey: "amber",
        createdAt: daysAgo(11)
      }
    }),
    prisma.journeyPath.create({
      data: {
        workspaceId,
        journeyId: sprintJourney.id,
        ownerId: lina.id,
        ownerNameSnapshot: lina.name ?? lina.email,
        name: "Multilingual claim audit",
        colorKey: "rose",
        createdAt: daysAgo(9)
      }
    })
  ]);
  const sprintSpecs: Array<{
    path: (typeof sprintPaths)[number];
    entityType: "PAPER" | "TASK" | "TOPIC" | "REPORT" | "FINDING";
    entityId: string;
    status: "PLANNED" | "ACTIVE" | "COMPLETED" | "BLOCKED" | "ABANDONED";
    days: number;
  }> = [
    { path: sprintPaths[0]!, entityType: "PAPER", entityId: papers[5]!.paperId, status: "ACTIVE", days: 10 },
    { path: sprintPaths[0]!, entityType: "FINDING", entityId: findings[5]!.id, status: "ACTIVE", days: 8 },
    { path: sprintPaths[0]!, entityType: "REPORT", entityId: reports[2]!.id, status: "ACTIVE", days: 6 },
    { path: sprintPaths[0]!, entityType: "TASK", entityId: tasks[3]!.id, status: "ACTIVE", days: 4 },
    { path: sprintPaths[0]!, entityType: "PAPER", entityId: papers[8]!.paperId, status: "PLANNED", days: 2 },
    { path: sprintPaths[1]!, entityType: "PAPER", entityId: papers[5]!.paperId, status: "ACTIVE", days: 8 },
    { path: sprintPaths[1]!, entityType: "PAPER", entityId: papers[11]!.paperId, status: "COMPLETED", days: 7 },
    { path: sprintPaths[1]!, entityType: "TASK", entityId: tasks[8]!.id, status: "ACTIVE", days: 5 },
    { path: sprintPaths[1]!, entityType: "FINDING", entityId: findings[1]!.id, status: "COMPLETED", days: 3 }
  ];
  const sprintPositions = new Map<string, number>();
  for (const spec of sprintSpecs) {
    const next = (sprintPositions.get(spec.path.id) ?? 0) + 1;
    sprintPositions.set(spec.path.id, next);
    await prisma.journeyPathNode.create({
      data: {
        workspaceId,
        pathId: spec.path.id,
        entityType: spec.entityType,
        entityId: spec.entityId,
        status: spec.status,
        position: next,
        createdAt: daysAgo(spec.days),
        updatedAt: daysAgo(Math.max(spec.days - 2, 0))
      }
    });
  }

  const sessionSpecs = [
    { task: tasks[0]!, project: projects[0]!, paper: papers[0]!, seconds: 5400, startedAt: hoursAgo(26) },
    { task: tasks[0]!, project: projects[0]!, paper: papers[4]!, seconds: 3600, startedAt: hoursAgo(4) },
    { task: tasks[2]!, project: projects[1]!, paper: papers[1]!, seconds: 7200, startedAt: hoursAgo(52) },
    { task: tasks[3]!, project: projects[2]!, paper: papers[3]!, seconds: 2400, startedAt: hoursAgo(76) },
    { task: tasks[0]!, project: projects[0]!, paper: papers[0]!, seconds: 1800, startedAt: hoursAgo(1) },
    { task: tasks[1]!, project: projects[2]!, paper: papers[3]!, seconds: 2700, startedAt: hoursAgo(120), reviewStatus: "PENDING_REVIEW" as const }
  ];
  for (const spec of sessionSpecs) {
    const confirmedAt = new Date(spec.startedAt.getTime() + spec.seconds * 1000 + 30_000);
    const session = await prisma.activitySession.create({
      data: {
        workspaceId,
        actorType: "HUMAN",
        actorKey: `human:${ava.id}`,
        userId: ava.id,
        userNameSnapshot: ava.name ?? ava.email,
        userEmailSnapshot: ava.email,
        createdById: ava.id,
        createdByNameSnapshot: ava.name ?? ava.email,
        description: spec.task.title,
        startedAt: spec.startedAt,
        endedAt: new Date(spec.startedAt.getTime() + spec.seconds * 1000),
        accumulatedSeconds: spec.seconds,
        timezone: "Europe/Berlin",
        source: "TIMER",
        reviewStatus: spec.reviewStatus ?? "CONFIRMED",
        confirmedAt: spec.reviewStatus === "PENDING_REVIEW" ? null : confirmedAt,
        confirmedById: spec.reviewStatus === "PENDING_REVIEW" ? null : ava.id,
        projectId: spec.project.id,
        taskId: spec.task.id,
        contexts: {
          create: [
            {
              contextType: "PROJECT",
              contextId: spec.project.id,
              labelSnapshot: spec.project.name,
              source: "EXPLICIT",
              isPrimary: true
            },
            {
              contextType: "TASK",
              contextId: spec.task.id,
              labelSnapshot: spec.task.title,
              source: "EXPLICIT"
            },
            {
              contextType: "PAPER",
              contextId: spec.paper.paperId,
              labelSnapshot: spec.paper.title,
              source: "EXPLICIT"
            }
          ]
        }
      }
    });
    void session;
  }

  // Agent run history for the contextual inspector. The Agent runtime itself is
  // deployment-configured; this row is canonical history and does not imply
  // that Hermes is enabled.
  const agent = await prisma.agent.create({
    data: {
      ownerType: "USER",
      ownerUserId: ava.id,
      name: "Aurora Research Agent",
      status: "ACTIVE"
    }
  });
  const conversation = await prisma.agentConversation.create({
    data: {
      agentId: agent.id,
      userId: ava.id,
      workspaceId,
      title: "Summarize hybrid retrieval evidence",
      hermesSessionId: "demo-hermes-session-1",
      lastMessageAt: daysAgo(1)
    }
  });
  const run = await prisma.agentRun.create({
    data: {
      conversationId: conversation.id,
      agentId: agent.id,
      workspaceId,
      runAsUserId: ava.id,
      status: "SUCCEEDED",
      runtimeVersion: "demo",
      hermesRunId: "demo-hermes-run-1",
      hermesSessionId: "demo-hermes-session-1",
      idempotencyKey: "demo-idempotency-1",
      startedAt: daysAgo(1, 1),
      finishedAt: daysAgo(1, 0.99),
      steps: {
        create: [
          { seq: 1, kind: "MODEL", status: "SUCCEEDED", title: "Plan evidence search", latencyMs: 900 },
          { seq: 2, kind: "TOOL", status: "SUCCEEDED", title: "Search papers", latencyMs: 420 },
          { seq: 3, kind: "TOOL", status: "SUCCEEDED", title: "Retrieve document evidence", latencyMs: 610 },
          { seq: 4, kind: "MODEL", status: "SUCCEEDED", title: "Draft cited summary", latencyMs: 2100 }
        ]
      }
    }
  });
  await prisma.agentMessage.createMany({
    data: [
      {
        conversationId: conversation.id,
        role: "USER",
        content: "Summarize the evidence for hybrid retrieval gains and cite the sources.",
        seq: 1,
        createdAt: daysAgo(1, 1.1)
      },
      {
        conversationId: conversation.id,
        runId: run.id,
        role: "ASSISTANT",
        content:
          "Hybrid fusion improves recall@20 by 8.4 points on the scientific query set [E1]. The gain is concentrated in long technical queries, and sparse signals remain important for exact terminology [E2].",
        seq: 2,
        createdAt: daysAgo(1, 0.98)
      }
    ]
  });

  await prisma.activity.createMany({
    data: [
      {
        workspaceId,
        actorId: ava.id,
        actorNameSnapshot: ava.name ?? ava.email,
        type: "PAPER_CREATED",
        resourceType: "paper",
        resourceId: papers[0]!.paperId,
        metadata: { title: papers[0]!.title },
        createdAt: daysAgo(2)
      },
      {
        workspaceId,
        actorId: lina.id,
        actorNameSnapshot: lina.name ?? lina.email,
        type: "RESEARCH_TASK_STATUS_CHANGED",
        resourceType: "task",
        resourceId: tasks[2]!.id,
        metadata: { title: tasks[2]!.title },
        createdAt: daysAgo(8)
      },
      {
        workspaceId,
        actorId: noah.id,
        actorNameSnapshot: noah.name ?? noah.email,
        type: "CONTENT_PUBLISHED",
        resourceType: "finding",
        resourceId: findings[0]!.id,
        metadata: { statement: findings[0]!.statement },
        createdAt: daysAgo(9)
      }
    ]
  });

  console.log("Seeded demo Workspace:", workspace.id);
  console.log("Sign in with ava@aurora.example /", DEMO_PASSWORD);
  console.log("Members:", [ava, lina, noah, sam].map((user) => user.email).join(", "));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
