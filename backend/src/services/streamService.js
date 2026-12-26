import { EVENTS_CHANNEL, redisSub } from '../redis.js';
import { logger } from '../logger.js';

const clients = new Set();
let subscribed = false;

export async function initEventStream() {
  if (subscribed) return;
  subscribed = true;

  await redisSub.subscribe(EVENTS_CHANNEL);
  redisSub.on('message', (channel, message) => {
    if (channel !== EVENTS_CHANNEL) return;
    broadcastRaw(message);
  });
  logger.info('SSE stream subscribed to Redis Pub/Sub channel', { channel: EVENTS_CHANNEL });
}

function broadcastRaw(payload) {
  const frame = `data: ${payload}\n\n`;
  for (const res of clients) {
    try {
      res.write(frame);
    } catch {
      clients.delete(res);
    }
  }
}

export function attachSseClient(req, res) {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  res.write(`data: ${JSON.stringify({ type: 'connected', timestamp: new Date().toISOString() })}\n\n`);
  clients.add(res);

  const heartbeat = setInterval(() => {
    try {
      res.write(`: ping\n\n`);
    } catch {
      clearInterval(heartbeat);
      clients.delete(res);
    }
  }, 20_000);

  req.on('close', () => {
    clearInterval(heartbeat);
    clients.delete(res);
  });
}

export function getConnectedClientCount() {
  return clients.size;
}

export function closeEventStream() {
  for (const res of clients) res.end();
  clients.clear();
}
