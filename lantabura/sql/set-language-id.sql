-- lantabura (R-ID): switch every profile that still has the backend default
-- language to Indonesian.
--
-- Table and column: model Profile in apps/api/plane/db/models/user.py
-- (db_table "profiles", language = CharField(default="en")). No schema change.
--
-- Idempotent: a second run matches no rows. Other languages are left alone.
-- Profiles created later get "en" again; the web app displays that as Indonesian,
-- so this does not need to be re-run.
--
-- Run:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lantabura/sql/set-language-id.sql

UPDATE profiles SET language = 'id' WHERE language = 'en';

-- Revert (run by hand, deliberately commented out):
--
--   UPDATE profiles SET language = 'en' WHERE language = 'id';
--
-- This also resets anyone who had chosen Indonesian themselves. For an exact
-- revert, save the affected rows BEFORE running the update above:
--
--   \copy (SELECT id FROM profiles WHERE language = 'en') TO 'profiles-language-en.csv' CSV
--
-- and restore only those ids.
--
-- The forked web image shows "en" as Indonesian, so reverting only changes what
-- users see when the upstream web image is running.
