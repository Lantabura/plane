/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { runInAction } from "mobx";
import { ENotificationLoader, ENotificationQueryParamType, ENotificationTab } from "@plane/constants";
import type { RootStore } from "@/store/root.store";
import { staleNotificationIds } from "./decisions";
import { parseRoute } from "./route";
import { createCoalescer } from "./scheduler";

export const createNotificationSync = (rootStore: RootStore) => {
  const refresh = async () => {
    const store = rootStore.workspaceNotification;
    const workspaceSlug = rootStore.router.workspaceSlug;
    if (!workspaceSlug) return;

    const isListLoaded =
      parseRoute(window.location.pathname).kind === "notifications" || Object.keys(store.notifications).length > 0;
    if (!isListLoaded) {
      await store.getUnreadNotificationsCount(workspaceSlug);
      return;
    }
    // do not take over the loader of a request the user is waiting for
    if (store.loader) return coalescer.request(1_000);

    const before = Object.keys(store.notifications);
    // REFRESH shows no spinner, and the CURRENT cursor merges the first page into the list
    const response = await store.getNotifications(
      workspaceSlug,
      ENotificationLoader.REFRESH,
      ENotificationQueryParamType.CURRENT
    );
    if (!response?.results) return;

    const isMentionsTab = store.currentNotificationTab === ENotificationTab.MENTIONS;
    const workspaceId = rootStore.workspaceRoot.currentWorkspace?.id;
    const stale = staleNotificationIds({
      before: before.filter((id) => {
        const notification = store.notifications[id];
        return notification?.workspace === workspaceId && !!notification.is_mentioned_notification === isMentionsTab;
      }),
      response: response.results.map((notification) => notification.id),
      // with "unread only" a notification just read here would vanish from under the cursor
      isComplete: !response.next_page_results && !store.filters.read,
      selectedId: store.currentSelectedNotificationId,
    });
    runInAction(() => {
      for (const id of stale) delete store.notifications[id];
    });
  };

  const coalescer = createCoalescer(refresh);
  return coalescer;
};
