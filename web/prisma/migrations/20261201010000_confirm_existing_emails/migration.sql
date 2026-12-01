-- Accounts made before email confirmation existed count as confirmed, so
-- turning it on (RESEND_API_KEY) never locks anyone out.
UPDATE "user" SET "emailVerified" = true WHERE "emailVerified" = false;
