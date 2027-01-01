import { cleanMessage, isEphemeralMessage } from "./utils.js";

const MAX_CAPTURED_MESSAGES = 200;
const capturedMap = new Map();
const listeners = new Set();

function notifyListeners() {
  listeners.forEach(function (fn) {
    try {
      fn();
    } catch (_err) {
      // Ignore subscriber errors
    }
  });
}

function recordEntry(eventType, rawMsg, forceEphemeral) {
  if (!rawMsg || typeof rawMsg !== "object" || !rawMsg.id) return;

  const ephemeral = forceEphemeral || isEphemeralMessage(rawMsg);
  if (!ephemeral && !capturedMap.has(String(rawMsg.id))) return;

  const id = String(rawMsg.id);
  const existing = capturedMap.get(id);
  const entry = {
    id,
    channelId: rawMsg.channel_id || rawMsg.channelId || (existing && existing.channelId) || "",
    eventType,
    capturedAt: Date.now(),
    isEphemeral: ephemeral || Boolean(existing && existing.isEphemeral),
    authorName:
      (rawMsg.author &&
        (rawMsg.author.global_name ||
          rawMsg.author.globalName ||
          rawMsg.author.username)) ||
      (existing && existing.authorName) ||
      "Unknown",
    contentPreview:
      typeof rawMsg.content === "string"
        ? rawMsg.content
        : (existing && existing.contentPreview) || "",
    raw: cleanMessage(rawMsg),
  };

  // Refresh insertion order so newest entries stay at the end
  if (capturedMap.has(id)) {
    capturedMap.delete(id);
  }
  capturedMap.set(id, entry);

  while (capturedMap.size > MAX_CAPTURED_MESSAGES) {
    const oldestKey = capturedMap.keys().next().value;
    capturedMap.delete(oldestKey);
  }

  notifyListeners();
}

export function getCapturedPayload(messageId) {
  if (!messageId) return null;
  const entry = capturedMap.get(String(messageId));
  return entry ? entry.raw : null;
}

export function getCapturedEntry(messageId) {
  if (!messageId) return null;
  return capturedMap.get(String(messageId)) || null;
}

export function listCapturedEphemeral() {
  return Array.from(capturedMap.values()).reverse();
}

export function clearCapturedEphemeral() {
  capturedMap.clear();
  notifyListeners();
}

export function subscribeCapture(fn) {
  listeners.add(fn);
  return function () {
    listeners.delete(fn);
  };
}

export function startEphemeralCapture(FluxDispatcher) {
  if (!FluxDispatcher || typeof FluxDispatcher.subscribe !== "function") {
    return function () {};
  }

  const onMessageCreate = function (event) {
    try {
      const msg = event && event.message;
      if (msg) recordEntry(event.type || "MESSAGE_CREATE", msg, false);
    } catch (_err) {}
  };

  const onLocalMessageCreate = function (event) {
    try {
      const msg = event && event.message;
      if (msg) recordEntry(event.type || "LOCAL_MESSAGE_CREATE", msg, true);
    } catch (_err) {}
  };

  const onMessageUpdate = function (event) {
    try {
      const msg = event && event.message;
      if (msg) recordEntry(event.type || "MESSAGE_UPDATE", msg, false);
    } catch (_err) {}
  };

  const bindings = [
    ["MESSAGE_CREATE", onMessageCreate],
    ["MESSAGE_UPDATE", onMessageUpdate],
    ["LOCAL_MESSAGE_CREATE", onLocalMessageCreate],
    ["EPHEMERAL_MESSAGE_CREATE", onLocalMessageCreate],
    ["SEND_BOT_MESSAGE", onLocalMessageCreate],
  ];

  const active = [];
  for (let i = 0; i < bindings.length; i++) {
    const type = bindings[i][0];
    const handler = bindings[i][1];
    try {
      FluxDispatcher.subscribe(type, handler);
      active.push([type, handler]);
    } catch (_err) {}
  }

  return function stopEphemeralCapture() {
    for (let i = 0; i < active.length; i++) {
      try {
        FluxDispatcher.unsubscribe(active[i][0], active[i][1]);
      } catch (_err) {}
    }
  };
}
