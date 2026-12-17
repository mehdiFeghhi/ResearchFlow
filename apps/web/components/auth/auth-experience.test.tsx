// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const routerReplace = vi.fn();
const routerPush = vi.fn();
const routerRefresh = vi.fn();
const fetchMock = vi.fn();

let reducedMotion = false;
let matchMediaThrows = false;

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    replace: routerReplace,
    push: routerPush,
    refresh: routerRefresh
  })
}));

vi.mock("next-intl", async () => {
  const en = (await import("@/messages/en.json")).default as Record<
    string,
    Record<string, string>
  >;
  return {
    useLocale: () => "en",
    useTranslations:
      (namespace?: string) =>
      (key: string, values?: Record<string, unknown>): string => {
        let text = en[namespace ?? ""]?.[key] ?? key;
        if (values) {
          for (const [name, value] of Object.entries(values)) {
            text = text.split(`{${name}}`).join(String(value));
          }
        }
        return text;
      }
  };
});

import { AuthExperience } from "./auth-experience";
import { LoginForm } from "./login-form";
import { SignupForm } from "./signup-form";

function installMatchMedia() {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: vi.fn().mockImplementation((query: string) => {
      if (matchMediaThrows) throw new Error("matchMedia unavailable");
      return {
        matches: reducedMotion,
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn()
      };
    })
  });
}

async function flushMicrotasks() {
  await act(async () => {
    for (let index = 0; index < 8; index += 1) await Promise.resolve();
  });
}

function renderLogin(overrides: { initialError?: boolean; resetDone?: boolean; verified?: boolean } = {}) {
  return render(
    <AuthExperience variant="signin">
      <LoginForm
        initialError={overrides.initialError ?? false}
        resetDone={overrides.resetDone ?? false}
        verified={overrides.verified ?? false}
      />
    </AuthExperience>
  );
}

function fillLogin() {
  fireEvent.change(screen.getByLabelText("Email"), {
    target: { value: "researcher@example.com" }
  });
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: "correct-horse-battery" }
  });
}

beforeEach(() => {
  reducedMotion = false;
  matchMediaThrows = false;
  installMatchMedia();
  routerReplace.mockReset();
  routerPush.mockReset();
  routerRefresh.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  document.documentElement.dir = "ltr";
  window.history.replaceState(null, "", "/");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.documentElement.dir = "ltr";
  window.history.replaceState(null, "", "/");
});

describe("auth experience visual identity", () => {
  it("shares the ResearchFlow threshold identity across sign in and sign up", () => {
    const signin = renderLogin();
    const signinRoot = screen.getByTestId("auth-experience");
    expect(signinRoot.getAttribute("data-auth-variant")).toBe("signin");
    expect(screen.getByText("ResearchFlow")).toBeTruthy();
    expect(screen.getByText("Return to your research world")).toBeTruthy();
    const signinSvg = signinRoot.querySelector("svg[data-auth-threshold]");
    expect(signinSvg?.getAttribute("data-auth-threshold")).toBe("signin");
    expect(signinRoot.querySelector(".rf-auth-open-doors")).toBeTruthy();
    expect(signinRoot.querySelector(".rf-auth-unfolding-star")).toBeNull();
    expect(signinRoot.querySelector(".rf-auth-ascending-path")).toBeNull();
    signin.unmount();

    const signup = render(
      <AuthExperience variant="signup">
        <SignupForm />
      </AuthExperience>
    );
    const signupRoot = screen.getByTestId("auth-experience");
    expect(signupRoot.getAttribute("data-auth-variant")).toBe("signup");
    expect(screen.getByText("ResearchFlow")).toBeTruthy();
    expect(screen.getByText("A new chapter begins at the threshold")).toBeTruthy();
    const signupSvg = signupRoot.querySelector("svg[data-auth-threshold]");
    expect(signupSvg?.getAttribute("data-auth-threshold")).toBe("signup");
    expect(signupRoot.querySelector(".rf-auth-unfolding-star")).toBeTruthy();
    expect(signupRoot.querySelector(".rf-auth-ascending-path")).toBeTruthy();
    expect(signupRoot.querySelector(".rf-auth-open-doors")).toBeNull();
    expect(screen.getByRole("heading", { name: "Create your ResearchFlow account" })).toBeTruthy();
    signup.unmount();
  });

  it("marks decorative threshold art as hidden while keeping brand text readable", () => {
    renderLogin();
    const svg = screen.getByTestId("auth-experience").querySelector("svg[data-auth-threshold]");
    expect(svg?.getAttribute("aria-hidden")).toBe("true");
    expect(svg?.getAttribute("focusable")).toBe("false");
    expect(screen.getByText("ResearchFlow").tagName).toBe("P");
  });

  it("keeps the RTL document direction and directional arrow class", () => {
    document.documentElement.dir = "rtl";
    renderLogin();
    expect(document.documentElement.dir).toBe("rtl");
    const altLink = screen.getByRole("link", { name: /Create an account/ });
    expect(altLink.querySelector(".rf-directional")).toBeTruthy();
    expect(screen.getByLabelText("Email")).toBeTruthy();
    expect(screen.getByLabelText("Password")).toBeTruthy();
  });
});

