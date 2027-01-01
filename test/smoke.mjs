import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import vm from "node:vm";

function findInReactTree(tree, filter) {
  if (tree === null || tree === undefined || typeof tree !== "object") return undefined;
  if (filter(tree)) return tree;
  if (Array.isArray(tree)) {
    for (const item of tree) {
      const found = findInReactTree(item, filter);
      if (found !== undefined) return found;
    }
    return undefined;
  }
  if (tree.props && tree.props.children !== undefined) {
    return findInReactTree(tree.props.children, filter);
  }
  return undefined;
}

function renderTree(node) {
  if (node === null || node === undefined || typeof node !== "object") return node;
  if (Array.isArray(node)) return node.map(renderTree);
  if (typeof node.type === "function") {
    return renderTree(node.type(node.props || {}));
  }
  if (node.props && node.props.children !== undefined) {
    return {
      ...node,
      props: { ...node.props, children: renderTree(node.props.children) },
    };
  }
  return node;
}

function collectText(node) {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(" ");
  if (node.props && node.props.children !== undefined) return collectText(node.props.children);
  return "";
}

function findElements(node, predicate, out = []) {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const item of node) findElements(item, predicate, out);
    return out;
  }
  if (predicate(node)) out.push(node);
  if (node.props && node.props.children !== undefined) {
    findElements(node.props.children, predicate, out);
  }
  return out;
}

