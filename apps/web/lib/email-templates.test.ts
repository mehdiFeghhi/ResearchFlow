import { describe, expect, it } from "vitest";
import { renderInvitationEmail, renderPasswordResetEmail, renderVerificationEmail } from "./email-templates";

describe("transactional email templates", () => {
  it("renders verification mail in all six languages with RTL direction for Persian and Arabic", () => {
    for (const locale of ["en", "zh", "fa", "ar", "fr", "de"]) {
      const rendered = renderVerificationEmail({
        locale,
        name: "Researcher <script>",
        actionUrl: "https://researchflow.example/verify-email?token=abc123"
      });
      expect(rendered.subject.length).toBeGreaterThan(3);
      expect(rendered.html).toContain(`lang="${locale}"`);
      expect(rendered.html).toContain(locale === "fa" || locale === "ar" ? 'dir="rtl"' : 'dir="ltr"');
      expect(rendered.html).toContain("https://researchflow.example/verify-email?token=abc123");
      expect(rendered.html).not.toContain("<script>");
      expect(rendered.text).toContain("https://researchflow.example/verify-email?token=abc123");
    }
  });

  it("escapes HTML in user and workspace names", () => {
    const reset = renderPasswordResetEmail({ locale: "en", actionUrl: "https://example.org/reset?token=t" });
    expect(reset.html).toContain("https://example.org/reset?token=t");
    const invitation = renderInvitationEmail({
      locale: "de",
      workspaceName: "<b>Lab</b>",
      inviterName: "A & B",
      role: "member",
      actionUrl: "https://example.org/invite/t"
    });
    expect(invitation.html).toContain("&lt;b&gt;Lab&lt;/b&gt;");
    expect(invitation.html).toContain("A &amp; B");
    expect(invitation.html).toContain('lang="de" dir="ltr"');
  });

  it("falls back to English for an unsupported locale", () => {
    const rendered = renderVerificationEmail({ locale: "xx", name: null, actionUrl: "https://example.org/v" });
    expect(rendered.subject).toBe("Verify your email for ResearchFlow");
  });
});
