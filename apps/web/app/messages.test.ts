import { describe, expect, it } from "vitest";
import { readingStates } from "@paper-viewer/core/paper-status";
import {
  READING_REPORT_STATUSES,
  RESEARCH_FINDING_PROVENANCES
} from "@paper-viewer/core/research-outputs";
import {
  RESEARCH_TASK_PRIORITIES,
  RESEARCH_TASK_STATUSES,
  TASK_DELIVERABLE_KINDS
} from "@paper-viewer/core/research-tasks";
import { RESEARCH_TASK_ACTIVITY_TYPES } from "@/lib/research-task-activity";
import { LIBRARY_RESOURCE_CATEGORIES, LIBRARY_SHELVES } from "@/lib/library-catalog";
import en from "../messages/en.json";
import zh from "../messages/zh.json";
import fa from "../messages/fa.json";
import ar from "../messages/ar.json";
import fr from "../messages/fr.json";
import de from "../messages/de.json";

type Messages = Record<string, Record<string, string>>;

function flatten(messages: Messages): string[] {
  return Object.entries(messages).flatMap(([namespace, group]) =>
    Object.keys(group).map((key) => `${namespace}.${key}`)
  );
}

/**
 * ICU argument names, e.g. `{count, plural, ...}` and `{date}`. The trailing
 * `[,}]` keeps plural branch text (`{# comment}`, `{Delete this annotation?}`)
 * out, and the set collapses names repeated across branches.
 */
function placeholders(message: string): string[] {
  return [...new Set([...message.matchAll(/\{\s*(\w+)\s*[,}]/g)].map((match) => match[1]!))].sort();
}