async function run() {
  const bundle = await readFile(resolve("dist/index.js"), "utf8");
  const manifest = JSON.parse(await readFile(resolve("dist/manifest.json"), "utf8"));

  // 1. Verify manifest hash
  const actualHash = createHash("sha256").update(bundle).digest("hex");
  assert.equal(manifest.hash, actualHash, "manifest hash must match dist/index.js");
  assert.equal(manifest.main, "index.js");

  // 2. Build mock Vendetta runtime
  const subscriptions = new Map();
  const clipboardCopies = [];
  const toastsShown = [];
  const navStack = [];
  let actionSheetHidden = 0;

  const FluxDispatcher = {
    subscribe(type, fn) {
      if (!subscriptions.has(type)) subscriptions.set(type, new Set());
      subscriptions.get(type).add(fn);
    },
    unsubscribe(type, fn) {
      subscriptions.get(type)?.delete(fn);
    },
    dispatch(event) {
      const set = subscriptions.get(event.type);
      if (set) for (const fn of set) fn(event);
    },
  };

  function ActionSheetRow(props) { return { type: "ActionSheetRow", props }; }
  ActionSheetRow.Icon = function Icon(props) { return { type: "ActionSheetRowIcon", props }; };
  function TableRow(props) { return { type: "TableRow", props }; }
  TableRow.Icon = function Icon(props) { return { type: "TableRowIcon", props }; };
  function Button(props) { return { type: "Button", props }; }
  function Navigator(props) { return { type: "Navigator", props }; }

  const ActionSheet = {
    openLazy() {},
    open() {},
    hideActionSheet() { actionSheetHidden++; },
  };

  const Navigation = {
    push(screen) { navStack.push(screen); },
    pushLazy() {},
    pop() { navStack.pop(); },
  };

  const storeMessages = new Map();
  const MessageStore = {
    getMessage(channelId, id) {
      return storeMessages.get(`${channelId}:${id}`) || null;
    },
  };

  function makePatch(kind, methodName, obj, callback) {
    const orig = obj[methodName];
    const wrapped = function (...args) {
      if (kind === "before") {
        callback.call(this, args);
        return orig.apply(this, args);
      }
      const res = orig.apply(this, args);
      const next = callback.call(this, args, res);
      return next === undefined ? res : next;
    };
    obj[methodName] = wrapped;
    return () => {
      if (obj[methodName] === wrapped) obj[methodName] = orig;
    };
  }

  let effectCleanups = [];
  const React = {
    createElement(type, props, ...children) {
      const mergedProps = { ...(props || {}) };
      if (children.length === 1) mergedProps.children = children[0];
      else if (children.length > 1) mergedProps.children = children;
      return { type, key: props?.key ?? null, props: mergedProps };
    },
    useMemo(fn) { return fn(); },
    useState(initial) {
      let val = initial;
      return [val, (next) => { val = typeof next === "function" ? next(val) : next; }];
    },
    useEffect(fn) {
      const cleanup = fn();
      if (typeof cleanup === "function") effectCleanups.push(cleanup);
    },
  };

  const vendetta = {
    patcher: {
      before: (m, o, cb) => makePatch("before", m, o, cb),
      after: (m, o, cb) => makePatch("after", m, o, cb),
    },
    ui: {
      semanticColors: {
        TEXT_NORMAL: "#fff",
        TEXT_MUTED: "#aaa",
        BACKGROUND_SECONDARY: "#222",
        BACKGROUND_TERTIARY: "#111",
      },
      assets: { getAssetIDByName: (name) => `asset:${name}` },
      toasts: { showToast: (msg, icon) => toastsShown.push({ msg, icon }) },
    },
    utils: { findInReactTree },
    metro: {
      findByProps(...props) {
        if (props.includes("openLazy")) return ActionSheet;
        if (props.includes("ActionSheetRow")) return { ActionSheetRow };
        if (props.includes("TableRow")) return { TableRow };
        if (props.includes("push") && props.includes("pop")) return Navigation;
        if (props.includes("getRenderCloseButton")) return { getRenderCloseButton: (cb) => cb };
        if (props.includes("Button")) return { Button, Stack: () => null };
        if (props.includes("setString")) return { setString: (s) => clipboardCopies.push(s) };
        if (props.includes("dispatch")) return FluxDispatcher;
        return null;
      },
      findByName(name) {
        if (name === "Navigator") return Navigator;
        return null;
      },
      findByStoreName(name) {
        if (name === "MessageStore") return MessageStore;
        return null;
      },
    },
  };
  vendetta.metro.common = {
    React,
    ReactNative: {
      ScrollView: "ScrollView",
      View: "View",
      Text: "Text",
      Pressable: "Pressable",
    },
    clipboard: { setString: (s) => clipboardCopies.push(s) },
    constants: { Fonts: { CODE_NORMAL: "monospace" } },
    FluxDispatcher,
  };

  // 3. Evaluate bundled dist/index.js
  const ctx = vm.createContext({ vendetta, console, Promise, Map, Set, WeakSet });
  const plugin = vm.runInContext(bundle, ctx);

  assert.equal(typeof plugin.onLoad, "function");
  assert.equal(typeof plugin.onUnload, "function");
  assert.equal(typeof plugin.settings, "function");

  // Calling onLoad again should be idempotent
  plugin.onLoad();

  // 4. Test FluxDispatcher ephemeral capture + prototype getter + BigInt + circular + sensitive stripping
  const ephProto = {
    get flags() { return 64 | 4; }, // EPHEMERAL | SUPPRESS_EMBEDS
    get content() { return "Only you can see this secret reply"; },
  };
  const ephMsg = Object.create(ephProto);
  ephMsg.id = "999001";
  ephMsg.channel_id = "123";
  ephMsg.author = {
    id: "777",
    username: "HelperBot",
    email: "secret@example.com",
    phone: "555-0100",
    mfaEnabled: true,
    hasBouncedEmail: false,
    token: "nope",
  };
  ephMsg.bigId = BigInt("9007199254740993123");
  ephMsg.tags = new Set(["a", "b"]);
  ephMsg.meta = new Map([["k", "v"]]);
  ephMsg.self = ephMsg;

  FluxDispatcher.dispatch({ type: "LOCAL_MESSAGE_CREATE", message: ephMsg });

  // Verify settings lists captured ephemeral message
  const settingsTree = plugin.settings();
  const settingsText = collectText(settingsTree);
  assert.match(settingsText, /HelperBot/);
  assert.match(settingsText, /999001/);

  // 5. Test regular message via openLazy MessageLongPressActionSheet
  const regularMsg = {
    id: "111222",
    channel_id: "123",
    content: "hello world",
    flags: 0,
    author: { id: "42", username: "Alice", email: "alice@example.com" },
  };
  const regSheetInstance = {
    default() {
      return {
        type: "View",
        props: {
          children: [
            React.createElement(ActionSheetRow, { label: "Reply", onPress() {} }),
          ],
        },
      };
    },
  };
  ActionSheet.openLazy(Promise.resolve(regSheetInstance), "MessageLongPressActionSheet", {
    message: regularMsg,
  });
  await new Promise((r) => setImmediate(r));

  const regSheetOut = regSheetInstance.default();
  assert.equal(regSheetOut.props.children.length, 2, "regular sheet should have View Raw appended");
  assert.equal(regSheetOut.props.children[1].props.label, "View Raw");

  // Re-render shouldn't duplicate
  const regSheetOut2 = regSheetInstance.default();
  assert.equal(regSheetOut2.props.children.length, 2, "View Raw must not be duplicated");

  // Trigger press on View Raw
  regSheetOut.props.children[1].props.onPress();
  assert.equal(actionSheetHidden, 1);
  assert.equal(navStack.length, 1);

  // Render RawPage for regular message and test copy buttons
  const regScreen = navStack.pop()();
  const regPage = renderTree(regScreen.props.screens.ViewRawPlusPage.render());
  const regPageText = collectText(regPage);
  assert.match(regPageText, /REGULAR MESSAGE/);
  assert.doesNotMatch(regPageText, /alice@example\.com/);

  // Button components were already expanded by renderTree, so find inside raw RawPage output
  const rawEl = regScreen.props.screens.ViewRawPlusPage.render();
  const expandedOnce = rawEl.type(rawEl.props);
  const actionBtnWrappers = findElements(
    expandedOnce,
    (el) => typeof el.type === "function" && el.type.name === "ActionButton"
  );
  assert.equal(actionBtnWrappers.length, 2, "should have Copy Raw JSON and Copy Content buttons");
  actionBtnWrappers[0].props.onPress();
  actionBtnWrappers[1].props.onPress();
  assert.equal(clipboardCopies.length, 2);
  assert.equal(clipboardCopies[1], "hello world");
  assert.equal(toastsShown.length, 2);

  // 6. Test ephemeral message via alternate action sheet key
  const ephSheetInstance = {
    default() {
      return {
        type: "View",
        props: {
          children: [
            React.createElement(TableRow, { label: "Dismiss", onPress() {} }),
          ],
        },
      };
    },
  };
  ActionSheet.openLazy(Promise.resolve(ephSheetInstance), "ClydeMessageSheet", {
    message: ephMsg,
  });
  await new Promise((r) => setImmediate(r));

  const ephSheetOut = ephSheetInstance.default();
  assert.equal(ephSheetOut.props.children.length, 2);
  assert.equal(ephSheetOut.props.children[1].props.label, "View Raw (Ephemeral)");
  assert.equal(ephSheetOut.props.children[1].props.description, "Only you can see this");

  ephSheetOut.props.children[1].props.onPress();
  const ephScreen = navStack.pop()();
  assert.equal(ephScreen.props.screens.ViewRawPlusPage.title, "ViewRaw+ (Ephemeral)");
  const ephPage = renderTree(ephScreen.props.screens.ViewRawPlusPage.render());
  const ephPageText = collectText(ephPage);
  assert.match(ephPageText, /EPHEMERAL/);
  assert.match(ephPageText, /SUPPRESS_EMBEDS/);
  assert.match(ephPageText, /Raw Payload/);
  assert.match(ephPageText, /9007199254740993123/);
  assert.match(ephPageText, /\[Circular\]/);
  assert.doesNotMatch(ephPageText, /secret@example\.com/);
  assert.doesNotMatch(ephPageText, /555-0100/);
  assert.doesNotMatch(ephPageText, /"token"/);

  // 7. Clean up via effect + onUnload
  for (const fn of effectCleanups) fn();
  effectCleanups = [];
  plugin.onUnload();

  assert.equal(subscriptions.get("MESSAGE_CREATE")?.size ?? 0, 0);
  assert.equal(subscriptions.get("LOCAL_MESSAGE_CREATE")?.size ?? 0, 0);

  console.log("All ViewRaw+ smoke tests passed!");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
