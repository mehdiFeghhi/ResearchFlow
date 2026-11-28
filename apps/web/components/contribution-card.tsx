"use client";

import React from "react";
import Link from "next/link";
import type { ContributionItem } from "@/lib/contribution-ui";
import { initials } from "./avatar";
import { TimeStamp } from "./time-stamp";
import { VisibilityBadge } from "./visibility-badge";

/**
 * P3-T07 — one contribution row. Purely presentational: every field comes from
 * the T06 API, and the link is the API's own deep link. No body/quoted text,
 * snapshot, email, role or hidden-artifact information is rendered.
 */
export function ContributionCard({
  item,
  topicNames,
  labels
}: {
  item: ContributionItem;
  topicNames: Record<string, string>;
  labels: {
    typeAnnotation: string;
    typeComment: string;
    replies: string;
    open: string;
  };
}) {
  return (
    <li
      data-testid="contribution-item"
      data-artifact-type={item.artifactType}
      className="rounded border border-border bg-white p-3 shadow-card"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-ink">
          {item.artifactType === "annotation" ? labels.typeAnnotation : labels.typeComment}
        </span>
        <VisibilityBadge visibility={item.visibility} />
        <TimeStamp value={item.createdAt} />
        <span className="ml-auto flex min-w-0 items-center gap-1.5 text-xs text-muted">
          <span
            aria-hidden
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface text-[10px] font-semibold"
          >
            {initials(item.author.name ?? item.author.id)}
          </span>
          <span className="truncate">{item.author.name ?? item.author.id}</span>
        </span>
      </div>
      <p className="mt-2 truncate text-sm font-medium">{item.paperTitle ?? item.paperId}</p>
      {item.topicIds.length > 0 ? (
        <div className="mt-1 flex flex-wrap gap-1">
          {item.topicIds.map((topicId) => (
            <span key={topicId} className="rounded-sm bg-surface px-1.5 py-0.5 text-[11px] text-muted">
              {topicNames[topicId] ?? topicId}
            </span>
          ))}
        </div>
      ) : null}
      <div className="mt-2 flex items-center gap-3 text-xs text-muted">
        <span>{labels.replies}</span>
        <Link href={item.deepLink} data-testid="contribution-deep-link" className="text-accent hover:underline">
          {labels.open}
        </Link>
      </div>
    </li>
  );
}
