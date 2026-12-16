/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useRef } from "react";
import type { TActivityEntityData } from "@plane/types";
import { registerRecents } from "./home-recents";

type TInput = {
  workspaceSlug: string | undefined;
  filter: string;
  data: TActivityEntityData[] | undefined;
  /** the bound `mutate` of the widget's `useSWR` */
  mutate: (data?: TActivityEntityData[], options?: { revalidate: boolean }) => unknown;
};

/** Tells the Home sync what the Recents widget shows and how to replace it. */
export const useRealtimeRecents = ({ workspaceSlug, filter, data, mutate }: TInput) => {
  const latest = useRef({ data, mutate });
  useEffect(() => {
    latest.current = { data, mutate };
  });

  useEffect(() => {
    if (!workspaceSlug) return undefined;
    return registerRecents({
      workspaceSlug,
      filter,
      getData: () => latest.current.data,
      replace: (next) => void latest.current.mutate(next, { revalidate: false }),
      revalidate: () => void latest.current.mutate(),
    });
  }, [workspaceSlug, filter]);
};
