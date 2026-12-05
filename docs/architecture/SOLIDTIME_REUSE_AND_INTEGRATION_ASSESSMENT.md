# Solidtime Reuse and Integration Assessment

**Status:** Audit complete — design recommendation only, no implementation.
**Audit date:** 2026-12-01 (UTC).
**ResearchFlow repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**ResearchFlow branch / HEAD:** `feat/llm-api-key-encryption` / `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd`
**Upstream repository:** <https://github.com/solidtime-io/solidtime>
**Inspected upstream commit:** `ec74a1d841c7c0016aa20391ff02ea97560adb1d`
**Upstream commit date:** 2026-11-26T12:18:40-06:00
**Upstream default branch:** `main`
**Inspection method:** shallow clone (`git clone --depth 1 --single-branch`) into `/tmp/opencode/solidtime`; static source, migration, schema-dump and test inspection. No dependencies were installed, no upstream tests were executed, and no ResearchFlow source was modified other than this report.

> **Scope warning.** This is an audit and planning document. It does not authorise code extraction. Any actual copying of AGPL code must follow the provenance and legal-review steps in §8. The proposed Prisma model in §6 is a design proposal, not a migration.

---

## 1. Executive summary

### 1.1 Decision being assessed

ResearchFlow will implement a **native Time Tracking module** inside its existing Next.js 15 / React 19 / TypeScript / Prisma 6 / PostgreSQL architecture. Solidtime is a **reference implementation and possible source of small, individually-reviewed extractions** — not a product to deploy alongside ResearchFlow and not a second time-tracking product to maintain.

### 1.2 What the source inspection actually found

1. **Solidtime is a Laravel/PHP application, not a Next.js/TypeScript application.** It runs on PHP 8.3, Laravel 13, PostgreSQL 15, Laravel Passport, Inertia.js, Vue 3, Pinia, TanStack Vue Query/Table, Filament 5 and a Vite build. There is no React, Prisma, Next.js App Router or ResearchFlow-compatible backend. Whole-component reuse is therefore not possible.
2. **The time-tracking domain itself is small and well documented by its tests.** The meaningful domain ideas are: a `TimeEntry` row with `start` and nullable `end`; a running timer represented by `end IS NULL`; one running entry per user enforced by an application cache lock; optional project/task/tag links; and SQL aggregation for reports. These are useful **behavioural specifications**, not extractable PHP/JavaScript components.
3. **Solidtime's concurrency guarantees are weaker than ResearchFlow needs.** The only active-timer guard is `Cache::lock('time-entries:running:'.$user_id, 10)` in `TimeEntryController@store` (`solidtime/app/Http/Controllers/Api/V1/TimeEntryController.php:618-626`). The default cache driver is `file` (`solidtime/.env.example:36`; `solidtime/config/cache.php:20`), which is not a shared lock across multiple application instances. There is no database unique constraint on `(user_id) WHERE end IS NULL`; the migration only adds a **non-unique** partial index (`solidtime/database/migrations/2026_08_24_000001_add_application_query_indexes.php:73`). `UserTimeEntryController@myActive` even logs a warning when it finds more than one active entry (`solidtime/app/Http/Controllers/Api/V1/UserTimeEntryController.php:34-38`).
4. **Solidtime does not enforce overlap or time-order at the database level.** Overlap is an opt-in organisation setting checked in application code (`TimeEntryController.php:66-101`; `solidtime/database/migrations/2025_10_02_000001_add_prevent_overlapping_time_entries_to_organizations_table.php:16-18`), with no transaction, row lock or exclusion constraint. The schema dump has no `CHECK (end >= start)` and no exclusion constraint on `time_entries` (`solidtime/database/schema/pgsql_test-schema.sql:436-453`). A correction command exists specifically to delete legacy `end < start` rows (`solidtime/app/Console/Commands/Correction/CorrectionDeleteTimeEntriesWithEndBeforeStartCommand.php:35-70`).
5. **Timer state is persistent and crash-safe in the narrow sense.** The running timer is a database row with `end = NULL`; a page reload re-fetches it via `GET /v1/users/me/time-entries/active` (`UserTimeEntryController.php:24-47`; browser reload is covered by `solidtime/e2e/timetracker.spec.ts`). A scheduled command emails users whose entry has been running more than eight hours (`solidtime/app/Console/Commands/TimeEntry/TimeEntrySendStillRunningMailsCommand.php:35-80`). It does **not** auto-stop or repair stale entries.
6. **Deletion is hard deletion, not restoration.** `TimeEntryController@destroy` calls `$timeEntry->delete()` (`TimeEntryController.php:899-922`); no `SoftDeletes` trait exists in `solidtime/app/Models`; there is no restore route or endpoint. The `owen-it/laravel-auditing` table records a deleted event, but it is not exposed as a restore workflow (`solidtime/app/Models/Concerns/CustomAuditable.php:33-110`).
7. **Reporting is the most reusable design material.** `TimeEntryAggregationService` implements day/week/month/year and user/project/task/client/billable/description/tag grouping, two-level grouping, gap filling and timezone-aware SQL (`solidtime/app/Service/TimeEntryAggregationService.php:48-231`, `:414-492`, `:498-538`, `:543-576`). The timezone conversion uses PostgreSQL `AT TIME ZONE` per row, so DST inside the queried range is respected (`solidtime/app/Service/TimezoneService.php:331-359`). This is a good model for ResearchFlow, but the PHP/Eloquent implementation must be rewritten.
8. **Authorization is an organisation-role permission system that must not be imported.** Solidtime's `PermissionStore` hard-codes `owner/admin/manager/employee/placeholder` permissions (`solidtime/app/Service/PermissionStore.php:18-273`), and `CheckOrganizationMember` checks organisation membership (`solidtime/app/Http/Middleware/CheckOrganizationMember.php:28-45`). ResearchFlow already has `Workspace`, `WorkspaceMembership`, `getWorkspaceContext()` and `resolveApiWorkspace()`; those remain authoritative. Solidtime's `Organization`, `Member`, `ProjectMember`, `Client` and `Role` concepts must not be copied.
9. **The frontend is entirely Vue/Inertia.** Timer, timesheet, reporting and project/task pickers are Vue single-file components with Pinia and TanStack Vue Query. They are excellent UX references but cannot be dropped into React. The only near-extractable assets are framework-agnostic TypeScript algorithms such as `cellMath.ts` and `breakPlacementMath.ts`, and even those import dayjs-based app settings and need adaptation.
10. **Both projects are AGPL-3.0.** ResearchFlow is AGPL-3.0 (`paper-viewer/README.md:13`, `:218`; `paper-viewer/LICENSE`). Solidtime is `AGPL-3.0-or-later` (`solidtime/composer.json:6`; `solidtime/LICENSE.md`). Reuse is therefore *potentially* licence-compatible, but attribution, modification notices and AGPL §13 source-availability obligations still apply. This audit is not a legal opinion; see §8.

### 1.3 Recommendation in one paragraph

Build the module natively. Use Solidtime as a **reference for domain semantics, timesheet UX and SQL aggregation patterns**, not as a vendored dependency. Improve on Solidtime's weakest points: replace the cache lock with a database partial unique index; replace the application overlap check with a PostgreSQL exclusion constraint (or an equivalent serialised check); store UTC instants plus a timezone snapshot; add soft delete plus an append-only time-entry event log; and enforce workspace-scoped project/task references with composite foreign keys. Plan for roughly **35–55 engineer-days for a production MVP** and **55–75 engineer-days for the full timesheet/reporting experience**, assuming one senior full-stack engineer and no billing/import/PDF scope.

---

## 2. Upstream commit and licence information

### 2.1 Exact upstream identity

| Item | Value |
|---|---|
| Repository | <https://github.com/solidtime-io/solidtime> |
| Inspected commit SHA | `ec74a1d841c7c0016aa20391ff02ea97560adb1d` |
| Commit subject | `fix: update Supercronic to v0.2.51 (#1416)` |
| Author date | 2026-11-26T12:18:40-06:00 |
| Commit date | 2026-11-26T19:18:40+01:00 |
| Branch cloned | `main` |
| Clone depth | 1 (shallow) |
| Local inspection path | `/tmp/opencode/solidtime` |

The SHA is the only upstream state this report describes. Later upstream commits, tags or licence changes are out of scope. Any future extraction must pin this SHA (or a later explicitly reviewed SHA) and record it in the provenance notice.

### 2.2 Licence and copyright

| Item | Evidence |
|---|---|
| Declared licence | `AGPL-3.0-or-later` (`solidtime/composer.json:6`) |
| Licence text | GNU Affero General Public License v3 (`solidtime/LICENSE.md:1-...`) |
| Copyright line in licence appendix | `Copyright (C) 2024 Gregor Vostrak & Constantin Graf` (`solidtime/LICENSE.md:623`) |
| README statement | "GNU Affero General Public License v3.0 (AGPL v3)" (`solidtime/README.md:60-62`) |
| Per-file SPDX headers | None found in `app/`, `resources/`, `database/`, `routes/` or `tests/` (0 matches for `SPDX-License-Identifier`) |
| Contributor CLA | Solidtime requires a Contributor License Agreement (`solidtime/CONTRIBUTING.md:43-47`, `:99-107`) |

Because there are no per-file headers, any copied file must carry an explicit provenance header/notice added by ResearchFlow. The root `LICENSE.md` alone is not sufficient to document which ResearchFlow files contain Solidtime-derived code.

### 2.3 ResearchFlow's own licence

ResearchFlow is also AGPL-3.0:

- `paper-viewer/README.md:13` — AGPL-3.0 badge.
- `paper-viewer/README.md:218` — "If you run a modified version as a network service, the modified source must be made available to its users."
- `paper-viewer/LICENSE` — GNU Affero General Public License v3 text.

This removes the most severe licence conflict: a combined ResearchFlow + Solidtime-derived work would remain under AGPL. It does **not** remove attribution, notice, modification-marking, source-offer, trademark or privacy obligations. See §8.

### 2.4 Dependency licence scan (static, from lockfiles)

No dependencies were installed. Licences were counted from `solidtime/composer.lock` and `solidtime/package-lock.json`:

| Ecosystem | Dominant licences | Copyleft / review items |
|---|---|---|
| PHP (Composer) | 202 MIT; 35 BSD-3-Clause; 3 Apache-2.0; 2 BSD-2-Clause; 1 MIT/Apache-2.0 | 3 `nette/*` packages are dual `BSD-3-Clause / GPL-2.0-only / GPL-3.0-only`; choose BSD-3-Clause if reused |
| JavaScript (npm) | 519 MIT; 36 ISC; 32 Apache-2.0; 10 BSD-2-Clause; 9 BSD-3-Clause; 8 BlueOak-1.0.0; 3 0BSD; 3 MIT-0 | 2 `AGPL-3.0` entries are Solidtime's own internal workspaces `resources/js/packages/api` and `resources/js/packages/ui`; no third-party AGPL found |

There is no evidence in the inspected time-tracking path of a dependency whose licence is incompatible with an AGPL-3.0 application. This is a static lockfile scan, not a legal review and not a full transitive notice audit.

---

## 3. Solidtime architecture overview

### 3.1 Stack

| Layer | Technology | Evidence |
|---|---|---|
| Language/runtime | PHP 8.3 | `solidtime/composer.json:7` |
| Framework | Laravel 13 | `solidtime/composer.json:18` |
| Database | PostgreSQL 15 | `solidtime/docker-compose.yml:46-79`; `.env.example:19` |
| API auth | Laravel Passport (OAuth2 / personal access tokens) | `solidtime/composer.json:23`; `config/auth.php:41-49` |
| Server-side rendering | Inertia.js 3 | `solidtime/composer.json:19` |
| Frontend | Vue 3, Pinia, TanStack Vue Query/Table/Virtual, Tailwind, Radix/Reka, dayjs, Zodios | `solidtime/package.json:27-88` |
| Admin | Filament 5 | `solidtime/composer.json:11` |
| Exports | League CSV, Maatwebsite Excel/PhpSpreadsheet, Gotenberg PDF | `solidtime/composer.json:27`, `:31`, `:17` |
| Jobs/scheduler | Laravel queue + scheduler | `solidtime/app/Console/Kernel.php:15-52` |
| Tests | PHPUnit/Paratest, Vitest/happy-dom, Playwright | `solidtime/phpunit.xml`, `solidtime/vitest.config.ts`, `solidtime/playwright.config.ts` |

### 3.2 Directory and request structure

```text
solidtime/
├── app/
│   ├── Models/                     Eloquent models: TimeEntry, Project, Task, Tag, Report, Member, Organization, User
│   ├── Http/Controllers/Api/V1/    JSON API controllers (TimeEntryController etc.)
│   ├── Http/Requests/V1/           FormRequest validation
│   ├── Http/Resources/V1/          API resources
│   ├── Http/Middleware/            CheckOrganizationMember, CheckOrganizationBlocked, auth
│   ├── Service/                    TimeEntryService, TimeEntryFilter, TimeEntryAggregationService, TimezoneService, exports
│   ├── Jobs/                       RecalculateSpentTimeForProject/Task
│   └── Console/Commands/           still-running mail, corrections
├── database/migrations/            68 timestamped Laravel migrations
├── database/factories/             model factories
├── database/schema/                pgsql_test-schema.sql for test bootstrapping
├── routes/api.php                  104 Route:: declarations
├── resources/js/                   Vue 3 SFCs, Pinia stores, TanStack Vue Query hooks
├── tests/Unit/Endpoint/Api/V1/     endpoint tests, including TimeEntryEndpointTest.php
├── e2e/                            Playwright specs, including timetracker/timesheet/time
└── extensions/                     optional nwidart/laravel-modules extensions
```

