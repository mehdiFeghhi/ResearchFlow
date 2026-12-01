"use client";

import React, { type MouseEvent } from "react";
import type { TopicTreeNode } from "@/lib/topic-ui";

export interface TopicTreeLabels {
  navAria: string;
  expand: (name: string) => string;
  collapse: (name: string) => string;
  archived: string;
}

/**
 * Nested, keyboard-native tree. A disclosure button expands a branch and the
 * topic name is a real link, so it works with keyboard, screen readers and
 * open-in-new-tab without depending on pointer hover.
 */
export function TopicTree({
  nodes,
  expandedIds,
  selectedId,
  hrefFor,
  onSelect,
  onToggle,
  labels
}: {
  nodes: TopicTreeNode[];
  expandedIds: readonly string[];
  selectedId?: string | undefined;
  hrefFor: (topicId: string) => string;
  onSelect: (event: MouseEvent<HTMLAnchorElement>, topicId: string) => void;
  onToggle: (topicId: string) => void;
  labels: TopicTreeLabels;
}) {
  const expanded = new Set(expandedIds);

  function branch(items: TopicTreeNode[], level: number) {
    return (
      <ul className={level === 0 ? "space-y-0.5" : "ml-3 space-y-0.5 border-l border-border pl-2"}>
        {items.map(({ topic, children }) => {
          const isExpanded = expanded.has(topic.id);
          const isSelected = topic.id === selectedId;
          const hasChildren = children.length > 0;
          return (
            <li key={topic.id}>
              <div className="flex items-center gap-1 rounded-md">
                {hasChildren ? (
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    aria-label={
                      isExpanded ? labels.collapse(topic.name) : labels.expand(topic.name)
                    }
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted transition-colors duration-150 hover:bg-surface hover:text-ink"
                    onClick={() => onToggle(topic.id)}
                  >
                    <svg
                      aria-hidden="true"
                      width="12"
                      height="12"
                      viewBox="0 0 12 12"
                      className={`transition-transform duration-150 ${isExpanded ? "rotate-90" : ""}`}
                    >
                      <path
                        d="M4 2.5 L8.5 6 L4 9.5"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </button>
                ) : (
                  <span aria-hidden="true" className="h-6 w-6 shrink-0" />
                )}
                <a
                  href={hrefFor(topic.id)}
                  data-topic-id={topic.id}
                  aria-current={isSelected ? "page" : undefined}
                  className={`min-w-0 flex-1 truncate rounded px-1.5 py-1 text-sm transition-colors duration-150 ${
                    isSelected
                      ? "bg-accent/10 font-medium text-accent"
                      : "text-ink hover:bg-surface"
                  }`}
                  onClick={(event) => onSelect(event, topic.id)}
                >
                  {topic.name}
                </a>
                {topic.archivedAt !== null ? (
                  <span className="shrink-0 rounded bg-surface px-1.5 py-0.5 text-[10px] text-muted">
                    {labels.archived}
                  </span>
                ) : null}
              </div>
              {hasChildren && isExpanded ? branch(children, level + 1) : null}
            </li>
          );
        })}
      </ul>
    );
  }

  return <nav aria-label={labels.navAria}>{branch(nodes, 0)}</nav>;
}
