SET search_path TO latitude, extensions;
ALTER TABLE accelerator_runs
  ADD COLUMN IF NOT EXISTS worker_id text,
  ADD COLUMN IF NOT EXISTS lease_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS attempt integer NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS accelerator_runs_worker_lease_idx
  ON accelerator_runs(kind, status, lease_expires_at)
  WHERE status IN ('pending', 'running');
