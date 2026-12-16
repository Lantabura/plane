-- Read-only access for apps/realtime: IDs, times and the activity field name, never work item content.
-- Exceptions, read only as checksums: estimate point key and value, the default flag of states.
-- Idempotent. Run as the owner of the Plane tables, for example:
--   psql -v ON_ERROR_STOP=1 -U <plane db user> -d <plane db> -f grants.sql
--
-- The role must exist. On a fresh (local) database create it first, with your own password:
--   CREATE ROLE plane_realtime LOGIN PASSWORD '${REALTIME_DB_PASSWORD}';
-- Run this file after Plane's migrations, which create the tables.

BEGIN;

GRANT SELECT (id, issue_id, project_id, workspace_id, actor_id, field, verb, issue_comment_id,
              old_identifier, new_identifier, created_at)
  ON issue_activities TO plane_realtime;

GRANT SELECT (id, parent_id, project_id, workspace_id, updated_by_id, updated_at, deleted_at)
  ON issues TO plane_realtime;

GRANT SELECT (id, issue_id, project_id, workspace_id, updated_by_id, updated_at, deleted_at)
  ON cycle_issues TO plane_realtime;
GRANT SELECT (id, issue_id, project_id, workspace_id, updated_by_id, updated_at, deleted_at)
  ON module_issues TO plane_realtime;
GRANT SELECT (id, issue_id, project_id, workspace_id, updated_by_id, updated_at, deleted_at)
  ON issue_assignees TO plane_realtime;
GRANT SELECT (id, issue_id, project_id, workspace_id, updated_by_id, updated_at, deleted_at)
  ON issue_labels TO plane_realtime;
GRANT SELECT (id, issue_id, project_id, workspace_id, updated_by_id, updated_at, deleted_at)
  ON issue_comments TO plane_realtime;
GRANT SELECT (id, issue_id, project_id, workspace_id, updated_by_id, updated_at, deleted_at)
  ON issue_links TO plane_realtime;

GRANT SELECT (id, receiver_id, workspace_id, created_at, updated_at, deleted_at, read_at)
  ON notifications TO plane_realtime;

-- "default": setting the default state uses QuerySet.update(), which skips updated_at (checksum in db.ts).
GRANT SELECT (id, project_id, workspace_id, updated_by_id, updated_at, deleted_at, "default")
  ON states TO plane_realtime;
GRANT SELECT (id, project_id, workspace_id, updated_by_id, updated_at, deleted_at)
  ON labels TO plane_realtime;
GRANT SELECT (id, project_id, workspace_id, updated_by_id, updated_at, deleted_at)
  ON cycles TO plane_realtime;
GRANT SELECT (id, project_id, workspace_id, updated_by_id, updated_at, deleted_at)
  ON modules TO plane_realtime;
GRANT SELECT (id, project_id, workspace_id, updated_by_id, updated_at, deleted_at)
  ON issue_views TO plane_realtime;
GRANT SELECT (id, project_id, workspace_id, updated_by_id, updated_at, deleted_at)
  ON estimates TO plane_realtime;
-- key, value: editing an estimate uses bulk_update(["key", "value"]), which skips updated_at (checksum in db.ts).
GRANT SELECT (id, estimate_id, project_id, workspace_id, updated_by_id, updated_at, deleted_at, key, value)
  ON estimate_points TO plane_realtime;
-- intake_issues: deleting an accepted intake item soft-deletes only this row (no activity, no issues change).
GRANT SELECT (id, issue_id, project_id, workspace_id, updated_by_id, updated_at, deleted_at)
  ON intake_issues TO plane_realtime;
GRANT SELECT (id, page_id, project_id, workspace_id, updated_by_id, updated_at, deleted_at)
  ON project_pages TO plane_realtime;
-- pages: a checksum over these (db.ts, page-watch.ts); archiving skips updated_at, saving content moves it.
GRANT SELECT (id, workspace_id, owned_by_id, access, name, is_locked, archived_at, parent_id, updated_by_id,
              deleted_at)
  ON pages TO plane_realtime;
GRANT SELECT (id, member_id, is_active, project_id, workspace_id, updated_by_id, updated_at, deleted_at)
  ON project_members TO plane_realtime;
GRANT SELECT (id, workspace_id, updated_by_id, updated_at, deleted_at)
  ON projects TO plane_realtime;
GRANT SELECT (workspace_id, member_id, is_active, updated_at, deleted_at)
  ON workspace_members TO plane_realtime;

COMMIT;
