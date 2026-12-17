-- First-party, cookieless page counts. One row per day, page, source and language: totals only.
-- No visitor identifier, address, user agent or full referrer is ever stored here.
CREATE TABLE traffic_daily (
  day date NOT NULL,
  path text NOT NULL,
  source text NOT NULL,
  locale text NOT NULL,
  views integer NOT NULL DEFAULT 0,
  visitors integer NOT NULL DEFAULT 0,
  PRIMARY KEY (day, path, source, locale)
);
CREATE INDEX traffic_daily_day_idx ON traffic_daily(day);
