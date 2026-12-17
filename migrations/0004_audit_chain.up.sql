-- One successor per audit row: two concurrent writers cannot fork the hash chain.
CREATE UNIQUE INDEX audit_events_prev_hash_key ON audit_events(prev_hash);
