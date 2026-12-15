/**
 * Platform administrator bootstrap/recovery CLI.
 *
 *   pnpm platform:admin list
 *   pnpm platform:admin grant user@example.org
 *   pnpm platform:admin revoke user@example.org
 *
 * Platform administration is separate from Workspace OWNER/ADMIN. Every
 * change writes an append-only AuditEvent; the command never prints secrets.
 */
import { prisma } from "@paper-viewer/db";

const [command, emailArg] = process.argv.slice(2);

async function main() {
  if (command === "list") {
    const admins = await prisma.user.findMany({
      where: { platformRole: "PLATFORM_ADMIN" },
      select: { id: true, email: true, name: true, disabledAt: true, emailVerifiedAt: true },
      orderBy: { createdAt: "asc" }
    });
    console.log(JSON.stringify(admins, null, 2));
    return;
  }
  if ((command !== "grant" && command !== "revoke") || !emailArg) {
    console.error("usage: platform-admin.ts <list|grant|revoke> [email]");
    process.exitCode = 2;
    return;
  }
  const email = emailArg.trim().toLowerCase();
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, email: true, platformRole: true, disabledAt: true, emailVerifiedAt: true }
  });
  if (!user) {
    console.error(`platform-admin: no such account: ${email}`);
    process.exitCode = 1;
    return;
  }
  const grant = command === "grant";
  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: { platformRole: grant ? "PLATFORM_ADMIN" : "USER" }
    });
    await tx.auditEvent.create({
      data: {
        workspaceId: null,
        workspaceName: "ResearchFlow Platform",
        actorId: null,
        actorName: "operator-cli",
        action: grant ? "PLATFORM_ADMIN_GRANTED" : "PLATFORM_ADMIN_REVOKED",
        event: grant ? "PLATFORM_ADMIN_GRANTED" : "PLATFORM_ADMIN_REVOKED",
        targetType: "User",
        targetId: user.id,
        outcome: "SUCCESS",
        subsystem: "PLATFORM_ADMINISTRATION"
      }
    });
  });
  console.log(JSON.stringify({ ok: true, email: user.email, platformRole: grant ? "PLATFORM_ADMIN" : "USER", verified: user.emailVerifiedAt !== null, disabled: user.disabledAt !== null }));
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
