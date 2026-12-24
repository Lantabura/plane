/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/**
 * The upstream release the fork is on. Not read from package.json, because upstream does not always raise that number:
 * the tag v1.5.3 still says 1.5.2. A test compares it with PLANE_VERSION in lantabura/scripts/build-images.sh.
 */
export const PLANE_VERSION = "1.5.3";
