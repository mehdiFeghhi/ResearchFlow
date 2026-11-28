import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";

/**
 * P3-T04 — contribution activity enum guard.
 *
 * The static assertions prove the additive enum migration matches the schema.
 * The gated behavioural test inserts one row of every new type into a disposable
 * database, proving the migration actually applied the values.
 */
const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../..");
const schemaPath = resolve(repoRoot, "packages/db/prisma/schema.prisma");
const migrationPath = resolve(
  repoRoot,
  "packages/db/prisma/migrations/20261127000000_p3t04_contribution_activity_types/migration.sql"
);

const NEW_TYPES = [
  "ANNOTATION_CREATED",
  "ANNOTATION_UPDATED",
  "ANNOTATION_DELETED",
  "COMMENT_CREATED",
  "COMMENT_UPDATED",
  "COMMENT_DELETED",
  "CONTENT_SHARED"
] as const;

describe("P3-T04 contribution activity enum (static)", () => {
  it("declares all seven new ActivityType values in the schema", async () => {
    const schema = await readFile(schemaPath, "utf8");
    const block = schema.match(/enum ActivityType \{[\s\S]*?\n\}/)?.[0];
    expect(block).toBeDefined();
    for (const type of NEW_TYPES) {
      expect(block).toMatch(new RegExp(`\\b${type}\\b`));
    }
  });

  it("uses an additive enum migration with no table or data changes", async () => {
    const sql = await readFile(migrationPath, "utf8");
    expect(sql).not.toMatch(/\b(DROP|DELETE|TRUNCATE|UPDATE|CREATE TABLE|ALTER TABLE)\b/i);
    for (const type of NEW_TYPES) {
      expect(sql).toMatch(new RegExp(`ALTER TYPE "ActivityType" ADD VALUE '${type}'`));
    }
  });
});

const databaseUrl = process.env.P3_T04_TEST_DATABASE_URL;

if (databaseUrl) {
  const databaseName = new URL(databaseUrl).pathname.replace(/^\//, "");
  if (!/test|p3_t04/i.test(databaseName) || process.env.DATABASE_URL === databaseUrl) {
    throw new Error("P3_T04_TEST_DATABASE_URL must be a disposable test DB distinct from DATABASE_URL");
  }
}

const describeDb = databaseUrl ? describe : describe.skip;

describeDb("P3-T04 contribution activity enum (database)", () => {
  let prisma: PrismaClient;
  const WS = "p3t04-activity-test-ws";
  const USER = "p3t04-activity-test-user";
  const IDS = NEW_TYPES.map((type) => `p3t04-activity-${type}`);

  beforeAll(async () => {
    prisma = new PrismaClient({ datasourceUrl: databaseUrl! });
    await prisma.activity.deleteMany({ where: { id: { in: IDS } } });
    await prisma.workspaceMembership.deleteMany({ where: { workspaceId: WS } });
    await prisma.workspace.deleteMany({ where: { id: WS } });
    await prisma.user.deleteMany({ where: { id: USER } });
    await prisma.user.create({ data: { id: USER, email: `${USER}@example.com`, name: USER, passwordHash: "test" } });
    await prisma.workspace.create({ data: { id: WS, name: "P3T04 activity test", createdById: USER } });
  });

  afterAll(async () => {
    await prisma.activity.deleteMany({ where: { id: { in: IDS } } });
    await prisma.workspace.deleteMany({ where: { id: WS } });
    await prisma.user.deleteMany({ where: { id: USER } });
    await prisma.$disconnect();
  });

  it("accepts and stores every new contribution ActivityType", async () => {
    for (const [index, type] of NEW_TYPES.entries()) {
      await prisma.activity.create({
        data: {
          id: IDS[index]!,
          workspaceId: WS,
          actorId: USER,
          type,
          resourceType: "annotation",
          resourceId: `resource-${index}`,
          metadata: { paperId: "paper-1" }
        }
      });
    }
    const rows = await prisma.activity.findMany({ where: { id: { in: IDS } } });
    expect(rows.map((row) => row.type).sort()).toEqual([...NEW_TYPES].sort());
    expect(rows.every((row) => row.metadata !== null)).toBe(true);
  });
});
