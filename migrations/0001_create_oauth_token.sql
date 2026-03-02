-- Migration: Create oauth_token table
-- Idempotent: uses IF NOT EXISTS

CREATE TABLE IF NOT EXISTS oauth_token (
  id            SERIAL PRIMARY KEY,
  user_uuid     UUID NOT NULL,
  provider      TEXT NOT NULL,
  access_token  TEXT NOT NULL,
  refresh_token TEXT NOT NULL,
  expires_utc   TIMESTAMPTZ NOT NULL,
  created_utc   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_utc   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Unique constraint: one token per user per provider
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'oauth_token_user_uuid_provider_key'
  ) THEN
    ALTER TABLE oauth_token
      ADD CONSTRAINT oauth_token_user_uuid_provider_key UNIQUE (user_uuid, provider);
  END IF;
END $$;

-- Index on user_uuid for lookups
CREATE INDEX IF NOT EXISTS oauth_token_user_uuid_idx ON oauth_token (user_uuid);
