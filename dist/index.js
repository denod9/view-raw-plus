(function(exports, patcher, assets, utils, metro, common, toasts, ui) {
"use strict";

// --- src/utils.js ---
// Message flag bit definitions from the Discord API
const MESSAGE_FLAGS = [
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

const EPHEMERAL_FLAG = 1 << 6; // 64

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

function getNumericFlags(msg) {
  if (!msg || msg.flags === undefined || msg.flags === null) return 0;
  const n = Number(msg.flags);
  return Number.isFinite(n) ? n : 0;
}

function decodeFlags(flags) {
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

function isEphemeralMessage(msg) {
  if (!msg || typeof msg !== "object") return false;
  if ((getNumericFlags(msg) & EPHEMERAL_FLAG) === EPHEMERAL_FLAG) return true;
  if (msg.isEphemeral === true || msg.ephemeral === true) return true;
  if (msg.isLocal === true) return true;
  if (msg.author && (msg.author.id === "1" || msg.author.username === "Clyde")) {
    return true;
  }
  return false;
}

function safeStringify(value, space) {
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

function extractMessageObject(msg) {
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

function cleanMessage(msg) {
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

function isMessageLike(obj) {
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

function mergeMessageData(primary, fallback) {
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

// --- src/capture.js ---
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

function getCapturedPayload(messageId) {
  if (!messageId) return null;
  const entry = capturedMap.get(String(messageId));
  return entry ? entry.raw : null;
}

function getCapturedEntry(messageId) {
  if (!messageId) return null;
  return capturedMap.get(String(messageId)) || null;
}

function listCapturedEphemeral() {
  return Array.from(capturedMap.values()).reverse();
}

function clearCapturedEphemeral() {
  capturedMap.clear();
  notifyListeners();
}

function subscribeCapture(fn) {
  listeners.add(fn);
  return function () {
    listeners.delete(fn);
  };
}

function startEphemeralCapture(FluxDispatcher) {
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

// --- src/RawPage.js ---
function getThemeColor(semanticColors, key, fallback) {
  try {
    if (semanticColors && semanticColors[key]) return semanticColors[key];
  } catch (_err) {}
  return fallback;
}

function createRawPage(deps) {
  const { React, ReactNative, clipboard, constants, toasts, assets, ui, metro } = deps;
  const h = React.createElement;
  const { ScrollView, View, Text, Pressable } = ReactNative;
  const semanticColors = ui && ui.semanticColors;

  const buttonMod =
    (metro.findByProps && metro.findByProps("Button", "Stack")) || null;
  const RedesignButton = buttonMod && buttonMod.Button ? buttonMod.Button : null;

  const codeFont =
    (constants && constants.Fonts && constants.Fonts.CODE_NORMAL) || "monospace";

  const copyIconId = function () {
    try {
      return (
        assets.getAssetIDByName("CopyIcon") ||
        assets.getAssetIDByName("toast_copy_link")
      );
    } catch (_err) {
      return undefined;
    }
  };

  function ActionButton(props) {
    if (RedesignButton) {
      return h(RedesignButton, {
        text: props.text,
        variant: props.variant || "secondary",
        disabled: Boolean(props.disabled),
        onPress: props.onPress,
        style: props.style,
      });
    }
    return h(
      Pressable,
      {
        disabled: Boolean(props.disabled),
        onPress: props.onPress,
        style: [
          {
            paddingVertical: 10,
            paddingHorizontal: 14,
            borderRadius: 10,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: props.active
              ? getThemeColor(semanticColors, "BG_BRAND", "#5865F2")
              : getThemeColor(semanticColors, "BACKGROUND_SECONDARY_ALT", "#2B2D31"),
            opacity: props.disabled ? 0.5 : 1,
          },
          props.style,
        ],
      },
      h(
        Text,
        {
          style: {
            color: getThemeColor(semanticColors, "TEXT_NORMAL", "#F2F3F5"),
            fontWeight: "600",
            fontSize: 13,
          },
        },
        props.text
      )
    );
  }

  function TabPill(props) {
    return h(
      Pressable,
      {
        onPress: props.onPress,
        style: {
          paddingVertical: 6,
          paddingHorizontal: 12,
          borderRadius: 999,
          marginRight: 8,
          marginBottom: 8,
          backgroundColor: props.active
            ? "#5865F2"
            : getThemeColor(semanticColors, "BACKGROUND_SECONDARY", "#2B2D31"),
          borderWidth: 1,
          borderColor: props.active
            ? "#5865F2"
            : getThemeColor(semanticColors, "BACKGROUND_TERTIARY", "#1E1F22"),
        },
      },
      h(
        Text,
        {
          style: {
            fontSize: 12,
            fontWeight: "600",
            color: props.active
              ? "#FFFFFF"
              : getThemeColor(semanticColors, "TEXT_NORMAL", "#DBDEE1"),
          },
        },
        props.label
      )
    );
  }

  function copyText(text, toastMessage) {
    if (!text) return;
    try {
      if (clipboard && typeof clipboard.setString === "function") {
        clipboard.setString(text);
      }
      if (toasts && typeof toasts.showToast === "function") {
        toasts.showToast(toastMessage, copyIconId());
      }
    } catch (_err) {}
  }

  return function RawPage(props) {
    const incomingMessage = props && props.message;
    const storeMessage = props && props.storeMessage;
    const captured = React.useMemo(
      function () {
        return incomingMessage && incomingMessage.id
          ? getCapturedEntry(incomingMessage.id)
          : null;
      },
      [incomingMessage && incomingMessage.id]
    );

    const resolvedMessage = React.useMemo(
      function () {
        const merged = mergeMessageData(
          incomingMessage,
          mergeMessageData(storeMessage, captured && captured.raw)
        );
        return cleanMessage(merged || {});
      },
      [incomingMessage, storeMessage, captured]
    );

    const ephemeral = React.useMemo(
      function () {
        return (
          isEphemeralMessage(incomingMessage) ||
          isEphemeralMessage(storeMessage) ||
          Boolean(captured && captured.isEphemeral)
        );
      },
      [incomingMessage, storeMessage, captured]
    );

    const numericFlags = getNumericFlags(resolvedMessage);
    const flagNames = React.useMemo(
      function () {
        return decodeFlags(numericFlags);
      },
      [numericFlags]
    );

    const fullJson = React.useMemo(
      function () {
        return safeStringify(resolvedMessage, 2);
      },
      [resolvedMessage]
    );

    const rawPayloadJson = React.useMemo(
      function () {
        return captured && captured.raw ? safeStringify(captured.raw, 2) : null;
      },
      [captured]
    );

    const content =
      resolvedMessage && typeof resolvedMessage.content === "string"
        ? resolvedMessage.content
        : "";

    const tabState = React.useState("json");
    const activeTab = tabState[0];
    const setActiveTab = tabState[1];

    const displayedText =
      activeTab === "payload" && rawPayloadJson
        ? rawPayloadJson
        : activeTab === "content"
        ? content || "(No text content)"
        : fullJson;

    const textColor = getThemeColor(
      semanticColors,
      "TEXT_NORMAL",
      getThemeColor(semanticColors, "TEXT_DEFAULT", "#F2F3F5")
    );
    const mutedColor = getThemeColor(semanticColors, "TEXT_MUTED", "#949BA4");
    const cardBg = getThemeColor(semanticColors, "BACKGROUND_SECONDARY", "#2B2D31");
    const borderColor = getThemeColor(
      semanticColors,
      "BACKGROUND_TERTIARY",
      getThemeColor(semanticColors, "BACKGROUND_BASE_LOWEST", "#1E1F22")
    );

    const authorObj = resolvedMessage && resolvedMessage.author;
    const authorLabel = authorObj
      ? (authorObj.global_name ||
          authorObj.globalName ||
          authorObj.username ||
          "Unknown") +
        (authorObj.id ? " (" + authorObj.id + ")" : "")
      : "Unknown";

    const codeblockStyle = {
      fontFamily: codeFont,
      fontSize: 12,
      lineHeight: 17,
      backgroundColor: cardBg,
      color: textColor,
      borderWidth: 1,
      borderRadius: 12,
      borderColor,
      padding: 12,
    };

    return h(
      ScrollView,
      {
        style: { flex: 1 },
        contentContainerStyle: { padding: 12, paddingBottom: 32 },
      },
      // Metadata summary banner
      h(
        View,
        {
          style: {
            backgroundColor: cardBg,
            borderColor: ephemeral ? "#FAA61A" : borderColor,
            borderWidth: 1,
            borderRadius: 12,
            padding: 12,
            marginBottom: 12,
          },
        },
        h(
          View,
          {
            style: {
              flexDirection: "row",
              alignItems: "center",
              flexWrap: "wrap",
              marginBottom: 6,
            },
          },
          h(
            Text,
            {
              style: {
                fontSize: 12,
                fontWeight: "700",
                color: "#FFFFFF",
                backgroundColor: ephemeral ? "#D97706" : "#5865F2",
                paddingHorizontal: 8,
                paddingVertical: 3,
                borderRadius: 6,
                overflow: "hidden",
                marginRight: 8,
              },
            },
            ephemeral ? "EPHEMERAL • ONLY YOU CAN SEE THIS" : "REGULAR MESSAGE"
          ),
          captured
            ? h(
                Text,
                {
                  style: {
                    fontSize: 11,
                    fontWeight: "600",
                    color: "#4ADE80",
                  },
                },
                "Captured via " + captured.eventType
              )
            : null
        ),
        h(
          Text,
          { style: { color: mutedColor, fontSize: 12, marginTop: 2 } },
          "ID: " + (resolvedMessage.id || "n/a")
        ),
        h(
          Text,
          { style: { color: mutedColor, fontSize: 12, marginTop: 2 } },
          "Channel: " + (resolvedMessage.channel_id || "n/a")
        ),
        h(
          Text,
          { style: { color: mutedColor, fontSize: 12, marginTop: 2 } },
          "Author: " + authorLabel
        ),
        h(
          Text,
          { style: { color: mutedColor, fontSize: 12, marginTop: 2 } },
          "Flags: " +
            numericFlags +
            (flagNames.length > 0 ? " (" + flagNames.join(", ") + ")" : "")
        )
      ),
      // Copy actions
      h(
        View,
        {
          style: {
            flexDirection: "row",
            gap: 8,
            marginBottom: 12,
          },
        },
        h(ActionButton, {
          text:
            activeTab === "payload" && rawPayloadJson
              ? "Copy Raw Payload"
              : "Copy Raw JSON",
          variant: "primary",
          style: { flex: 1, marginRight: 4 },
          onPress: function () {
            copyText(
              activeTab === "payload" && rawPayloadJson
                ? rawPayloadJson
                : fullJson,
              "Copied raw JSON to clipboard"
            );
          },
        }),
        h(ActionButton, {
          text: "Copy Content",
          variant: "secondary",
          disabled: !content,
          style: { flex: 1, marginLeft: 4 },
          onPress: function () {
            copyText(content, "Copied message content");
          },
        })
      ),
      // View switcher pills
      h(
        View,
        {
          style: {
            flexDirection: "row",
            flexWrap: "wrap",
            marginBottom: 6,
          },
        },
        h(TabPill, {
          label: "Full JSON",
          active: activeTab === "json",
          onPress: function () {
            setActiveTab("json");
          },
        }),
        rawPayloadJson
          ? h(TabPill, {
              label: "Raw Payload",
              active: activeTab === "payload",
              onPress: function () {
                setActiveTab("payload");
              },
            })
          : null,
        content
          ? h(TabPill, {
              label: "Content",
              active: activeTab === "content",
              onPress: function () {
                setActiveTab("content");
              },
            })
          : null
      ),
      // Selectable code block (empty onPress keeps Android selection enabled)
      h(
        Text,
        {
          selectable: true,
          onPress: function () {},
          style: codeblockStyle,
        },
        displayedText
      )
    );
  };
}

// --- src/Settings.js ---
function getThemeColor(semanticColors, key, fallback) {
  try {
    if (semanticColors && semanticColors[key]) return semanticColors[key];
  } catch (_err) {}
  return fallback;
}

function createSettingsPage(deps, openRawMessage) {
  const { React, ReactNative, ui } = deps;
  const h = React.createElement;
  const { ScrollView, View, Text, Pressable } = ReactNative;
  const semanticColors = ui && ui.semanticColors;

  return function SettingsPage() {
    const tickState = React.useState(0);
    const setTick = tickState[1];

    React.useEffect(function () {
      return subscribeCapture(function () {
        setTick(function (t) {
          return t + 1;
        });
      });
    }, []);

    const items = listCapturedEphemeral();
    const textColor = getThemeColor(semanticColors, "TEXT_NORMAL", "#F2F3F5");
    const mutedColor = getThemeColor(semanticColors, "TEXT_MUTED", "#949BA4");
    const cardBg = getThemeColor(semanticColors, "BACKGROUND_SECONDARY", "#2B2D31");
    const borderColor = getThemeColor(semanticColors, "BACKGROUND_TERTIARY", "#1E1F22");

    return h(
      ScrollView,
      {
        style: { flex: 1 },
        contentContainerStyle: { padding: 14, paddingBottom: 32 },
      },
      h(
        Text,
        {
          style: {
            color: textColor,
            fontSize: 18,
            fontWeight: "700",
            marginBottom: 4,
          },
        },
        "ViewRaw+"
      ),
      h(
        Text,
        {
          style: {
            color: mutedColor,
            fontSize: 13,
            marginBottom: 14,
            lineHeight: 18,
          },
        },
        "Long-press any regular or ephemeral (\"Only you can see this\") message and tap View Raw. If Discord hides the long-press menu on a local/Clyde message, tap it below to inspect its raw JSON."
      ),
      h(
        View,
        {
          style: {
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 10,
          },
        },
        h(
          Text,
          {
            style: {
              color: textColor,
              fontSize: 14,
              fontWeight: "700",
            },
          },
          "Captured Ephemeral Messages (" + items.length + ")"
        ),
        items.length > 0
          ? h(
              Pressable,
              {
                onPress: function () {
                  clearCapturedEphemeral();
                },
                style: {
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 8,
                  backgroundColor: "#DA373C",
                },
              },
              h(
                Text,
                { style: { color: "#FFFFFF", fontSize: 12, fontWeight: "600" } },
                "Clear"
              )
            )
          : null
      ),
      items.length === 0
        ? h(
            View,
            {
              style: {
                backgroundColor: cardBg,
                borderColor,
                borderWidth: 1,
                borderRadius: 12,
                padding: 16,
              },
            },
            h(
              Text,
              { style: { color: mutedColor, fontSize: 13 } },
              "No ephemeral messages captured yet this session. Run a bot slash command or trigger an \"Only you can see this\" message and it will appear here automatically."
            )
          )
        : items.map(function (entry) {
            const preview =
              entry.contentPreview && entry.contentPreview.length > 100
                ? entry.contentPreview.slice(0, 100) + "..."
                : entry.contentPreview || "(Embeds / components / no text)";

            return h(
              Pressable,
              {
                key: entry.id,
                onPress: function () {
                  openRawMessage(entry.raw);
                },
                style: {
                  backgroundColor: cardBg,
                  borderColor,
                  borderWidth: 1,
                  borderRadius: 12,
                  padding: 12,
                  marginBottom: 8,
                },
              },
              h(
                View,
                {
                  style: {
                    flexDirection: "row",
                    justifyContent: "space-between",
                    marginBottom: 4,
                  },
                },
                h(
                  Text,
                  {
                    style: {
                      color: textColor,
                      fontWeight: "700",
                      fontSize: 13,
                    },
                  },
                  entry.authorName
                ),
                h(
                  Text,
                  {
                    style: {
                      color: "#FAA61A",
                      fontSize: 11,
                      fontWeight: "600",
                    },
                  },
                  entry.eventType
                )
              ),
              h(
                Text,
                { style: { color: mutedColor, fontSize: 12, marginBottom: 4 } },
                preview
              ),
              h(
                Text,
                { style: { color: mutedColor, fontSize: 11 } },
                "ID: " + entry.id
              )
            );
          })
    );
  };
}

// --- src/index.js ---
const ROW_COMPONENT_NAMES = new Set([
  "ButtonRow",
  "ActionSheetRow",
  "TableRow",
  "FormRow",
  "RedesignRow",
]);

const VIEW_RAW_KEY = "view-raw-plus-row";

function findActionButtonsArray(tree, findInReactTree) {
  if (!tree || typeof findInReactTree !== "function") return null;

  // 1. Standard Discord mobile action sheet rows (regular & newer redesign)
  const standard = findInReactTree(tree, function (node) {
    return (
      Array.isArray(node) &&
      node.some(function (child) {
        const name = child && child.type && (child.type.name || child.type.displayName);
        return name && ROW_COMPONENT_NAMES.has(name);
      })
    );
  });
  if (standard) return standard;

  // 2. Fallback for stripped-down ephemeral/Clyde action sheets:
  //    look for an array of pressable row elements with label/message props
  const fallback = findInReactTree(tree, function (node) {
    return (
      Array.isArray(node) &&
      node.length > 0 &&
      node.some(function (child) {
        const p = child && child.props;
        return (
          p &&
          typeof p.onPress === "function" &&
          (typeof p.label === "string" || typeof p.message === "string")
        );
      })
    );
  });
  return fallback || null;
}

function alreadyInjected(buttons) {
  return buttons.some(function (child) {
    if (!child) return false;
    if (child.key === VIEW_RAW_KEY) return true;
    const p = child.props;
    if (!p) return false;
    const text = p.label || p.message;
    return typeof text === "string" && text.indexOf("View Raw") === 0;
  });
}

function pickActionIcon(assets) {
  try {
    return (
      assets.getAssetIDByName("ChatIcon") ||
      assets.getAssetIDByName("ic_chat_bubble_16px") ||
      assets.getAssetIDByName("CopyIcon")
    );
  } catch (_err) {
    return undefined;
  }
}

function buildRowElement(h, rowComponents, label, iconId, onPress, ephemeral) {
  const { ActionSheetRow, TableRow, ButtonRow } = rowComponents;

  if (ActionSheetRow) {
    const iconEl =
      ActionSheetRow.Icon && iconId
        ? h(ActionSheetRow.Icon, { source: iconId })
        : undefined;
    return h(ActionSheetRow, {
      key: VIEW_RAW_KEY,
      label,
      description: ephemeral ? "Only you can see this" : undefined,
      icon: iconEl,
      onPress,
    });
  }

  if (TableRow) {
    const iconEl =
      TableRow.Icon && iconId ? h(TableRow.Icon, { source: iconId }) : undefined;
    return h(TableRow, {
      key: VIEW_RAW_KEY,
      label,
      subLabel: ephemeral ? "Only you can see this" : undefined,
      icon: iconEl,
      onPress,
    });
  }

  if (ButtonRow) {
    return h(ButtonRow, {
      key: VIEW_RAW_KEY,
      message: label,
      iconSource: iconId,
      onPressRow: onPress,
      onPress,
    });
  }

  return null;
}

function lookupStoreMessage(MessageStore, message) {
  if (!MessageStore || !message) return null;
  const channelId = message.channel_id || message.channelId;
  const id = message.id;
  if (!channelId || !id || typeof MessageStore.getMessage !== "function") {
    return null;
  }
  try {
    return MessageStore.getMessage(channelId, id) || null;
  } catch (_err) {
    return null;
  }
}

function extractMessageFromSheetProps(props) {
  if (!props || typeof props !== "object") return null;
  if (props.message && isMessageLike(props.message)) return props.message;
  if (props.data && props.data.message && isMessageLike(props.data.message)) {
    return props.data.message;
  }
  return null;
}

function createPlugin(vendetta) {
  const { patcher, metro, common, assets, utils, toasts, ui } = vendetta;
  const { before, after } = patcher;
  const { React } = common;
  const h = React.createElement;

  const ActionSheet = metro.findByProps("openLazy", "hideActionSheet");
  const ActionSheetRow =
    (metro.findByProps("ActionSheetRow") || {}).ActionSheetRow || null;
  const TableRow = (metro.findByProps("TableRow") || {}).TableRow || null;
  const ButtonRow =
    (metro.findByName && metro.findByName("ButtonRow")) ||
    (metro.findByProps("ButtonRow") || {}).ButtonRow ||
    null;

  const Navigation = metro.findByProps("push", "pushLazy", "pop");
  const closeMod =
    metro.findByProps("getRenderCloseButton") ||
    metro.findByProps("getHeaderCloseButton") ||
    null;
  const modalCloseButton =
    (closeMod && (closeMod.getRenderCloseButton || closeMod.getHeaderCloseButton)) ||
    null;
  const Navigator =
    (metro.findByName && metro.findByName("Navigator")) ||
    (metro.findByProps("Navigator") || {}).Navigator ||
    null;

  const MessageStore =
    (metro.findByStoreName && metro.findByStoreName("MessageStore")) ||
    metro.findByProps("getMessage", "getMessages") ||
    null;
  const FluxDispatcher =
    common.FluxDispatcher ||
    metro.findByProps("dispatch", "subscribe", "unsubscribe") ||
    null;

  const deps = {
    React,
    ReactNative: common.ReactNative,
    clipboard:
      common.clipboard || metro.findByProps("setString", "getString") || null,
    constants: common.constants || {},
    toasts,
    assets,
    ui,
    metro,
  };

  const RawPage = createRawPage(deps);

  function openRawMessage(message) {
    if (!message) return;
    const storeMessage = lookupStoreMessage(MessageStore, message);
    const ephemeral =
      isEphemeralMessage(message) || isEphemeralMessage(storeMessage);
    const title = ephemeral ? "ViewRaw+ (Ephemeral)" : "ViewRaw+";

    if (Navigation && Navigator && typeof Navigation.push === "function") {
      const Screen = function () {
        return h(Navigator, {
          initialRouteName: "ViewRawPlusPage",
          goBackOnBackPress: true,
          screens: {
            ViewRawPlusPage: {
              title,
              headerLeft: modalCloseButton
                ? modalCloseButton(function () {
                    Navigation.pop();
                  })
                : undefined,
              render: function () {
                return h(RawPage, { message, storeMessage });
              },
            },
          },
        });
      };
      Navigation.push(Screen);
      return;
    }

    // Fallback: open directly inside an action sheet if Navigator is unavailable
    if (ActionSheet && typeof ActionSheet.openLazy === "function") {
      const Sheet = function () {
        return h(RawPage, { message, storeMessage });
      };
      ActionSheet.openLazy(
        Promise.resolve({ default: Sheet }),
        "ViewRawPlusSheet",
        {}
      );
    }
  }

  function injectRowIntoTree(tree, message) {
    const buttons = findActionButtonsArray(tree, utils.findInReactTree);
    if (!buttons || alreadyInjected(buttons)) return;

    const ephemeral = isEphemeralMessage(message);
    const label = ephemeral ? "View Raw (Ephemeral)" : "View Raw";
    const iconId = pickActionIcon(assets);
    const onPress = function () {
      try {
        if (ActionSheet && typeof ActionSheet.hideActionSheet === "function") {
          ActionSheet.hideActionSheet();
        }
      } catch (_err) {}
      openRawMessage(message);
    };

    const row = buildRowElement(
      h,
      { ActionSheetRow, TableRow, ButtonRow },
      label,
      iconId,
      onPress,
      ephemeral
    );
    if (row) {
      buttons.push(row);
    }
  }

  function patchSheetInstance(instance, message) {
    if (!instance) return;
    const target =
      typeof instance.default === "function"
        ? { obj: instance, prop: "default" }
        : instance.default && typeof instance.default.type === "function"
        ? { obj: instance.default, prop: "type" }
        : null;
    if (!target) return;

    const unpatchRender = after(target.prop, target.obj, function (_args, ret) {
      if (React && typeof React.useEffect === "function") {
        React.useEffect(function () {
          return function () {
            try {
              unpatchRender();
            } catch (_err) {}
          };
        }, []);
      }
      try {
        injectRowIntoTree(ret, message);
      } catch (_err) {}
      return ret;
    });
  }

  const unpatches = [];

  function onLoad() {
    // Capture incoming ephemeral/local message payloads from FluxDispatcher
    unpatches.push(startEphemeralCapture(FluxDispatcher));

    if (!ActionSheet) return;

    // Primary hook: lazy action sheets (MessageLongPressActionSheet + any ephemeral sheet carrying a message)
    if (typeof ActionSheet.openLazy === "function") {
      unpatches.push(
        before("openLazy", ActionSheet, function (args) {
          const componentPromise = args && args[0];
          const key = args && args[1];
          if (key === "ViewRawPlusSheet") return;
          const sheetProps = args && args[2];
          const message = extractMessageFromSheetProps(sheetProps);

          const isMessageSheet =
            key === "MessageLongPressActionSheet" ||
            (typeof key === "string" &&
              key.toLowerCase().indexOf("message") !== -1 &&
              Boolean(message)) ||
            Boolean(message);

          if (!isMessageSheet || !message || !componentPromise || typeof componentPromise.then !== "function") {
            return;
          }

          componentPromise
            .then(function (instance) {
              patchSheetInstance(instance, message);
            })
            .catch(function () {});
        })
      );
    }

    // Secondary hook: non-lazy ActionSheet.open in case a Discord version opens ephemeral sheets synchronously
    if (typeof ActionSheet.open === "function") {
      unpatches.push(
        before("open", ActionSheet, function (args) {
          const component = args && args[0];
          const sheetProps = args && args[1];
          const message = extractMessageFromSheetProps(sheetProps);
          if (!message || !component) return;

          if (typeof component === "object") {
            patchSheetInstance(component, message);
          } else if (typeof component === "function") {
            const wrapped = { default: component };
            patchSheetInstance(wrapped, message);
            args[0] = wrapped.default;
          }
        })
      );
    }
  }

  function onUnload() {
    while (unpatches.length > 0) {
      const unp = unpatches.pop();
      try {
        if (typeof unp === "function") unp();
      } catch (_err) {}
    }
  }

  // Activate immediately when loaded (Vendetta plugins may run top-level or call onLoad)
  onLoad();

  return {
    onLoad: function () {
      if (unpatches.length === 0) onLoad();
    },
    onUnload,
    settings: createSettingsPage(deps, openRawMessage),
  };
}

const __plugin = createPlugin({ patcher, assets, utils, metro, common, toasts, ui });
exports.onLoad = __plugin.onLoad;
exports.onUnload = __plugin.onUnload;
exports.settings = __plugin.settings;
exports.default = __plugin;
return exports;
})({}, vendetta.patcher, vendetta.ui.assets, vendetta.utils, vendetta.metro, vendetta.metro.common, vendetta.ui.toasts, vendetta.ui);
