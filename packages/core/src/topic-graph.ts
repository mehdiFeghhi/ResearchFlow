/**
 * P2-T03 — topic graph semantics.
 *
 * A workspace knowledge graph has four distinct concepts, deliberately kept
 * separate:
 *
 *   1. Topic nodes (`Topic`) — workspace-scoped, independently addressable;
 *   2. hierarchical relationships (`Topic.parentId`) — at most one parent, a
 *      tree-shaped organizational view;
 *   3. semantic relationships (`TopicRelation`) — typed edges, independent of
 *      parent/child position;
 *   4. paper-topic associations (`WorkspacePaperTopic`) — classification of a
 *      paper, not edges between topics.
 *
 * This module is pure: no Prisma, no I/O. It defines the relation vocabulary,
 * directionality rules, symmetric canonicalization and traversal resource
 * defaults. Graph traversal limits here are API execution limits, not domain
 * restrictions on the stored graph.
 */

export const TOPIC_RELATION_TYPES = ["RELATED_TO", "PREREQUISITE_OF"] as const;

export type TopicRelationType = (typeof TOPIC_RELATION_TYPES)[number];

export interface TopicRelationTypeRule {
  /** True when source → target has inherent direction. */
  directed: boolean;
  /** True when A→B and B→A are the same semantic assertion. */
  symmetric: boolean;
  /** True when a semantic cycle of this type carries valid meaning. */
  cyclesAllowed: boolean;
  /** True when traversing the edge backwards is meaningful. */
  inverseMeaningful: boolean;
  /**
   * How duplicates are prevented:
   * - `canonical_pair`: endpoints are ordered (source < target), so reverse
   *   insertion is a duplicate;
   * - `source_target`: source → target is distinct from target → source.
   */
  duplicateDirection: "canonical_pair" | "source_target";
}

/**
 * Initial, intentionally minimal vocabulary.
 *
 * RELATED_TO
 *   Undirected association. A related to B is the same assertion as B related
 *   to A. Inverse is equivalent, cycles are allowed, self-edges are not, and
 *   only one canonical edge per pair is stored.
 *
 * PREREQUISITE_OF
 *   Directional learning/knowledge dependency: source is a prerequisite of
 *   target. The reverse traversal is meaningful ("what depends on this?"),
 *   but the reverse assertion is a different edge. Cycles are prohibited
 *   because a prerequisite chain that returns to its origin is not valid
 *   knowledge ordering. Self-edges are not allowed.
 *
 * New types are additive enum values plus a rule entry; the edge table does
 * not need a redesign.
 */
export const TOPIC_RELATION_RULES: Record<TopicRelationType, TopicRelationTypeRule> = {
  RELATED_TO: {
    directed: false,
    symmetric: true,
    cyclesAllowed: true,
    inverseMeaningful: true,
    duplicateDirection: "canonical_pair"
  },
  PREREQUISITE_OF: {
    directed: true,
    symmetric: false,
    cyclesAllowed: false,
    inverseMeaningful: true,
    duplicateDirection: "source_target"
  }
};

export function isTopicRelationType(value: unknown): value is TopicRelationType {
  return typeof value === "string" && (TOPIC_RELATION_TYPES as readonly string[]).includes(value);
}

export interface TopicRelationEndpoints {
  sourceTopicId: string;
  targetTopicId: string;
}

/**
 * Returns the stored endpoint order for a relation type. Symmetric edges are
 * canonicalised so the database unique key and the reverse-order CHECK make
 * duplicate A↔B impossible. Directional edges preserve the caller's order.
 */
export function canonicalizeTopicRelationEndpoints(
  type: TopicRelationType,
  endpoints: TopicRelationEndpoints
): TopicRelationEndpoints {
  if (!TOPIC_RELATION_RULES[type].symmetric) {
    return endpoints;
  }
  return endpoints.sourceTopicId <= endpoints.targetTopicId
    ? endpoints
    : {
        sourceTopicId: endpoints.targetTopicId,
        targetTopicId: endpoints.sourceTopicId
      };
}

/**
 * True when a type change turns an undirected assertion into a directed one.
 * The stored canonical order of a RELATED_TO row is not a user intent for the
 * new direction, so callers must supply the intended endpoints explicitly.
 */
export function isSymmetricToDirectionalChange(
  currentType: TopicRelationType,
  nextType: TopicRelationType
): boolean {
  return TOPIC_RELATION_RULES[currentType].symmetric && TOPIC_RELATION_RULES[nextType].directed;
}

/**
 * Endpoint identity without regard to orientation. A conversion may choose
 * either direction, but it may never point at a different pair of topics.
 */
export function sameTopicRelationEndpointPair(
  left: TopicRelationEndpoints,
  right: TopicRelationEndpoints
): boolean {
  return (
    (left.sourceTopicId === right.sourceTopicId && left.targetTopicId === right.targetTopicId) ||
    (left.sourceTopicId === right.targetTopicId && left.targetTopicId === right.sourceTopicId)
  );
}

export interface TopicRelationEdge {
  sourceTopicId: string;
  targetTopicId: string;
  type: TopicRelationType;
}

/**
 * Pure prerequisite-cycle check. The live service performs the same check with
 * a recursive database CTE under the workspace lock; this helper is the
 * documented, unit-tested statement of the rule.
 */
export function wouldCreatePrerequisiteCycle(
  sourceTopicId: string,
  targetTopicId: string,
  edges: readonly TopicRelationEdge[]
): boolean {
  if (sourceTopicId === targetTopicId) {
    return true;
  }

  const outgoing = new Map<string, string[]>();
  for (const edge of edges) {
    if (edge.type !== "PREREQUISITE_OF") {
      continue;
    }
    const targets = outgoing.get(edge.sourceTopicId);
    if (targets) {
      targets.push(edge.targetTopicId);
    } else {
      outgoing.set(edge.sourceTopicId, [edge.targetTopicId]);
    }
  }

  // Adding source → target closes a cycle iff target can already reach source.
  const visited = new Set<string>();
  const queue = [targetTopicId];
  while (queue.length > 0) {
    const current = queue.pop()!;
    if (current === sourceTopicId) {
      return true;
    }
    if (visited.has(current)) {
      continue;
    }
    visited.add(current);
    for (const next of outgoing.get(current) ?? []) {
      queue.push(next);
    }
  }
  return false;
}

/**
 * API execution defaults. These are *not* schema constraints and do not limit
 * how deep or large the stored graph may be. They bound one graph response so
 * an unbounded traversal cannot exhaust the server or the client.
 */
export const DEFAULT_TOPIC_GRAPH_DEPTH = 2;
export const MAX_TOPIC_GRAPH_DEPTH = 10;
export const DEFAULT_TOPIC_GRAPH_NODE_LIMIT = 100;
export const MIN_TOPIC_GRAPH_NODE_LIMIT = 1;
export const MAX_TOPIC_GRAPH_NODE_LIMIT = 200;

/** Coerce an untrusted query value into the documented traversal range. */
export function clampTopicGraphDepth(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) {
    return DEFAULT_TOPIC_GRAPH_DEPTH;
  }
  return Math.min(MAX_TOPIC_GRAPH_DEPTH, Math.max(0, Math.trunc(value)));
}

export function clampTopicGraphNodeLimit(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) {
    return DEFAULT_TOPIC_GRAPH_NODE_LIMIT;
  }
  return Math.min(MAX_TOPIC_GRAPH_NODE_LIMIT, Math.max(MIN_TOPIC_GRAPH_NODE_LIMIT, Math.trunc(value)));
}
