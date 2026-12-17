-- Runtime settings that are not on/off switches (for example the language-model priority order).
-- Every change is also written to config_history and to the audit trail.
CREATE TABLE app_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
