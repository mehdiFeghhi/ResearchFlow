/**
 * P2-T01/P2-T03 — pure hierarchy invariants for workspace topics.
 *
 * These helpers are the application-level complement to the database
 * constraints:
 *
 *   database (structural, always true):
 *     - a parent must belong to the same workspace (composite FK);
 *     - a topic cannot be its own parent (CHECK);
 *     - cached hierarchical depth is non-negative (CHECK);
 *     - sibling names are unique, case-insensitively (partial unique indexes);
 *     - a topic with children or paper links cannot be hard-deleted (RESTRICT).
 *
 *   application (multi-row, cannot be expressed by a CHECK/FK):
 *     - a move must not create a cycle (the ancestor chain is re-walked);
 *     - cached depths are recomputed for the whole moved subtree.
 *
 * P2-T03 deliberately has **no domain-level maximum depth**. A depth limit is
 * only an API traversal/resource limit, never a property of a Topic. The
 * hierarchy is one view of a workspace graph, not a bounded tree.
 *
 * Cycle prevention is NOT provided by the self-referential foreign key. A
 * foreign key only proves that the parent row exists. The P2-T03 write path
 * calls these rules inside one transaction while holding the per-workspace
 * advisory lock, so two concurrent moves cannot each see an acyclic tree and
 * jointly introduce a cycle.
 */

export type TopicHierarchyErrorCode =
  | "TOPIC_NOT_FOUND"
  | "TOPIC_SELF_PARENT"
  | "TOPIC_PARENT_NOT_FOUND"
  | "TOPIC_PARENT_WORKSPACE_MISMATCH"
  | "TOPIC_CYCLE";

export class TopicHierarchyError extends Error {
  readonly code: TopicHierarchyErrorCode;

  constructor(code: TopicHierarchyErrorCode, message: string) {
    super(message);
    this.name = "TopicHierarchyError";
    this.code = code;
  }
}

/** Minimal shape needed to validate a tree. `depth` is intentionally ignored. */
export interface TopicHierarchyNode {
  id: string;
  parentId: string | null;
  workspaceId?: string;
  name?: string;
  sortOrder?: number;
}

export interface TopicParentAssignment {
  topicId: string;
  parentId: string | null;
  topics: readonly TopicHierarchyNode[];
  /** When supplied, the parent must belong to this workspace. */
  workspaceId?: string;
}

export type TopicMoveDepthInput = TopicParentAssignment;

/**
 * True when placing `topicId` under `newParentId` would create a cycle, or when
 * the existing ancestor chain is already cyclic. A missing ancestor also makes
 * the assignment invalid, but that is reported by `assertValidTopicParent` as
 * TOPIC_PARENT_NOT_FOUND rather than silently treated as a cycle.
 */
export function wouldCreateCycle(
  topicId: string,
  newParentId: string | null,
  topics: readonly TopicHierarchyNode[]
): boolean {
  if (newParentId === null) {
    return false;
  }

  const byId = new Map(topics.map((topic) => [topic.id, topic] as const));
  const visited = new Set<string>();
  let current: string | null = newParentId;

  while (current !== null) {
    if (current === topicId || visited.has(current)) {
      return true;
    }
    visited.add(current);
    const node = byId.get(current);
    if (!node) {
      return false;
    }
    current = node.parentId;
  }

  return false;
}

/**
 * Validates a create or move target against the cheap invariants that need the
 * current tree. It does not compute depths; use
 * `computeTopicSubtreeDepthsAfterMove` for that.
 */
export function assertValidTopicParent({
  topicId,
  parentId,
  topics,
  workspaceId
}: TopicParentAssignment): void {
  if (parentId === null) {
    return;
  }

  if (parentId === topicId) {
    throw new TopicHierarchyError("TOPIC_SELF_PARENT", "A topic cannot be its own parent.");
  }

  const parent = topics.find((topic) => topic.id === parentId);
  if (!parent) {
    throw new TopicHierarchyError("TOPIC_PARENT_NOT_FOUND", `Parent topic ${parentId} does not exist.`);
  }

  if (
    workspaceId !== undefined &&
    parent.workspaceId !== undefined &&
    parent.workspaceId !== workspaceId
  ) {
    throw new TopicHierarchyError(
      "TOPIC_PARENT_WORKSPACE_MISMATCH",
      "A parent topic must belong to the same workspace."
    );
  }

  if (wouldCreateCycle(topicId, parentId, topics)) {
    throw new TopicHierarchyError("TOPIC_CYCLE", "Moving this topic would create a cycle.");
  }
}

