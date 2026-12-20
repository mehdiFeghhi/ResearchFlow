import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { config, proxy } from "../../proxy";

function apiRequest(
  pathname: string,
  headers: Record<string, string>,
  method = "POST"
): NextRequest {
  return new NextRequest(`http://localhost${pathname}`, { method, headers });
}

describe("proxy declared request-body limits", () => {
  it("rejects a declared oversized auth JSON body with 413", () => {
    const response = proxy(
      apiRequest("/api/auth/signup", {
        "content-type": "application/json",
        "content-length": String(17 * 1024)
      })
    );
    expect(response.status).toBe(413);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("rejects a declared oversized login form with 413", () => {
    const response = proxy(
      apiRequest("/api/auth/login", {
        "content-type": "application/x-www-form-urlencoded",
        "content-length": "20000"
      })
    );
    expect(response.status).toBe(413);
  });

  it("rejects a malformed Content-Length with 400", () => {
    const response = proxy(
      apiRequest("/api/auth/signup", {
        "content-type": "application/json",
        "content-length": "not-a-number"
      })
    );
    expect(response.status).toBe(400);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("allows a chunked request without Content-Length through the edge", () => {
    const response = proxy(
      apiRequest("/api/auth/signup", { "content-type": "application/json" })
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("x-request-id")).toBeTruthy();
  });

  it("uses the upload limit for multipart PDF routes and a small limit for URL JSON", () => {
    const upload = proxy(
      apiRequest("/api/papers", {
        "content-type": "multipart/form-data; boundary=x",
        "content-length": String(40 * 1024 * 1024)
      })
    );
    expect(upload.status).toBe(200);

    const oversizedUpload = proxy(
      apiRequest("/api/w/ws-1/files", {
        "content-type": "multipart/form-data; boundary=x",
        "content-length": String(52 * 1024 * 1024)
      })
    );
    expect(oversizedUpload.status).toBe(413);

    const urlJson = proxy(
      apiRequest("/api/papers", {
        "content-type": "application/json",
        "content-length": String(70 * 1024)
      })
    );
    expect(urlJson.status).toBe(413);
  });


  it("excludes /api routes from the proxy matcher and keeps CSP on pages", () => {
    expect(config.matcher[0]).toContain("api/");
    const response = proxy(
      new NextRequest("http://localhost/login", { method: "GET" })
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-security-policy")).toContain("default-src 'self'");
    expect(response.headers.get("x-request-id")).toBeTruthy();
  });
});
