import net from 'node:net';
import dns from 'node:dns/promises';
import { performance } from 'node:perf_hooks';
import { query } from '../db.js';
import { cacheInvalidatePrefix, publishEvent } from '../redis.js';
import { config } from '../config.js';
import { logger } from '../logger.js';
import { handleStateTransition } from './incidentService.js';

const privateRanges = new net.BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3],
]) privateRanges.addSubnet(address, prefix, 'ipv4');
for (const [address, prefix] of [
  ['::', 128], ['::1', 128], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8],
]) privateRanges.addSubnet(address, prefix, 'ipv6');

// BlockList also matches IPv4-mapped IPv6 addresses against the IPv4 ranges.
function isPrivateIp(ip) {
  return privateRanges.check(ip, net.isIPv6(ip) ? 'ipv6' : 'ipv4');
}

export async function validateTargetUrl(rawUrl, { blockPrivate = config.security.blockPrivateIps } = {}) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Only http and https URLs are supported');
  }
  if (blockPrivate) {
    const hostname = parsed.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(hostname)) {
      if (isPrivateIp(hostname)) throw new Error('Private or loopback IP addresses are blocked');
    } else {
      // A name that does not resolve is left to fail at request time.
      const addresses = await dns.lookup(hostname, { all: true }).catch(() => []);
      if (addresses.some((addr) => isPrivateIp(addr.address))) {
        throw new Error('Target resolves to a private or loopback IP address');
      }
    }
  }
  return parsed.toString();
}

const MAX_REDIRECTS = 5;
const MAX_BODY_BYTES = 1024 * 1024;

// Redirects are followed by hand so every hop passes the private-address check.
async function fetchFollowing(url, options, fetchImpl) {
  let target = url;
  let opts = { ...options, redirect: 'manual' };
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    await validateTargetUrl(target);
    const res = await fetchImpl(target, opts);
    const location = [301, 302, 303, 307, 308].includes(res.status) && res.headers?.get('location');
    if (!location) return res;
    await res.body?.cancel();
    const next = new URL(location, target);
    if (next.origin !== new URL(target).origin) {
      // Never forward custom headers (tokens, API keys) or a body to another origin.
      opts = { ...opts, headers: { 'user-agent': opts.headers['user-agent'] }, body: undefined };
    }
    if (res.status === 303 || ([301, 302].includes(res.status) && opts.method === 'POST')) {
      opts = { ...opts, method: opts.method === 'HEAD' ? 'HEAD' : 'GET', body: undefined };
    }
    target = next.toString();
  }
  throw new Error('Too many redirects');
}

async function readBody(res) {
  if (!res.body) return res.text ? res.text() : '';
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body) {
    chunks.push(chunk);
    size += chunk.length;
    if (size >= MAX_BODY_BYTES) break;
  }
  return Buffer.concat(chunks).subarray(0, MAX_BODY_BYTES).toString('utf8');
}

export function classifyCheckResult({
  statusCode,
  expectedStatus,
  latencyMs,
  slowThresholdMs,
  errorMessage,
  keywordMatched = true,
}) {
  if (errorMessage) {
    return { status: 'down', isSlow: false, reason: errorMessage };
  }
  if (statusCode !== expectedStatus) {
    return {
      status: 'down',
      isSlow: latencyMs > slowThresholdMs,
      reason: `Expected HTTP ${expectedStatus}, received ${statusCode}`,
    };
  }
  if (!keywordMatched) {
    return {
      status: 'down',
      isSlow: latencyMs > slowThresholdMs,
      reason: 'Expected response keyword not found',
    };
  }
  if (latencyMs > slowThresholdMs) {
    return {
      status: 'degraded',
      isSlow: true,
      reason: `Slow response: ${latencyMs}ms exceeded ${slowThresholdMs}ms threshold`,
    };
  }
  return { status: 'up', isSlow: false, reason: null };
}