describe("message catalogs", () => {
  it("keeps both locales on the same keys in the same order", () => {
    expect(flatten(zh as Messages)).toEqual(flatten(en as Messages));
  });

  it("keeps the same ICU placeholders in every translation", () => {
    for (const [namespace, group] of Object.entries(en as Messages)) {
      for (const [key, message] of Object.entries(group)) {
        const translated = (zh as Messages)[namespace]![key]!;
        expect(placeholders(translated), `zh ${namespace}.${key}`).toEqual(placeholders(message));
      }
    }
  });

  it("keeps Persian placeholders compatible for every translated key", () => {
    for (const [namespace, group] of Object.entries(fa as Messages)) {
      for (const [key, message] of Object.entries(group)) {
        const english = (en as Messages)[namespace]?.[key];
        expect(english, `fa ${namespace}.${key} has no English source key`).toBeDefined();
        expect(placeholders(message), `fa ${namespace}.${key}`).toEqual(placeholders(english!));
      }
    }
  });

  it("translates the full Agent surface, shell and language settings into Persian", () => {
    for (const namespace of ["agent", "nav", "common", "settingsGeneral"]) {
      expect(Object.keys(fa as Messages), namespace).toContain(namespace);
      expect(Object.keys((fa as Messages)[namespace]!), namespace).toEqual(
        Object.keys((en as Messages)[namespace]!)
      );
    }
    // The Agent surface must not silently fall back to English for its own
    // labels; compare against English and require a genuine Persian value.
    for (const key of ["title", "newConversation", "researchSources", "activityTitle", "send"]) {
      expect((fa as Messages).agent![key], `agent.${key}`).not.toBe((en as Messages).agent![key]);
    }
  });

  it("maps the Persian language tag and regional variants", async () => {
    const { matchAcceptLanguage, isRtlLocale } = await import("@/i18n/config");
    expect(matchAcceptLanguage("fa-IR,en;q=0.8")).toBe("fa");
    expect(matchAcceptLanguage("fa-AF")).toBe("fa");
    expect(matchAcceptLanguage("fa;q=0.9,en;q=0.8")).toBe("fa");
    expect(isRtlLocale("fa")).toBe(true);
    expect(isRtlLocale("en")).toBe(false);
    expect(isRtlLocale("zh")).toBe(false);
  });

  it("keeps Arabic, French and German catalogs valid against the English source", () => {
    // These locales are intentionally partial: untranslated namespaces fall
    // back to English (see i18n/request.ts). Every key they do translate must
    // exist in English and preserve the same ICU placeholders; a namespace may
    // never introduce a key the source does not have.
    for (const [locale, catalog] of [
      ["ar", ar],
      ["fr", fr],
      ["de", de]
    ] as const) {
      for (const [namespace, group] of Object.entries(catalog as Messages)) {
        const englishGroup = (en as Messages)[namespace];
        expect(englishGroup, `${locale} ${namespace} has no English namespace`).toBeDefined();
        for (const [key, message] of Object.entries(group)) {
          expect(Object.keys(englishGroup!), `${locale} ${namespace}.${key}`).toContain(key);
          expect(placeholders(message), `${locale} ${namespace}.${key}`).toEqual(
            placeholders(englishGroup![key]!)
          );
        }
      }
      // The Agent surface remains fully translated, not silently English.
      expect(Object.keys((catalog as Messages).agent!).sort()).toEqual(
        Object.keys((en as Messages).agent!).sort()
      );
      expect(Object.keys((catalog as Messages).shell!).sort()).toEqual(
        Object.keys((en as Messages).shell!).sort()
      );
    }
  });

  it("keeps all six locale catalogs complete with matching keys and placeholders", () => {
    const english = flatten(en as Messages).sort();
    for (const [locale, catalog] of [
      ["fa", fa],
      ["ar", ar],
      ["fr", fr],
      ["de", de]
    ] as const) {
      expect(flatten(catalog as Messages).sort(), locale).toEqual(english);
      for (const [namespace, group] of Object.entries(en as Messages)) {
        for (const [key, message] of Object.entries(group)) {
          const translated = (catalog as Messages)[namespace]?.[key];
          expect(translated, `${locale} ${namespace}.${key}`).toBeDefined();
          expect(placeholders(translated!), `${locale} ${namespace}.${key}`).toEqual(
            placeholders(message)
          );
        }
      }
    }
  });

  it("keeps Arabic and Persian right-to-left", async () => {
    const { isRtlLocale, matchAcceptLanguage } = await import("@/i18n/config");
    expect(isRtlLocale("ar")).toBe(true);
    expect(matchAcceptLanguage("ar-EG,en;q=0.7")).toBe("ar");
    expect(matchAcceptLanguage("fr-FR")).toBe("fr");
    expect(matchAcceptLanguage("de-DE")).toBe("de");
  });

  it("translates every reading state, which is looked up by its raw enum value", () => {
    for (const state of readingStates) {
      expect(Object.keys(en.readingState)).toContain(state);
      expect(Object.keys(zh.readingState)).toContain(state);
    }
  });

  it("translates every human research task status and priority", () => {
    for (const status of RESEARCH_TASK_STATUSES) {
      expect(Object.keys(en.researchTaskStatus)).toContain(status);
      expect(Object.keys(zh.researchTaskStatus)).toContain(status);
      expect(Object.keys(en.researchTaskAction)).toContain(status);
      expect(Object.keys(zh.researchTaskAction)).toContain(status);
    }
    for (const priority of RESEARCH_TASK_PRIORITIES) {
      expect(Object.keys(en.researchTaskPriority)).toContain(priority);
      expect(Object.keys(zh.researchTaskPriority)).toContain(priority);
    }
    for (const kind of TASK_DELIVERABLE_KINDS) {
      expect(Object.keys(en.deliverableKind)).toContain(kind);
      expect(Object.keys(zh.deliverableKind)).toContain(kind);
    }
  });

  it("translates every first-slice report status and finding provenance", () => {
    for (const status of READING_REPORT_STATUSES) {
      expect(Object.keys(en.researchOutputStatus)).toContain(status);
      expect(Object.keys(zh.researchOutputStatus)).toContain(status);
    }
    for (const provenance of RESEARCH_FINDING_PROVENANCES) {
      expect(Object.keys(en.researchFindingProvenance)).toContain(provenance);
      expect(Object.keys(zh.researchFindingProvenance)).toContain(provenance);
    }
  });

  it("labels every human ResearchTask activity type", () => {
    for (const type of RESEARCH_TASK_ACTIVITY_TYPES) {
      expect(Object.keys(en.researchTaskActivity)).toContain(type);
      expect(Object.keys(zh.researchTaskActivity)).toContain(type);
    }
  });

  it("labels every Library resource category and shelf", () => {
    for (const category of LIBRARY_RESOURCE_CATEGORIES) {
      expect(Object.keys(en.library)).toContain(`category${category}`);
      expect(Object.keys(zh.library)).toContain(`category${category}`);
    }
    for (const shelf of LIBRARY_SHELVES) {
      const key = shelf === "ACTIVE" ? "shelfActive" : shelf === "ARCHIVED" ? "shelfArchived" : "shelfAll";
      expect(Object.keys(en.library)).toContain(key);
      expect(Object.keys(zh.library)).toContain(key);
    }
  });
});
