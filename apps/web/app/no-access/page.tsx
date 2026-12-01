import Link from "next/link";

/** Non-members get 404 semantics from APIs; deep links land here without revealing existence. */
export default function NoAccessPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-lg items-center px-6 py-12">
      <div className="w-full rounded border border-border bg-white p-8 shadow-card">
        <h1 className="text-xl font-semibold">Workspace not available</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          This workspace does not exist, is not active, or you are not a member.
        </p>
        <div className="mt-6 flex gap-3 text-sm">
          <Link className="text-accent underline" href="/onboarding">Create or switch workspace</Link>
          <Link className="text-accent underline" href="/login">Sign in</Link>
        </div>
      </div>
    </main>
  );
}