describe("sign-in form accessibility and progressive enhancement", () => {
  it("exposes labelled controls, password visibility toggle and native fallback attributes", () => {
    renderLogin();
    const form = screen.getByTestId("login-form").querySelector("form");
    expect(form?.getAttribute("method")).toBe("post");
    expect(form?.getAttribute("action")).toBe("/api/auth/login");

    const email = screen.getByLabelText("Email");
    expect(email.getAttribute("name")).toBe("email");
    expect(email.getAttribute("type")).toBe("email");
    expect(email.getAttribute("placeholder")).toBe("Email");
    expect(email.hasAttribute("required")).toBe(true);

    const password = screen.getByLabelText("Password");
    expect(password.getAttribute("name")).toBe("password");
    expect(password.getAttribute("type")).toBe("password");
    expect(password.getAttribute("placeholder")).toBe("Password");

    const toggle = screen.getByRole("button", { name: "Show password" });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle);
    expect(screen.getByLabelText("Password").getAttribute("type")).toBe("text");
    expect(screen.getByRole("button", { name: "Hide password" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Hide password" }));
    expect(screen.getByLabelText("Password").getAttribute("type")).toBe("password");

    expect(screen.getByRole("link", { name: "Forgot your password?" }).getAttribute("href")).toBe(
      "/forgot-password"
    );
    expect(screen.getByRole("link", { name: /Create an account/ }).getAttribute("href")).toBe(
      "/signup"
    );
    expect(screen.getByRole("button", { name: /Sign in/ })).toBeTruthy();
  });

  it("renders server status and error notices with live semantics", () => {
    renderLogin({ initialError: true, resetDone: true, verified: true });
    expect(screen.getByRole("alert").textContent).toContain("Incorrect email or password");
    expect(screen.getAllByRole("status").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Password updated. Sign in with your new password.")).toBeTruthy();
    expect(screen.getByText("Email verified")).toBeTruthy();
  });

  it("shows a localized error and preserves the failure URL without navigating", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      url: "http://localhost/login?error=invalid"
    });
    renderLogin();
    fillLogin();
    fireEvent.click(screen.getByRole("button", { name: /Sign in/ }));
    await flushMicrotasks();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Incorrect email or password");
    expect(routerReplace).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe("/login");
    expect(window.location.search).toBe("?error=invalid");
    expect(screen.getByLabelText("Email").getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByLabelText("Password").getAttribute("aria-invalid")).toBe("true");
  });

  it("shows the localized rate-limit message for HTTP 429 without navigating", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 429,
      url: "http://localhost/api/auth/login"
    });
    renderLogin();
    fillLogin();
    fireEvent.click(screen.getByRole("button", { name: /Sign in/ }));
    await flushMicrotasks();
    expect((await screen.findByRole("alert")).textContent).toContain("Too many attempts");
    expect(routerReplace).not.toHaveBeenCalled();
  });

  it("plays the threshold success phase only after confirmed success, then navigates", async () => {
    vi.useFakeTimers();
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      url: "http://localhost/today"
    });
    renderLogin();
    const root = screen.getByTestId("auth-experience");
    fillLogin();
    fireEvent.click(screen.getByRole("button", { name: /Sign in/ }));
    await flushMicrotasks();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(root.getAttribute("data-auth-phase")).toBe("granted");
    expect(routerReplace).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(519);
      await Promise.resolve();
    });
    expect(routerReplace).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(1);
      await Promise.resolve();
    });
    expect(routerReplace).toHaveBeenCalledWith("/today");
    expect(routerRefresh).not.toHaveBeenCalled();
  });

  it("never navigates when the request fails", async () => {
    fetchMock.mockRejectedValue(new Error("network down"));
    renderLogin();
    fillLogin();
    fireEvent.click(screen.getByRole("button", { name: /Sign in/ }));
    await flushMicrotasks();
    expect((await screen.findByRole("alert")).textContent).toContain("Incorrect email or password");
    expect(routerReplace).not.toHaveBeenCalled();
    expect(screen.getByTestId("auth-experience").getAttribute("data-auth-phase")).toBe("arrival");
  });

  it("navigates immediately under reduced motion", async () => {
    reducedMotion = true;
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      url: "http://localhost/today"
    });
    renderLogin();
    fillLogin();
    fireEvent.click(screen.getByRole("button", { name: /Sign in/ }));
    await waitFor(() => expect(routerReplace).toHaveBeenCalledWith("/today"));
    expect(screen.getByTestId("auth-experience").getAttribute("data-auth-phase")).toBe("granted");
  });

  it("still navigates if the presentation motion API fails", async () => {
    matchMediaThrows = true;
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      url: "http://localhost/today"
    });
    renderLogin();
    fillLogin();
    fireEvent.click(screen.getByRole("button", { name: /Sign in/ }));
    await waitFor(() => expect(routerReplace).toHaveBeenCalledWith("/today"));
    expect(screen.getByTestId("auth-experience").getAttribute("data-auth-phase")).toBe("granted");
  });
});