A representative request path is:

```text
routes/api.php
  -> middleware auth:api, verified, check-organization-member (solidtime/routes/api.php:40-45)
  -> TimeEntryController@store
       -> TimeEntryStoreRequest validation
       -> permission check (time-entries:create:own / create:all)
       -> Cache::lock for running entry
       -> Eloquent save
       -> RecalculateSpentTimeForProject/Task job dispatch
  -> TimeEntryResource JSON
```

### 3.3 Scale of the inspected codebase

| Metric | Count |
|---|---|
| PHP files under `app/` | 373 |
| Vue files under `resources/js/` | 432 |
| TypeScript files under `resources/js/` | 147 |
| Timestamped migrations | 68 |
| PHPUnit test files | 145 |
| Vitest test files | 16 |
| Playwright specs | 30 |
| API routes | 104 |

This is a mature application, but the time-tracking core is a small fraction of it. Most of the codebase is organisation membership, clients, projects, project members, billing, imports, Filament admin, goals, invoices and UI.

### 3.4 Database and migration strategy

- Laravel timestamped migrations under `solidtime/database/migrations/`, 68 files.
- PostgreSQL with UUID primary keys and `timestamp(0) without time zone` columns.
- `database/schema/pgsql_test-schema.sql` is a schema dump used to bootstrap the test database; production uses `php artisan migrate`.
- Several late migrations add indexes concurrently and use raw PostgreSQL features (`date_bin`, JSONB GIN, partial indexes): e.g. `solidtime/database/migrations/2026_08_24_000001_add_application_query_indexes.php:61-75`.
- There is **no** DB-level exclusion constraint, active-timer unique index, or `end >= start` check on `time_entries`. The schema dump confirms only a primary key and ordinary indexes (`solidtime/database/schema/pgsql_test-schema.sql:436-453`, `:780-784`, `:896-913`).

### 3.5 Domain model summary

| Model | Table | Key relationships |
|---|---|---|
| `User` | `users` | Belongs to many `Organization` through `Member`; owns time entries |
| `Organization` | `organizations` | Tenant root; has many `Member`, `Project`, `Task`, `Tag`, `TimeEntry`, `Report`, `Client`; owner user |
| `Member` | `members` | Pivot-like Eloquent `Pivot` with `organization_id`, `user_id`, `role`, `billable_rate`; has many `TimeEntry`, `ProjectMember`, `Goal` |
| `Project` | `projects` | Belongs to `Organization` and optional `Client`; has many `Task`, `ProjectMember`, `TimeEntry`; `spent_time` computed |
| `Task` | `tasks` | Belongs to `Project` and `Organization`; has many `TimeEntry`; `spent_time` computed |
| `Client` | `clients` | Belongs to `Organization`; has many `Project` |
| `Tag` | `tags` | Belongs to `Organization`; time entries reference tag IDs in a JSONB array |
| `TimeEntry` | `time_entries` | Belongs to `Organization`, `User`, `Member`, optional `Project`, `Task`, `Client`; `tags` JSONB; auditable |
| `Report` | `reports` | Belongs to `Organization`; `properties` JSONB DTO (saved filter set) |
| `ProjectMember` | `project_members` | Project-level membership (not present in ResearchFlow; ADR-005 defers it) |
| `Goal` | `goals` | Member time goals (out of scope for ResearchFlow) |

Key model code:

- `TimeEntry` casts/relations: `solidtime/app/Models/TimeEntry.php:58-114`, `:219-274`.
- `TimeEntry` break restrictions in `booted()`: `solidtime/app/Models/TimeEntry.php:100-117`.
- `TimeEntry::getDuration()`: `solidtime/app/Models/TimeEntry.php:193-196`.
- `Member`: `solidtime/app/Models/Member.php:35-91`.
- `Project`: `solidtime/app/Models/Project.php:45-195`.
- `Task`: `solidtime/app/Models/Task.php:39-161`.
- `Tag`: `solidtime/app/Models/Tag.php:30-65`.
- `Report`: `solidtime/app/Models/Report.php:30-63`.
- `Organization`: `solidtime/app/Models/Organization.php:52-180`.

### 3.6 Core API surface

Relevant routes (`solidtime/routes/api.php:112-136`):

```text
GET    /v1/organizations/{organization}/time-entries
GET    /v1/organizations/{organization}/time-entries/export
GET    /v1/organizations/{organization}/time-entries/aggregate
GET    /v1/organizations/{organization}/time-entries/aggregate/export
POST   /v1/organizations/{organization}/time-entries
PUT    /v1/organizations/{organization}/time-entries/{timeEntry}
PATCH  /v1/organizations/{organization}/time-entries
DELETE /v1/organizations/{organization}/time-entries/{timeEntry}
DELETE /v1/organizations/{organization}/time-entries
GET    /v1/users/me/time-entries/active
GET    /v1/organizations/{organization}/reports
GET    /v1/organizations/{organization}/reports/{report}
POST   /v1/organizations/{organization}/reports
PUT    /v1/organizations/{organization}/reports/{report}
DELETE /v1/organizations/{organization}/reports/{report}
```

The time-entry controller is a 986-line fat controller (`solidtime/app/Http/Controllers/Api/V1/TimeEntryController.php`). This matters for extraction cost: there is no clean domain service to lift; the behaviour is distributed across controller, FormRequest, model, filter and aggregation service.

---

## 4. Detailed source-code inspection

### 4.1 Time Tracking Core (A)

#### 4.1.1 Timer start / stop behaviour

**Start.** A timer is started by `POST /v1/organizations/{organization}/time-entries` with `end = null`.

- `TimeEntryController@store` (`solidtime/app/Http/Controllers/Api/V1/TimeEntryController.php:608-669`) checks `time-entries:create:own` or `:create:all` (`:610-616`).
- For a running entry, it acquires `Cache::lock('time-entries:running:'.$member->user_id, 10)` and blocks for up to 5 seconds (`:618-626`).
- `storeTimeEntry` rejects a second active entry for the same `user_id` **across all organisations** (`:634-637`).
- It validates project/task ownership, defaults description to `''`, computes `billable_rate`, saves, and dispatches project/task spent-time recalculation (`:644-668`).

**Stop.** A timer is stopped by `PUT /v1/organizations/{organization}/time-entries/{timeEntry}` with `end` set.

- `TimeEntryController@update` (`:680-753`) checks ownership/permission (`:685-689`), rejects restarting a completed entry by setting `end` back to null (`:691-693`), checks overlap excluding the current entry (`:695-700`), and saves.
- There is no dedicated `/stop` endpoint. The frontend calls `updateTimeEntry` with `end` (`solidtime/resources/js/utils/useCurrentTimeEntry.ts:148-174`).

**Active timer persistence.** The active timer is not an in-memory process variable. It is a `time_entries` row with `end IS NULL`. `GET /v1/users/me/time-entries/active` queries by `user_id` and `whereNull('end')`, ordered by start descending (`solidtime/app/Http/Controllers/Api/V1/UserTimeEntryController.php:24-47`). It is independent of organisation. If more than one row is found, it logs a warning and returns the newest (`:34-40`). A browser reload re-fetches it and restarts the live tick; this is covered by `solidtime/e2e/timetracker.spec.ts` ("keeps running after reload").

**Crash/restart.** Because state is in PostgreSQL, an application restart does not lose the running timer. A scheduled command emails users when an entry has run longer than eight hours (`solidtime/app/Console/Commands/TimeEntry/TimeEntrySendStillRunningMailsCommand.php:35-80`). There is no automatic stop, no heartbeat, and no stale-entry repair. A crashed client simply leaves the row open until the user stops it.

#### 4.1.2 Time entry creation and manual entry

- Manual entries use the same `POST /time-entries` endpoint with both `start` and `end`.
- `TimeEntryStoreRequest` requires `start` in strict UTC ISO format `Y-m-d\TH:i:s\Z`, and allows `end` nullable but `after_or_equal:start` (`solidtime/app/Http/Requests/V1/TimeEntry/TimeEntryStoreRequest.php:75-85`).
- `project_id` is `required_with:task_id`, prohibited for breaks, and must belong to the organisation (`:45-63`).
- `task_id` must belong to the organisation and is validated against the project by `taskBelongsToProjectRule` (`:65-74`).
- `billable`, `tags`, `description` and `type` are validated (`:86-119`).
- The Vue create modal defaults to `start = now - 1h`, `end = now`, seconds zeroed (`solidtime/resources/js/packages/ui/src/TimeEntry/TimeEntryCreateModal.vue:49-60`).

**ResearchFlow implication:** manual creation is a simple insert; the difficult parts are authorisation, timezone interpretation, overlap and audit. Solidtime's project/task coupling (`task` must belong to `project`) does **not** apply to ResearchFlow: `ResearchTask` is independent of `Project` (see `paper-viewer/packages/db/prisma/schema.prisma:1204-1248`; there is no `projectId` on `ResearchTask`).

#### 4.1.3 Duration calculation

- `TimeEntry::getDuration()` returns `null` for a running entry, otherwise `start->diffAsCarbonInterval(end)` (`solidtime/app/Models/TimeEntry.php:193-196`).
- API output exposes `duration` as integer seconds (`solidtime/app/Http/Resources/V1/TimeEntry/TimeEntryResource.php:34-35`).
- Aggregation computes `round(sum(extract(epoch from (end - start))))` in SQL (`solidtime/app/Service/TimeEntryAggregationService.php:82-87`).
- The running timer display is client-side `now - start` (`solidtime/resources/js/Components/CurrentSidebarTimer.vue:14-21`).
- Rounding is applied at read/report time by `TimeEntryService::getStartSelectRawForRounding` / `getEndSelectRawForRounding` using PostgreSQL `date_bin` (`solidtime/app/Service/TimeEntryService.php:13-46`). Stored timestamps are not mutated.

**ResearchFlow implication:** compute duration from `endedAt - startedAt`; never store a mutable `duration` field. For a running entry, display `now - startedAt` without persisting it. If rounding is required, apply it only to report output and state that it is a reporting rule, not a data mutation.

#### 4.1.4 Editing

- `update` handles a single entry (`solidtime/app/Http/Controllers/Api/V1/TimeEntryController.php:680-753`).
- `updateMultiple` applies the same `changes` to a list of IDs and returns per-ID success/error arrays (`:766-890`).
- There is no optimistic concurrency token (`version`/`updatedAt` check) and no wrapping transaction. Concurrent edits are last-write-wins.
- If `project_id` changes and `task_id` is not supplied, the old task is disassociated when it does not belong to the new project (`:731-734`).
- If the entry is running, its member cannot be changed (`TimeEntryMemberCanNotBeChangedWhileRunningApiException`, `:702-705`).

**ResearchFlow implication:** add `version` or compare-and-set on `updatedAt`; wrap entry + audit event in `prisma.$transaction`; do not copy the multi-update endpoint until its partial-success semantics are specified.

#### 4.1.5 Deletion and restoration

- `destroy` calls `$timeEntry->delete()` (`solidtime/app/Http/Controllers/Api/V1/TimeEntryController.php:899-922`).
- `destroyMultiple` loops and hard-deletes each entry (`:931-985`).
- There is no `SoftDeletes` trait in `solidtime/app/Models` (grep returned none).
- There is no restore route or controller action.
- The audit model (`owen-it/laravel-auditing`) records `created/updated/deleted/restored` events (`solidtime/app/Models/Concerns/CustomAuditable.php:33-110`), but the `restored` event is generic plugin capability, not a time-entry restore workflow.
- A correction command exists to hard-delete invalid `end < start` rows (`solidtime/app/Console/Commands/Correction/CorrectionDeleteTimeEntriesWithEndBeforeStartCommand.php:35-70`).

**ResearchFlow implication:** Solidtime provides no restoration model to copy. ResearchFlow should decide explicitly: soft delete (`deletedAt`, `deletedById`, `deletedByNameSnapshot`) with admin restore, or irreversible hard delete with audit. Given the requirement to preserve historical attribution, soft delete plus an append-only event log is the safer default, but it is a product decision.

#### 4.1.6 Overlapping time entries

`assertNoOverlap` (`solidtime/app/Http/Controllers/Api/V1/TimeEntryController.php:66-101`):

- Returns immediately unless `organization.prevent_overlapping_time_entries` is true (`:68-70`).
- Queries entries for the same `organization_id` and `member_id`, excluding the current entry (`:72-77`).
- Detects three shapes:
  - existing `end > new start` and existing `start < new start` (`:79-82`),
  - existing `start < new end` and existing `end > new end` (`:84-88`),
  - new entry completely surrounds an existing entry (`:89-93`).
- Throws `OverlappingTimeEntryApiException` if any row matches (`:98-100`).

Weaknesses:

- Opt-in per organisation; default is `false` (`solidtime/database/migrations/2025_10_02_000001_add_prevent_overlapping_time_entries_to_organizations_table.php:16-18`).
- Application-level only; no PostgreSQL exclusion constraint.
- No transaction, row lock or serialisable isolation around check + insert.
- A concurrent request can pass the check and insert an overlap.
- The check uses `member_id`; if a time entry is re-assigned, the effective member changes.

Tests cover start/end/surrounding/contained overlaps (`solidtime/tests/Unit/Endpoint/Api/V1/TimeEntryEndpointTest.php:4737-4975`), but not a genuinely concurrent two-request race.

**ResearchFlow implication:** use a database exclusion constraint on `(userId, tsrange(startedAt, endedAt))` for completed entries, plus a partial unique active-timer index. An application pre-check can provide a friendly error, but the database must be the authority.

