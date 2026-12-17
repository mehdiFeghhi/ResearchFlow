import { AuthExperience } from "@/components/auth/auth-experience";
import { LoginForm } from "@/components/auth/login-form";

export default async function LoginPage({
  searchParams
}: {
  searchParams: Promise<{ error?: string; reset?: string; verified?: string }>;
}) {
  const { error, reset, verified } = await searchParams;

  return (
    <AuthExperience variant="signin">
      <LoginForm
        initialError={Boolean(error)}
        resetDone={reset === "done"}
        verified={verified === "1"}
      />
    </AuthExperience>
  );
}
