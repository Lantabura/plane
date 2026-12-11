/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// lantabura: unit tests of the fork's own modules only. A separate config keeps vite.config.ts (and the
// React Router plugin) out of the test run.
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["lantabura/**/*.test.ts"],
  },
});
