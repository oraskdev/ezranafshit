-- Aggregate-only operations data. No row here can be tied to a person or a session.

CREATE TABLE usage_buckets (
  bucket_start timestamptz NOT NULL,
  country text NOT NULL DEFAULT 'unknown',
  language text NOT NULL DEFAULT 'unknown',
  channel text NOT NULL DEFAULT 'none' CHECK (channel IN ('text','voice','none')),
  metric text NOT NULL,
  simulated boolean NOT NULL DEFAULT false,
  value numeric NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket_start, country, language, channel, metric, simulated)
);
CREATE INDEX usage_buckets_metric_idx ON usage_buckets(metric, bucket_start);

CREATE TABLE latency_histograms (
  bucket_start timestamptz NOT NULL,
  metric text NOT NULL,
  le_ms integer NOT NULL,
  simulated boolean NOT NULL DEFAULT false,
  count bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket_start, metric, le_ms, simulated)
);

CREATE TABLE pricing_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL,
  unit text NOT NULL,
  price_micro_usd bigint NOT NULL CHECK (price_micro_usd >= 0),
  per_units bigint NOT NULL DEFAULT 1 CHECK (per_units > 0),
  currency text NOT NULL DEFAULT 'USD',
  effective_from date NOT NULL,
  effective_to date,
  source_url text,
  status text NOT NULL DEFAULT 'estimate' CHECK (status IN ('estimate','reconciled')),
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, unit, effective_from)
);

CREATE TABLE cost_buckets (
  bucket_start timestamptz NOT NULL,
  provider text NOT NULL,
  unit text NOT NULL,
  simulated boolean NOT NULL DEFAULT false,
  quantity numeric NOT NULL DEFAULT 0,
  cost_micro_usd bigint NOT NULL DEFAULT 0,
  price_version_id uuid REFERENCES pricing_versions(id),
  status text NOT NULL DEFAULT 'estimate' CHECK (status IN ('estimate','reconciled')),
  PRIMARY KEY (bucket_start, provider, unit, simulated)
);

CREATE TABLE budgets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period_month date NOT NULL,
  provider text NOT NULL DEFAULT '*',
  cap_micro_usd bigint NOT NULL CHECK (cap_micro_usd >= 0),
  approved_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (period_month, provider)
);

CREATE TABLE budget_alerts (
  period_month date NOT NULL,
  provider text NOT NULL,
  threshold_pct integer NOT NULL CHECK (threshold_pct IN (50,75,90,100)),
  fired_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (period_month, provider, threshold_pct)
);

CREATE TABLE invoice_reconciliations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL,
  period_month date NOT NULL,
  invoiced_micro_usd bigint NOT NULL,
  metered_micro_usd bigint NOT NULL,
  note text,
  reconciled_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, period_month)
);

CREATE TABLE admin_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  totp_secret_enc text,
  totp_confirmed boolean NOT NULL DEFAULT false,
  role text NOT NULL CHECK (role IN ('owner','operations','finance','content_reviewer','safety_reviewer','auditor')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
  failed_attempts integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz
);

CREATE TABLE admin_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  mfa_passed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  reauth_at timestamptz,
  revoked_at timestamptz
);

CREATE TABLE audit_events (
  id bigserial PRIMARY KEY,
  actor text NOT NULL,
  actor_role text NOT NULL,
  action text NOT NULL,
  target text,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  prev_hash text NOT NULL,
  hash text NOT NULL
);
CREATE INDEX audit_events_created_idx ON audit_events(created_at);

CREATE TABLE feature_flags (
  key text PRIMARY KEY,
  enabled boolean NOT NULL,
  updated_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE config_history (
  id bigserial PRIMARY KEY,
  key text NOT NULL,
  old_value text,
  new_value text,
  changed_by text NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE prompt_versions (
  name text NOT NULL,
  version integer NOT NULL,
  sha256 text NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','reviewed','active','retired')),
  reviewer text,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (name, version),
  CHECK (status NOT IN ('reviewed','active') OR reviewer IS NOT NULL)
);

CREATE TABLE release_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  release text NOT NULL,
  area text NOT NULL CHECK (area IN ('mental_health','crisis_prevention','social_work','security','legal','privacy','operations','funding','owner_launch')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  reviewer text,
  evidence_url text,
  decided_at timestamptz,
  UNIQUE (release, area),
  CHECK (status = 'pending' OR (reviewer IS NOT NULL AND decided_at IS NOT NULL))
);

CREATE TABLE incidents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL,
  severity text NOT NULL CHECK (severity IN ('low','medium','high','critical')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','contained','closed')),
  summary text NOT NULL,
  opened_by text NOT NULL,
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz
);
