// Execute fixed source methods with mocked transport, not an Owl/browser suite.
const {readFileSync, existsSync} = require("node:fs");
const {resolve} = require("node:path");
const assert = require("node:assert/strict");
const {test} = require("node:test");
const source = readFileSync(
  resolve(__dirname, "../boardkit_dashboard/static/src/dashboard/dashboard_action.js"),
  "utf8"
);
function extract(name, optional = false) {
  const lines = source.split("\n");
  const start = lines.findIndex((line) =>
    new RegExp(`^    (?:async )?${name}\\(`).test(line)
  );
  if (start < 0 && optional) return "";
  assert.ok(start >= 0, `Missing ${name}`);
  const end = lines.findIndex((line, i) => i > start && line === "    }");
  assert.ok(end > start);
  return lines.slice(start, end + 1).join("\n");
}
const Action = new Function(
  "_t",
  "window",
  `return class {${[
    ...["buildParams", "reloadItem", "loadItemsData", "exportItem"].map((n) =>
      extract(n)
    ),
    ...["_startItemRequest", "_finishItemRequest"].map((n) => extract(n, true)),
  ].join("\n")}}`
);
const tiresiasPath = resolve(
  __dirname,
  "../../tiresias-addons/smwlab_tiresias_boardkit/static/src/dashboard_action_patch.js"
);
function fixture(withTiresias = false) {
  const opened = [];
  const notices = [];
  const calls = [];
  let C = Action((s) => s, {open: (url) => opened.push(url)});
  if (withTiresias) {
    const lines = readFileSync(tiresiasPath, "utf8").split("\n");
    const start = lines.findIndex((line) => line === "  buildParams() {");
    const end = lines.findIndex((line, i) => i > start && line === "  },");
    assert.ok(start >= 0 && end > start);
    const method = lines
      .slice(start, end + 1)
      .join("\n")
      .replace(/,$/, "");
    C = new Function("Base", `return class extends Base {${method}}`)(C);
  }
  const action = new C();
  action.itemRequests = new Map();
  action.loadToken = 0;
  action.state = {
    loading: false,
    board: {id: 6, items: [{id: 59}, {id: 64}]},
    dateFilter: {preset: "none"},
    activeFilterIds: [7],
    customFilters: [],
    itemData: {},
    dimensions: {customer: [8]},
  };
  if (!withTiresias) {
    const base = action.buildParams.bind(action);
    action.buildParams = () => ({...base(), dimensions: {customer: [8]}});
  }
  action.notification = {add: (...args) => notices.push(args)};
  action.orm = {
    call: async (...args) => {
      calls.push(args);
      return {};
    },
  };
  return {action, opened, notices, calls};
}
function parsed(url) {
  return JSON.parse(
    new URL(url, "http://synthetic.invalid").searchParams.get("params")
  );
}
function deferred() {
  let resolvePromise, reject;
  const promise = new Promise((a, b) => {
    resolvePromise = a;
    reject = b;
  });
  return {promise, resolve: resolvePromise, reject};
}
test("unapplied filter edits cannot change the context of a visible payload", async () => {
  const {action, opened} = fixture();
  action.orm.call = async () => ({type: "bank_overview", selected_journal_id: 42});
  await action.reloadItem(59, {bank_journal_id: 42});
  action.state.dateFilter.preset = "this_month";
  action.state.activeFilterIds.push(9);
  action.exportItem({id: 59}, "csv");
  assert.equal(parsed(opened[0]).date_preset, "none");
  assert.deepEqual(parsed(opened[0]).filter_ids, [7]);
});
test(
  "real Tiresias buildParams patch preserves dimensions through RPC and exports",
  {skip: !existsSync(tiresiasPath)},
  async () => {
    const {action, opened, calls} = fixture(true);
    action.state.customFilters = [
      {model: "res.partner", field: "name", operator: "ilike", value: "synthetic"},
    ];
    action.orm.call = async (...args) => {
      calls.push(args);
      return {type: "bank_overview", selected_journal_id: 42};
    };
    const expected = {...action.buildParams(), bank_journal_id: 42};
    await action.reloadItem(59, {bank_journal_id: 42});
    assert.deepEqual(calls[0][2][1], expected);
    for (const format of ["csv", "xlsx"]) {
      action.exportItem({id: 59}, format);
      assert.deepEqual(parsed(opened.at(-1)), expected);
    }
    action.state.dimensions.customer.push(99);
    action.exportItem({id: 59}, "csv");
    assert.deepEqual(parsed(opened.at(-1)).dimensions, {customer: [8]});
  }
);
test("bank export retains effective nondefault journal in both formats", () => {
  const {action, opened} = fixture();
  action.state.itemData[59] = {type: "bank_overview", selected_journal_id: 42};
  for (const format of ["csv", "xlsx"]) {
    action.exportItem({id: 59, type: "bank_overview"}, format);
    assert.deepEqual(parsed(opened.at(-1)), {
      date_preset: "none",
      filter_ids: [7],
      dimensions: {customer: [8]},
      bank_journal_id: 42,
    });
  }
});
test("list export preserves sort, not pagination or another card context", () => {
  const {action, opened} = fixture();
  action.state.itemData[59] = {type: "bank_overview", selected_journal_id: 42};
  action.state.itemData[64] = {
    type: "list",
    grouped: false,
    sort_field: "amount_total",
    sort_dir: "desc",
    offset: 10,
  };
  for (const format of ["csv", "xlsx"]) {
    action.exportItem({id: 64, type: "list"}, format);
    const params = parsed(opened.at(-1));
    assert.equal(params.sort_field, "amount_total");
    assert.equal(params.sort_dir, "desc");
    assert.equal(params.offset, undefined);
    assert.equal(params.bank_journal_id, undefined);
  }
});
test("missing/error/loading data cannot silently export a default view", () => {
  for (const variant of ["missing", "error", "loading"]) {
    const {action, opened, notices} = fixture();
    if (variant === "error") action.state.itemData[59] = {error: "synthetic"};
    if (variant === "loading") {
      action.state.loading = true;
      action.state.itemData[59] = {type: "bank_overview", selected_journal_id: 42};
    }
    action.exportItem({id: 59}, "csv");
    assert.equal(opened.length, 0);
    assert.equal(notices.length, 1);
  }
});
test("no-access bank, grouped lists, and ordinary cards keep global params only", () => {
  for (const data of [
    {type: "bank_overview", selected_journal_id: false},
    {type: "list", grouped: true, sort_field: "name", sort_dir: "desc"},
    {type: "tile", value: 3},
  ]) {
    const {action, opened} = fixture();
    action.state.itemData[59] = data;
    action.exportItem({id: 59}, "csv");
    assert.deepEqual(parsed(opened[0]), action.buildParams());
  }
});
test("during item loading export blocks; after completion it uses the new payload", async () => {
  const {action, opened} = fixture();
  const pending = deferred();
  action.state.itemData[59] = {type: "bank_overview", selected_journal_id: 1};
  action.orm.call = () => pending.promise;
  const load = action.reloadItem(59, {bank_journal_id: 42});
  action.exportItem({id: 59}, "csv");
  assert.equal(opened.length, 0);
  pending.resolve({type: "bank_overview", selected_journal_id: 42});
  await load;
  action.exportItem({id: 59}, "csv");
  assert.equal(parsed(opened[0]).bank_journal_id, 42);
});
test("late item response cannot overwrite a newer choice", async () => {
  const {action} = fixture();
  const first = deferred(),
    second = deferred();
  let call = 0;
  action.orm.call = () => (++call === 1 ? first.promise : second.promise);
  const a = action.reloadItem(59, {bank_journal_id: 1});
  const b = action.reloadItem(59, {bank_journal_id: 42});
  second.resolve({type: "bank_overview", selected_journal_id: 42});
  await b;
  first.resolve({type: "bank_overview", selected_journal_id: 1});
  await a;
  assert.equal(action.state.itemData[59].selected_journal_id, 42);
});
test("network failure invalidates old payload and blocks export", async () => {
  const {action, opened} = fixture();
  action.state.itemData[59] = {type: "bank_overview", selected_journal_id: 1};
  action.orm.call = async () => {
    throw Error("synthetic offline");
  };
  await assert.rejects(
    action.reloadItem(59, {bank_journal_id: 42}),
    /synthetic offline/
  );
  action.exportItem({id: 59}, "csv");
  assert.equal(opened.length, 0);
  assert.ok(action.state.itemData[59].error);
});
test("late bulk response leaves a newer per-card choice and updates other cards", async () => {
  const {action} = fixture();
  const bulk = deferred(),
    card = deferred();
  action.orm.call = (model, method) =>
    method === "get_items_data" ? bulk.promise : card.promise;
  const a = action.loadItemsData();
  const b = action.reloadItem(59, {bank_journal_id: 42});
  card.resolve({type: "bank_overview", selected_journal_id: 42});
  await b;
  bulk.resolve({
    59: {type: "bank_overview", selected_journal_id: 1},
    64: {type: "list", total: 2},
  });
  await a;
  assert.equal(action.state.itemData[59].selected_journal_id, 42);
  assert.equal(action.state.itemData[64].total, 2);
});
test("global refresh explicitly resets view, blocking exports until its data arrives", async () => {
  const {action, opened} = fixture();
  const pending = deferred();
  action.state.itemData[59] = {type: "bank_overview", selected_journal_id: 42};
  action.orm.call = () => pending.promise;
  const load = action.loadItemsData();
  action.exportItem({id: 59}, "csv");
  assert.equal(opened.length, 0);
  pending.resolve({
    59: {type: "bank_overview", selected_journal_id: 1},
    64: {type: "list", total: 0},
  });
  await load;
  action.exportItem({id: 59}, "csv");
  assert.equal(parsed(opened[0]).bank_journal_id, 1);
});
test("failed bulk load marks cards failed and preserves a newer per-card success", async () => {
  const {action, opened} = fixture();
  const pending = deferred();
  action.orm.call = (model, method) =>
    method === "get_items_data"
      ? pending.promise
      : Promise.resolve({type: "bank_overview", selected_journal_id: 42});
  const batch = action.loadItemsData();
  await action.reloadItem(59, {bank_journal_id: 42});
  pending.reject(Error("synthetic bulk failure"));
  await assert.rejects(batch, /synthetic bulk failure/);
  assert.equal(action.state.itemData[59].selected_journal_id, 42);
  assert.ok(action.state.itemData[64].error);
  action.exportItem({id: 64}, "csv");
  assert.equal(opened.length, 0);
});
test("superseded card failure is ignored", async () => {
  const {action} = fixture();
  const old = deferred();
  let n = 0;
  action.orm.call = () =>
    ++n === 1
      ? old.promise
      : Promise.resolve({type: "bank_overview", selected_journal_id: 42});
  const stale = action.reloadItem(59, {bank_journal_id: 1});
  await action.reloadItem(59, {bank_journal_id: 42});
  old.reject(Error("stale failure"));
  await stale;
  assert.equal(action.state.itemData[59].selected_journal_id, 42);
});
test("older bulk completion cannot replace latest batch", async () => {
  for (const rejectOld of [false, true]) {
    const {action} = fixture();
    const old = deferred();
    let n = 0;
    action.orm.call = () =>
      ++n === 1
        ? old.promise
        : Promise.resolve({
            59: {type: "bank_overview", selected_journal_id: 42},
            64: {type: "list", total: 3},
          });
    const stale = action.loadItemsData();
    await action.loadItemsData();
    if (rejectOld) old.reject(Error("old batch"));
    else old.resolve({59: {selected_journal_id: 1}});
    await stale;
    assert.equal(action.state.itemData[59].selected_journal_id, 42);
  }
});
test("no board or empty board does not load", async () => {
  const {action, calls} = fixture();
  action.state.board = null;
  await action.loadItemsData();
  action.state.board = {items: []};
  await action.loadItemsData();
  assert.equal(calls.length, 0);
});
test("cleared request map prevents completion after leaving a board", async () => {
  const {action} = fixture();
  const pending = deferred();
  action.orm.call = () => pending.promise;
  const load = action.reloadItem(59, {bank_journal_id: 42});
  action.itemRequests.clear();
  action.state.board = {id: 9, items: []};
  action.state.itemData = {};
  pending.resolve({type: "bank_overview", selected_journal_id: 42});
  await load;
  assert.deepEqual(action.state.itemData, {});
});
