-- What plane_realtime may do. Compare with grants.sql.

-- Expect: login, and no superuser, createdb, createrole, replication or bypassrls.
SELECT rolname, rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls
  FROM pg_roles
 WHERE rolname = 'plane_realtime';

-- Column privileges. Expect SELECT only.
SELECT table_schema, table_name, privilege_type,
       string_agg(column_name, ', ' ORDER BY column_name) AS columns
  FROM information_schema.column_privileges
 WHERE grantee = 'plane_realtime'
 GROUP BY table_schema, table_name, privilege_type
 ORDER BY table_schema, table_name, privilege_type;

-- Whole-table privileges. Expect no rows.
SELECT table_schema, table_name, privilege_type
  FROM information_schema.table_privileges
 WHERE grantee = 'plane_realtime'
 ORDER BY table_schema, table_name, privilege_type;

-- Memberships in other roles. Expect no rows.
SELECT pg_get_userbyid(roleid) AS member_of
  FROM pg_auth_members
 WHERE member = (SELECT oid FROM pg_roles WHERE rolname = 'plane_realtime');
