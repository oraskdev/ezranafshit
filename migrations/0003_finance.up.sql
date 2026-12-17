-- Finance lives in its own schema. Nothing here references accounts, sessions or usage rows.
CREATE SCHEMA finance;

CREATE TABLE finance.donations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL,
  provider_ref text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('one_time','recurring')),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency text NOT NULL,
  status text NOT NULL CHECK (status IN ('pledged','received','refunded','canceled','failed')),
  refunded_minor bigint NOT NULL DEFAULT 0,
  sandbox boolean NOT NULL DEFAULT true,
  last_event_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_ref)
);

CREATE TABLE finance.webhook_events (
  provider text NOT NULL,
  event_id text NOT NULL,
  payload_sha256 text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, event_id)
);

CREATE TABLE finance.sponsorships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sponsor_name text NOT NULL,
  amount_minor bigint NOT NULL CHECK (amount_minor >= 0),
  currency text NOT NULL,
  minutes_pledged integer NOT NULL DEFAULT 0,
  status text NOT NULL CHECK (status IN ('prospect','pledged','received','canceled')),
  public_credit boolean NOT NULL DEFAULT false,
  starts_on date,
  ends_on date,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE finance.grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  funder text NOT NULL,
  program text,
  stage text NOT NULL CHECK (stage IN ('prospect','drafting','submitted','awarded','declined','reporting','closed')),
  amount_minor bigint NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'ILS',
  deadline date,
  milestones jsonb NOT NULL DEFAULT '[]'::jsonb,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE finance.funding_goals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  target_minor bigint NOT NULL CHECK (target_minor > 0),
  currency text NOT NULL,
  deadline date,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','reached','closed'))
);

CREATE TABLE finance.allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_type text NOT NULL CHECK (source_type IN ('donation','sponsorship','grant')),
  source_id uuid NOT NULL,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency text NOT NULL,
  purpose text NOT NULL,
  allocated_by text NOT NULL,
  allocated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE finance.consumption (
  period_month date NOT NULL,
  currency text NOT NULL,
  consumed_minor bigint NOT NULL DEFAULT 0,
  note text,
  recorded_by text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (period_month, currency)
);
