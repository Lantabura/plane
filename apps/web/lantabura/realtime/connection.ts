/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import {
  parseEntityEvent,
  parseHelloEvent,
  parseIssueEvent,
  parseNotificationEvent,
  parseResyncEvent,
} from "./contract";
import type { TEntityEvent, THelloEvent, TIssueEvent, TNotificationEvent } from "./contract";
import { backoffDelay, isTabVisible } from "./scheduler";

export const REALTIME_URL = "/realtime/events";

const CLOSED = 2;

export type TEventSourceLike = {
  readonly readyState: number;
  addEventListener: (type: string, listener: (event: MessageEvent) => void) => void;
  close: () => void;
};

export type TConnectionHandlers = {
  onHello: (event: THelloEvent) => void;
  onIssue: (event: TIssueEvent) => void;
  onNotification: (event: TNotificationEvent) => void;
  onEntity: (event: TEntityEvent) => void;
  /** Events may have been missed: refresh everything that is on screen. */
  onCatchUp: (reason: string) => void;
};

export class RealtimeConnection {
  private source: TEventSourceLike | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private attempt = 0;
  private hasConnected = false;
  private hasFailed = false;
  private isStopped = true;

  constructor(
    private readonly handlers: TConnectionHandlers,
    private readonly createSource: (url: string) => TEventSourceLike = (url) => new EventSource(url),
    private readonly isVisible: () => boolean = isTabVisible
  ) {}

  start() {
    if (!this.isStopped) return;
    this.isStopped = false;
    this.open();
  }

  stop() {
    this.isStopped = true;
    this.clearTimer();
    this.source?.close();
    this.source = undefined;
  }

  /** Skip the backoff wait, e.g. when the tab becomes visible or the network returns. */
  reconnectNow() {
    if (this.isStopped || this.source) return;
    this.clearTimer();
    this.open();
  }

  private clearTimer() {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
  }

  private open() {
    const source = this.createSource(REALTIME_URL);
    this.source = source;

    this.listen(source, "hello", parseHelloEvent, (event) => {
      // a first connection that worked on the first try has nothing to catch up on
      const shouldCatchUp = this.hasConnected || this.hasFailed;
      this.hasConnected = true;
      this.attempt = 0;
      this.handlers.onHello(event);
      if (shouldCatchUp) this.handlers.onCatchUp("reconnect");
    });
    this.listen(source, "issue", parseIssueEvent, this.handlers.onIssue);
    this.listen(source, "notification", parseNotificationEvent, this.handlers.onNotification);
    this.listen(source, "entity", parseEntityEvent, this.handlers.onEntity);
    this.listen(source, "resync", parseResyncEvent, (event) => this.handlers.onCatchUp(event.reason));

    source.addEventListener("error", () => {
      if (this.source !== source) return;
      this.hasFailed = true;
      // while CONNECTING the browser retries on its own
      if (source.readyState !== CLOSED) return;
      source.close();
      this.source = undefined;
      // own backoff, for when the browser gives up (204, 502, wrong content type)
      const delay = backoffDelay(this.attempt, this.isVisible());
      this.attempt += 1;
      this.clearTimer();
      this.timer = setTimeout(() => {
        this.timer = undefined;
        this.open();
      }, delay);
    });
  }

  private listen<T>(
    source: TEventSourceLike,
    type: string,
    parse: (data: unknown) => T | undefined,
    handle: (event: T) => void
  ) {
    source.addEventListener(type, (message) => {
      const event = parse(message.data);
      if (event && this.source === source) handle(event);
    });
  }
}