describe("sign-up form", () => {
  it("preserves the registration fields, ids, locale options and localized copy", () => {
    render(
      <AuthExperience variant="signup">
        <SignupForm />
      </AuthExperience>
    );
    expect(screen.getByLabelText("Name").id).toBe("signup-name");
    expect(screen.getByLabelText("Email").id).toBe("signup-email");
    expect(screen.getByLabelText("Password").id).toBe("signup-password");
    expect(screen.getByLabelText("Preferred language").id).toBe("signup-locale");
    const select = screen.getByLabelText("Preferred language") as HTMLSelectElement;
    expect(select.value).toBe("en");
    expect([...select.options].map((option) => option.value)).toEqual([
      "zh",
      "en",
      "fa",
      "ar",
      "fr",
      "de"
    ]);
    expect(screen.getByText("At least 8 characters.")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Sign in/ }).getAttribute("href")).toBe("/login");
  });

  it("waits for confirmed signup success, plays the threshold phase, then reaches verification", async () => {
    vi.useFakeTimers();
    let resolveFetch: ((value: unknown) => void) | undefined;
    fetchMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        })
    );
    render(
      <AuthExperience variant="signup">
        <SignupForm />
      </AuthExperience>
    );
    const root = screen.getByTestId("auth-experience");
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Ada Lovelace" } });
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "ada@example.com" }
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "analytical-engine" }
    });
    fireEvent.click(screen.getByRole("button", { name: /Create account/ }));
    await flushMicrotasks();
    expect(routerPush).not.toHaveBeenCalled();
    expect(root.getAttribute("data-auth-phase")).toBe("arrival");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse((fetchMock.mock.calls[0]?.[1] as { body: string }).body) as Record<
      string,
      unknown
    >;
    expect(body).toMatchObject({
      name: "Ada Lovelace",
      email: "ada@example.com",
      password: "analytical-engine",
      locale: "en"
    });
    await act(async () => {
      resolveFetch?.({
        ok: true,
        status: 202,
        json: async () => ({ status: "accepted", verificationRequired: true })
      });
      await Promise.resolve();
    });
    await flushMicrotasks();
    expect(root.getAttribute("data-auth-phase")).toBe("granted");
    expect(routerPush).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(520);
      await Promise.resolve();
    });
    expect(routerPush).toHaveBeenCalledWith("/verify-email");
    expect(routerRefresh).toHaveBeenCalledTimes(1);
  });

  it("shows a localized rate-limit error without navigating", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 429,
      json: async () => ({ error: "Too many registration attempts. Try again later." })
    });
    render(
      <AuthExperience variant="signup">
        <SignupForm />
      </AuthExperience>
    );
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Ada Lovelace" } });
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "ada@example.com" }
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "analytical-engine" }
    });
    fireEvent.click(screen.getByRole("button", { name: /Create account/ }));
    await flushMicrotasks();
    expect((await screen.findByRole("alert")).textContent).toContain("Too many attempts");
    expect(routerPush).not.toHaveBeenCalled();
    expect((screen.getByRole("button", { name: /Create account/ }) as HTMLButtonElement).disabled).toBe(false);
  });
});
