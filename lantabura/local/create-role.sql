-- lantabura: LOCAL ONLY. Production already has this role; grants come from apps/realtime/sql/grants.sql.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plane_realtime') THEN
    CREATE ROLE plane_realtime LOGIN PASSWORD 'plane_realtime';
  END IF;
END
$$;
GRANT CONNECT ON DATABASE plane TO plane_realtime;
GRANT USAGE ON SCHEMA public TO plane_realtime;
