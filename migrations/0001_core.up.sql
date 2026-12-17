-- Core identity, consent, memory, contacts, directory, content.
-- There is deliberately NO guest transcript table: guest conversation content never reaches the database.

CREATE TABLE accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recovery_hash text NOT NULL,
  recovery_lookup text NOT NULL UNIQUE,
  locale text NOT NULL DEFAULT 'he',
  country text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_on date,
  deleted_at timestamptz
);

CREATE TABLE account_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);
CREATE INDEX account_sessions_account_idx ON account_sessions(account_id);
CREATE INDEX account_sessions_expiry_idx ON account_sessions(expires_at);

CREATE TABLE consent_versions (
  kind text NOT NULL CHECK (kind IN ('ai_disclosure','memory','contacts','location_share')),
  version integer NOT NULL CHECK (version > 0),
  text_sha256 text NOT NULL,
  effective_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, version)
);

CREATE TABLE consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  kind text NOT NULL,
  version integer NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  FOREIGN KEY (kind, version) REFERENCES consent_versions(kind, version)
);
CREATE UNIQUE INDEX consents_active_idx ON consents(account_id, kind) WHERE revoked_at IS NULL;

CREATE TABLE memories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  ciphertext text NOT NULL,
  key_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX memories_account_idx ON memories(account_id, created_at);

CREATE TABLE contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  label_enc text NOT NULL,
  channel text NOT NULL CHECK (channel IN ('email')),
  address_enc text NOT NULL,
  address_hash text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','revoked')),
  verify_token_hash text,
  verify_expires_at timestamptz,
  verified_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, address_hash)
);

CREATE TABLE contact_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  contact_id uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  idempotency_key text NOT NULL,
  status text NOT NULL CHECK (status IN ('previewed','canceled','pending','sent','failed')),
  body_sha256 text NOT NULL,
  include_location boolean NOT NULL DEFAULT false,
  provider_ref text,
  error_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  confirmed_at timestamptz,
  finished_at timestamptz,
  UNIQUE (account_id, idempotency_key)
);

CREATE TABLE resource_entries (
  id text NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  country text NOT NULL,
  region text,
  category text NOT NULL,
  service_name jsonb NOT NULL,
  phone text,
  channels jsonb NOT NULL DEFAULT '[]'::jsonb,
  languages text[] NOT NULL DEFAULT '{}',
  hours text NOT NULL,
  source_url text NOT NULL,
  verified_on date,
  expires_on date,
  reviewer text,
  status text NOT NULL CHECK (status IN ('draft','pending_review','approved','withdrawn')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id, version),
  CHECK (status <> 'approved' OR (verified_on IS NOT NULL AND expires_on IS NOT NULL AND reviewer IS NOT NULL))
);
CREATE INDEX resource_entries_country_idx ON resource_entries(country, status);

CREATE TABLE country_policies (
  country text PRIMARY KEY,
  status text NOT NULL CHECK (status IN ('planned','review_candidate','approved','suspended')),
  pack_version integer NOT NULL,
  min_age integer NOT NULL,
  approved_by text,
  approved_at timestamptz,
  evidence_url text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'approved' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL AND evidence_url IS NOT NULL))
);

CREATE TABLE article_reviews (
  slug text NOT NULL,
  locale text NOT NULL,
  revision integer NOT NULL,
  status text NOT NULL CHECK (status IN ('draft','in_review','approved','published','withdrawn')),
  reviewer text,
  reviewed_at timestamptz,
  published_at timestamptz,
  withdrawn_at timestamptz,
  note text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (slug, locale),
  CHECK (status NOT IN ('approved','published') OR (reviewer IS NOT NULL AND reviewed_at IS NOT NULL))
);
