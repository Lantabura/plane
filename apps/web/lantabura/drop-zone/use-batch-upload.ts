/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useCallback, useRef } from "react";
import { setToast } from "@plane/blocks/toast";
import { useTranslation } from "@plane/i18n";
import type { TIssueServiceType } from "@plane/types";
import { EIssueServiceType } from "@plane/types";
// hooks
import { useIssueDetail } from "@/hooks/store/use-issue-detail";
import { useFileSize } from "@/hooks/use-file-size";
// local imports
import { MAX_FILES_PER_DROP, planBatch, skipNotices } from "./files";

type Args = {
  workspaceSlug: string;
  projectId: string;
  issueId: string;
  issueServiceType?: TIssueServiceType;
  /** False where the attachments are not one of the collapsible widgets (Intake), whose open state is shared. */
  isWidget?: boolean;
};

/**
 * Uploads the files of one drop (or one pick) to a work item, one after another: the store's progress updates
 * share a debounce, so parallel uploads make the progress bars stutter. Each file gets its own progress row
 * from the store. Several drops queue. One toast reports the skipped files, one the result of the uploads, and
 * the activity list is refreshed once per batch.
 */
export function useAttachmentBatchUpload(args: Args) {
  const { workspaceSlug, projectId, issueId, issueServiceType = EIssueServiceType.ISSUES, isWidget = true } = args;
  // hooks
  const { t } = useTranslation();
  const { maxFileSize } = useFileSize();
  const {
    attachment: { createAttachment },
    fetchActivities,
    setLastWidgetAction,
  } = useIssueDetail(issueServiceType);
  // refs
  const queueRef = useRef<Promise<void>>(Promise.resolve());

  const uploadFiles = useCallback(
    (files: File[]): void => {
      if (files.length === 0 || !workspaceSlug || !projectId || !issueId) return;
      const plan = planBatch(files, maxFileSize);
      for (const notice of skipNotices(plan, maxFileSize)) {
        setToast({
          type: "warning",
          title: t("lantabura.drop_zone.skipped_title"),
          message: t(`lantabura.drop_zone.${notice.key}`, notice.values),
        });
      }
      if (plan.upload.length === 0) return;

      const run = async () => {
        let failed = 0;
        for (const file of plan.upload) {
          try {
            // oxlint-disable-next-line eslint/no-await-in-loop -- one after another on purpose (see above)
            await createAttachment(workspaceSlug, projectId, issueId, file);
          } catch {
            failed += 1;
          }
        }
        const uploaded = plan.upload.length - failed;
        if (uploaded > 0) {
          setToast({
            type: "success",
            title: t("lantabura.drop_zone.uploaded", { count: uploaded }),
          });
        }
        if (failed > 0) {
          setToast({
            type: "error",
            title: t("toast.error"),
            message: t("lantabura.drop_zone.upload_failed", { count: failed }),
          });
        }
        void fetchActivities(workspaceSlug, projectId, issueId);
        if (isWidget) setLastWidgetAction("attachments");
      };
      queueRef.current = queueRef.current.then(run, run);
    },
    [
      workspaceSlug,
      projectId,
      issueId,
      isWidget,
      maxFileSize,
      createAttachment,
      fetchActivities,
      setLastWidgetAction,
      t,
    ]
  );

  return { uploadFiles, maxFileSize, maxFiles: MAX_FILES_PER_DROP };
}
