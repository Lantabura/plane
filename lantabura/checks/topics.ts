/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Usage: bun run lantabura/checks/topics.ts [--strict] [--verbose]
//
// Every `field` that apps/api/plane/bgtasks/issue_activities_task.py writes into issue_activities
// is covered by the mapping in apps/realtime/src/topics.ts.
//
// Errors (exit 1):
//   - the activity file yields no writes, or the mapping cannot be read (a parser or layout change);
//   - the mapping names a topic that is not in the `Topic` type of apps/realtime/src/types.ts;
//   - `activityTopics` takes more than the field (the mapping started to use the verb: this check
//     only knows fields, so it must be extended first);
//   - the fallback for an unknown field is no longer props + activity.
// Warnings (exit 0, exit 1 with --strict). The realtime server falls back to props + activity for
// a field it does not know, so the UI still refreshes the card and the activity list; what it may
// miss is a more specific topic (comments, relations, ...). A human decides, and the report says so:
//   - a field written upstream that is not mapped ("unmapped, falls back");
//   - a `field` expression this check cannot resolve;
//   - a mapped field upstream no longer writes (dead entry, harmless);
//   - another file builds IssueActivity rows (a new writer, e.g. a new feature).

import { activityTopics, KNOWN_FIELDS } from "../../apps/realtime/src/topics";
import { git, finish, newReport, read } from "./lib/common";
import { estimateTypes, extractActivityWrites, parseTopicUnion, relationNames, resolveFields } from "./lib/topics";

const strict = process.argv.includes("--strict");
const verbose = process.argv.includes("--verbose");
const TASK = "apps/api/plane/bgtasks/issue_activities_task.py";
const report = newReport();

const writes = extractActivityWrites(read(TASK));
const relations = relationNames(
  read("apps/api/plane/utils/issue_relation_mapper.py"),
  read("apps/api/plane/db/models/issue.py")
);
if (writes.length === 0) report.errors.push(`no IssueActivity write found in ${TASK} (parser or file changed)`);
if (relations.length === 0)
  report.errors.push("no relation names found (issue_relation_mapper.py or IssueRelationChoices changed)");
if (KNOWN_FIELDS.length === 0) report.errors.push("apps/realtime/src/topics.ts exports no known field");

// Shape of the mapping.
const topicNames = parseTopicUnion(read("apps/realtime/src/types.ts"));
if (topicNames.length === 0) report.errors.push("cannot read `type Topic` from apps/realtime/src/types.ts");
if (activityTopics.length > 1)
  report.errors.push(
    "activityTopics() takes more than the field: it uses the verb now. Extend lantabura/checks/topics.ts to check field + verb."
  );
const fallback = activityTopics("__unknown_field__");
if (fallback.join() !== "props,activity")
  report.errors.push(`fallback for an unknown field is [${fallback.join(", ")}], expected [props, activity]`);
for (const f of KNOWN_FIELDS) {
  const topics = activityTopics(f);
  for (const t of topics) if (!topicNames.includes(t)) report.errors.push(`field "${f}" maps to unknown topic "${t}"`);
  if (!topics.includes("activity")) report.errors.push(`field "${f}" does not include the topic "activity"`);
}

const { uses, unresolved } = resolveFields(
  writes,
  relations,
  KNOWN_FIELDS,
  estimateTypes(read("apps/api/plane/db/models/estimate.py"))
);
for (const use of [...uses.values()].toSorted((a, b) => a.field.localeCompare(b.field))) {
  const shown = use.field === "" ? "(NULL field: created the issue)" : use.field;
  const verbs = [...use.verbs].join(", ");
  if (use.field.endsWith("*") || !KNOWN_FIELDS.includes(use.field)) {
    report.warnings.push(
      `unmapped, falls back to props + activity: field ${shown} (verbs: ${verbs}; ${TASK}:${use.lines.join(",")}). ` +
        "Decide: is the fallback enough, or does it need a topic of its own in apps/realtime/src/topics.ts?"
    );
  } else if (verbose)
    report.info.push(
      `  covered  ${shown.padEnd(22)} -> ${activityTopics(use.field).join(", ").padEnd(28)} verbs: ${verbs}`
    );
}
for (const u of unresolved)
  report.warnings.push(
    `${TASK}:${u.line}: cannot resolve the field expression \`${u.text}\`. Read it and map the values by hand.`
  );
for (const f of KNOWN_FIELDS)
  if (![...uses.keys()].some((k) => k === f))
    report.warnings.push(`mapped field "${f || "(NULL)"}" is no longer written by ${TASK} (dead entry, harmless)`);

// Other writers of issue_activities rows.
const others = git([
  "grep",
  "-n",
  "-E",
  "IssueActivity\\(|IssueActivity\\.objects\\.(create|bulk_create)",
  "--",
  "apps/api/plane",
])
  .out.split("\n")
  .filter(
    (l) =>
      l &&
      !/\/(tests|migrations)\/|issue_activities_task\.py|dummy_data_task\.py|workspace_seed_task\.py|db\/models\//.test(
        l
      )
  );
for (const l of others) report.warnings.push(`another writer of IssueActivity rows: ${l.slice(0, 160)}`);

const covered = [...uses.values()].filter((u) => !u.field.endsWith("*") && KNOWN_FIELDS.includes(u.field)).length;
finish(
  "topics",
  `${covered} of ${uses.size} activity fields written upstream are mapped (${writes.length} writes read)`,
  report,
  { strict }
);
