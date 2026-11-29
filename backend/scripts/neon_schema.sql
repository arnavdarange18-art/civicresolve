CREATE TABLE IF NOT EXISTS civic_complaints (id text PRIMARY KEY, data jsonb NOT NULL);
CREATE TABLE IF NOT EXISTS civic_meta (key text PRIMARY KEY, data jsonb NOT NULL);
CREATE TABLE IF NOT EXISTS civic_subscribers (id text NOT NULL, email text NOT NULL, PRIMARY KEY(id,email));
CREATE TABLE IF NOT EXISTS civic_videos (id text PRIMARY KEY, data bytea NOT NULL);
CREATE TABLE IF NOT EXISTS civic_upload_parts (
 owner_uid text NOT NULL, upload_id uuid NOT NULL, part integer NOT NULL CHECK(part BETWEEN 0 AND 3),
 data bytea NOT NULL CHECK(octet_length(data) BETWEEN 1 AND 2097152),
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(owner_uid,upload_id,part)
);
CREATE TABLE IF NOT EXISTS civic_role_checks (uid text PRIMARY KEY, role text NOT NULL, department text);
CREATE TABLE IF NOT EXISTS civic_request_limits (
    bucket text PRIMARY KEY, window_start bigint NOT NULL, hits integer NOT NULL
);
