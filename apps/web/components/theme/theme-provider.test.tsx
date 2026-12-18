// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("next-intl", async () => {
  const en = (await import("@/messages/en.json")).default as Record<
    string,
    Record<string, string>
  >;
  return {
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

import { ThemeProvider, useTheme } from "./theme-provider";
import { AppearanceSettingsForm } from "@/components/appearance-settings-form";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { ToastContainer, dismissToast, toast } from "@/components/toast";

let systemPrefersLight = true;
const mediaListeners = new Set<() => void>();

function setSystemPreference(light: boolean) {
  systemPrefersLight = light;
  for (const listener of mediaListeners) listener();
}

function Consumer() {
  const { preference, resolvedTheme, setPreference } = useTheme();
  return (
    <div>
      <output data-testid="state">{`${preference}:${resolvedTheme}`}</output>
      <button onClick={() => setPreference("light")} type="button">
        set-light
      </button>
      <button onClick={() => setPreference("dark")} type="button">
        set-dark
      </button>
      <button onClick={() => setPreference("system")} type="button">
        set-system
      </button>
    </div>
  );
}

beforeEach(() => {
  systemPrefersLight = true;
  mediaListeners.clear();
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.removeAttribute("data-theme-preference");
  document.documentElement.style.colorScheme = "";
  document.cookie = "RF_THEME=; max-age=0; path=/";
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      get matches() {
        return query.includes("prefers-color-scheme: light") ? systemPrefersLight : false;
      },
      media: query,
      onchange: null,
      addEventListener: (_event: string, listener: () => void) => mediaListeners.add(listener),
      removeEventListener: (_event: string, listener: () => void) => mediaListeners.delete(listener),
      addListener: (listener: () => void) => mediaListeners.add(listener),
      removeListener: (listener: () => void) => mediaListeners.delete(listener),
      dispatchEvent: () => false
    }))
  });
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" }
      })
    )
  );
});

afterEach(() => {
  cleanup();
  dismissToast(1);
  vi.unstubAllGlobals();
});

describe("ThemeProvider", () => {
  it("resolves System from the OS preference and follows OS changes", async () => {
    render(
      <ThemeProvider initialPreference="system" initialResolvedTheme="dark">
        <Consumer />
      </ThemeProvider>
    );
    await waitFor(() => {
      expect(screen.getByTestId("state").textContent).toBe("system:light");
      expect(document.documentElement.getAttribute("data-theme")).toBe("light");
      expect(document.documentElement.style.colorScheme).toBe("light");
    });

    setSystemPreference(false);
    await waitFor(() => {
      expect(screen.getByTestId("state").textContent).toBe("system:dark");
      expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    });

    setSystemPreference(true);
    await waitFor(() => {
      expect(screen.getByTestId("state").textContent).toBe("system:light");
      expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    });
  });

  it("keeps explicit Light/Dark stable when the OS preference changes", async () => {
    render(
      <ThemeProvider initialPreference="dark" initialResolvedTheme="dark">
        <Consumer />
      </ThemeProvider>
    );
    await waitFor(() => expect(screen.getByTestId("state").textContent).toBe("dark:dark"));
    setSystemPreference(true);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByTestId("state").textContent).toBe("dark:dark");
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
  });

  it("persists explicit choices to the cookie and profile API without reload", async () => {
    render(
      <ThemeProvider initialPreference="system" initialResolvedTheme="dark">
        <Consumer />
      </ThemeProvider>
    );
    await waitFor(() => expect(screen.getByTestId("state").textContent).toBe("system:light"));
    fireEvent.click(screen.getByRole("button", { name: "set-dark" }));
    await waitFor(() => expect(screen.getByTestId("state").textContent).toBe("dark:dark"));
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(document.documentElement.getAttribute("data-theme-preference")).toBe("dark");
    expect(document.cookie).toContain("RF_THEME=dark");
    expect(fetch).toHaveBeenCalledWith(
      "/api/profile",
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({ preferredTheme: "dark" })
      })
    );

    setSystemPreference(false);
    setSystemPreference(true);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByTestId("state").textContent).toBe("dark:dark");

    fireEvent.click(screen.getByRole("button", { name: "set-system" }));
    await waitFor(() => expect(screen.getByTestId("state").textContent).toBe("system:light"));
    expect(document.cookie).toContain("RF_THEME=system");
    expect(fetch).toHaveBeenLastCalledWith(
      "/api/profile",
      expect.objectContaining({ body: JSON.stringify({ preferredTheme: null }) })
    );
  });
});

describe("AppearanceSettingsForm", () => {
  it("exposes one accessible radiogroup with Light, Dark and System and updates immediately", async () => {
    render(
      <ThemeProvider initialPreference="system" initialResolvedTheme="dark">
        <AppearanceSettingsForm />
      </ThemeProvider>
    );
    const group = screen.getByRole("radiogroup", { name: "Appearance" });
    expect(group).toBeTruthy();
    const system = screen.getByTestId("appearance-option-system") as HTMLInputElement;
    const light = screen.getByTestId("appearance-option-light") as HTMLInputElement;
    const dark = screen.getByTestId("appearance-option-dark") as HTMLInputElement;
    expect(system.checked).toBe(true);
    expect(light.checked).toBe(false);
    expect(dark.checked).toBe(false);
    await waitFor(() =>
      expect(screen.getByTestId("appearance-current").textContent).toContain("Light")
    );

    fireEvent.click(light);
    await waitFor(() => expect(light.checked).toBe(true));
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(screen.getByTestId("appearance-current").textContent).toContain("Light");

    fireEvent.click(dark);
    await waitFor(() => expect(dark.checked).toBe(true));
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(screen.getByTestId("appearance-current").textContent).toContain("Dark");

    fireEvent.click(system);
    await waitFor(() => expect(system.checked).toBe(true));
    expect(screen.getByTestId("appearance-current").textContent).toContain("Light");
  });
});

describe("representative shared components in both themes", () => {
  for (const theme of ["light", "dark"] as const) {
    it(`renders dialog and toast states with semantic tokens in ${theme}`, async () => {
      const onConfirm = vi.fn();
      const onCancel = vi.fn();
      render(
        <ThemeProvider initialPreference={theme} initialResolvedTheme={theme}>
          <ConfirmDialog
            confirmLabel="Remove"
            message="Remove this resource?"
            onCancel={onCancel}
            onConfirm={onConfirm}
            open
          />
          <ToastContainer />
        </ThemeProvider>
      );
      await waitFor(() =>
        expect(document.documentElement.getAttribute("data-theme")).toBe(theme)
      );
      const dialog = screen.getByRole("alertdialog", { name: "Remove" });
      expect(dialog.className).toContain("bg-white");
      expect(dialog.className).toContain("border-border");
      expect(dialog.className).toContain("shadow-overlay");
      const confirm = screen.getByRole("button", { name: "Remove" });
      expect(confirm.className).toContain("bg-danger");
      expect(confirm.className).toContain("text-white");
      expect(confirm.className).not.toMatch(/#[0-9a-f]{3,8}/i);

      toast.success("Saved in theme");
      const status = await screen.findByRole("status");
      expect(status.className).toContain("bg-success-surface");
      expect(status.className).toContain("text-success");
      expect(status.className).not.toMatch(/#[0-9a-f]{3,8}/i);
    });
  }
});
