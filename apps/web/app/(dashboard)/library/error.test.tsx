import { describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next-intl", () => ({
  useTranslations: (namespace?: string) => (key: string) =>
    namespace ? `${namespace}.${key}` : key
}));

import LibraryError from "./error";

describe("L1a-05 Library error state", () => {
  it("renders an alert with a retry action", () => {
    const html = renderToStaticMarkup(
      <LibraryError error={new Error("catalog failed")} reset={() => undefined} />
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain("library.errorTitle");
    expect(html).toContain("library.errorBody");
    expect(html).toContain("library.retry");
    expect(html).toContain("<button");
  });
});
