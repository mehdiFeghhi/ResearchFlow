# AUD-04 — S3 Healthcheck Provider Compatibility Remediation

**Status:** PASS (code remediation and regression coverage complete; redirect and IPv6 review findings F-01/F-03/F-07 closed; live AWS S3/MinIO target verification remains an operator/target-environment condition)
**Finding:** `deploy/scripts/healthcheck.py` assumed every configured S3 endpoint implemented the MinIO-specific `/minio/health/ready` endpoint, causing false failures for AWS S3 and other S3-compatible services (reproduced with Moto returning HTTP 404).
**Base commit:** `1eaa89b118c5b918446b7a8c80dec7d4f8ae57c9`
**Branch:** `fix/p0-release-blockers`

---

## 1. Root cause

`deploy/scripts/healthcheck.py` unconditionally called:

```python
http_json(f"{env.get('S3_ENDPOINT', 'http://127.0.0.1:9000')}/minio/health/ready")
```

and required HTTP 200 for the `minio` check. MinIO implements that endpoint; AWS S3, Moto and many S3-compatible services return 404. The probe also ignored `S3_BUCKET`, `S3_REGION`, `S3_FORCE_PATH_STYLE` and the application credentials, and defaulted to localhost when `S3_ENDPOINT` was unset.

## 2. Implementation

`deploy/scripts/healthcheck.py` now performs a **generic, authenticated, bucket-scoped S3 `HeadBucket`** using AWS Signature Version 4:

- Uses the same `S3_*` configuration as the application: `S3_ENDPOINT`, `S3_REGION` (default `us-east-1`), `S3_BUCKET` (default `paper-pdfs`), `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE` (default `true`).
- Supports both path-style (`HEAD /<bucket>`) and virtual-hosted-style (`Host: <bucket>.<host>`) requests; rejects invalid endpoints and endpoints with embedded credentials. Malformed endpoint URLs, including malformed IPv6 literals such as `http://[::1`, are converted to a structured `HealthcheckConfigError` (reported as a `misconfigured` `s3` check) instead of raising an uncaught `ValueError` traceback. IPv6 endpoint literals use bracketed path-style addressing (`Host: [::1]:9000`); virtual-hosted style with an IPv6 literal is rejected with an explicit configuration error (`S3_FORCE_PATH_STYLE=true` is required) rather than constructing an invalid URL.
- Never follows HTTP redirects. Both the S3 probe and `http_json` probes (including Qdrant API-key requests) use a no-redirect `urllib` opener, so the original method is preserved, `Authorization`/API-key headers are never forwarded to a `Location` target, and a redirected 200 cannot be reported as healthy.
- Sends a signed `HEAD` request with bounded socket timeout (`--s3-timeout`, default 5 s), `x-amz-content-sha256` of the empty payload, `x-amz-date` and SigV4 `Authorization`.
- Requires no MinIO root/global credentials; it uses the same bucket-scoped application identity as the app. The bucket policy must allow the bucket-scoped `HeadBucket` operation (the existing provisioning policy grants bucket-level `ListBucket`, which AWS/MinIO accept for `HeadBucket`).
- Never logs or returns credentials, signed request URLs or `Authorization` headers; output contains only HTTP status/category and safe detail.
- Classifies failures with a `category` field and distinct safe details:
  - `healthy` — HTTP 200;
  - `bucket-missing` — HTTP 404 (bucket missing or non-S3 endpoint);
  - `auth` — HTTP 401/403 (invalid credentials or access denied);
  - `misconfigured` — HTTP 301/302/303/307/308 (wrong region/endpoint or redirect; redirects are not followed and include sanitized `x-amz-bucket-region` when present) or HTTP 400; invalid/incomplete configuration including virtual-hosted IPv6 endpoints;
  - `unavailable` — HTTP 5xx, unreachable endpoint;
  - `timeout` — bounded connect/read timeout;
  - `disabled` — optional probe not enabled.
- Exit codes: `0` all required checks pass; `1` one or more required checks failed (JSON names them); `2` invocation/configuration error such as missing env file.

### MinIO-specific readiness is explicit and opt-in

- The generic check is named `s3` and never calls `/minio/health/ready`.
- A `minio-readiness` check is reported as `ok: true, required: false, detail: "disabled (generic S3 HeadBucket check is authoritative)"` unless explicitly enabled with `--minio-readiness` or `MINIO_HEALTHCHECK=true`.
- When enabled, it probes `${S3_ENDPOINT}/minio/health/ready` (or `MINIO_HEALTHCHECK_URL` if set) and becomes required. This preserves MinIO-specific readiness for operators who want it without breaking generic S3 endpoints.
- Docker Compose's `minio` service healthcheck still uses `curl -f http://localhost:9000/minio/health/ready`; that is appropriate because that container is MinIO itself. The `app` Compose healthcheck uses `/api/health`; `healthcheck.py` is the host/operator probe. No Compose startup dependency was changed.

### Supported backend behavior

| Backend | Generic `s3` probe | Optional `minio-readiness` |
|---|---|---|
| AWS S3 | Signed `HeadBucket` against configured endpoint/region/path-style; 200 healthy, 403 auth/access, 404 bucket missing, 301 region hint | Disabled by default; not applicable |
| MinIO | Signed `HeadBucket` path-style/virtual-hosted; 200 healthy | Opt-in `/minio/health/ready` |
| Moto | Signed `HeadBucket` path-style; 200 healthy, 404 missing bucket | Not implemented (404 unless explicitly enabled, which fails as expected) |
| Other S3-compatible | Signed `HeadBucket`; classified by HTTP status | Disabled by default |

