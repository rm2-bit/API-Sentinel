import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyCheckResult,
  nextMonitorState,
  probeEndpoint,
  validateTargetUrl,
} from '../src/services/monitorEngine.js';
import { reportToCsv, reportToHtml } from '../src/services/reportService.js';

test('classifyCheckResult marks healthy fast response as up', () => {
  const res = classifyCheckResult({
    statusCode: 200,
    expectedStatus: 200,
    latencyMs: 120,
    slowThresholdMs: 500,
    errorMessage: null,
    keywordMatched: true,
  });
  assert.equal(res.status, 'up');
  assert.equal(res.isSlow, false);
  assert.equal(res.reason, null);
});

test('classifyCheckResult detects slow response as degraded', () => {
  const res = classifyCheckResult({
    statusCode: 200,
    expectedStatus: 200,
    latencyMs: 920,
    slowThresholdMs: 500,
    errorMessage: null,
    keywordMatched: true,
  });
  assert.equal(res.status, 'degraded');
  assert.equal(res.isSlow, true);
  assert.match(res.reason, /exceeded 500ms/);
});

test('classifyCheckResult marks mismatched status code as down', () => {
  const res = classifyCheckResult({
    statusCode: 503,
    expectedStatus: 200,
    latencyMs: 80,
    slowThresholdMs: 500,
    errorMessage: null,
    keywordMatched: true,
  });
  assert.equal(res.status, 'down');
  assert.match(res.reason, /Expected HTTP 200, received 503/);
});

test('classifyCheckResult marks missing keyword as down', () => {
  const res = classifyCheckResult({
    statusCode: 200,
    expectedStatus: 200,
    latencyMs: 90,
    slowThresholdMs: 500,
    errorMessage: null,
    keywordMatched: false,
  });
  assert.equal(res.status, 'down');
  assert.match(res.reason, /keyword/);
});

test('validateTargetUrl rejects non-http protocols and loopback when enabled', async () => {
  await assert.rejects(() => validateTargetUrl('ftp://example.com'), /http and https/);
  await assert.rejects(
    () => validateTargetUrl('http://127.0.0.1:8080/health', { blockPrivate: true }),
    /Private or loopback/
  );
  const ok = await validateTargetUrl('https://api.example.com/health', { blockPrivate: false });
  assert.equal(ok, 'https://api.example.com/health');
});

test('probeEndpoint returns structured latency and status using injected fetch', async () => {
  const mockFetch = async () => ({
    status: 200,
    text: async () => '{"status":"ok"}',
  });
  const res = await probeEndpoint(
    {
      url: 'https://api.example.com/health',
      method: 'GET',
      expected_status: 200,
      expected_keyword: '"status":"ok"',
      timeout_ms: 2000,
      slow_threshold_ms: 1000,
    },
    mockFetch
  );
  assert.equal(res.status, 'up');
  assert.equal(res.statusCode, 200);
  assert.equal(res.responseSizeBytes, 15);
  assert.ok(res.latencyMs >= 1);
});

test('reportToCsv and reportToHtml safely escape and format output', () => {
  const sampleReport = {
    title: 'Weekly SLA <Report>',
    range_start: '2026-12-20T00:00:00.000Z',
    range_end: '2026-12-26T00:00:00.000Z',
    summary: { overallUptimePct: 99.85, totalChecks: 120, avgLatencyMs: 145, totalIncidents: 1 },
    monitors_data: [
      {
        name: 'Auth, "Core"',
        method: 'GET',
        url: 'https://api.example.com/auth',
        current_status: 'up',
        uptime_pct: 99.9,
        total_checks: 120,
        failed_checks: 1,
        slow_checks: 3,
        avg_latency_ms: 145,
        p95_latency_ms: 310,
        p99_latency_ms: 480,
        incident_count: 1,
        downtime_seconds: 120,
      },
    ],
  };

  const csv = reportToCsv(sampleReport);
  assert.match(csv, /"Auth, ""Core"""/);
  const html = reportToHtml(sampleReport);
  assert.match(html, /Weekly SLA &lt;Report&gt;/);
  assert.doesNotMatch(html, /<Report>/);
});

test('failure and recovery thresholds are honoured', () => {
  let monitor = { status: 'pending', failure_threshold: 3, recovery_threshold: 2 };
  const step = (result) => {
    const s = nextMonitorState(monitor, result);
    monitor = {
      ...monitor,
      status: s.status,
      consecutive_failures: s.consecutiveFailures,
      consecutive_successes: s.consecutiveSuccesses,
    };
    return s.status;
  };
  assert.deepEqual(['down', 'down', 'down'].map(step), ['degraded', 'degraded', 'down']);
  assert.deepEqual(['up', 'up'].map(step), ['down', 'up']);
});

test('private address guard covers IPv6 forms and shared ranges', async () => {
  for (const url of [
    'http://[::1]/',
    'http://[::ffff:127.0.0.1]/',
    'http://[::ffff:169.254.169.254]/',
    'http://100.100.100.200/',
  ]) {
    await assert.rejects(() => validateTargetUrl(url, { blockPrivate: true }), /blocked/, url);
  }
});
