-- Migration: Rename user_uuid to api_key_id in oauth_token
-- Supports the refactor from user-based to API-key-based OAuth token ownership.

-- Rename the column
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'oauth_token' AND column_name = 'user_uuid'
  ) THEN
    ALTER TABLE oauth_token RENAME COLUMN user_uuid TO api_key_id;
  END IF;
END $$;

-- Drop + recreate the unique constraint with new column name
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'oauth_token_user_uuid_provider_key'
  ) THEN
    ALTER TABLE oauth_token DROP CONSTRAINT oauth_token_user_uuid_provider_key;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'oauth_token_api_key_id_provider_key'
  ) THEN
    ALTER TABLE oauth_token
      ADD CONSTRAINT oauth_token_api_key_id_provider_key UNIQUE (api_key_id, provider);
  END IF;
END $$;

-- Drop old index, create new one
DROP INDEX IF EXISTS oauth_token_user_uuid_idx;
CREATE INDEX IF NOT EXISTS oauth_token_api_key_id_idx ON oauth_token (api_key_id);

-- Change column type from UUID to TEXT (API key IDs are UUIDs stored as text)
ALTER TABLE oauth_token ALTER COLUMN api_key_id TYPE TEXT;
