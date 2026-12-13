-- Runs automatically the first time Postgres starts with an empty data volume.
-- To re-run after changing it: docker compose down -v && docker compose up -d

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firebase_uid  text NOT NULL UNIQUE,          -- Firebase Auth user id
  email         text NOT NULL UNIQUE,          -- stored lowercased by the app
  name          text NOT NULL,
  picture       text,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE documents (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  filename     text NOT NULL,
  content_hash text NOT NULL,                  -- SHA-256 of the file bytes
  version      int  NOT NULL DEFAULT 1,
  status       text NOT NULL DEFAULT 'processing'
               CHECK (status IN ('processing', 'ready', 'failed')),
  error        text,                           -- short reason when status = 'failed'
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, filename),                  -- same name  -> "Replace or keep both?"
  UNIQUE (user_id, content_hash)               -- same bytes -> "already uploaded"
);

CREATE TABLE chunks (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  document_id     uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  page_number     int  NOT NULL,
  content         text NOT NULL,
  embedding       vector(1024) NOT NULL,       -- 1024 = Voyage embedding size
  embedding_model text NOT NULL,
  -- Hyphens become spaces so "1142" finds "INV-1142" (Postgres reads "-1142" as a negative number).
  -- Search queries must apply the same replace().
  tsv             tsvector GENERATED ALWAYS AS (to_tsvector('english', replace(content, '-', ' '))) STORED
);

CREATE INDEX chunks_user_id_idx     ON chunks (user_id);         -- privacy filter on every search
CREATE INDEX chunks_document_id_idx ON chunks (document_id);     -- fast delete/replace of a document's chunks
CREATE INDEX chunks_tsv_idx         ON chunks USING gin (tsv);   -- keyword search