#### 4.1.7 Timezone and date handling

- API timestamps are strict UTC ISO 8601 `Y-m-d\TH:i:s\Z` (`TimeEntryStoreRequest.php:75-85`; `TimeEntryUpdateRequest.php:88-117`).
- Database columns are `timestamp(0) without time zone` (`solidtime/database/schema/pgsql_test-schema.sql:439-440`).
- Aggregation groups by local day/week/month/year using `TimezoneService::getLocalDateTimeSqlExpression`:
  - named timezone -> `("column" AT TIME ZONE 'UTC' AT TIME ZONE CAST(? AS text))` (`solidtime/app/Service/TimezoneService.php:340-353`);
  - offset timezone -> fixed interval fallback (`:355-358`).
- `getGroupByQuery` uses that local expression for day/week/month/year (`solidtime/app/Service/TimeEntryAggregationService.php:515-537`).
- `timeSlotsBetween` iterates local day/week/month/year slots (`:543-576`).
- `only_full_dates` in the index endpoint avoids returning a partial first/last day when paginating (`solidtime/app/Http/Controllers/Api/V1/TimeEntryController.php:149-190`).
- Frontend uses dayjs with `utc`, `timezone` and `weekOfYear` plugins (`solidtime/resources/js/packages/ui/src/utils/time.ts:1-75`); `cellMath.localDayBounds` explicitly handles 23h/25h DST days (`solidtime/resources/js/utils/timesheet/cellMath.ts:29-42`).
- Reports store a `timezone` and `weekStart` in the saved `ReportPropertiesDto` (`solidtime/app/Service/Dto/ReportPropertiesDto.php:21-35`, `:145-170`).

Weakness: reports use the *current* user's timezone for ad-hoc reports and the saved report timezone for saved reports; a time entry itself does not store the timezone that was in effect when it was recorded. If a user moves timezone, historical local-day attribution can change.

**ResearchFlow implication:** store UTC instants, but also snapshot the entry's IANA timezone at creation. Validate the IANA name. Store a user default timezone and week start. This makes historical timesheets stable and makes DST behaviour testable.

#### 4.1.8 Concurrent timer behaviour

- `store` uses `Cache::lock('time-entries:running:'.$member->user_id, 10)->block(5)` only for running entries (`solidtime/app/Http/Controllers/Api/V1/TimeEntryController.php:618-626`).
- Tests assert the lock is released after the request (`solidtime/tests/Unit/Endpoint/Api/V1/TimeEntryEndpointTest.php:2476-2495`) and that a held lock causes a `LockTimeoutException` (`:2497-2520`).
- The default cache driver is `file` (`solidtime/.env.example:36`; `solidtime/config/cache.php:20`). Laravel's file lock is local to a host; it does not coordinate multiple app containers.
- There is no unique DB constraint on active entries. The migration adds only a non-unique partial index on `member_id` `WHERE "end" IS NULL` (`solidtime/database/migrations/2026_08_24_000001_add_application_query_indexes.php:73`).
- `UserTimeEntryController@myActive` tolerates multiple active rows and logs a warning (`solidtime/app/Http/Controllers/Api/V1/UserTimeEntryController.php:34-38`).

**ResearchFlow implication:** a cache lock is not an acceptable primary guarantee. Use a database partial unique index; catch the unique violation and return a stable `409 TIMER_ALREADY_RUNNING`. This also removes the need for a shared Redis lock.

#### 4.1.9 Race conditions and transactional guarantees

- `TimeEntryController@store`, `update`, `updateMultiple`, `destroy` and `destroyMultiple` contain **no** `DB::transaction`, `lockForUpdate` or serialisable isolation. A grep for `DB::transaction|beginTransaction|lockForUpdate|Cache::lock` in `app/Http/Controllers/Api/V1` and `app/Service` found transactions only in member/project/import/deletion code, not in time entries.
- `RecalculateSpentTimeForProject/Task` implement `ShouldDispatchAfterCommit` and `ShouldQueue` (`solidtime/app/Jobs/RecalculateSpentTimeForProject.php:15-27`; `solidtime/app/Jobs/RecalculateSpentTimeForTask.php:15-27`), but because the controller is not in a transaction, the "after commit" guarantee does not make the whole operation atomic.
- `updateMultiple` can partially succeed; it returns `success` and `error` arrays (`TimeEntryController.php:886-889`).
- A failure after `save()` but before job dispatch, or between delete and recalculation, leaves derived `spent_time` stale until the job runs.

**ResearchFlow implication:** make each mutation `prisma.$transaction` covering the entry change and its audit event; use DB constraints for invariants; treat derived aggregates as rebuildable and never as authoritative.

### 4.2 Domain model (B)

#### 4.2.1 Exact models and relationships

```text
Organization 1 ── * Member * ── 1 User
Organization 1 ── * Project 1 ── * Task
Organization 1 ── * Client 1 ── * Project
Organization 1 ── * Tag
Organization 1 ── * Report
Organization 1 ── * TimeEntry
User         1 ── * TimeEntry
Member       1 ── * TimeEntry
TimeEntry    * ── 1 Project? 
TimeEntry    * ── 1 Task?
TimeEntry    * ── 1 Client?       (denormalised from project)
TimeEntry    * ── * Tag           (JSONB array of tag UUIDs, not a join table)
```

Evidence:

- `TimeEntry` `user()`, `member()`, `organization()`, `project()`, `task()`, `client()`, `tagsRelation()`: `solidtime/app/Models/TimeEntry.php:219-274`.
- `Member` relations: `solidtime/app/Models/Member.php:54-91`.
- `Project` relations and `visibleByEmployee` scope: `solidtime/app/Models/Project.php:142-195`.
- `Task` relations and `visibleByEmployee` scope: `solidtime/app/Models/Task.php:125-161`.
- `Tag` JSON relationship: `solidtime/app/Models/Tag.php:49-65`.
- `Report` organization relation: `solidtime/app/Models/Report.php:57-63`.
- Migrations: `time_entries` (`solidtime/database/migrations/2024_01_20_110837_create_time_entries_table.php:16-53`), `projects` (`2024_01_20_110439_create_projects_table.php`), `tasks` (`2024_01_20_110444_create_tasks_table.php`), `tags` (`2024_01_20_110452_create_tags_table.php`), `reports` (`2024_08_01_104840_create_reports_table.php`).

#### 4.2.2 Which models are genuinely reusable without importing Solidtime's independent domain?

**None of the Eloquent models is directly reusable.** Every model depends on Laravel's Eloquent base class, `HasUuids`, auditing traits, organisation/member scopes and Solidtime's enums. Importing `TimeEntry` would drag in `Organization`, `Member`, `Project`, `Task`, `Client`, `Tag`, `User`, `BillableRateService` and Laravel.

What is reusable is the **shape**.

| Solidtime concept | Reusable part | Must not import |
|---|---|---|
| `TimeEntry` | `start`/nullable `end`, optional project/task, user attribution, description, duration derived | Eloquent model, `organization_id`/`member_id` duplication, JSONB tags, billable/client fields |
| `Tag` | Workspace-scoped classification idea | JSONB tag-ID array; ResearchFlow should use a join table if tags are added |
| `Report` | Saved filter-set idea | JSON properties DTO, organisation scope, public share secret semantics |
| `Project` | Name/description/archive concept | Solidtime's `Client`, `ProjectMember`, billable rate, colour, `is_public` |
| `Task` | Name/done concept | Solidtime's task belongs to a project; ResearchFlow's `ResearchTask` is independent |
| `Member` | Role/permission idea | Solidtime's pivot `Member`; ResearchFlow already has `WorkspaceMembership` |
| `Organization` | Tenant root idea | Solidtime's `Organization`; ResearchFlow already has `Workspace` |

**Conclusion:** treat Solidtime's domain model as a **requirements document**, not an importable library.

### 4.3 Reporting (C)

#### 4.3.1 User timesheets

Solidtime has no dedicated backend "user timesheet" endpoint. The Vue timesheet page loads time entries for the current member for a week and groups them client-side:

- `Timesheet.vue` loads `useTimesheetQuery`, `useTimesheetGrid`, `useTimesheetCellMutations`, project/task/tag queries (`solidtime/resources/js/Pages/Timesheet.vue:1-50`).
- `useTimesheetQuery` paginates through `getTimeEntries` with `member_id`, padding the week by one day on each side for entries crossing midnight (`solidtime/resources/js/utils/useTimesheetQuery.ts:24-80`).
- `useTimesheetGrid` groups entries into rows by `(projectId, taskId, billable, tags, type)` and then into day cells (`solidtime/resources/js/utils/useTimesheetGrid.ts:1-80`).
- Cell editing is diff-based: delete cell, create cell, extend cell, shrink cell; running entries are immutable (`solidtime/resources/js/utils/timesheet/useTimesheetCellMutations.ts:1-100`).

#### 4.3.2 Project reports and date-range reports

- `TimeEntryController@aggregate` (`solidtime/app/Http/Controllers/Api/V1/TimeEntryController.php:389-438`) and `aggregateExport` (`:439-570`) build an organisation-scoped query (`:573-607`) and call `TimeEntryAggregationService`.
- `TimeEntryAggregationService@getAggregatedTimeEntries` supports two grouping levels, grouping types day/week/month/year/user/project/task/client/billable/description/tag/type, gap filling and cost calculation (`solidtime/app/Service/TimeEntryAggregationService.php:48-231`; enum `solidtime/app/Enums/TimeEntryAggregationType.php:9-45`).
- `getAggregatedTimeEntriesWithDescriptions` enriches grouped rows with human-readable descriptions (`:233-300`).
- `fillGapsInTimeGroups` inserts zero rows for missing days/weeks/months (`:414-492`).
- `timeSlotsBetween` generates local time slots (`:543-576`).
- Saved reports are filter sets stored as `Report.properties` JSONB, not materialised aggregates (`solidtime/app/Models/Report.php:30-63`; `solidtime/app/Service/Dto/ReportPropertiesDto.php:21-180`).

#### 4.3.3 Grouping and aggregation

Grouping columns are selected from a fixed enum (`TimeEntryAggregationService.php:498-538`):

| Group | SQL |
|---|---|
| user | `user_id` |
| project | `project_id` |
| task | `task_id` |
| client | `client_id` |
| billable | `billable` |
| type | `type` |
| description | `description` |
| tag | JSONB-expanded `tag` |
| day | `date(local_start)` |
| week | `date_bin('7 days', local_start, week_start)` |
| month | `to_char(local_start, 'YYYY-MM')` |
| year | `to_char(local_start, 'YYYY')` |

The aggregate select is `round(sum(extract(epoch from (end - start))))` and optional cost (`:82-87`). Tag grouping expands JSONB arrays with `jsonb_array_elements_text` and adds a null row for untagged entries (`:57-65`).

#### 4.3.4 Duration calculations and exports

- Detailed CSV export header: Description, Task, Project, Client, User, Start, End, Duration, Duration (decimal), Billable, Break, Tags (`solidtime/app/Service/ReportExport/TimeEntriesDetailedCsvExport.php:18-31`).
- CSV row mapping converts timestamps to the requested timezone, formats duration and decimal hours, and joins tag names (`:47-65`).
- CSV writing is chunked through `CsvExport` (`solidtime/app/Service/ReportExport/CsvExport.php:44-106`).
- XLSX/ODS export uses Maatwebsite Excel and PhpSpreadsheet, with column formats (`solidtime/app/Service/ReportExport/TimeEntriesDetailedExport.php:16-100`).
- PDF export uses Gotenberg and Blade templates, and is gated to premium plans (`TimeEntryController.php:439-570`; `solidtime/app/Http/Controllers/Api/V1/ReportController.php` and `Public/ReportController.php`).
- Public sharing uses `Report.is_public`, `public_until` and a 40-character `share_secret` (`solidtime/app/Models/Report.php:48-55`; `solidtime/app/Service/ReportService.php:9-14`; `solidtime/app/Http/Controllers/Api/V1/Public/ReportController.php:30-96`).

**ResearchFlow implication:** implement a native aggregate endpoint with SQL `date_trunc`/`date_bin` and parameterised timezone; do not port the saved-report/public-share model until the product needs it. CSV is enough for MVP; PDF/XLSX are out of scope and bring Gotenberg/PhpSpreadsheet dependencies that ResearchFlow does not need.

### 4.4 Authorization (D)

#### 4.4.1 Authentication assumptions

- Web guard: session (`solidtime/config/auth.php:41-44`).
- API guard: Passport (`config/auth.php:46-49`; `app/Providers/AuthServiceProvider.php:55-79`).
- API route group uses `auth:api`, `verified`, `check-organization-member` (`solidtime/routes/api.php:40-45`).
- Passport personal access tokens expire after 12 months (`app/Providers/AuthServiceProvider.php:79`).

#### 4.4.2 Authorization policies

Solidtime does not use Laravel policies for time entries; it uses a permission store plus controller checks.

- `PermissionStore::ROLE_DEFINITIONS` defines owner/admin/manager/employee/placeholder permission arrays (`solidtime/app/Service/PermissionStore.php:18-273`).
- Time entry permissions are `time-entries:view:own`, `view:all`, `create:own`, `create:all`, `update:own`, `update:all`, `delete:own`, `delete:all` (`:41-48`, `:123-130`, `:202-209`, `:256-259`).
- `PermissionStore::has` resolves the current user's `Member` in the organisation and caches permissions per request (`:327-427`).
- Controllers call `checkPermission($organization, '...')` from the API base controller (`solidtime/app/Http/Controllers/Api/V1/Controller.php:21-46`).
- `TimeEntryController::checkPermission` additionally rejects a time entry whose `organization_id` differs from the route organisation (`TimeEntryController.php:103-109`).
- `CheckOrganizationMember` rejects non-members before the controller (`solidtime/app/Http/Middleware/CheckOrganizationMember.php:28-45`).
- `check-organization-blocked` guards writes for blocked/billing-limited organisations (`solidtime/routes/api.php:90-122`; `app/Http/Middleware/CheckOrganizationBlocked.php`).