export async function probeEndpoint(monitor, fetchImpl = fetch) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), monitor.timeout_ms);
  const start = performance.now();

  let statusCode = null;
  let responseSizeBytes = 0;
  let errorMessage = null;
  let keywordMatched = true;

  try {
    const requestHeaders = {
      'user-agent': 'API-Sentinel/1.0 (+uptime-monitor)',
      ...(monitor.headers && typeof monitor.headers === 'object' ? monitor.headers : {}),
    };

    const method = (monitor.method || 'GET').toUpperCase();
    const fetchOptions = {
      method,
      headers: requestHeaders,
      signal: controller.signal,
    };

    if (monitor.body && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      fetchOptions.body = monitor.body;
    }

    const res = await fetchFollowing(monitor.url, fetchOptions, fetchImpl);
    statusCode = res.status;

    const text = await readBody(res);
    responseSizeBytes = Buffer.byteLength(text, 'utf8');

    if (monitor.expected_keyword) {
      keywordMatched = text.includes(monitor.expected_keyword);
    }
  } catch (err) {
    if (err.name === 'AbortError') {
      errorMessage = `Request timed out after ${monitor.timeout_ms}ms`;
    } else {
      errorMessage = err.cause?.code
        ? `${err.message} (${err.cause.code})`
        : err.message || 'Network error';
    }
  } finally {
    clearTimeout(timeoutId);
  }

  const latencyMs = Math.max(1, Math.round(performance.now() - start));
  const outcome = classifyCheckResult({
    statusCode,
    expectedStatus: monitor.expected_status,
    latencyMs,
    slowThresholdMs: monitor.slow_threshold_ms,
    errorMessage,
    keywordMatched,
  });

  return {
    checkedAt: new Date().toISOString(),
    status: outcome.status,
    statusCode,
    latencyMs,
    isSlow: outcome.isSlow,
    responseSizeBytes,
    errorMessage: outcome.reason,
  };
}

export function nextMonitorState(monitor, resultStatus) {
  let consecutiveFailures = monitor.consecutive_failures || 0;
  let consecutiveSuccesses = monitor.consecutive_successes || 0;
  let status = resultStatus;

  if (resultStatus === 'down') {
    consecutiveFailures += 1;
    consecutiveSuccesses = 0;
    if (monitor.status !== 'down' && consecutiveFailures < monitor.failure_threshold) {
      status = 'degraded';
    }
  } else {
    consecutiveSuccesses += 1;
    consecutiveFailures = 0;
    if (monitor.status === 'down' && consecutiveSuccesses < monitor.recovery_threshold) {
      status = 'down';
    }
  }
  return { status, consecutiveFailures, consecutiveSuccesses };
}

export async function runMonitorCheck(monitor) {
  const result = await probeEndpoint(monitor);

  const prevStatus = monitor.status;
  const {
    status: nextStatus,
    consecutiveFailures,
    consecutiveSuccesses,
  } = nextMonitorState(monitor, result.status);

  const { rows: insertedRows } = await query(
    `INSERT INTO check_results
       (monitor_id, checked_at, status, status_code, latency_ms, is_slow, response_size_bytes, error_message)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id, monitor_id, checked_at, status, status_code, latency_ms, is_slow, response_size_bytes, error_message`,
    [
      monitor.id,
      result.checkedAt,
      result.status,
      result.statusCode,
      result.latencyMs,
      result.isSlow,
      result.responseSizeBytes,
      result.errorMessage,
    ]
  );

  const nextRunAt = new Date(Date.now() + monitor.interval_seconds * 1000).toISOString();

  const { rows: updatedRows } = await query(
    `UPDATE monitors
     SET status = $1,
         consecutive_failures = $2,
         consecutive_successes = $3,
         last_checked_at = $4,
         last_status_code = $5,
         last_latency_ms = $6,
         last_error = $7,
         next_run_at = $8,
         updated_at = NOW()
     WHERE id = $9
     RETURNING *`,
    [
      nextStatus,
      consecutiveFailures,
      consecutiveSuccesses,
      result.checkedAt,
      result.statusCode,
      result.latencyMs,
      result.errorMessage,
      nextRunAt,
      monitor.id,
    ]
  );

  const updatedMonitor = updatedRows[0] || monitor;
  const checkRow = insertedRows[0];

  try {
    await handleStateTransition({
      monitor: updatedMonitor,
      nextStatus,
      check: checkRow,
    });
  } catch (err) {
    logger.error('Failed to process state transition', {
      monitorId: monitor.id,
      error: err.message,
    });
  }

  await cacheInvalidatePrefix('analytics:');

  await publishEvent({
    type: 'check.completed',
    timestamp: result.checkedAt,
    monitor: {
      id: updatedMonitor.id,
      name: updatedMonitor.name,
      url: updatedMonitor.url,
      status: updatedMonitor.status,
      last_latency_ms: updatedMonitor.last_latency_ms,
      last_status_code: updatedMonitor.last_status_code,
      last_checked_at: updatedMonitor.last_checked_at,
      last_error: updatedMonitor.last_error,
    },
    check: checkRow,
  });

  return { monitor: updatedMonitor, check: checkRow };
}
