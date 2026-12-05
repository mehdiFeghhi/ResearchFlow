import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { z } from "zod";
import { bindLogContext } from "@/lib/logging/context";
import { withRequestLogging } from "@/lib/logging/http";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";
import { setSession } from "@/lib/session";

const log = createLogger({ category: "AUTHENTICATION", subsystem: "AUTH" });

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1)
});

async function loginHandler(request: Request) {
  const formData = await request.formData();
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password")
  });

  // One shared error path for malformed input and wrong credentials: the login
  // page must never distinguish "no such user" from "wrong password" (account
  // enumeration), so a bad email shape gets the same message too.
  if (!parsed.success) {
    log.warn(LOG_EVENTS.AUTH_LOGIN_FAILED, {
      message: "Login rejected: malformed credentials payload",
      outcome: "DENIED",
      metadata: { reason: "validation" }
    });
    return redirect("/login?error=invalid");
  }

  const user = await prisma.user.findUnique({
    where: { email: parsed.data.email.toLowerCase() }
  });

  if (!user || !(await bcrypt.compare(parsed.data.password, user.passwordHash))) {
    log.warn(LOG_EVENTS.AUTH_LOGIN_FAILED, {
      message: "Login rejected: invalid credentials",
      outcome: "DENIED",
      metadata: { reason: "invalid-credentials" }
    });
    return redirect("/login?error=invalid");
  }

  bindLogContext({ userId: user.id, operation: "login" });
  log.info(LOG_EVENTS.AUTH_LOGIN_SUCCEEDED, {
    message: "Login succeeded",
    userId: user.id,
    outcome: "SUCCESS"
  });
  await setSession(user.id);
  log.info(LOG_EVENTS.AUTH_SESSION_CREATED, {
    message: "Signed session created",
    userId: user.id,
    outcome: "SUCCESS"
  });
  return redirect("/");
}

export const POST = withRequestLogging(loginHandler, {
  route: "/api/auth/login",
  operation: "login"
});
