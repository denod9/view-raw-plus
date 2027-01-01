import {
  clearCapturedEphemeral,
  listCapturedEphemeral,
  subscribeCapture,
} from "./capture.js";

function getThemeColor(semanticColors, key, fallback) {
  try {
    if (semanticColors && semanticColors[key]) return semanticColors[key];
  } catch (_err) {}
  return fallback;
}

export function createSettingsPage(deps, openRawMessage) {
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