## 3. Regression tests

`deploy/scripts/test_healthcheck.py` (stdlib `unittest`, deterministic local HTTP servers; no AWS claim):

- SigV4 path-style request shape, credential scope/region, host, path, payload hash, timestamp, plus known-answer signature vectors independently computed with botocore 1.45.5 (path-style and virtual-hosted).
- Virtual-hosted style and region configuration; IPv4/DNS signing behavior preserved.
- Path-style IPv6 endpoints use bracketed Host/canonical host and match known-answer signatures; virtual-hosted IPv6 configuration is rejected explicitly.
- Redirect regression: 301/302/303/307/308 with cross-origin `Location` classify as `misconfigured`, preserve the original request method, do not contact the redirect target, and forward no `Authorization` header; the same no-redirect/no-API-key-forwarding check covers `http_json` and the Qdrant probe.
- Healthy AWS-compatible response; healthy MinIO/Moto-style response with no `/minio/health/ready` request.
- Missing bucket (404 → `bucket-missing`).
- Invalid credentials/access denied (401/403 → `auth`).
- Service unavailable (503 → `unavailable`), connection refused (unavailable, redacted).
- Timeout (slow server with short timeout → `timeout`).
- Endpoint misconfiguration (wrong region 301 with bucket-region hint; 400; invalid URL including malformed IPv6 literal; embedded credentials; incomplete config).
- Credential redaction in output and details (access key, signing value, Authorization, signature absent); env-file parsing tested with non-sensitive configuration and `main` credential redaction tested with in-memory environment patching (no credential-like fixture written to disk).
- Exit codes 0 / 1 / 2 via `main` with local HTTP servers.
- MinIO readiness disabled by default and explicit opt-in behavior.
- Blob-only deployment does not require S3.
- Moto 5.2.7 compatibility run (healthy bucket 200 / missing bucket 404); note Moto does not enforce credential validation, so auth classification is covered by deterministic HTTP-server tests.

## 4. Verification evidence

| Check | Command | Result |
|---|---|---|
| Deployment/Python test suite | `python3 -m unittest discover -s deploy/scripts -p 'test_*.py' -v` | **33 tests passed** (includes 23 healthcheck tests, including redirect/IPv6/known-answer cases; existing backup/restore/image-policy tests pass) |
| Live production server + Moto 5.2.7 | `python3 deploy/scripts/healthcheck.py --env-file … --app-url http://127.0.0.1:3100 --skip-systemd` | **exit 0**, `ok: true`, `failures: []`, `s3: HTTP 200 HeadBucket (healthy)`, `minio-readiness: disabled` |
| Explicit MinIO readiness against Moto | same + `--minio-readiness` | **exit 1**, `failures: ["minio-readiness"]`, `s3` still healthy; Moto returns 404 for MinIO-only endpoint |
| Moto probe run | `evidence/healthcheck-moto-run.txt` | healthy bucket → `healthy`; missing bucket → `bucket-missing` |
| Python syntax | `python3 -m py_compile deploy/scripts/healthcheck.py deploy/scripts/test_healthcheck.py` | **exit 0** |

Evidence files: `evidence/python-unittest.txt`, `evidence/healthcheck-live-generic.json`, `evidence/healthcheck-live-minio-enabled.json`, `evidence/healthcheck-moto-run.txt`, `evidence/typecheck-and-compile.txt`.

## 5. Residual limitations / unverified conditions

- **No live AWS S3 production verification** was performed (no target credentials/infrastructure). The generic probe is verified against deterministic AWS-compatible HTTP responses and Moto; the operator must run `healthcheck.py` against the real target AWS/MinIO endpoint before production acceptance.
- **No live MinIO/Docker Compose run in this environment** (Docker unavailable locally). The generic probe's MinIO/Moto-style path is covered by tests and the Moto run; Compose `minio` and `app` healthchecks were left unchanged; CI Deployment smoke remains authoritative for Compose first-use.
- **Stdlib SigV4 implementation:** `healthcheck.py` is intentionally stdlib-only (the deployed script and CI Python job have no Python AWS SDK dependency), so it implements the SigV4 `HeadBucket` request directly instead of importing boto3. It respects the same `S3_*` variables as the application's `@aws-sdk/client-s3` `HeadBucketCommand`; it is not a second configuration path.
- **Credentials:** a bucket-scoped identity with `HeadBucket`/`ListBucket` permission is required; root/global credentials are not required and must not be used. AWS S3 may return 403 for `HeadBucket` when the identity lacks bucket-level `ListBucket` even if object access exists; grant the appropriate bucket-scoped permission.
- **Timeout scope:** Python's `urllib` timeout bounds socket operations; DNS resolution can still be subject to OS resolver timeouts. The probe does not read response bodies (HEAD only). Redirects are never followed: a 3xx response is classified as `misconfigured` without contacting the `Location` target. Virtual-hosted-style requests are not supported for IPv6 endpoint literals; use path-style addressing (`S3_FORCE_PATH_STYLE=true`).
