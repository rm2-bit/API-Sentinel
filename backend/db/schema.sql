CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS monitors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(120) NOT NULL,
  url TEXT NOT NULL,
  method VARCHAR(10) NOT NULL DEFAULT 'GET',
  headers JSONB NOT NULL DEFAULT '{}'::jsonb,
  body TEXT,
  expected_status INTEGER NOT NULL DEFAULT 200,
  expected_keyword TEXT,
  interval_seconds INTEGER NOT NULL DEFAULT 60 CHECK (interval_seconds >= 10 AND interval_seconds <= 86400),
  timeout_ms INTEGER NOT NULL DEFAULT 10000 CHECK (timeout_ms >= 500 AND timeout_ms <= 60000),
  slow_threshold_ms INTEGER NOT NULL DEFAULT 800 CHECK (slow_threshold_ms >= 50 AND slow_threshold_ms <= 60000),
  failure_threshold INTEGER NOT NULL DEFAULT 2 CHECK (failure_threshold >= 1 AND failure_threshold <= 10),
  recovery_threshold INTEGER NOT NULL DEFAULT 1 CHECK (recovery_threshold >= 1 AND recovery_threshold <= 10),
  alert_email VARCHAR(255),
  tags TEXT[] NOT NULL DEFAULT '{}',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'up', 'degraded', 'down', 'paused')),
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  consecutive_successes INTEGER NOT NULL DEFAULT 0,
  last_checked_at TIMESTAMPTZ,
  last_status_code INTEGER,
  last_latency_ms INTEGER,
  last_error TEXT,
  next_run_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_monitors_active_next_run ON monitors (is_active, next_run_at);
CREATE INDEX IF NOT EXISTS idx_monitors_status ON monitors (status);

CREATE TABLE IF NOT EXISTS check_results (
  id BIGSERIAL PRIMARY KEY,
  monitor_id UUID NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status VARCHAR(20) NOT NULL CHECK (status IN ('up', 'degraded', 'down')),
  status_code INTEGER,
  latency_ms INTEGER NOT NULL,
  is_slow BOOLEAN NOT NULL DEFAULT FALSE,
  response_size_bytes INTEGER NOT NULL DEFAULT 0,
  error_message TEXT
);

CREATE INDEX IF NOT EXISTS idx_check_results_monitor_time ON check_results (monitor_id, checked_at DESC);
CREATE INDEX IF NOT EXISTS idx_check_results_time ON check_results (checked_at DESC);
CREATE INDEX IF NOT EXISTS idx_check_results_status_time ON check_results (status, checked_at DESC);

CREATE TABLE IF NOT EXISTS incidents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  monitor_id UUID NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
  severity VARCHAR(20) NOT NULL CHECK (severity IN ('critical', 'warning')),
  status VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'acknowledged', 'resolved')),
  cause TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  acknowledged_at TIMESTAMPTZ,
  resolved_at TIMESTAMPTZ,
  duration_seconds INTEGER,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_incidents_monitor_status ON incidents (monitor_id, status);
CREATE INDEX IF NOT EXISTS idx_incidents_started_at ON incidents (started_at DESC);

CREATE TABLE IF NOT EXISTS alert_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(120) NOT NULL,
  monitor_id UUID REFERENCES monitors(id) ON DELETE CASCADE,
  trigger_type VARCHAR(30) NOT NULL CHECK (trigger_type IN ('down', 'degraded', 'recovery')),
  recipient_email VARCHAR(255) NOT NULL,
  cooldown_minutes INTEGER NOT NULL DEFAULT 15 CHECK (cooldown_minutes >= 1 AND cooldown_minutes <= 1440),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_alert_rules_monitor ON alert_rules (monitor_id, enabled);

CREATE TABLE IF NOT EXISTS alert_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  monitor_id UUID REFERENCES monitors(id) ON DELETE SET NULL,
  incident_id UUID REFERENCES incidents(id) ON DELETE SET NULL,
  rule_id UUID REFERENCES alert_rules(id) ON DELETE SET NULL,
  event_type VARCHAR(30) NOT NULL,
  recipient VARCHAR(255) NOT NULL,
  subject TEXT NOT NULL,
  body_preview TEXT NOT NULL,
  delivery_status VARCHAR(20) NOT NULL CHECK (delivery_status IN ('sent', 'simulated', 'failed')),
  error_message TEXT,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_alert_logs_sent_at ON alert_logs (sent_at DESC);

CREATE TABLE IF NOT EXISTS report_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title VARCHAR(180) NOT NULL,
  period_hours INTEGER NOT NULL,
  range_start TIMESTAMPTZ NOT NULL,
  range_end TIMESTAMPTZ NOT NULL,
  summary JSONB NOT NULL,
  monitors_data JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_report_snapshots_created ON report_snapshots (created_at DESC);
