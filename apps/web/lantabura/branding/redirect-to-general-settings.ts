/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { redirect } from "react-router";
import type { ClientLoaderFunctionArgs } from "react-router";

/** For a workspace settings page the fork hides: its URL leads to the general settings. */
export const clientLoader = ({ params }: ClientLoaderFunctionArgs) => {
  throw redirect(`/${params.workspaceSlug}/settings/`);
};
