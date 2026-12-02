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
        expect(placeholders(translated), `${namespace}.${key}`).toEqual(placeholders(message));
      }
    }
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
