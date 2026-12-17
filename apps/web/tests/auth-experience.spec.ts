import { expect, test } from "./stable-test";

test.use({ locale: "en-US" });

test.describe("authentication experience", () => {
  test("login and signup share the threshold identity with distinct compositions", async ({ page }) => {
    await page.goto("/login");
    const loginRoot = page.getByTestId("auth-experience");
    await expect(loginRoot).toHaveAttribute("data-auth-variant", "signin");
    await expect(loginRoot.locator("svg[data-auth-threshold='signin']")).toBeVisible();
    await expect(loginRoot.locator(".rf-auth-open-doors")).toHaveCount(1);
    await expect(loginRoot.locator(".rf-auth-unfolding-star")).toHaveCount(0);
    await expect(loginRoot.getByText("ResearchFlow", { exact: true })).toBeVisible();
    await expect(loginRoot.getByText("Return to your research world")).toBeVisible();

    await page.goto("/signup");
    const signupRoot = page.getByTestId("auth-experience");
    await expect(signupRoot).toHaveAttribute("data-auth-variant", "signup");
    await expect(signupRoot.locator("svg[data-auth-threshold='signup']")).toBeVisible();
    await expect(signupRoot.locator(".rf-auth-unfolding-star")).toHaveCount(1);
    await expect(signupRoot.locator(".rf-auth-ascending-path")).toHaveCount(1);
    await expect(signupRoot.locator(".rf-auth-open-doors")).toHaveCount(0);
    await expect(signupRoot.getByText("A new chapter begins at the threshold")).toBeVisible();
  });

  test("mobile layouts have no horizontal overflow and keep the form usable", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const route of ["/login", "/signup"] as const) {
      await page.goto(route);
      await expect(page.locator("svg[data-auth-threshold]")).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      expect(overflow, `${route} horizontal overflow`).toBe(false);
      await expect(page.getByLabel("Email")).toBeVisible();
      await expect(page.locator('button[type="submit"]')).toBeVisible();
    }
  });

  test("Persian RTL mirrors the layout and keeps the form usable", async ({ page, baseURL }) => {
    await page.context().addCookies([
      { name: "NEXT_LOCALE", value: "fa", url: baseURL ?? "http://127.0.0.1:3000" }
    ]);
    await page.goto("/login");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByTestId("auth-experience")).toHaveAttribute("data-auth-variant", "signin");
    await expect(page.locator("svg[data-auth-threshold='signin']")).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(overflow).toBe(false);
    await expect(page.getByLabel("ایمیل", { exact: true })).toBeVisible();
    await expect(page.getByLabel("گذرواژه", { exact: true })).toBeVisible();
    await expect(page.locator('button[type="submit"]')).toBeVisible();
  });

  test("reduced motion removes entrance animation and keeps the form immediately usable", async ({
    page
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/login", { waitUntil: "domcontentloaded" });
    const motion = await page.evaluate(() => {
      const vein = document.querySelector(".rf-auth-vein");
      const aura = document.querySelector(".rf-auth-threshold-aura");
      return {
        veinAnimation: vein ? getComputedStyle(vein).animationName : "missing",
        veinOpacity: vein ? Number(getComputedStyle(vein).opacity) : 0,
        auraAnimation: aura ? getComputedStyle(aura).animationName : "missing",
        animations: document.getAnimations().length
      };
    });
    expect(motion.veinAnimation).toBe("none");
    expect(motion.auraAnimation).toBe("none");
    expect(motion.veinOpacity).toBeGreaterThan(0.4);
    expect(motion.animations).toBe(0);
    await page.getByLabel("Email").fill("immediate@example.test");
    await expect(page.getByLabel("Email")).toHaveValue("immediate@example.test");
  });

  test("keyboard order is logical, focus is visible and password visibility is keyboard operable", async ({
    page
  }) => {
    await page.goto("/login");
    await page.waitForTimeout(1900);
    await page.keyboard.press("Tab");
    await expect(page.locator("#login-email")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Forgot your password?" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.locator("#login-password")).toBeFocused();
    await page.keyboard.press("Tab");
    const toggle = page.getByRole("button", { name: "Show password" });
    await expect(toggle).toBeFocused();
    const outline = await toggle.evaluate((element) => getComputedStyle(element).outlineStyle);
    expect(outline).not.toBe("none");
    await page.keyboard.press("Enter");
    await expect(page.locator("#login-password")).toHaveAttribute("type", "text");
    await expect(page.getByRole("button", { name: "Hide password" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.locator('button[type="submit"]')).toBeFocused();
  });

  test("signup error state is announced and does not navigate", async ({ page }) => {
    await page.route("**/api/auth/signup", async (route) => {
      await route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({ error: "Invalid registration details" })
      });
    });
    await page.goto("/signup");
    await page.locator("#signup-name").fill("Validation Researcher");
    await page.locator("#signup-email").fill("invalid@example.test");
    await page.locator("#signup-password").fill("valid-password-123");
    await page.getByRole("button", { name: /create account/i }).click();
    const alert = page.locator("#signup-error");
    await expect(alert).toBeVisible();
    await expect(alert).toContainText("Could not create your account");
    await expect(page).toHaveURL(/\/signup$/);
    await expect(page.locator("#signup-password")).toHaveAttribute("aria-invalid", "true");
  });
});
