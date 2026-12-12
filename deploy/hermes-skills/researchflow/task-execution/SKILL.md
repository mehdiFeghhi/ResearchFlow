---
name: task-execution
description: Execute an assigned research task and record authorized progress.
version: 1.0.0
author: ResearchFlow
license: AGPL-3.0
metadata:
  hermes:
    tags: [research, task, execution]
    category: research
---

# Task Execution Skill

This skill performs research work against an assigned ResearchTask, persists
authorized artifacts, records actual Agent work time, and proposes completion
only when the work is genuinely done.

## When to Use

Use when the user asks the Agent to work on a task in the current Project or
supplies a task id. It respects the existing task lifecycle and permissions.

## Prerequisites

- A readable ResearchTask in the current Workspace.
- Topic/Project/Paper tools and the authorized action tools.
- The user is the assignee or otherwise permitted to edit the task.

## Procedure

1. Call `research_get_run_context` and `research_get_task_context`.
2. Resolve the Project with `research_get_project_context` when a Project id is
   present, and the Topic with `research_get_topic` when relevant.
3. Identify what the task actually asks for. If the request is ambiguous, state
   the assumption instead of inventing scope.
4. Retrieve the material the task needs with `research_search_papers`,
   `research_search_evidence` and `research_read_evidence`.
5. Produce authorized artifacts:
   - notes or reports with `research_create_report_draft`;
   - atomic findings with `research_create_finding` and the correct
     `claimKind`;
   - task progress with `research_add_task_progress_note`;
   - task metadata with `research_update_task`.
6. Move the task to IN_PROGRESS with `research_update_task_status` if it is not
   already active and the transition is valid.
7. Record actual work with `research_record_task_work`. The duration is derived
   from the run interval; never invent one.
8. When the task is truly complete, call `research_propose_task_completion`.
   This stages an approval. Do not claim the task is DONE before the user
   approves it.

## Pitfalls

- Do not create a second task; update the assigned canonical task.
- Do not assign the task to someone else; assignment is approval-gated and
  OWNER/ADMIN-only.
- Do not fabricate time entries or duplicate work logs.
- Do not mark a task DONE because the model says it is complete.
- Do not edit a task you do not own or manage.

## Verification

- The task status is unchanged until approval where required.
- Progress notes and artifacts are linked to the same task/project.
- Work time is PENDING_REVIEW and attributed to the Agent actor.
- The final message distinguishes executed work from approval-gated proposals.
