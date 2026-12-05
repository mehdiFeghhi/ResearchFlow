// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const { localeRef, refreshMock, toastSuccess, toastError, fetchMock } = vi.hoisted(() => ({
  localeRef: { value: "en" as "en" | "zh" },
  refreshMock: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  fetchMock: vi.fn()
}));

vi.mock("next-intl", async () => {
  const en = (await import("@/messages/en.json")).default as Record<
    string,
    Record<string, string>
  >;
  const zh = (await import("@/messages/zh.json")).default as Record<
    string,
    Record<string, string>
  >;
  return {
    useTranslations:
      (namespace?: string) =>
      (key: string, values?: Record<string, unknown>): string => {
        const dict = localeRef.value === "zh" ? zh : en;
        let text = dict[namespace ?? ""]?.[key] ?? key;
        if (values) {
          for (const [name, value] of Object.entries(values)) {
            text = text.split(`{${name}}`).join(String(value));
          }
        }
        return text;
      }
  };
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: refreshMock })
}));

vi.mock("./toast", () => ({
  toast: { success: toastSuccess, error: toastError }
}));

import { LibraryRemoveButton } from "./library-remove-button";

beforeEach(() => {
  localeRef.value = "en";
  vi.clearAllMocks();
  fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderButton(title = "Attention Is All You Need") {
  return render(
    <LibraryRemoveButton workspaceId="ws-1" resourceId="res-1" title={title} />
  );
}

describe("LibraryRemoveButton", () => {
  it("shows a localized remove action scoped to the current Library", () => {
    renderButton();
    const button = screen.getByTestId("library-remove-button");
    expect(button.textContent).toBe("Remove from Library");
    expect(button.getAttribute("aria-label")).toBe(
      "Remove Attention Is All You Need from this Library"
    );
  });

  it("does not call the API until the user confirms, and explains the scope first", () => {
    renderButton();
    fireEvent.click(screen.getByTestId("library-remove-button"));

    expect(fetchMock).not.toHaveBeenCalled();
    const dialog = screen.getByRole("alertdialog");
    expect(dialog.textContent).toContain("Remove \"Attention Is All You Need\" from this Library?");
    expect(dialog.textContent).toContain("hidden from the default Library list");
    expect(dialog.textContent).toContain("does not delete the document from ResearchFlow");
  });

  it("sends a confirmed remove request and refreshes the Library on success", async () => {
    renderButton();
    fireEvent.click(screen.getByTestId("library-remove-button"));
    fireEvent.click(screen.getByRole("button", { name: "Remove from Library" }));

    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith(
      "Removed from this Library. You can restore it from the Archived shelf."
    ));
    expect(fetchMock).toHaveBeenCalledWith("/api/w/ws-1/library/res-1", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "remove", confirm: true })
    });
    expect(refreshMock).toHaveBeenCalledTimes(1);
    expect(toastError).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("keeps the row and reports a failure without refreshing when the API rejects", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: "Library resource not found" }), { status: 404 })
    );
    renderButton();
    fireEvent.click(screen.getByTestId("library-remove-button"));
    fireEvent.click(screen.getByRole("button", { name: "Remove from Library" }));

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "Could not remove the document from this Library."
      )
    );
    expect(refreshMock).not.toHaveBeenCalled();
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it("cancels without calling the API", () => {
    renderButton();
    fireEvent.click(screen.getByTestId("library-remove-button"));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("renders the Chinese confirmation copy when the locale is zh", () => {
    localeRef.value = "zh";
    renderButton();

    const button = screen.getByTestId("library-remove-button");
    expect(button.textContent).toBe("从文库移除");
    fireEvent.click(button);
    const dialog = screen.getByRole("alertdialog");
    expect(dialog.textContent).toContain("从本文库移除“Attention Is All You Need”？");
    expect(dialog.textContent).toContain("不会从 ResearchFlow 或存储中删除该文档");
  });
});
