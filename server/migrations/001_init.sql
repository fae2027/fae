-- Arab Engineers Union conference system: initial schema
-- gen_random_uuid() is built into PostgreSQL 13+, no extension needed.

CREATE TABLE IF NOT EXISTS users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL,
  name          text NOT NULL,
  password_hash text NOT NULL,
  role          text NOT NULL CHECK (role IN ('admin', 'staff', 'scanner')),
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_uq ON users (lower(email));

CREATE SEQUENCE IF NOT EXISTS attendee_code_seq START 1001;

CREATE TABLE IF NOT EXISTS attendees (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code               text NOT NULL UNIQUE,
  full_name          text NOT NULL,
  full_name_ar       text,
  email              text,
  phone              text,
  country            text,
  organization       text,
  job_title          text,
  membership_no      text,
  category           text NOT NULL DEFAULT 'Delegate',
  notes              text,
  invitation_status  text NOT NULL DEFAULT 'not_sent' CHECK (invitation_status IN ('not_sent', 'sent', 'failed')),
  invitation_sent_at timestamptz,
  invitation_error   text,
  checked_in_at      timestamptz,
  checked_in_by      uuid REFERENCES users(id) ON DELETE SET NULL,
  checkin_gate       text,
  import_batch_id    uuid,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS attendees_email_uq ON attendees (lower(email)) WHERE email IS NOT NULL AND email <> '';
CREATE INDEX IF NOT EXISTS attendees_country_idx ON attendees (country);
CREATE INDEX IF NOT EXISTS attendees_checked_in_idx ON attendees (checked_in_at);

CREATE TABLE IF NOT EXISTS checkins (
  id          bigserial PRIMARY KEY,
  attendee_id uuid REFERENCES attendees(id) ON DELETE CASCADE,
  result      text NOT NULL CHECK (result IN ('ok', 'duplicate', 'invalid', 'undone')),
  method      text NOT NULL DEFAULT 'scan' CHECK (method IN ('scan', 'manual', 'offline_sync')),
  user_id     uuid REFERENCES users(id) ON DELETE SET NULL,
  device_id   text,
  gate        text,
  raw         text,
  scanned_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS checkins_scanned_idx ON checkins (scanned_at DESC);

CREATE TABLE IF NOT EXISTS import_batches (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  filename   text,
  inserted   int NOT NULL DEFAULT 0,
  updated    int NOT NULL DEFAULT 0,
  skipped    int NOT NULL DEFAULT 0,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_log (
  id        bigserial PRIMARY KEY,
  user_id   uuid REFERENCES users(id) ON DELETE SET NULL,
  action    text NOT NULL,
  entity    text,
  entity_id text,
  details   jsonb,
  at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_log_at_idx ON audit_log (at DESC);

CREATE TABLE IF NOT EXISTS settings (
  key   text PRIMARY KEY,
  value jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS schema_migrations (
  name       text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);