#### 4.4.3 Tenant isolation

- Every time-entry query is organisation-scoped: `whereBelongsTo($organization, 'organization')` (`TimeEntryController.php:192-230`, `:573-607`).
- Route model binding for `{timeEntry}` is not organisation-scoped at the route level, but the controller checks `organization_id` (`:103-109`).
- `index` with a `member_id` from another organisation requires `view:all`, then the organisation filter yields no rows; it does not leak.
- Public report lookup is by `share_secret` and `is_public`, not by organisation membership (`solidtime/app/Http/Controllers/Api/V1/Public/ReportController.php:30-48`). This is an intentional public capability, not tenant isolation.
- `GET /users/me/time-entries/active` is intentionally cross-organisation (`UserTimeEntryController.php:24-47`). It returns the user's own active entry, including `organization_id` and project/task IDs.

#### 4.4.4 Gaps and ResearchFlow replacement

| Solidtime mechanism | ResearchFlow replacement |
|---|---|
| `Organization` | `Workspace` |
| `Member` pivot (role + billable rate) | `WorkspaceMembership` (role + status) |
| `PermissionStore` fixed roles | `packages/core/src/permissions.ts` pure helpers + `getWorkspaceContext()` / `resolveApiWorkspace()` |
| `owner/admin/manager/employee` | `owner/admin/member` (`packages/db/prisma/schema.prisma:11-15`) |
| `time-entries:*:own/all` | `canViewAllTimeEntries`, `canManageTimeEntries`, `canViewOwnTimeEntries` etc. in `@paper-viewer/core` |
| `ProjectMember` / project visibility | No project membership; ADR-005 defers it (`paper-viewer/docs/architecture/ARCHITECTURAL_DECISIONS.md:39-45`) |
| Organisation blocked check | Workspace `ARCHIVED` -> read-only via `requireWritableWorkspaceContext` (`paper-viewer/apps/web/lib/workspace-context.ts:222-235`) |
| Passport tokens | ResearchFlow signed session cookie (`paper-viewer/apps/web/lib/session.ts:5-92`) |

**Important:** Solidtime's tenant isolation is application-level. It has simple `organization_id` foreign keys, not composite tenant FKs. ResearchFlow already uses composite FKs for some relations (e.g. `WorkspacePaper.project` at `paper-viewer/packages/db/prisma/schema.prisma:671`; `TaskAssignment.task` at `:1264`). The Time Tracking module should follow the stronger ResearchFlow pattern, not the weaker Solidtime one.

### 4.5 Frontend (E)

#### 4.5.1 Timer component and controls

- `CurrentSidebarTimer.vue` shows the current timer, computes elapsed time from `start`, and renders `TimeTrackerStartStop` (`solidtime/resources/js/Components/CurrentSidebarTimer.vue:1-57`).
- `useCurrentTimeEntry.ts` is a Pinia store: it fetches the active entry, starts/stops the timer, manages a 1-second live tick, persists the draft entry in localStorage, and supports breaks/resume (`solidtime/resources/js/utils/useCurrentTimeEntry.ts:56-174`, `:176-325`).
- `TimeTrackerStartStop.vue` and `TimeTrackerControls.vue` are Vue SFCs in `solidtime/resources/js/packages/ui/src/TimeTracker/`.
- The start call creates a time entry with `member_id`, `start`, optional description/project/task/billable/type/tags (`useCurrentTimeEntry.ts:113-146`).
- The stop call updates the entry with `end` (`:148-174`).
- `isRunningInDifferentOrganization` disables the sidebar timer when the active entry belongs to another organisation (`CurrentSidebarTimer.vue:23-29`, `:35-44`).

#### 4.5.2 Time entry editor

- `TimeEntryCreateModal.vue` depends on TextInput, buttons, DialogModal, `TimeTrackerProjectTaskDropdown`, TagDropdown, BillableIcon, `useBillableRatesLock`, Select primitives, `TimeRangeFields` and API types (`solidtime/resources/js/packages/ui/src/TimeEntry/TimeEntryCreateModal.vue:1-80`).
- `TimeEntryEditModal.vue` adds DatePicker, DurationHumanInput, TimePickerSimple, breaks controls, delete action and project/task/tag/billable fields (`solidtime/resources/js/packages/ui/src/TimeEntry/TimeEntryEditModal.vue:1-70`).
- `TimeEntryRow`, `TimeEntryGroupedTable`, `TimeEntryAggregateRow`, `TimeEntryMassUpdateModal`, `TimeEntryMoreOptionsDropdown` are all Vue SFCs under `solidtime/resources/js/packages/ui/src/TimeEntry/`.

#### 4.5.3 Timesheet views

- Page: `solidtime/resources/js/Pages/Timesheet.vue`.
- Components: `TimesheetHeader`, `TimesheetGrid`, `TimesheetRow`, `TimesheetCell`, `TimesheetFooterActions`, `RemoveRowDialog`, `BreakPlacementModal` under `solidtime/resources/js/Components/Timesheet/`.
- Logic: `useTimesheetGrid.ts`, `useTimesheetQuery.ts`, `useTimesheetWeek.ts`, `useTimesheetCellMutations.ts`, `useTimesheetRowMutations.ts`, `useTimesheetRowDeletion.ts`, `useCopyLastWeek.ts`, `cellMath.ts`, `breakPlacementMath.ts`, `useBreakPlacement.ts`.
- The grid is row-slot-first and groups by project/task/billable/tags/type (`useTimesheetGrid.ts:1-80`).
- The cell mutation strategy is diff-based and treats running entries as immutable (`useTimesheetCellMutations.ts:1-100`).
- `cellMath.localDayBounds` handles DST day length explicitly (`cellMath.ts:29-42`).
- `breakPlacementMath.ts` is a substantial break-placement solver (`solidtime/resources/js/utils/timesheet/breakPlacementMath.ts:1-618`).

#### 4.5.4 Project/task selectors

- `TimeTrackerProjectTaskDropdown.vue` depends on Dropdown, `@tanstack/vue-virtual`, `ProjectDropdownItem`, `ProjectCreateModal`, Tailwind merge and API `Project`/`Task`/`Client` types (`solidtime/resources/js/packages/ui/src/TimeTracker/TimeTrackerProjectTaskDropdown.vue:1-60`).
- It assumes a client -> project -> task hierarchy and inline project/client creation. ResearchFlow has no clients, no project-scoped tasks and no project members; this must be reimplemented as a flat project picker plus an independent task picker.

#### 4.5.5 Reporting components

- `Reporting.vue` is a thin Inertia page rendering `ReportingOverview.vue` (`solidtime/resources/js/Pages/Reporting.vue:1-12`).
- `ReportingOverview`, `ReportingFilterBar`, `ReportingGroupBySelect`, `ReportingChart`, `ReportingPieChart`, `ReportingRow`, `ReportingExportButton/Modal`, `ReportingRoundingControls` are under `solidtime/resources/js/Components/Common/Reporting/`.
- Data hooks: `useReporting.ts`, `useTimeEntriesReportQuery.ts`, `useAggregatedTimeEntriesQuery.ts`.
- Charts use ECharts (`package.json:77-78`); export uses the same CSV/XLSX/PDF backend.

#### 4.5.6 Extraction cost

| Frontend area | Technical compatibility | Assessment |
|---|---|---|
| Vue SFCs (timer, editor, timesheet, reporting, selectors) | None with React/Next.js | Reimplement; use as visual/UX reference only |
| Pinia stores | None with React | Reimplement as React context/hooks or server-state library |
| TanStack Vue Query hooks | Concept only | Reimplement with TanStack Query React or native fetch/SWR |
| `cellMath.ts` | Pure TypeScript + dayjs | Adapt/port; low-to-medium effort |
| `breakPlacementMath.ts` | Pure TypeScript + dayjs + app constants | Adapt/port only if breaks are in scope; high complexity |
| `packages/ui/src/utils/time.ts` | Vue `computed` + dayjs + settings | Adapt formatting functions; do not import the module wholesale |
| Generated Zodios API client | Solidtime OpenAPI only | Do not use |
| Playwright specs | Framework-agnostic browser automation | Adapt scenarios, not code |

**Conclusion:** all UI is a reimplementation. The timesheet algorithms are the only meaningful frontend code that could be ported, and even they need a React-compatible timezone/settings layer.

### 4.6 Test architecture

#### 4.6.1 Solidtime

- PHPUnit with Unit/Feature suites (`solidtime/phpunit.xml:7-18`).
- PostgreSQL test connection `pgsql_test` and array cache (`phpunit.xml:27-40`).
- Factories for every model, including `TimeEntryFactory` (`solidtime/database/factories/TimeEntryFactory.php`).
- Schema dump for test database bootstrap (`solidtime/database/schema/pgsql_test-schema.sql`).
- Paratest for parallel PHP tests (`composer.json:36`).
- Vitest + happy-dom for Vue/TS units (`solidtime/vitest.config.ts`); e.g. `useCurrentTimeEntry.test.ts`, `TimesheetCell.test.ts`, `useTimesheetCellMutations.test.ts` (793 lines), `breakPlacementMath.test.ts` (684 lines), `cellMath.test.ts` (348 lines).
- Playwright for browser flows (`solidtime/playwright.config.ts`); `e2e/timetracker.spec.ts`, `e2e/timesheet.spec.ts`, `e2e/time.spec.ts`, `e2e/timezone-mismatch.spec.ts`, `e2e/tasks.spec.ts`, `e2e/projects.spec.ts`.
- `TimeEntryEndpointTest.php` is 6,500 lines and covers timer, manual entry, filters, timezone edges, permissions, overlap and lock behaviour.
- `TimeEntryAggregationServiceTest.php` is 1,570 lines and covers grouping, gaps, timezone and rounding.
- `TimeEntryModelTest.php` is 241 lines.

#### 4.6.2 ResearchFlow

- Vitest for unit/route tests (`paper-viewer/apps/web/vitest.config.ts`), including route tests colocated with handlers.
- Playwright for browser flows (`paper-viewer/apps/web/playwright.config.ts`; specs under `apps/web/tests`).
- Database-backed tests with a disposable PostgreSQL URL, e.g. `apps/web/lib/research-tasks.db.test.ts:18-60` and `packages/db/tests/document-tenancy.db.test.ts:8-30`.
- Append-only migration guards are static tests: `packages/db/tests/append-only-migrations.test.ts:14-33`.
- Migrations are additive and append-only per `docs/architecture/DATA_MODEL.md:1-3`.

**Implication:** Solidtime's tests are a goldmine of **scenario specifications** (especially overlap, timezone edges, timer reload, concurrent lock). They should be translated into ResearchFlow Vitest/DB/Playwright tests, not imported as PHP.

---

## 5. Reuse / adaptation / reimplementation matrix

### 5.1 Classification key

| Class | Meaning in this report |
|---|---|
| **DIRECT_REUSE** | Can be copied with minimal changes and no architectural translation |
| **ADAPT** | Useful implementation or algorithm that needs architectural adaptation |
| **REIMPLEMENT** | Cannot reasonably be extracted; implement equivalent behaviour natively |
| **DO_NOT_USE** | Unnecessary, out of scope, or architecturally incompatible |

**Finding: there are no DIRECT_REUSE candidates in application code.** This is a deliberate, evidence-based conclusion, not an omission. The only candidates close to direct reuse are pure TypeScript functions, and they still depend on dayjs settings, Solidtime API types or app constants, so they are classified ADAPT.

### 5.2 Backend / domain matrix

