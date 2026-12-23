/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { replace } from "react-router";
import type { ClientLoaderFunctionArgs } from "react-router";

/** For a workspace page the fork hides: its URL leads to Home. `replace` keeps the Back button working. */
export const clientLoader = ({ params }: ClientLoaderFunctionArgs) => {
  throw replace(`/${params.workspaceSlug}/`);
};
