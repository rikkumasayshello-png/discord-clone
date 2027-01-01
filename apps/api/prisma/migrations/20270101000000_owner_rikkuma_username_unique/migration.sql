-- Real platform-owner account (`rikkuma`) and case-insensitive unique usernames.

-- 1. Normalize every username to lowercase. If two accounts collide (same name
--    ignoring letter case), the platform owner keeps the plain name and the newer
--    accounts get a suffix first, so the lowercase step never hits the unique key.
WITH ranked AS (
    SELECT "id",
           lower("username") AS lname,
           row_number() OVER (
               PARTITION BY lower("username")
               ORDER BY "platformOwner" DESC, "createdAt" ASC, "id" ASC
           ) AS rn
    FROM "User"
)
UPDATE "User" u
SET "username" = left(r.lname, 25) || '_' || right(u."id", 5)
FROM ranked r
WHERE u."id" = r."id"
  AND r.rn > 1;

UPDATE "User"
SET "username" = left(lower("username"), 32)
WHERE "username" <> left(lower("username"), 32);

-- 2. A username can only be used once, regardless of letter case.
CREATE UNIQUE INDEX "User_username_lower_key" ON "User" (lower("username"));

-- 3. Make the platform-owner account username `rikkuma` with the owner password.
--    Existing owner sessions are revoked.
DO $$
DECLARE
    owner_id TEXT;
    conflict_id TEXT;
BEGIN
    SELECT "id" INTO owner_id
    FROM "User"
    WHERE "platformOwner" = true
    ORDER BY "createdAt" ASC
    LIMIT 1;

    IF owner_id IS NOT NULL THEN
        SELECT "id" INTO conflict_id
        FROM "User"
        WHERE "username" = 'rikkuma' AND "id" <> owner_id
        LIMIT 1;

        IF conflict_id IS NOT NULL THEN
            UPDATE "User"
            SET "username" = left('rikkuma_' || right("id", 6), 32)
            WHERE "id" = conflict_id;
        END IF;

        UPDATE "User"
        SET "username" = 'rikkuma',
            "passwordHash" = '$2a$10$vInKs7v9iVq3vR1DIibUZ.hbwvsQIR.RXab8xce0Xc3r1xrxa7NzW',
            "platformOwner" = true,
            "disabled" = false,
            "mustChangePassword" = false,
            "mfaEnabled" = false,
            "mfaSecret" = NULL,
            "mfaBackupCodes" = ARRAY[]::TEXT[],
            "badges" = ARRAY['staff', 'owner']
        WHERE "id" = owner_id;

        UPDATE "Session"
        SET "revokedAt" = NOW()
        WHERE "userId" = owner_id AND "revokedAt" IS NULL;
    END IF;
END $$;