| # | Upstream source path and symbol | What it is | Class | Dependencies | Required ResearchFlow change | Effort | Tests to validate |
|---|---|---|---|---|---|---|---|
| B1 | `app/Models/TimeEntry.php:58-114` and `database/migrations/2024_01_20_110837_create_time_entries_table.php:16-53` | `TimeEntry` row shape: description, start, nullable end, user/member/org, optional project/task, tags | **ADAPT** (shape only) | Eloquent, Laravel UUIDs, Solidtime org/member | New Prisma `TimeEntry` with `workspaceId`, `userId`, `startedAt`, `endedAt`, `projectId`, `taskId`; no `member_id`, `organization_id`, `client_id`, `billable_rate` | 2–3 d | Prisma migration apply; cross-workspace insert fails; `endedAt >= startedAt` check |
| B2 | `app/Models/TimeEntry.php:219-274` | Eloquent relations and `tagsRelation` JSONB | **REIMPLEMENT** | Eloquent, `Staudenmeir\EloquentJsonRelations` | Prisma relations + composite FKs; no JSONB tag IDs | 2–3 d | Relation queries; cross-workspace project/task rejected |
| B3 | `app/Http/Controllers/Api/V1/TimeEntryController.php:608-669`, `:680-753`, `:899-922` | Store/update/destroy controller | **REIMPLEMENT** | Laravel FormRequest, Eloquent, jobs, cache | Next.js route handlers + service layer + `prisma.$transaction` | 5–8 d | Route tests for auth, validation, 404, 409, audit |
| B4 | `TimeEntryController.php:66-101` `assertNoOverlap` | Overlap predicate | **ADAPT** (algorithm/spec) | Eloquent query builder | Use PostgreSQL `EXCLUDE USING gist` on `tsrange`; keep a pre-check for friendly errors | 2–3 d | Four overlap shapes; adjacency allowed; concurrent race test |
| B5 | `TimeEntryController.php:618-626` `Cache::lock` | Per-user running-timer mutex | **DO_NOT_USE** | Laravel cache (default `file`) | Replace with partial unique index; catch unique violation | 1 d | Two concurrent starts -> exactly one row |
| B6 | `app/Http/Controllers/Api/V1/UserTimeEntryController.php:24-47` `myActive` | Active-entry lookup | **ADAPT** | Eloquent, global user scope | Workspace-scoped `GET /timer`; opaque conflict if active in another workspace | 1 d | Active entry after reload; cross-workspace conflict; no data leak |
| B7 | `app/Service/TimeEntryService.php:13-46` | `date_bin` rounding SQL | **ADAPT** (only if rounding is approved) | PostgreSQL `date_bin` | Apply at report read time; never mutate stored timestamps | 2–3 d | Rounding boundary tests; no stored-value change |
| B8 | `app/Service/TimezoneService.php:331-359` and legacy map `:19-276` | UTC -> local SQL expression and IANA validation | **ADAPT** | Carbon/PostgreSQL | Use `Intl.DateTimeFormat`/`Temporal` or `date-fns-tz`; parameterised SQL; snapshot entry timezone | 2–3 d | DST spring/fall; 23h/25h days; invalid IANA fallback |
| B9 | `app/Service/TimeEntryAggregationService.php:48-231`, `:414-492`, `:498-538`, `:543-576` | Two-level grouping, gap fill, timezone slots | **REIMPLEMENT** (use algorithm) | Eloquent builder, PostgreSQL, Carbon | Prisma `$queryRaw` with parameterised `date_trunc`/`date_bin`; whitelist group columns | 6–9 d | Fixture totals; grouping each type; gap fill; DST; empty range |
| B10 | `app/Service/TimeEntryFilter.php:54-119` and filter methods | Query filter composition | **ADAPT** (spec) | Eloquent | Zod-validated filter object; workspace-scoped Prisma `where`; validate IDs belong to workspace | 2–3 d | Each filter; unknown/foreign IDs return empty/404 |
| B11 | `app/Models/Report.php:30-63`; `app/Http/Controllers/Api/V1/ReportController.php:26-47`, `:90-149`; `app/Service/Dto/ReportPropertiesDto.php:21-180` | Saved filter-set report model | **ADAPT / DO_NOT_USE (MVP)** | Eloquent, JSON DTO | Start with stateless report endpoints; add `SavedTimeReport` only if product requires | 4–6 d if added | Saved filter round-trip; authorisation; no public share by default |
| B12 | `app/Http/Controllers/Api/V1/Public/ReportController.php:30-96` | Public share via secret | **DO_NOT_USE (MVP)** / REIMPLEMENT later | Eloquent, Report | Needs ResearchFlow share-token design, expiry, revocation, audit | 3–5 d if added | Token expiry; revoked token; no cross-workspace data |
| B13 | `app/Service/ReportExport/CsvExport.php:44-106` | Chunked CSV writer | **ADAPT** | League CSV, Laravel storage | Node CSV writer/stream; formula-injection escaping; workspace-scoped query | 2–3 d | Large export; quoting; formula injection; UTF-8 |
| B14 | `app/Service/ReportExport/TimeEntriesDetailedCsvExport.php:18-65` | Detailed CSV columns | **ADAPT** | Laravel, Carbon, IntervalService | Map to ResearchFlow: description, project, task, user, start, end, duration seconds, activity, source, timezone | 1–2 d | Header/row mapping; timezone; null project/task |
| B15 | `app/Service/ReportExport/TimeEntriesDetailedExport.php:16-100`; `TimeEntriesReportExport.php` | XLSX/ODS/PDF exports | **DO_NOT_USE** | Maatwebsite Excel, PhpSpreadsheet, Gotenberg | No equivalent needed for MVP | 0 | Not applicable |
| B16 | `app/Service/Import/*` | Toggl/Clockify/Harvest/Solidtime imports | **DO_NOT_USE** | Many parsers, DB helpers | Out of scope; no import requirement | 0 | Not applicable |
| B17 | `app/Service/BillableRateService.php`; `Client.php`; `Goal.php`; `ProjectMember.php`; Filament resources | Billing, clients, goals, project membership, admin | **DO_NOT_USE** | Solidtime domain | ResearchFlow has no billing/client/goal/project-member model; ADR-005 defers project members | 0 | Not applicable |
| B18 | `app/Service/PermissionStore.php:18-273`, `:327-427`; `app/Enums/Role.php:9-19` | Fixed org roles and permission store | **DO_NOT_USE** | Eloquent, Laravel auth | Use ResearchFlow `WorkspaceRole` and pure helpers; no parallel permission table | 1–2 d | Role matrix tests; cross-workspace 404 |
| B19 | `app/Models/Concerns/CustomAuditable.php:33-110`; `database/migrations/2024_09_02_094105_create_audits_table.php` | Generic audit table | **ADAPT** (concept) | `owen-it/laravel-auditing` | Use ResearchFlow `AuditEvent` for security events and a new append-only `TimeEntryEvent` for field history | 2–4 d | Append-only update/delete blocked; actor snapshots; restore event |
| B20 | `database/migrations/*` | 68 Laravel migrations | **REIMPLEMENT** | Laravel schema builder | Additive Prisma migration with raw SQL constraints/indexes/triggers | 2–3 d | `prisma migrate diff` no drift; empty DB apply; downgrade/rollback plan |
| B21 | `tests/Unit/Endpoint/Api/V1/TimeEntryEndpointTest.php:2423-2520`, `:4737-4975`; `TimeEntryAggregationServiceTest.php` | Behavioural test scenarios | **ADAPT** (spec) | PHPUnit, factories | Translate scenarios into Vitest/DB/Playwright | 3–5 d | Timer reload; one active; overlap; timezone; aggregation |
| B22 | `app/Http/Resources/V1/TimeEntry/TimeEntryResource.php:21-53` | API response shape | **ADAPT** | Laravel resource | Stable JSON DTO: UTC ISO, `durationSeconds`, IDs, activity, source, timezone | 1 d | Contract test; null end; duration |
| B23 | `app/Jobs/RecalculateSpentTimeForProject.php`; `RecalculateSpentTimeForTask.php` | Denormalised spent-time refresh | **DO_NOT_USE** | Laravel queue, computed attributes | Compute on read in reports; add cache only if measured | 0 | Aggregate correctness under edits |

### 5.3 Frontend matrix

| # | Upstream source path and symbol | What it is | Class | Dependencies | Required ResearchFlow change | Effort | Tests to validate |
|---|---|---|---|---|---|---|---|
| F1 | `resources/js/utils/useCurrentTimeEntry.ts:56-174` | Pinia timer store: fetch/start/stop/live tick | **REIMPLEMENT** | Vue, Pinia, dayjs, API client | React hook/context; server is source of truth; refetch on mount/focus | 2–3 d | Start/stop; reload; multi-tab; error rollback |
| F2 | `resources/js/Components/CurrentSidebarTimer.vue:1-57` | Sidebar timer display | **REIMPLEMENT** | Vue, Pinia, TimeTrackerStartStop | React component; same UX invariants | 1–2 d | Elapsed display; running-in-other-workspace state |
| F3 | `resources/js/packages/ui/src/TimeTracker/*` | Start/stop controls, controls, project/task/tag dropdowns | **DO_NOT_USE (component code)**; UX reference | Vue, Radix/Reka, TanStack Vue | Rebuild with ResearchFlow design system | 3–5 d | Keyboard/a11y; disabled states; error states |
| F4 | `resources/js/packages/ui/src/TimeEntry/TimeEntryCreateModal.vue:1-80` | Create modal | **REIMPLEMENT** | Vue, many UI primitives, billable, clients | React modal; project/task/activity only; no clients/billable | 2–3 d | Validation; timezone; overlap error; focus trap |
| F5 | `resources/js/packages/ui/src/TimeEntry/TimeEntryEditModal.vue:1-70` | Edit modal | **REIMPLEMENT** | Vue, date/time pickers, breaks | React modal; edit/delete; optimistic version conflict | 2–3 d | Edit one field; version conflict; delete confirm |
| F6 | `resources/js/packages/ui/src/TimeEntry/TimeEntryRow.vue`, `TimeEntryGroupedTable.vue`, `TimeEntryAggregateRow.vue`, `TimeEntryMassUpdateModal.vue` | Table/row/mass edit | **DO_NOT_USE (component code)** | Vue, TanStack Vue Table | Rebuild table with ResearchFlow table primitives | 3–5 d | Sorting/filtering; mass edit semantics |
| F7 | `resources/js/Components/Timesheet/*` | Timesheet header/grid/row/cell/footer/break modal | **REIMPLEMENT** | Vue, TanStack Vue, drag/drop | React grid; likely no break placement in MVP | 8–12 d | Week navigation; cell edit; row add/delete; DST |
| F8 | `resources/js/utils/useTimesheetGrid.ts:1-80`; `useTimesheetQuery.ts:24-80`; `useTimesheetCellMutations.ts:1-100` | Grid grouping, pagination, diff mutations | **REIMPLEMENT / ADAPT (logic)** | Vue, TanStack Vue Query, dayjs | React data model; server-side pagination; explicit diff API | 4–6 d | Grouping; padding days; cell diff; running immutable |
| F9 | `resources/js/utils/timesheet/cellMath.ts:14-199` | Local day bounds, free-window search, DST-safe arithmetic | **ADAPT** | dayjs, app settings | Port pure functions to ResearchFlow time utils; replace dayjs settings with explicit tz/week start | 2–3 d | DST 23/25h; free window; no-overlap |
| F10 | `resources/js/utils/timesheet/breakPlacementMath.ts:1-618`; `useBreakPlacement.ts` | Break placement solver | **ADAPT / DO_NOT_USE (MVP)** | dayjs, tolerance constants | Only if breaks are in scope; high complexity | 4–6 d | Split/move/gap; DST; edge cases |
| F11 | `resources/js/packages/ui/src/utils/time.ts:101-353` | Duration/date formatting, timezone/week settings | **ADAPT** | Vue `computed`, dayjs, locale settings | Use `Intl`/date-fns; keep human-readable duration and decimal formats | 1–2 d | Formats; locales; rounding display |
| F12 | `resources/js/Components/Common/Reporting/*`; `useReporting.ts`; `useTimeEntriesReportQuery.ts` | Reporting UI/charts/export | **REIMPLEMENT** | Vue, ECharts, TanStack Vue | React report UI; simple table + CSV for MVP; charts later | 6–10 d | Filter/group; totals; empty state; CSV |
| F13 | `resources/js/packages/ui/src/TimeTracker/TimeTrackerProjectTaskDropdown.vue:1-60` | Client/project/task selector | **REIMPLEMENT** | Vue, virtualizer, clients/projects/tasks | Flat Project picker + independent ResearchTask picker; no clients | 2–3 d | Search; archived; empty; permission |
| F14 | `resources/js/packages/api/src/openapi.json.client.ts`; `packages/api` | Generated Zodios client | **DO_NOT_USE** | Solidtime OpenAPI | ResearchFlow API client/types | 0 | Not applicable |
| F15 | `e2e/timetracker.spec.ts`, `timesheet.spec.ts`, `time.spec.ts`, `timezone-mismatch.spec.ts` | Browser scenarios | **ADAPT** (scenarios) | Playwright | Port scenarios to ResearchFlow Playwright specs | 2–3 d | Timer reload; start/stop; timesheet; timezone |
| F16 | `app/Filament/*` | Admin panel | **DO_NOT_USE** | Filament/Laravel | No equivalent; use ResearchFlow admin patterns if needed | 0 | Not applicable |

### 5.4 Infrastructure / provenance matrix

| # | Upstream path | Class | Required action |
|---|---|---|---|
| I1 | `LICENSE.md` | Legal notice, not code | Retain copyright notice and AGPL text if any code is copied; add `THIRD_PARTY_NOTICES` entry |
| I2 | `composer.json:6` | Licence declaration | Record `AGPL-3.0-or-later` in provenance; pin commit |
| I3 | `database/schema/pgsql_test-schema.sql` | Test bootstrap | Do not use; ResearchFlow uses Prisma migrations |
| I4 | `docker-compose.yml` / `Dockerfile` | Deployment | Do not use; ResearchFlow keeps its own deployment |
| I5 | `openapi.json` | API contract reference | Optionally use as a vocabulary reference; do not generate a ResearchFlow client from it |

---

## 6. Proposed ResearchFlow domain model

### 6.1 Design principles

1. `Workspace`, `User`, `Project` and `ResearchTask` remain canonical. Time Tracking adds **no parallel** workspace/user/project/task models.
2. Every `TimeEntry` carries `workspaceId`; every query is workspace-scoped.
3. `TimeEntry.projectId` and `TimeEntry.taskId` use composite foreign keys `(workspaceId, projectId) -> Project(workspaceId, id)` and `(workspaceId, taskId) -> ResearchTask(workspaceId, id)`, so cross-workspace references fail at the database.
4. A timer is a **persistent `TimeEntry` row with `endedAt = NULL`**, not an in-memory variable and not a separate process session.
5. Duration is derived, never stored. UTC instants are authoritative; a timezone snapshot preserves local-day attribution.
6. Concurrency is enforced by database constraints, not by a cache lock.
7. Historical attribution uses nullable user/actor foreign keys plus immutable name snapshots, matching ResearchFlow's existing D-11 pattern (`paper-viewer/docs/architecture/P3-PRODUCT-DECISIONS.md:29`; `AuditEvent` at `packages/db/prisma/schema.prisma:1588-1608`).
8. Deletion is recoverable and auditable; a hard purge is an explicit operational action, not a normal API action.

