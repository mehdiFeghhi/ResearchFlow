import { redirect } from "next/navigation";
import { prisma } from "@paper-viewer/db";
import { AuthExperience } from "@/components/auth/auth-experience";
import { SignupForm } from "@/components/auth/signup-form";
import { getSessionPayload } from "@/lib/session";

export default async function SignupPage() {
  const session = await getSessionPayload();
  if (session?.userId) {
    const user = await prisma.user.findUnique({
      where: { id: session.userId },
      select: { emailVerifiedAt: true }
    });
    if (user?.emailVerifiedAt) redirect("/");
    if (user) redirect("/verify-email");
  }
  return (
    <AuthExperience variant="signup">
      <SignupForm />
    </AuthExperience>
  );
}
