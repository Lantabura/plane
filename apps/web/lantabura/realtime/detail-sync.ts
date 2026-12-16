/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Keeps the work item open in the peek or detail view (and the items listed inside it) up to date.
import { runInAction } from "mobx";
import type { TIssue } from "@plane/types";
import { IssueAttachmentService, IssueCommentService, IssueService } from "@/services/issue";
import type { RootStore } from "@/store/root.store";
import { realtimeIssueService } from "./api";
import { decideDescription, reconcileIds } from "./decisions";
import { applyDescription, getDescriptionEditorState, setPendingDescription } from "./description";
import { isCommentBeingEdited } from "./dom-guards";
import type { TRealtimeRoute } from "./route";
import type { TSyncItem } from "./scheduler";

const issueService = new IssueService();
const commentService = new IssueCommentService();
const attachmentService = new IssueAttachmentService();

/** work item id -> project id */
export const getOpenIssues = (rootStore: RootStore, route: TRealtimeRoute) => {
  const open = new Map<string, string>();
  const { issueDetail, issues } = rootStore.issue;

  if (issueDetail.peekIssue) open.set(issueDetail.peekIssue.issueId, issueDetail.peekIssue.projectId);
  if (route.kind === "browse") {
    const issueId = issues.issuesIdentifierMap[route.workItem];
    const projectId = issueId ? issues.issuesMap[issueId]?.project_id : undefined;
    if (projectId) open.set(issueId, projectId);
  }
  return open;
};

/** Sub work items and relations shown inside the open ones: id -> open parents listing it as sub item. */
export const getRelatedIssues = (rootStore: RootStore, open: Map<string, string>) => {
  const related = new Map<string, string[]>();
  const { subIssues, relation } = rootStore.issue.issueDetail;

  for (const openId of open.keys()) {
    for (const childId of subIssues.subIssues[openId] ?? []) {
      related.set(childId, [...(related.get(childId) ?? []), openId]);
    }
    for (const ids of Object.values(relation.relationMap[openId] ?? {})) {
      for (const id of ids ?? []) if (!related.has(id)) related.set(id, []);
    }
  }
  return related;
};

export type TDetailContext = {
  rootStore: RootStore;
  workspaceSlug: string;
  me: string | undefined;
  open: Map<string, string>;
  related: Map<string, string[]>;
  /** Try again later: after an error, or because this tab wrote while the request was running. */
  retry: (item: TSyncItem) => void;
  /** returns false when this tab wrote the work item after `since` */
  isFresh: (item: TSyncItem, since: number) => boolean;
  /** drops a remote title while the user is editing one */
  protectTitle: (item: TSyncItem, server: TIssue) => TIssue;
  /** called with every work item that was stored, to check the ids it refers to */
  onApplied?: (issue: TIssue) => void;
};

const mergeIssue = (context: TDetailContext, item: TSyncItem, server: TIssue, since: number) => {
  if (!context.isFresh(item, since)) return;
  const { issues } = context.rootStore.issue;
  // the description has its own path, which never overwrites a busy editor
  const { description_html: _description, ...fields } = context.protectTitle(item, server);
  issues.addIssue([fields as TIssue]);
  context.onApplied?.(fields as TIssue);

  const parentId = fields.parent_id;
  if (parentId && !issues.issuesMap[parentId]) {
    issues.getIssues(context.workspaceSlug, item.projectId, [parentId]).catch(() => undefined);
  }
};

/** Card and property data of open and listed work items, one request per project. */
const syncProperties = async (context: TDetailContext, items: TSyncItem[]) => {
  const projects = new Map<string, TSyncItem[]>();
  for (const item of items) projects.set(item.projectId, [...(projects.get(item.projectId) ?? []), item]);

  await Promise.all(
    Array.from(projects, async ([projectId, projectItems]) => {
      const since = Date.now();
      try {
        const results = await realtimeIssueService.list(
          context.workspaceSlug,
          projectId,
          projectItems.map((item) => item.issueId)
        );
        const byId = new Map(results.map((issue) => [issue.id, issue]));

        await Promise.all(
          projectItems.map(async (item) => {
            let server = byId.get(item.issueId);
            // the list leaves out archived work items; for deleted ones the open view keeps what it has
            if (!server && context.open.has(item.issueId)) {
              server = await issueService
                .retrieve(context.workspaceSlug, projectId, item.issueId)
                .catch(() => undefined);
            }
            if (server) mergeIssue(context, item, server, since);
          })
        );
      } catch (error) {
        console.debug("[realtime] work item refresh failed", error);
        projectItems.forEach(context.retry);
      }
    })
  );
};