### 6.2 Proposed Prisma models (design only — do not apply)

```prisma
/// Time tracking activity classification. Deliberately small; tags can be added
/// later without changing the TimeEntry identity.
enum TimeEntryActivity {
  RESEARCH_READING
  RESEARCH_WRITING
  ANALYSIS
  MEETING
  ADMIN
  OTHER
}

enum TimeEntrySource {
  TIMER
  MANUAL
  IMPORT
}

enum TimeEntryEventAction {
  STARTED
  STOPPED
  EDITED
  DELETED
  RESTORED
}

model TimeEntry {
  id                    String             @id @default(cuid())
  workspaceId           String
  /// Attributed person. Nullable only after User deletion; snapshot preserves history.
  userId                String?
  userNameSnapshot      String
  userEmailSnapshot     String?
  createdById           String?
  createdByNameSnapshot String

  description           String             @default("")
  startedAt             DateTime
  /// NULL means the timer is still running.
  endedAt               DateTime?
  /// IANA timezone captured when the entry was created.
  timezone              String
  activity              TimeEntryActivity?
  source                TimeEntrySource    @default(TIMER)

  projectId             String?
  taskId                String?

  /// Optimistic concurrency for edits.
  version               Int                @default(1)

  deletedAt             DateTime?
  deletedById           String?
  deletedByNameSnapshot String?

  createdAt             DateTime           @default(now())
  updatedAt             DateTime           @updatedAt

  workspace             Workspace          @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  user                  User?              @relation("TimeEntryUser", fields: [userId], references: [id], onDelete: SetNull)
  createdBy             User?              @relation("TimeEntryCreatedBy", fields: [createdById], references: [id], onDelete: SetNull)
  deletedBy             User?              @relation("TimeEntryDeletedBy", fields: [deletedById], references: [id], onDelete: SetNull)
  project               Project?           @relation(fields: [workspaceId, projectId], references: [workspaceId, id], onDelete: Restrict)
  task                  ResearchTask?      @relation(fields: [workspaceId, taskId], references: [workspaceId, id], onDelete: Restrict)
  events                TimeEntryEvent[]

  @@unique([workspaceId, id])
  @@index([workspaceId, startedAt])
  @@index([workspaceId, userId, startedAt])
  @@index([workspaceId, projectId, startedAt])
  @@index([workspaceId, taskId, startedAt])
  @@index([workspaceId, deletedAt])
}

/// Append-only field history for a time entry. Never updated or deleted by the app.
model TimeEntryEvent {
  id                String               @id @default(cuid())
  workspaceId       String
  timeEntryId       String
  action            TimeEntryEventAction
  actorId           String?
  actorNameSnapshot String
  /// JSON object containing only the changed fields, before/after.
  changes           Json?
  createdAt         DateTime             @default(now())

  workspace         Workspace            @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  timeEntry         TimeEntry            @relation(fields: [workspaceId, timeEntryId], references: [workspaceId, id], onDelete: Cascade)
  actor             User?                @relation("TimeEntryEventActor", fields: [actorId], references: [id], onDelete: SetNull)

  @@index([workspaceId, timeEntryId, createdAt])
  @@index([workspaceId, action, createdAt])
}
```

Add User fields for defaults:

```prisma
model User {
  // existing fields...
  timezone      String @default("UTC")
  weekStartsOn  Int    @default(1) // 1 = Monday; validate 0..6
}
```

No `TimeEntryTag` table is proposed for the MVP. `activity` covers the required "optional classification". If tags are later approved, add a workspace-scoped `TimeEntryTag` and a `TimeEntryTagLink` join table with composite FKs; do not copy Solidtime's JSONB array of tag IDs.

### 6.3 Database constraints and indexes (raw SQL in the migration)

```sql
-- Time order. A running entry has no end; a completed entry must not end before it starts.
ALTER TABLE "TimeEntry"
  ADD CONSTRAINT "TimeEntry_time_order"
  CHECK ("endedAt" IS NULL OR "endedAt" >= "startedAt");

-- A manual entry is always completed; only a timer may be open.
ALTER TABLE "TimeEntry"
  ADD CONSTRAINT "TimeEntry_manual_is_completed"
  CHECK ("source" <> 'MANUAL' OR "endedAt" IS NOT NULL);

-- One running timer per user, globally. This replaces Solidtime's cache lock.
CREATE UNIQUE INDEX "TimeEntry_one_active_per_user"
  ON "TimeEntry" ("userId")
  WHERE "endedAt" IS NULL
    AND "deletedAt" IS NULL
    AND "userId" IS NOT NULL;

-- No overlapping completed entries for the same user. Adjacent intervals are allowed
-- because the range is half-open [start, end).
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE "TimeEntry"
  ADD CONSTRAINT "TimeEntry_no_overlap"
  EXCLUDE USING gist (
    "userId" WITH =,
    tsrange("startedAt", "endedAt", '[)') WITH &&
  )
  WHERE ("endedAt" IS NOT NULL AND "deletedAt" IS NULL AND "userId" IS NOT NULL);

-- Append-only TimeEntryEvent, following the AuditEvent pattern.
CREATE OR REPLACE FUNCTION "TimeEntryEvent_append_only"()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'TimeEntryEvent is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "TimeEntryEvent_no_update"
BEFORE UPDATE ON "TimeEntryEvent"
FOR EACH ROW EXECUTE FUNCTION "TimeEntryEvent_append_only"();

CREATE TRIGGER "TimeEntryEvent_no_delete"
BEFORE DELETE ON "TimeEntryEvent"
FOR EACH ROW EXECUTE FUNCTION "TimeEntryEvent_append_only"();

CREATE TRIGGER "TimeEntryEvent_no_truncate"
BEFORE TRUNCATE ON "TimeEntryEvent"
FOR EACH STATEMENT EXECUTE FUNCTION "TimeEntryEvent_append_only"();
```

Notes:

- If the product decides one timer **per workspace** instead of one per user, add `"workspaceId"` to the active unique index and to the exclusion constraint. This is a product decision (§11, UD1).
- `btree_gist` is required for `userId WITH =`; it is available on standard PostgreSQL and Neon. Confirm on the target deployment before committing.
- The `EXCLUDE` constraint allows a running entry (`endedAt NULL`) to coexist with completed entries because the predicate excludes it; the partial unique index prevents more than one running entry per user.
- `onDelete: Restrict` for Project/Task means a project with time entries cannot be hard-deleted. ResearchFlow already treats projects as archivable (`Project.archived` at `packages/db/prisma/schema.prisma:635-656`); update `deleteProject` (`apps/web/lib/projects.ts:226-267`) to return `PROJECT_NOT_EMPTY` when time entries exist.

### 6.4 Active timer representation: why `TimeEntry.endedAt = NULL`

| Option | Verdict | Reason |
|---|---|---|
| In-memory process variable | Reject | Lost on restart; does not work across instances; violates the persistent-state requirement |
| Separate `ActiveTimer` table + `TimeEntry` on stop | Reject for MVP | Duplicates project/task/description state; requires a two-table transaction; creates divergence and recovery edge cases |
| `TimeEntry` with nullable `endedAt` + partial unique index | **Adopt** | Single source of truth; crash-safe; stop is a conditional update; matches Solidtime's proven model but adds the DB guarantee Solidtime lacks |
| Cache/Redis lock only | Reject | Not durable; not authoritative; file driver is host-local in Solidtime's default config |

### 6.5 State machine and concurrency algorithms

```text
(none) --start--> RUNNING --stop--> COMPLETED --edit--> COMPLETED
                     |                   |
                     |                   +--delete--> DELETED --restore--> COMPLETED
                     +--delete--> DELETED (only if authorised)
COMPLETED --start new--> RUNNING (a new row; never restart the old row)
```

**Start:**

```ts
// Inside prisma.$transaction:
// 1. Resolve workspace context (authoritative).
// 2. Insert TimeEntry with endedAt = null, source = TIMER, startedAt = now,
//    userId = actor.id, timezone = validated input or user default.
// 3. Database partial unique index permits exactly one running row per user.
// 4. On Prisma P2002 / PostgreSQL 23505 -> 409 TIMER_ALREADY_RUNNING.
// 5. Write TimeEntryEvent { action: STARTED } in the same transaction.
```

**Stop:**

```ts
// Conditional update is the idempotency boundary:
const result = await tx.timeEntry.updateMany({
  where: { id, workspaceId, userId, endedAt: null, deletedAt: null },
  data: { endedAt: now, version: { increment: 1 } }
});
if (result.count === 0) {
  // Already stopped (or not found / not owned): return 409 or current entry.
}
await tx.timeEntryEvent.create({ /* STOPPED, actor snapshot */ });
```

**Manual create:**

```ts
// Require endedAt; validate endedAt >= startedAt; insert.
// The exclusion constraint rejects overlaps; catch 23P01 -> 409 OVERLAP.
```

**Edit:**

```ts
// updateMany({ where: { id, workspaceId, version }, data: { ...changes, version: { increment: 1 } } })
// count === 0 -> 409 VERSION_CONFLICT / 404.
// Write EDITED event with before/after diff in the same transaction.
```

**Delete / restore:**

```ts
// Soft delete: updateMany({ where: { id, workspaceId, version }, data: { deletedAt, deletedById, ... } })
// Write DELETED event. Restore sets deletedAt = null and writes RESTORED.
```

**Why this is safe:** the unique/exclusion constraints are enforced by PostgreSQL under concurrent writes; no application lock is required. A failed transaction writes neither the entry nor the event.

### 6.6 Timezone and historical attribution

- Store `startedAt` and `endedAt` as UTC instants (Prisma `DateTime`, `timestamp(3)`).
- Store `timezone` on each entry (IANA name, validated with `Intl.DateTimeFormat` or `Temporal.ZonedDateTime`). This is the timezone in effect when the user recorded the work.
- Default to `User.timezone`; allow a client-supplied timezone only if it validates and the user is a member of the workspace.
- Timesheets and reports accept an explicit `timezone` query parameter (default: user timezone) and use SQL `AT TIME ZONE` per row, so DST transitions inside the range are respected.
- A user moving timezone does not rewrite historical local days when reports use the entry's snapshot. A report can still be generated in a different timezone by explicit request; state that in the response metadata.
- DST tests must cover spring-forward (23h day) and fall-back (25h day). Solidtime's `cellMath.localDayBounds` is a useful reference (`solidtime/resources/js/utils/timesheet/cellMath.ts:29-42`).

### 6.7 Project and ResearchTask integration

- `projectId` and `taskId` are independently optional. Do **not** copy Solidtime's rule that a task must belong to the selected project; ResearchFlow's `ResearchTask` has no `projectId` (`packages/db/prisma/schema.prisma:1204-1248`).
- On create/update:
  - Resolve workspace via `resolveApiWorkspace(workspaceId, { writable: true })`.
  - Verify the project/task ID belongs to the workspace (the composite FK is the final authority).
  - For a task, require `canReadResearchTasks(role)` (all ACTIVE members) — do not invent a new task permission. This preserves the existing task authorization (`packages/core/src/research-tasks.ts:111-113`).
  - Reject new links to archived tasks/projects; allow viewing/editing existing historical links.
- Do not auto-change `ResearchTask.status` when time is tracked in the MVP. That would create a second workflow state machine and conflict with `canTransitionResearchTaskAsActor` (`packages/core/src/research-tasks.ts:137-146`). A later explicit decision can add "start tracking moves TODO -> IN_PROGRESS" with its own audit.
- Do not create a `projectId` on `ResearchTask` merely to satisfy time tracking.

### 6.8 Authorization model

Use pure helpers in `packages/core` (new module, e.g. `packages/core/src/time-tracking.ts`) and route handlers that call `resolveApiWorkspace`:

| Capability | Member | Admin | Owner | Notes |
|---|---|---|---|---|
| View own time entries | ✅ | ✅ | ✅ | Always own |
| View all workspace time entries | ❌ | ✅ | ✅ | Admin/owner see member timesheets; this is a product decision |
| Create own timer/manual entry | ✅ | ✅ | ✅ | Requires ACTIVE membership + writable workspace |
| Create entry for another member | ❌ | ✅ | ✅ | Optional; defer if not needed |
| Edit own entry | ✅ | ✅ | ✅ | Until deleted/archived policy |
| Edit any entry | ❌ | ✅ | ✅ | Admin/owner |
| Delete own entry (soft) | ✅ | ✅ | ✅ | Audit event |
| Delete any entry (soft) | ❌ | ✅ | ✅ | Admin/owner |
| Restore deleted entry | ✅ (own, within retention) | ✅ | ✅ | Product decision on retention |
| View timesheet (self) | ✅ | ✅ | ✅ | Own |
| View timesheet (member) | ❌ | ✅ | ✅ | Admin/owner |
| View workspace reports | ❌ | ✅ | ✅ | Or allow own-scope reports for members |
| Export CSV (self) | ✅ | ✅ | ✅ | No cross-workspace data |
| Export CSV (workspace) | ❌ | ✅ | ✅ | Admin/owner |

Use `canManageWorkspaceSettings(role)` for admin/owner (`packages/core/src/permissions.ts:5-7`) and add `canViewAllTimeEntries`, `canManageTimeEntries`, `canRestoreTimeEntry` helpers. Do not add a parallel role table.

