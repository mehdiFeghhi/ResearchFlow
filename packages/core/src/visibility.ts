/**
 * P3-T02 — central read-visibility predicates.
 *
 * Visibility is a read control, not ownership (D-02). These builders are the
 * single source of truth for the SQL-level `where` scoping applied to every
 * annotation/comment read. They deliberately take no role argument: personal
 * content is author-only, and OWNER/ADMIN get no automatic override (D-02a).
 *
 * They are plain structural objects so `packages/core` stays free of a Prisma
 * dependency; the resulting shape is accepted directly by Prisma's
 * `AnnotationWhereInput` / `CommentWhereInput`.
 */

export type VisibilityValue = "PERSONAL" | "WORKSPACE";

export type AnnotationVisibilityWhere = {
  OR: Array<{ visibility: VisibilityValue } | { authorId: string }>;
};

/**
 * `WORKSPACE` rows are readable by any active member; `PERSONAL` rows only by
 * their author. Membership/tenancy scoping stays in the caller alongside this
 * predicate, so personal means "personal within a workspace".
 */
export function visibleAnnotationWhere(userId: string): AnnotationVisibilityWhere {
  return {
    OR: [{ visibility: "WORKSPACE" }, { authorId: userId }]
  };
}

export type ResearchOutputVisibilityWhere = {
  OR: Array<{ visibility: VisibilityValue } | { authorId: string }>;
};

/**
 * P5-T01 — the same D-02 read predicate for reading reports and findings.
 * `PERSONAL` rows are author-only; OWNER/ADMIN get no automatic override.
 */
export function visibleResearchOutputWhere(userId: string): ResearchOutputVisibilityWhere {
  return {
    OR: [{ visibility: "WORKSPACE" }, { authorId: userId }]
  };
}

export type CommentVisibilityWhere = {
  OR: Array<{ annotationId: null } | { annotation: AnnotationVisibilityWhere }>;
};

/**
 * Comments carry no independent visibility column (D-02e): a comment on an
 * annotation inherits that annotation's visibility, while a paper-level thread
 * (`annotationId = null`) is `WORKSPACE`. Replies inherit their thread's
 * `annotationId`, so this one predicate covers whole threads.
 */
export function visibleCommentWhere(userId: string): CommentVisibilityWhere {
  return {
    OR: [
      { annotationId: null },
      { annotation: visibleAnnotationWhere(userId) }
    ]
  };
}

/**
 * P3-T03 — effective visibility of a comment, used for write authorization.
 *
 * Comments have no visibility column (D-02e): a paper-level thread is always
 * WORKSPACE, and an annotation thread inherits its annotation's visibility.
 * A non-null `annotationId` whose relation is absent fails closed as PERSONAL,
 * so a missing relation can never widen moderation rights. Routes load this
 * relation alongside the visibility-scoped lookup; the rule itself lives here
 * so it is not duplicated across handlers or UI components.
 */
export function effectiveCommentVisibility(comment: {
  annotationId: string | null;
  annotation: { visibility: VisibilityValue } | null;
}): VisibilityValue {
  if (comment.annotationId === null) {
    return "WORKSPACE";
  }
  return comment.annotation?.visibility ?? "PERSONAL";
}
