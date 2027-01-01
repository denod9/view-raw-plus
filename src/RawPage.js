import {
  cleanMessage,
  decodeFlags,
  getNumericFlags,
  isEphemeralMessage,
  mergeMessageData,
  safeStringify,
} from "./utils.js";
import { getCapturedEntry } from "./capture.js";

function getThemeColor(semanticColors, key, fallback) {
  try {
    if (semanticColors && semanticColors[key]) return semanticColors[key];
  } catch (_err) {}
  return fallback;
}

export function createRawPage(deps) {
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