### 6.9 API surface (proposed)

All routes under `/api/w/[workspaceId]/` and resolved through `resolveApiWorkspace`:

| Method | Path | Purpose | Auth |
|---|---|---|---|
| `GET` | `/timer` | Current active timer for the caller (workspace-scoped) | Member |
| `POST` | `/timer/start` | Start a persistent timer | Member |
| `POST` | `/timer/stop` | Stop the active timer (server time by default) | Member |
| `PATCH` | `/timer` | Edit description/project/task/activity while running | Member |
| `GET` | `/time-entries` | List own (member) or all (admin/owner) with date/project/task filters | Member/Admin |
| `POST` | `/time-entries` | Create a completed manual entry | Member |
| `GET` | `/time-entries/[id]` | Read one entry | Owner/Admin |
| `PATCH` | `/time-entries/[id]` | Edit with version check | Owner/Admin |
| `DELETE` | `/time-entries/[id]` | Soft delete | Owner/Admin |
| `POST` | `/time-entries/[id]/restore` | Restore | Owner/Admin |
| `GET` | `/timesheet` | Week view for self or member (admin/owner) | Member/Admin |
| `GET` | `/reports/time` | Aggregated date-range report with `groupBy`/`subGroup` | Member/Admin |
| `GET` | `/reports/time/export.csv` | CSV export | Member/Admin |

Error codes: `TIMER_ALREADY_RUNNING` (409), `TIMER_NOT_RUNNING` (409), `TIME_ENTRY_OVERLAP` (409), `VERSION_CONFLICT` (409), `TIME_ENTRY_NOT_FOUND` (404), `WORKSPACE_ARCHIVED` (403), `TASK_ARCHIVED` (409), `PROJECT_ARCHIVED` (409).

### 6.10 Audit/history model

Two layers are appropriate:

