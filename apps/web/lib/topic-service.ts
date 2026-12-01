/**
 * P2-T03 application-facing Topic graph service.
 *
 * The implementation lives in `@paper-viewer/db/topic-graph` so the same
 * transactional service is used by Next.js routes and by real-PostgreSQL tests.
 * HTTP handlers stay thin: resolve the authorized workspace, apply the role
 * matrix, parse the request, call this service, map the typed error.
 */
export {
  TopicGraphError,
  associatePaperTopic,
  createTopic,
  createTopicRelation,
  deleteTopicRelation,
  getTopic,
  getTopicGraph,
  getTopicHierarchy,
  getTopicRelation,
  getTopicSubtreeIds,
  getWorkspaceHierarchy,
  listPapersForTopic,
  listTopicRelations,
  listTopics,
  listTopicsForPaper,
  moveTopic,
  removePaperTopic,
  updateTopic,
  updateTopicRelation
} from "@paper-viewer/db/topic-graph";

export type {
  TopicDto,
  TopicGraphDto,
  TopicGraphEdgeDto,
  TopicGraphErrorCode,
  TopicGraphNodeDto,
  TopicHierarchyDto,
  TopicPaperDto,
  TopicRelationDirection,
  TopicRelationDto,
  TopicSummaryDto
} from "@paper-viewer/db/topic-graph";

import { TopicGraphError } from "@paper-viewer/db/topic-graph";

/** Map a service error to the API's stable `{ error, code }` shape. */
export function topicErrorResponse(error: unknown): Response {
  if (error instanceof TopicGraphError) {
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  }
  throw error;
}
