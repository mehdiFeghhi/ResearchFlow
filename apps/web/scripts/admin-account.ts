/**
 * M12 — operator account/session administration.
 *
 *   pnpm dotenv -e .env -- pnpm --filter @paper-viewer/db exec tsx \
 *     ../../apps/web/scripts/admin-account.ts disable owner@example.org "incident 42"
 *
 * The command is deliberately not exposed over HTTP: disabling an account or
 * revoking every session is an operator action, and adding a second authz
 * surface for it would widen the attack surface without helping the beta.
 */
import { prisma } from "@paper-viewer/db";

type Command = "disable" | "enable" | "revoke-sessions" | "list-sessions";

async function main() {
  const [commandRaw, email, ...reasonParts] = process.argv.slice(2);
  const command = commandRaw as Command | undefined;
  if (
    !command ||
    !["disable", "enable", "revoke-sessions", "list-sessions"].includes(command) ||
    !email
  ) {
    console.error(
      "usage: admin-account.ts <disable|enable|revoke-sessions|list-sessions> <email> [reason]"
    );
    process.exit(2);
  }

  const user = await prisma.user.findUnique({
    where: { email: email.toLowerCase() },
    select: { id: true, email: true, disabledAt: true }
  });
  if (!user) {
    console.error(`admin-account: no such account: ${email}`);
    process.exit(1);
  }

  const reason = reasonParts.join(" ").trim() || `operator:${command}`;
  const now = new Date();

  if (command === "disable") {
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { disabledAt: now } }),
      prisma.session.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: now, revokedReason: `account-disabled:${reason}` }
      })
    ]);
    console.log(JSON.stringify({ ok: true, account: user.email, disabled: true }));
    return;
  }

  if (command === "enable") {
    await prisma.user.update({ where: { id: user.id }, data: { disabledAt: null } });
    console.log(JSON.stringify({ ok: true, account: user.email, disabled: false }));
    return;
  }

  if (command === "revoke-sessions") {
    const result = await prisma.session.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: now, revokedReason: reason }
    });
    console.log(JSON.stringify({ ok: true, account: user.email, revoked: result.count }));
    return;
  }

  const sessions = await prisma.session.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      id: true,
      createdAt: true,
      lastSeenAt: true,
      expiresAt: true,
      revokedAt: true,
      revokedReason: true
    }
  });
  console.log(JSON.stringify({ account: user.email, disabled: user.disabledAt !== null, sessions }, null, 2));
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
