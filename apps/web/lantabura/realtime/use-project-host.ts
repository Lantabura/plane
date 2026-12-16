/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect } from "react";
import { useTranslation } from "@plane/i18n";
import { useAppRouter } from "@/hooks/use-app-router";
import { setProjectHost } from "./project-host";

/** Gives the project sync the translator and the router of the app. */
export const useProjectHost = () => {
  const { t } = useTranslation();
  const router = useAppRouter();

  // every render: `t` changes with the language
  useEffect(() => {
    setProjectHost({ t, navigate: (path) => router.push(path) });
  });
  useEffect(() => () => setProjectHost(undefined), []);
};