const syncComments = async (context: TDetailContext, projectId: string, issueId: string) => {
  const { comment, commentReaction } = context.rootStore.issue.issueDetail;
  // not loaded yet: the normal fetch is enough
  if (!comment.comments[issueId]) {
    await comment.fetchComments(context.workspaceSlug, projectId, issueId, "mutate");
    return;
  }
  const before = [...comment.comments[issueId]];
  const htmlBefore = new Map(before.map((id) => [id, comment.commentMap[id]?.comment_html]));

  // no `created_at__gt`: edits and deletions need the whole list
  const server = await commentService.getIssueComments(context.workspaceSlug, projectId, issueId);

  runInAction(() => {
    const { ids, removed } = reconcileIds(
      before,
      comment.comments[issueId] ?? [],
      server.map((entry) => entry.id),
      isCommentBeingEdited
    );
    const kept = new Set(ids);
    for (const entry of server) {
      if (!kept.has(entry.id)) continue;
      // edited in this tab while the request was running
      if (htmlBefore.has(entry.id) && comment.commentMap[entry.id]?.comment_html !== htmlBefore.get(entry.id)) {
        continue;
      }
      commentReaction.applyCommentReactions(entry.id, entry.comment_reactions || []);
      comment.commentMap[entry.id] = entry;
    }
    for (const id of removed) delete comment.commentMap[id];
    comment.comments[issueId] = ids;
  });
};

// the store's fetchAttachments only ever adds
const syncAttachments = async (context: TDetailContext, projectId: string, issueId: string) => {
  const { attachment } = context.rootStore.issue.issueDetail;
  const before = [...(attachment.attachments[issueId] ?? [])];
  const server = await attachmentService.getIssueAttachments(context.workspaceSlug, projectId, issueId);

  runInAction(() => {
    const { ids, removed } = reconcileIds(
      before,
      attachment.attachments[issueId] ?? [],
      server.map((entry) => entry.id)
    );
    for (const entry of server) attachment.attachmentMap[entry.id] = entry;
    for (const id of removed) delete attachment.attachmentMap[id];
    attachment.attachments[issueId] = ids;
  });
};

const syncDescription = async (context: TDetailContext, item: TSyncItem) => {
  const { issues } = context.rootStore.issue;
  const since = Date.now();
  const server = await issueService.retrieve(context.workspaceSlug, item.projectId, item.issueId);
  if (!context.isFresh(item, since)) return;

  const html = server.description_html || "<p></p>";
  const editor = getDescriptionEditorState(item.issueId);
  const decision = decideDescription({
    serverHtml: html,
    storeHtml: issues.issuesMap[item.issueId]?.description_html,
    editorHtml: editor.html,
    isBusy: editor.isBusy,
    actors: item.actors,
    me: context.me,
    deferred: item.deferred,
  });

  if (decision === "apply") applyDescription(issues, item.issueId, html);
  else if (decision === "notify") {
    const actors = Array.from(item.actors);
    const actorId = actors.find((actor) => actor && actor !== context.me) ?? actors[0] ?? null;
    setPendingDescription(item.issueId, { html, actorId });
  } else setPendingDescription(item.issueId, undefined);
};

/** Also used by the Intake page for the item open there (intake-deps.ts). */
export const syncSections = async (context: TDetailContext, item: TSyncItem) => {
  const { workspaceSlug } = context;
  const { issueId, projectId, topics } = item;
  const detail = context.rootStore.issue.issueDetail;
  const tasks: Promise<unknown>[] = [];

  if (topics.has("activity")) {
    tasks.push(detail.activity.fetchActivities(workspaceSlug, projectId, issueId, "mutate"));
  }
  if (topics.has("comments")) tasks.push(syncComments(context, projectId, issueId));
  if (topics.has("reactions")) tasks.push(detail.fetchReactions(workspaceSlug, projectId, issueId));
  if (topics.has("links")) tasks.push(detail.fetchLinks(workspaceSlug, projectId, issueId));
  if (topics.has("attachments")) tasks.push(syncAttachments(context, projectId, issueId));
  if (topics.has("relations")) tasks.push(detail.relation.fetchRelations(workspaceSlug, projectId, issueId));
  if (topics.has("sub_issues")) tasks.push(detail.subIssues.fetchSubIssues(workspaceSlug, projectId, issueId));
  if (topics.has("description")) tasks.push(syncDescription(context, item));

  const results = await Promise.allSettled(tasks);
  if (results.some((result) => result.status === "rejected")) context.retry(item);
};

/** @param mergedIds work items whose properties the board sync has just stored */
export const syncDetail = async (context: TDetailContext, items: TSyncItem[], mergedIds: Set<string>) => {
  const { open, related, rootStore, workspaceSlug } = context;

  await syncProperties(
    context,
    items.filter(
      (item) =>
        item.topics.has("props") &&
        !mergedIds.has(item.issueId) &&
        (open.has(item.issueId) || related.has(item.issueId))
    )
  );

  await Promise.all(items.filter((item) => open.has(item.issueId)).map((item) => syncSections(context, item)));

  // the progress of a parent's sub work item list follows the children
  const parents = new Set(items.flatMap((item) => (item.topics.has("props") ? (related.get(item.issueId) ?? []) : [])));
  // already fetched above, with the parent's own `sub_issues` topic
  for (const item of items) if (item.topics.has("sub_issues")) parents.delete(item.issueId);
  await Promise.allSettled(
    Array.from(parents, (parentId) =>
      rootStore.issue.issueDetail.subIssues.fetchSubIssues(workspaceSlug, open.get(parentId) as string, parentId)
    )
  );
};
