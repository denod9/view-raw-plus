// Message flag bit definitions from the Discord API
export const MESSAGE_FLAGS = [
  [1 << 0, "CROSSPOSTED"],
  [1 << 1, "IS_CROSSPOST"],
  [1 << 2, "SUPPRESS_EMBEDS"],
  [1 << 3, "SOURCE_MESSAGE_DELETED"],
  [1 << 4, "URGENT"],
  [1 << 5, "HAS_THREAD"],
  [1 << 6, "EPHEMERAL"],
  [1 << 7, "LOADING"],
  [1 << 8, "FAILED_TO_MENTION_SOME_ROLES_IN_THREAD"],
  [1 << 10, "SHOULD_SHOW_LINK_NOT_DISCORD_WARNING"],
  [1 << 12, "SUPPRESS_NOTIFICATIONS"],
  [1 << 13, "IS_VOICE_MESSAGE"],
  [1 << 14, "HAS_SNAPSHOT"],
  [1 << 15, "IS_COMPONENTS_V2"],
];

export const EPHEMERAL_FLAG = 1 << 6; // 64

const SENSITIVE_AUTHOR_KEYS = new Set([
  "email",
  "phone",
  "mfaEnabled",
  "mfa_enabled",
  "hasBouncedEmail",
  "token",
]);

// Known MessageRecord properties that may live on prototype getters in Discord mobile
const KNOWN_MESSAGE_KEYS = [
  "id",
  "channel_id",
  "guild_id",
  "author",
  "member",
  "content",
  "timestamp",
  "edited_timestamp",
  "editedTimestamp",
  "tts",
  "mention_everyone",
  "mentionEveryone",
  "mentions",
  "mention_roles",
  "mentionRoles",
  "mention_channels",
  "mentionChannels",
  "attachments",
  "embeds",
  "reactions",
  "nonce",
  "pinned",
  "webhook_id",
  "webhookId",
  "type",
  "state",
  "activity",
  "application",
  "application_id",
  "applicationId",
  "message_reference",
  "messageReference",
  "referenced_message",
  "referencedMessage",
  "flags",
  "interaction",
  "interaction_metadata",
  "interactionMetadata",
  "interactionData",
  "thread",
  "components",
  "sticker_items",
  "stickerItems",
  "stickers",
  "position",
  "role_subscription_data",
  "resolved",
  "poll",
  "call",
  "message_snapshots",
  "messageSnapshots",
  "isEphemeral",
  "isLocal",
  "loggingName",
  "blocked",
  "ignored",
  "isSearchHit",
  "customRenderedContent",
];

export function getNumericFlags(msg) {
  if (!msg || msg.flags === undefined || msg.flags === null) return 0;
  const n = Number(msg.flags);
  return Number.isFinite(n) ? n : 0;
}

export function decodeFlags(flags) {
  const num = Number(flags);
  if (!Number.isFinite(num) || num === 0) return [];
  const names = [];
  for (let i = 0; i < MESSAGE_FLAGS.length; i++) {
    const bit = MESSAGE_FLAGS[i][0];
    const name = MESSAGE_FLAGS[i][1];
    if ((num & bit) === bit) {
      names.push(name);
    }
  }
  return names;
}

export function isEphemeralMessage(msg) {
  if (!msg || typeof msg !== "object") return false;
  if ((getNumericFlags(msg) & EPHEMERAL_FLAG) === EPHEMERAL_FLAG) return true;
  if (msg.isEphemeral === true || msg.ephemeral === true) return true;
  if (msg.isLocal === true) return true;
  if (msg.author && (msg.author.id === "1" || msg.author.username === "Clyde")) {
    return true;
  }
  return false;
}

export function safeStringify(value, space) {
  const seen = new WeakSet();
  try {
    return JSON.stringify(
      value,
      function (_key, val) {
        if (typeof val === "bigint") {
          return val.toString();
        }
        if (val instanceof Map) {
          const out = {};
          val.forEach(function (v, k) {
            out[String(k)] = v;
          });
          return out;
        }
        if (val instanceof Set) {
          return Array.from(val);
        }
        if (val instanceof Error) {
          return {
            name: val.name,
            message: val.message,
            stack: val.stack,
          };
        }
        if (val && typeof val === "object") {
          if (seen.has(val)) return "[Circular]";
          seen.add(val);
        }
        return val;
      },
      space === undefined ? 2 : space
    );
  } catch (err) {
    return JSON.stringify(
      { error: "Failed to serialize message", details: String(err) },
      null,
      2
    );
  }
}

export function extractMessageObject(msg) {
  if (!msg || typeof msg !== "object") return msg;
  const out = {};

  // Copy own enumerable keys first
  const ownKeys = Object.keys(msg);
  for (let i = 0; i < ownKeys.length; i++) {
    const k = ownKeys[i];
    try {
      out[k] = msg[k];
    } catch (_err) {
      // Ignore throwing getters
    }
  }

  // Pull known Discord MessageRecord keys (captures prototype getters too)
  for (let i = 0; i < KNOWN_MESSAGE_KEYS.length; i++) {
    const k = KNOWN_MESSAGE_KEYS[i];
    if (Object.prototype.hasOwnProperty.call(out, k)) continue;
    try {
      if (msg[k] !== undefined) {
        out[k] = msg[k];
      }
    } catch (_err) {
      // Ignore throwing getters
    }
  }

  return out;
}

export function cleanMessage(msg) {
  if (!msg || typeof msg !== "object") return msg;

  const extracted = extractMessageObject(msg);
  let clone;
  try {
    clone = JSON.parse(safeStringify(extracted, 0));
  } catch (_err) {
    clone = Object.assign({}, extracted);
  }

  if (clone && clone.author && typeof clone.author === "object") {
    const authorClone = Object.assign({}, clone.author);
    SENSITIVE_AUTHOR_KEYS.forEach(function (key) {
      if (key in authorClone) delete authorClone[key];
    });
    clone.author = authorClone;
  }

  return clone;
}

export function isMessageLike(obj) {
  if (!obj || typeof obj !== "object") return false;
  const hasId = typeof obj.id === "string" || typeof obj.id === "number";
  const hasChannel =
    typeof obj.channel_id === "string" || typeof obj.channelId === "string";
  const hasContentOrAuthor =
    typeof obj.content === "string" ||
    (obj.author && typeof obj.author === "object") ||
    Array.isArray(obj.embeds) ||
    Array.isArray(obj.components);
  return hasId && (hasChannel || hasContentOrAuthor);
}

export function mergeMessageData(primary, fallback) {
  if (!primary && !fallback) return null;
  if (!fallback) return primary;
  if (!primary) return fallback;

  const merged = Object.assign({}, extractMessageObject(fallback));
  const primaryObj = extractMessageObject(primary);
  const keys = Object.keys(primaryObj);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (primaryObj[k] !== undefined) {
      merged[k] = primaryObj[k];
    }
  }
  return merged;
}