1. **`TimeEntryEvent`** — product-level per-entry history (started, stopped, edited, deleted, restored), append-only, with actor snapshots and changed-field diffs. This is the primary audit trail for time tracking.
2. **`AuditEvent`** — existing security audit for actions that are security-sensitive (e.g., admin deletion/restoration of another member's entry). Add explicit `AuditAction` values only if the security policy requires it; do not overload `AuditEvent.metadata` with full time-entry snapshots.

This is consistent with ResearchFlow's distinction between `Activity` (feed) and `AuditEvent` (security audit) (`packages/db/prisma/schema.prisma:1531-1608`) and avoids making the product feed authoritative.

---

## 7. Security and tenant-isolation assessment

### 7.1 Solidtime's model

- Tenant root: `Organization`.
- Membership: `Member` pivot with role; `CheckOrganizationMember` middleware rejects non-members.
- Every time-entry query includes `organization_id`.
- Resource-level checks compare `time_entry.organization_id` to the route organisation.
- Roles: owner/admin/manager/employee/placeholder; permission store hard-coded.
- Public report share is an intentional unauthenticated capability via `share_secret`.

### 7.2 Weaknesses relevant to ResearchFlow

| Weakness | Evidence | ResearchFlow mitigation |
|---|---|---|
| No DB-level tenant composite FK for time entry -> project/task/member | `time_entries` has simple FKs only (`schema dump:1026-1062`); app validation only | Composite FKs `(workspaceId, projectId)` and `(workspaceId, taskId)`; workspace-scoped queries |
| Active timer uniqueness is app-level only | `TimeEntryController.php:618-626`; non-unique partial index `2026_08_24...:73` | Partial unique index on `(userId) WHERE endedAt IS NULL` |
| Overlap is app-level, opt-in, no transaction | `TimeEntryController.php:66-101`; org setting migration | PostgreSQL exclusion constraint; app pre-check for friendly error |
| No `end >= start` DB check | schema dump `:436-453`; correction command | `CHECK (endedAt IS NULL OR endedAt >= startedAt)` |
| Cache lock not multi-node | default `CACHE_DRIVER=file` | DB constraints; no shared cache dependency |
| Hard delete, no restore | `destroy` `:899-922`; no SoftDeletes | Soft delete + `TimeEntryEvent` + explicit restore |
| Public report exposes aggregated org data | `Public/ReportController.php:30-96` | Do not implement public sharing in MVP; if added, token expiry/revocation/audit and tenant-scoped aggregation |
| Cross-org active endpoint returns entry IDs | `UserTimeEntryController.php:24-47` | Workspace-scoped `GET /timer`; if active in another workspace, return opaque 409 without IDs |
| CSV formula injection not defended | Solidtime `SECURITY.md` lists it out of scope | Escape leading `= + - @` and control characters in CSV exports |
| No Row Level Security | whole codebase | Keep application-level scoping + composite FKs; consider RLS only if threat model demands it |

### 7.3 Threat model and required tests

| Threat | Required control | Test |
|---|---|---|
| Cross-workspace IDOR on `timeEntryId` | Query by `{ id, workspaceId }`; return 404, never 403 with existence leak | Member A requests B's entry -> 404 |
| Cross-workspace project/task link | Composite FKs; validate IDs scoped to workspace | Insert/API with foreign project/task -> 404/409 |
| Duplicate active timers | Partial unique index; catch 23505 | Two concurrent `POST /timer/start` -> one row |
| Overlapping entries | Exclusion constraint; catch 23P01 | Four overlap shapes; adjacency; concurrent inserts |
| Timer leak across workspaces | `GET /timer` scoped; opaque conflict | Active in A, start in B -> 409 with no A IDs |
| Unauthorised admin view | Role helper checks | Member cannot list another member's entries |
| Archived workspace writes | `requireWritableWorkspaceContext` | All mutation routes -> 403 |
| Deleted entry resurrection by guess | Soft delete filter + restore permission | Member cannot restore another's entry |
| User deletion / departed member | `userId` SetNull + snapshots; close active timer in transaction | Delete user; historical entry still renders name; no orphan active timer |
| CSV injection | Escape cells starting with formula characters | Export malicious description -> literal text |
| Timezone spoofing | Validate IANA; fallback to user default | Invalid `timezone` -> 400 |
| Clock skew | Use server time for stop; bounded client timestamps | Future timestamp beyond tolerance -> 400 |
| Report data leakage via filters | Validate all filter IDs belong to workspace | Foreign project ID -> empty/404 |
| Audit tampering | Append-only triggers on `TimeEntryEvent` | UPDATE/DELETE/TRUNCATE fails |

### 7.4 Authorization and ResearchFlow task authority

- `ResearchTask` visibility is workspace-structural: every ACTIVE member may read the workspace task list (`packages/core/src/research-tasks.ts:105-113`).
- Editing a task is creator or OWNER/ADMIN (`:125-130`); transitions additionally allow the current assignee (`:137-146`).
- Time tracking must **not** bypass those rules. A member may link their own time entry to a task they can read; they do not gain task edit rights, assignment rights, or archive rights. If the task is archived, reject new time links but keep historical links readable.
- Do not create a `TimeEntryTaskPermission` or project-member layer. That would be a parallel authorization model, which the brief forbids.

---

## 8. Licence and provenance assessment

### 8.1 Compatibility summary

| Question | Finding | Confidence |
|---|---|---|
| Is Solidtime's code under AGPL? | Yes, `AGPL-3.0-or-later` (`composer.json:6`; `LICENSE.md`) | High |
| Is ResearchFlow under AGPL? | Yes, AGPL-3.0 (`README.md:13`, `:218`; `LICENSE`) | High |
| Can AGPL code be combined with AGPL code? | Generally yes; the combined work remains AGPL. `-or-later` allows choosing v3. | Medium-high; legal review required |
| Must copyright notices be retained? | Yes; retain `Copyright (C) 2024 Gregor Vostrak & Constantin Graf` and the AGPL text | High |
| Must modified files be marked? | AGPL §5(a) requires prominent notices of modified files and dates; add a provenance header per derived file | High |
| Does network use trigger source disclosure? | Yes, AGPL §13; ResearchFlow already states this obligation in README line 218 | High |
| Are there incompatible dependencies? | No incompatible dependency found on the inspected path; `nette/*` dual-license packages allow BSD-3-Clause | Medium; lockfile scan only |
| Is trademark use allowed? | AGPL does not grant trademark rights; do not use "solidtime" branding or imply endorsement | Medium-high; legal review |

### 8.2 What must be retained if code is copied

1. The full AGPL-3.0 text (already in `paper-viewer/LICENSE`).
2. The upstream copyright notice for Solidtime authors.
3. A `THIRD_PARTY_NOTICES.md` (or equivalent) entry containing:
   - upstream repository URL;
   - inspected commit SHA;
   - licence (`AGPL-3.0-or-later`);
   - list of copied files/symbols;
   - a statement that ResearchFlow modified them and the modification date.
4. A per-file header in each derived file, e.g.:

```text
Derived from solidtime-io/solidtime commit ec74a1d841c7c0016aa20391ff02ea97560adb1d.
Copyright (C) 2024 Gregor Vostrak & Constantin Graf.
Licensed under the GNU Affero General Public License v3.0 or later.
Modified by ResearchFlow on <date>: <short description>.
```

5. If ResearchFlow distributes a modified network service, a clear source-availability path that satisfies AGPL §13. ResearchFlow's existing README already acknowledges this obligation.

### 8.3 What this audit does not decide

This is not legal advice. The following require counsel review before any extraction:

- Whether a proposed extraction is a derivative work or an independent reimplementation.
- Whether the chosen attribution/notice format satisfies AGPL §§4–6 and §13.
- Whether ResearchFlow's deployment model (Vercel/Neon/self-hosted) satisfies the source offer in practice.
- Whether time-tracking data triggers employee-monitoring, works-council, GDPR or local labour-law obligations.
- Whether the Solidtime trademark or UI trade dress can be referenced in marketing.
- Whether future Solidtime licence changes affect a pinned commit (they do not retroactively, but the project should record the pinned SHA).

### 8.4 Practical provenance recommendation

Prefer **clean reimplementation from this report's behavioural specification** over copying PHP/Vue code. This is not because the licence forbids reuse — both projects are AGPL — but because:

- The code cannot run in ResearchFlow's stack without a rewrite anyway.
- A clean reimplementation keeps the provenance surface small and auditable.
- The only plausible direct ports are small pure TypeScript algorithms (`cellMath.ts`, `breakPlacementMath.ts`, duration formatting). If those are ported, use the notice/header above and record the exact commit.

---

## 9. Implementation roadmap with acceptance criteria

### Stage 0 — Decisions and ADRs (2–3 days)

**Deliverables:** ADRs/decision records for timer scope (global vs per workspace), overlap policy, timezone snapshot, soft-delete retention, admin visibility, activity taxonomy, whether tags/breaks/saved reports are in scope.

**Dependencies:** none.

**Acceptance criteria:**
- Product owner signs off on UD1–UD6 in §11.
- ADR text states that `Workspace`, `User`, `Project`, `ResearchTask` remain canonical.
- Legal review is opened for AGPL/provenance and privacy/employee-monitoring.

### Stage 1 — Domain model and migration (3–5 days)

**Deliverables:** additive Prisma migration for `TimeEntry`, `TimeEntryEvent`, `User.timezone`, `User.weekStartsOn`; raw SQL constraints/indexes/triggers; migration tests.

**Dependencies:** Stage 0 decisions.

**Acceptance criteria:**
- `prisma migrate deploy` succeeds on an empty PostgreSQL database.
- `prisma migrate diff` reports no drift.
- Cross-workspace project/task insert fails at the DB.
- `endedAt < startedAt` insert fails.
- Two open `TimeEntry` rows for the same user fail (partial unique).
- Overlapping completed entries fail (exclusion).
- `TimeEntryEvent` update/delete/truncate fails.
- `TimeEntryEvent` cascade on hard workspace purge is tested.

### Stage 2 — Timer engine (4–6 days)

**Deliverables:** `GET /timer`, `POST /timer/start`, `POST /timer/stop`, `PATCH /timer`; server-side now for stop; start/stop events; React hook.

**Dependencies:** Stage 1.

**Acceptance criteria:**
- Start creates exactly one open row; a second concurrent start returns `409 TIMER_ALREADY_RUNNING`.
- Stop is idempotent under concurrent requests; only one `STOPPED` event.
- Reload/refetch after a server restart returns the same active timer (Playwright + API test).
- Starting in workspace B while a timer is active in A returns an opaque `409` with no A IDs.
- Archived workspace rejects start/stop with 403.
- No in-memory timer state is required for correctness.

### Stage 3 — Manual time entry (2–3 days)

**Deliverables:** `POST /time-entries` manual create; validation; activity; timezone; duration calculation.

**Dependencies:** Stage 1.

**Acceptance criteria:**
- Manual entry requires `startedAt` and `endedAt`.
- `endedAt >= startedAt` is enforced at API and DB.
- Overlaps return `409 TIME_ENTRY_OVERLAP`.
- Invalid IANA timezone returns 400; missing timezone uses user default.
- Duration is computed, not stored; API returns integer seconds.
- Cross-workspace project/task IDs return 404.

### Stage 4 — Time entry management (4–6 days)

**Deliverables:** `GET/PATCH/DELETE /time-entries/[id]`, `POST /restore`, version checks, soft delete, `TimeEntryEvent` history.

**Dependencies:** Stages 1–3.

**Acceptance criteria:**
- Edit with stale `version` returns 409; no silent last-write-wins.
- Every mutation writes exactly one `TimeEntryEvent` in the same transaction.
- Soft-deleted entries are excluded from lists/reports/timer uniqueness.
- Restore is authorised and audited; deleted entry keeps snapshots.
- Hard purge is not exposed via the API.
- User deletion leaves historical entries readable with snapshots and closes any active timer.

### Stage 5 — Task/Project integration (2–3 days)

**Deliverables:** project/task selectors in API/UI; archived handling; task access checks.

**Dependencies:** Stages 1–4; existing `ResearchTask`/`Project` APIs.

**Acceptance criteria:**
- A time entry can link to a `Project` and/or `ResearchTask` in the same workspace.
- A cross-workspace ID is rejected at DB and API.
- A member can link only tasks they can read; no task edit/assignment rights are granted.
- Archived task/project cannot receive new links; historical links render.
- Project hard delete is blocked when time entries exist; archive remains available.

### Stage 6 — Member timesheets (5–8 days)

**Deliverables:** `GET /timesheet` self/admin; week/day grouping; timezone/DST handling; pagination.

**Dependencies:** Stages 1–5.

**Acceptance criteria:**
- Member sees only own entries; admin/owner can request a member.
- Week boundaries respect `weekStartsOn` and the requested timezone.
- DST spring-forward and fall-back weeks produce 23h/25h days correctly.
- Entries crossing midnight appear in both affected local days or are clipped according to a documented rule.
- Empty weeks render zero rows, not an error.
- Large weeks paginate without duplicates/omissions.

### Stage 7 — Reports and analytics (6–9 days)

**Deliverables:** `GET /reports/time` with date range, group/sub-group; duration totals; CSV export.

**Dependencies:** Stages 1–6.

**Acceptance criteria:**
- Totals match a hand-computed fixture for each grouping type.
- Grouping by day/week/month/year uses local timezone and respects DST.
- Grouping by user/project/task/activity works; foreign filter IDs are rejected/empty.
- CSV header/rows are stable; timestamps are ISO/UTC or documented local time; formula injection is escaped.
- No cross-workspace data appears in any report or export.
- Query plan uses the time-entry indexes for a 100k-row fixture (or documented threshold).

### Stage 8 — UI integration (8–12 days)

**Deliverables:** timer control, entry editor, timesheet, project/task selectors, report table/CSV; i18n; accessibility.

**Dependencies:** Stages 2–7.

**Acceptance criteria:**
- Timer starts/stops from the UI and survives reload.
- Entry editor validates and surfaces 409 overlap/version errors.
- Timesheet week navigation and cell edits work on desktop and mobile widths.
- Project/task selectors search, show archived state, and never show another workspace.
- Keyboard-only and screen-reader paths work for the timer and editor.
- Chinese and English strings are complete; no hard-coded English.

### Stage 9 — Security and regression tests (4–6 days)

**Deliverables:** full authorization matrix, IDOR tests, concurrency tests, CSV injection, timezone fuzzing, Playwright regression.

**Dependencies:** all prior stages.

**Acceptance criteria:**
- Every route has 401/403/404 tests for unauthenticated, non-member, member, admin and owner.
- Concurrent start/stop/edit/delete tests pass under a real PostgreSQL instance.
- Cross-workspace project/task/time-entry IDs cannot be read or written.
- Archived workspace is read-only.
- User deletion/restoration tests preserve attribution.
- CSV injection and timezone edge cases pass.
- No high-severity finding remains open; medium findings have an owner and date.

---

## 10. Estimated implementation complexity

### 10.1 Effort by area

| Area | MVP (days) | Full (days) | Notes |
|---|---:|---:|---|
| Stage 0 decisions/ADRs | 2–3 | 2–3 | Legal/privacy review runs in parallel |
| Domain model + migration | 3–5 | 4–6 | Raw SQL constraints/triggers are the main work |
| Timer engine | 4–6 | 4–6 | Concurrency tests are essential |
| Manual entry | 2–3 | 2–3 | Straightforward once schema is right |
| Entry management | 4–6 | 5–7 | Soft delete, events, versioning |
| Project/task integration | 2–3 | 2–3 | Existing APIs reduce work |
| Timesheets | 3–4 (basic) | 5–8 (full) | DST and cell editing drive cost |
| Reports/CSV | 4–6 (basic) | 6–9 (full) | Grouping/gap fill/perf |
| UI integration | 6–8 | 8–12 | React rebuild, not Vue port |
| Security/regression | 3–4 | 4–6 | Real DB concurrency tests |
| Documentation/rollout | 1–2 | 2–3 | ADRs, API docs, runbook |
| **Total** | **~30–45** | **~45–70** | One senior full-stack engineer |

### 10.2 What drives the estimate

- **Not extraction.** There is almost no code to extract. The estimate is dominated by native implementation, testing and product decisions.
- **Database correctness.** Partial unique + exclusion constraint + composite FKs + append-only triggers are small SQL but require careful migration testing.
- **Timezone/DST.** The difference between a demo and a trustworthy timesheet is entirely in local-day boundaries, week starts and DST.
- **UI.** Vue components are visually useful but structurally incompatible; React rebuild is the largest single block.
- **Scope discipline.** Adding clients, billing, project members, imports, breaks, PDF/XLSX or public report sharing would roughly double the estimate. Do not include them in the MVP.

### 10.3 Reuse-adjusted conclusion

Solidtime reduces **design uncertainty**, not implementation time. A team that reads Solidtime's tests and aggregation service can avoid a month of rediscovery; it should not expect to save that month by copying code.

---

## 11. Risks and unresolved decisions

### 11.1 Risk register

| Risk | Impact | Likelihood | Mitigation | Owner |
|---|---|---|---|---|
| AGPL/provenance non-compliance if code is copied without notices | High (legal) | Medium | Prefer reimplementation; if copying, add notices and obtain counsel review (§8) | Product + legal |
| Cross-workspace data leak | High (security) | Medium | Composite FKs; every query `workspaceId`; IDOR tests; no client-supplied workspace override | Backend |
| Duplicate active timers under concurrency | High (data integrity) | Medium if cache-only | DB partial unique index; test two concurrent starts | Backend |
| Overlapping entries under concurrency | High (billing/report trust) | Medium | DB exclusion constraint; app pre-check; concurrency tests | Backend |
| Timezone/DST errors | High (wrong reports) | High | UTC instants + timezone snapshot; DST fixtures; explicit week start | Backend/UI |
| Reporting performance at scale | Medium | Medium | Workspace/date indexes; SQL aggregation; measure at 100k rows | Backend |
| Soft-delete/restore semantics unclear | Medium | High | Decide retention and who can restore before Stage 1 | Product |
| User deletion leaves an orphan active timer | Medium | Low | Close active timer transactionally on user deletion; test | Backend |
| Project hard delete blocked by time entries | Medium (UX) | Medium | Document archive-first; update `deleteProject` error | Backend |
| CSV formula injection | Medium | Medium | Escape `= + - @` and control chars; test | Backend |
| Time-tracking privacy/employee monitoring | High (legal/HR) | Medium | Privacy review; access controls; retention; no covert tracking | Product + legal |
| Scope creep (billing/clients/imports/PDF) | High (schedule) | High | Explicit non-goals; stage gates | Product |
| Clock skew/future timestamps | Medium | Medium | Server time for stop; bounded client timestamps; validation | Backend |
| `btree_gist` unavailable on target Postgres | Medium | Low | Verify Neon/self-hosted; fallback to serialised app check + advisory lock | Backend |

### 11.2 Unresolved decisions (must be closed before Stage 1)

| ID | Decision | Options | Recommendation |
|---|---|---|---|
| UD1 | Timer scope: one per user globally, or one per workspace? | Global (Solidtime-like) / per workspace | Global one active timer per user; workspace-scoped API; opaque cross-workspace conflict |
| UD2 | Overlap policy | Allow / warn / reject | Reject overlapping completed entries per user; allow adjacent |
| UD3 | Timezone source | User current / per-entry snapshot / both | Both: `User.timezone` default + per-entry snapshot; reports accept explicit tz |
| UD4 | Deletion | Hard delete / soft delete / retention window | Soft delete + restore for owner/admin/creator; define retention |
| UD5 | Activity/tags | Enum / tags / both | Activity enum for MVP; tags later via join table |
| UD6 | Admin visibility of member time | None / aggregate only / full | Full for owner/admin; own-only for members |
| UD7 | Saved reports/public sharing | Stateless / saved / public | Stateless MVP; saved/public only if product requires |
| UD8 | Rounding | Off / report-only / stored | Report-only if needed; never mutate stored timestamps |
| UD9 | Export formats | CSV / XLSX / PDF | CSV only in MVP |
| UD10 | Breaks | Off / simple / placement solver | Off in MVP; do not port `breakPlacementMath` until needed |
| UD11 | User deletion active timer | Block deletion / close / orphan | Close active timer in the deletion transaction; keep history |
| UD12 | Project hard delete | Block / cascade / orphan | Block when time entries exist; archive instead |
| UD13 | Privacy/employee monitoring | No monitoring / aggregate only / full | Legal review; default to user-owned data + admin aggregate/full per policy |

---

## 12. Final recommendation

**Proceed with a native Time Tracking module, using Solidtime as a reference only.**

1. **Do not deploy or vendor Solidtime.** It is a Laravel/Vue application with its own organisation, member, project-member, client and billing domains. Running it beside ResearchFlow would create exactly the parallel product the decision forbids.
2. **Adopt these Solidtime ideas:** persistent timer as an open time-entry row; UTC `start`/nullable `end`; optional project/task; SQL aggregation with timezone-aware grouping; a week-based timesheet UX; detailed CSV export; behavioural tests for overlap, timer reload and timezone edges.
3. **Reject or improve these Solidtime choices:** cache-lock-only timer uniqueness; application-level overlap checks; no `end >= start` DB check; hard delete without restore; JSONB tag-ID arrays; organisation/member role store; project members; clients/billing; PDF/XLSX/import; public report sharing in MVP.
4. **Build the ResearchFlow model** in §6: `TimeEntry` with `workspaceId`, `userId`, `startedAt`, nullable `endedAt`, timezone snapshot, activity, optional project/task, soft delete and version; `TimeEntryEvent` append-only; composite FKs; partial unique active timer; exclusion constraint; DB time-order checks.
5. **Use ResearchFlow authorization as-is:** `getWorkspaceContext()` / `resolveApiWorkspace()`, `WorkspaceRole`, `canManageWorkspaceSettings`, `canReadResearchTasks`. Do not create a parallel permission model.
6. **Stage the work** as §9. Stage 1 and Stage 2 are the critical path; nothing else should start until the DB constraints and concurrency tests are green.
7. **Handle provenance before copying anything.** Prefer clean reimplementation. If any pure TypeScript algorithm is ported, add the notice/header from §8.2, record commit `ec74a1d841c7c0016aa20391ff02ea97560adb1d`, and obtain legal review.

**Bottom line:** Solidtime is a strong **domain and UX reference** and a weak **code reuse target** for this stack. The fastest safe path is a native, database-constrained implementation that borrows Solidtime's semantics and tests while discarding its framework, organisation model and billing-oriented scope.

---

## Appendix A — Repository safety and Git status

### A.1 Path verification

- The session working directory `/home/mehd/Researcher_Lab` is **not** a Git repository.
- The ResearchFlow repository is `/home/mehd/Researcher_Lab/paper-viewer`.
- Branch: `feat/llm-api-key-encryption`.
- HEAD: `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd`.
- The upstream clone was created outside the repository at `/tmp/opencode/solidtime`; it does not affect ResearchFlow.

### A.2 Operations performed

- Read-only inspection of ResearchFlow source, schema, docs and tests.
- Read-only inspection of the Solidtime shallow clone.
- No dependencies installed.
- No Prisma schema or migration edited.
- No `pnpm`/`next`/`vitest`/database command run against ResearchFlow.
- No `git add`, `commit`, `push`, `reset`, `clean`, `stash`, `rebase`, `checkout`, `restore` or other write operation.
- Only repository write: this report file.

### A.3 Status notes

- At audit start, `git status --porcelain=v1 -uall` reported **234** entries. The repository already had extensive uncommitted work, including `packages/db/prisma/schema.prisma`, `packages/core/src/permissions.ts`, `docs/architecture/*`, and many library/Research Library L1a files.
- During the audit, a concurrent Research Library L1a workstream modified/add files such as `apps/web/lib/library-access.ts`, `apps/web/lib/library-catalog.ts`, `apps/web/app/(dashboard)/library/*`, `apps/web/messages/en.json` and `apps/web/messages/zh.json`. Those changes are not part of this audit and were not touched.
- Before writing this report, the status had grown to **239** entries because of that concurrent workstream. After writing this report, `git status --porcelain=v1 -uall` reported **248** entries: the report plus **8** additional concurrent L1a files (`apps/web/vitest.config.ts`, library page/error tests, `library-catalog-detail.test.ts`, `library-catalog.db.test.ts`, `library-catalog.test.ts`, and `docs/architecture/RESEARCH_LIBRARY_L1A_05_IMPLEMENTATION_REPORT.md`). The audit itself added only `docs/architecture/SOLIDTIME_REUSE_AND_INTEGRATION_ASSESSMENT.md`.
- If the reader needs an exact comparison, diff the current status against the report path: every non-report change belongs to pre-existing work or the concurrent L1a workstream, not to this audit.

### A.4 Evidence limitations

- Static inspection only; upstream and ResearchFlow tests were not executed.
- Shallow clone of a single commit; no history, tags or later commits inspected.
- No runtime profiling, database migration, load test or security scan was performed.
- Line numbers refer to the inspected commit and may differ in later upstream revisions.
- Licence observations are not legal advice; see §8.3.
