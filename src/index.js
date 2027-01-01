import { startEphemeralCapture } from "./capture.js";
import { createRawPage } from "./RawPage.js";
import { createSettingsPage } from "./Settings.js";
import { isEphemeralMessage, isMessageLike } from "./utils.js";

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

export function createPlugin(vendetta) {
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
