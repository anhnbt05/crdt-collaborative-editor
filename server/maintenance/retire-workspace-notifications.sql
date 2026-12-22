-- Run only after retiring every release that uses this table. See ADR 0003.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
DROP TABLE IF EXISTS "syncwrite"."notifications";
COMMIT;