/**
 * Calculates the new depth of `topicId` and every descendant after moving the
 * subtree under `newParentId`. The returned map is the complete set of depth
 * updates the caller must persist in the same transaction as the move.
 *
 * Structural depth is recomputed from parent links, not trusted from the cached
 * `depth` column, so a stale cache cannot authorise an over-deep move.
 */
export function computeTopicSubtreeDepthsAfterMove({
  topicId,
  parentId,
  topics,
  workspaceId
}: TopicMoveDepthInput): ReadonlyMap<string, number> {
  assertValidTopicParent({ topicId, parentId, topics, ...(workspaceId === undefined ? {} : { workspaceId }) });

  const byId = new Map(topics.map((topic) => [topic.id, topic] as const));
  if (!byId.has(topicId)) {
    throw new TopicHierarchyError("TOPIC_NOT_FOUND", `Topic ${topicId} does not exist.`);
  }

  const rootDepth = parentId === null ? 0 : structuralDepth(parentId, byId) + 1;

  const children = new Map<string, string[]>();
  for (const topic of topics) {
    if (topic.parentId === null) {
      continue;
    }
    const siblings = children.get(topic.parentId);
    if (siblings) {
      siblings.push(topic.id);
    } else {
      children.set(topic.parentId, [topic.id]);
    }
  }

  const depths = new Map<string, number>();
  const queue: Array<{ id: string; depth: number }> = [{ id: topicId, depth: rootDepth }];

  while (queue.length > 0) {
    const next = queue.shift();
    if (!next) {
      break;
    }

    if (depths.has(next.id)) {
      throw new TopicHierarchyError("TOPIC_CYCLE", "The subtree contains a cycle.");
    }

    depths.set(next.id, next.depth);
    for (const childId of children.get(next.id) ?? []) {
      queue.push({ id: childId, depth: next.depth + 1 });
    }
  }

  return depths;
}

function structuralDepth(
  topicId: string,
  byId: ReadonlyMap<string, TopicHierarchyNode>
): number {
  const visited = new Set<string>();
  let depth = 0;
  let current: string | null = topicId;

  while (current !== null) {
    if (visited.has(current)) {
      throw new TopicHierarchyError("TOPIC_CYCLE", "The ancestor chain contains a cycle.");
    }
    visited.add(current);

    const node = byId.get(current);
    if (!node) {
      throw new TopicHierarchyError("TOPIC_PARENT_NOT_FOUND", `Topic ${current} does not exist.`);
    }

    if (node.parentId === null) {
      return depth;
    }
    depth += 1;
    current = node.parentId;
  }

  return depth;
}

export interface TopicOrderNode {
  id: string;
  name: string;
  sortOrder?: number;
}

/**
 * Deterministic sibling order: explicit `sortOrder`, then case-insensitive
 * name, then id. The id tie-break matters only for corrupted data where names
 * collide despite the sibling unique indexes, but it keeps rendering stable.
 */
export function compareTopicOrder(a: TopicOrderNode, b: TopicOrderNode): number {
  const orderA = a.sortOrder ?? 0;
  const orderB = b.sortOrder ?? 0;
  if (orderA !== orderB) {
    return orderA < orderB ? -1 : 1;
  }

  const nameA = a.name.toLowerCase();
  const nameB = b.name.toLowerCase();
  if (nameA !== nameB) {
    return nameA < nameB ? -1 : 1;
  }

  if (a.id === b.id) {
    return 0;
  }
  return a.id < b.id ? -1 : 1;
}

export function sortTopicSiblings<T extends TopicOrderNode>(topics: readonly T[]): T[] {
  return [...topics].sort(compareTopicOrder);
}
