/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useState } from "react";
import { decodeText } from "./decode-text";

export type TAttachmentSource =
  | { status: "loading" }
  | { status: "ready"; url?: string; text?: string }
  | { status: "error"; reason: string };

type TMode = "none" | "blob" | "text";

/**
 * Reads an attachment through the same-origin API URL, which answers with a redirect to the bucket (also served
 * on this origin) and `Content-Disposition: attachment`. `fetch` ignores that header, so the bytes come back and
 * become a Blob of a known type, or text. `mode: "none"` skips the request (an `<img>` loads the URL itself).
 *
 * The object URL is revoked when the attachment changes or the lightbox closes. Mount it with a `key` per
 * attachment: state then starts fresh for each one.
 */
export function useAttachmentSource(url: string | undefined, mode: TMode, mime: string): TAttachmentSource {
  const [source, setSource] = useState<TAttachmentSource>(() =>
    mode === "none" ? { status: "ready", url } : { status: "loading" }
  );

  useEffect(() => {
    if (mode === "none") {
      setSource({ status: "ready", url });
      return;
    }
    if (!url) {
      setSource({ status: "error", reason: "no file URL" });
      return;
    }
    const controller = new AbortController();
    let objectUrl: string | undefined;
    setSource({ status: "loading" });

    void (async () => {
      try {
        const response = await fetch(url, { credentials: "include", signal: controller.signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        if (mode === "text") {
          const text = decodeText(await response.arrayBuffer());
          if (!controller.signal.aborted) setSource({ status: "ready", text });
          return;
        }
        const bytes = await response.blob();
        if (controller.signal.aborted) return;
        // the stored type is often generic (octet-stream); the viewer needs the real one
        objectUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
        setSource({ status: "ready", url: objectUrl });
      } catch (error) {
        if (controller.signal.aborted) return;
        setSource({ status: "error", reason: error instanceof Error ? error.message : String(error) });
      }
    })();

    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url, mode, mime]);

  return source;
}
