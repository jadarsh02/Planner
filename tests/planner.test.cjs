const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1]
  .replace(/const CLOUD_CONFIG\s*=\s*\{[\s\S]*?\};/, 'const CLOUD_CONFIG = { url: "", key: "" };');
const context = vm.createContext({ URL, atob });
vm.runInContext(script.slice(0, script.indexOf("    let state = defaultState();")), context);
const run = expression => JSON.parse(JSON.stringify(vm.runInContext(expression, context)));
const backup = days => ({ version: 1, selectedDate: "2027-01-01", theme: "light", days });
const day = () => ({ priorities: ["A priority", "", ""], schedule: Array(24).fill(""), tasks: [], notes: "Keep this note." });
const validate = value => {
  context.input = value;
  return run("validateBackup(input)");
};

test("the entire embedded script is syntactically valid", () => {
  assert.doesNotThrow(() => new vm.Script(script));
});

test("January starts on Friday in a Monday-first calendar, with blank padding", () => {
  const cells = run('monthCells("2027-01")');
  assert.deepEqual(cells.slice(0, 4), [null, null, null, null]);
  assert.equal(cells[4], "2027-01-01");
  assert.equal(cells[34], "2027-01-31");
  assert.equal(cells.length, 35);
});

test("all twelve month grids cover exactly the 365 valid 2027 dates", () => {
  const dates = [];
  for (let month = 1; month <= 12; month++) {
    const cells = run(`monthCells("2027-${String(month).padStart(2, "0")}")`);
    assert.equal(cells.length % 7, 0);
    dates.push(...cells.filter(Boolean));
  }
  assert.equal(dates.length, 365);
  assert.equal(new Set(dates).size, 365);
  assert.equal(dates[0], "2027-01-01");
  assert.equal(dates.at(-1), "2027-12-31");
  assert.equal(dates.includes("2027-02-29"), false);
});

test("older version-1 backups retain their content and gain a Chest selection", () => {
  const original = day();
  const imported = validate(backup({ "2027-01-01": original }));
  assert.deepEqual(imported.days["2027-01-01"], { ...original, gymGroup: "Chest" });
});

test("gym selections survive a JSON backup round trip independently for each day", () => {
  const original = backup({
    "2027-01-01": { ...day(), gymGroup: "Legs" },
    "2027-01-02": { ...day(), gymGroup: "Core" }
  });
  assert.deepEqual(validate(JSON.parse(JSON.stringify(original))).days, original.days);
});

test("unsupported gym selections are rejected instead of silently replaced", () => {
  for (const gymGroup of ["Unknown", "", null, 1]) {
    assert.throws(() => validate(backup({ "2027-01-01": { ...day(), gymGroup } })), /invalid/);
  }
});

test("invalid calendar dates and malformed daily plans still fail validation", () => {
  assert.throws(() => validate(backup({ "2027-02-29": day() })), /invalid/);
  assert.throws(() => validate(backup({ "2027-01-01": { ...day(), schedule: [] } })), /invalid/);
});

function app(initial = backup({}), today = "2027-03-10T12:00:00Z") {
  const elements = new Map();
  const storage = new Map([["a-little-room-2027-v1", JSON.stringify(initial)]]);
  const windowEvents = new Map();
  const timers = [];
  const document = { activeElement: null };
  class Element {
    constructor(tag = "div") {
      this.tagName = tag; this.children = []; this.attributes = {}; this.listeners = {};
      this.dataset = {}; this.style = {}; this.className = ""; this.disabled = false; this._text = "";
      this.value = ""; this.defaultValue = "";
      this.classList = { toggle: (name, enabled) => {
        const names = new Set(this.className.split(" ").filter(Boolean));
        if (enabled) names.add(name); else names.delete(name);
        this.className = [...names].join(" ");
      } };
    }
    get textContent() { return this._text + this.children.map(child => child.textContent).join(""); }
    set textContent(value) { this._text = String(value); this.children = []; }
    set id(value) { this._id = value; elements.set(value, this); }
    get id() { return this._id; }
    setAttribute(name, value) { this.attributes[name] = String(value); }
    addEventListener(name, listener) { this.listeners[name] = listener; }
    append(...children) {
      for (const child of children) this.children.push(...(child.tagName === "fragment" ? child.children : [child]));
    }
    replaceChildren(...children) { this.children = []; this._text = ""; this.append(...children); }
    focus() { document.activeElement = this; }
    querySelector(selector) {
      const matches = element => selector === ".print-value" ? element.className === "print-value"
        : element.dataset.date === selector.match(/data-date="([^"]+)"/)?.[1];
      const visit = element => {
        for (const child of element.children) {
          if (matches(child)) return child;
          const nested = visit(child);
          if (nested) return nested;
        }
        return null;
      };
      return visit(this);
    }
    fire(name, event = {}) { return this.listeners[name]?.({ target: this, preventDefault() {}, ...event }); }
    click() { return this.fire("click"); }
    remove() {}
  }
  for (const match of html.matchAll(/<([a-zA-Z][\w-]*)\b[^>]*\bid="([^"]+)"/g)) {
    const element = new Element(match[1]);
    element.id = match[2];
  }
  document.getElementById = id => elements.get(id);
  document.createElement = tag => new Element(tag);
  document.createDocumentFragment = () => new Element("fragment");
  document.body = new Element("body");
  document.documentElement = new Element("html");
  document.activeElement = document.body;
  const RealDate = Date;
  class FixedDate extends RealDate {
    constructor(...args) { super(...(args.length ? args : [today])); }
  }
  let id = 0;
  const errors = [];
  const blobs = [];
  const sandbox = {
    document, Date: FixedDate, Intl, matchMedia: () => ({ matches: false }),
    crypto: { randomUUID: () => `task-${++id}` },
    localStorage: {
      getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key)
    },
    window: { addEventListener: (name, listener) => windowEvents.set(name, listener), confirm: () => true },
    setTimeout: (callback, delay) => timers.push({ callback, delay }),
    Blob, AbortController, atob, clearTimeout() {},
    URL: class extends URL {
      static createObjectURL(blob) { blobs.push(blob); return "blob:fake"; }
      static revokeObjectURL() {}
    },
    console: { error: (...args) => errors.push(args) }
  };
  const runtime = vm.createContext(sandbox);
  document.addEventListener = () => {};
  vm.runInContext(script, runtime, { filename: path.join(__dirname, "..", "index.html") });
  return {
    get: id => elements.get(id), runtime, storage, errors, windowEvents, timers, blobs,
    advanceTo: date => { today = date; },
    state: () => JSON.parse(vm.runInContext("JSON.stringify(state)", runtime)),
    value: expression => vm.runInContext(expression, runtime)
  };
}

test("each muscle tab updates five structured exercise cards and saves without reloading", () => {
  const planner = app();
  for (const group of ["Chest", "Back", "Shoulders", "Legs", "Arms", "Core"]) {
    const tab = planner.get(`gym-${group.toLowerCase()}`);
    tab.fire("click");
    assert.equal(planner.get("workout-title").textContent, `${group} · Your workout plan`);
    const rows = planner.get("exercise-list").children;
    assert.equal(rows.length, 5);
    for (const row of rows) {
      assert.ok(row.children[0].textContent.length > 5, "Exercise name is visible");
      assert.equal(row.children[1].children.length, 2, "Two labeled workout metrics");
      assert.match(row.children[1].children[0].textContent, /Sets × Reps \/ Time.+×.+/);
      assert.match(row.children[1].children[1].textContent, /Rest time.+sec/);
      assert.match(row.children[2].textContent, /^Form cue: .+/);
    }
    assert.equal(planner.get("gym-tabs").children.filter(item => item.attributes["aria-selected"] === "true").length, 1);
    assert.equal(tab.tabIndex, 0);
    assert.equal(planner.get("workout-panel").attributes["aria-labelledby"], tab.id);
    const stored = JSON.parse(planner.storage.get("a-little-room-2027-v1"));
    assert.equal(stored.days["2027-01-01"].gymGroup, group);
    assert.equal(app(stored).get("workout-title").textContent, `${group} · Your workout plan`);
  }
  assert.deepEqual(planner.errors, []);
});

test("workout keyboard selection wraps and keeps focus on the active tab", () => {
  const planner = app();
  planner.get("gym-chest").fire("keydown", { key: "ArrowLeft" });
  assert.equal(planner.value("currentDay().gymGroup"), "Core");
  planner.get("gym-core").fire("keydown", { key: "Home" });
  assert.equal(planner.value("currentDay().gymGroup"), "Chest");
  planner.get("gym-chest").fire("keydown", { key: "End" });
  assert.equal(planner.get("gym-core").tabIndex, 0);
  planner.get("gym-core").fire("keydown", { key: "ArrowRight" });
  assert.equal(planner.get("gym-chest").tabIndex, 0);
});

test("calendar day selection preserves carry-over and separate daily workout selections", () => {
  const source = { ...day(), tasks: [{ id: "original", originId: "original", text: "Unfinished", done: false, carriedFrom: null }] };
  const planner = app(backup({ "2027-01-01": source }));
  planner.get("gym-legs").fire("click");
  planner.get("calendar-days").querySelector('[data-date="2027-01-02"]').fire("click");
  assert.equal(planner.value("currentDay().gymGroup"), "Chest");
  assert.equal(planner.value("currentDay().tasks.length"), 1);
  planner.get("gym-back").fire("click");
  planner.get("prev").fire("click");
  assert.equal(planner.value("currentDay().gymGroup"), "Legs");
  planner.get("next").fire("click");
  assert.equal(planner.value("currentDay().gymGroup"), "Back");
  assert.equal(planner.value("currentDay().tasks.length"), 1);
});

test("month browsing does not change the day; print uses the selected month and restores browsing", () => {
  const planner = app();
  assert.equal(planner.get("prev-month").disabled, true);
  for (let month = 1; month < 12; month++) planner.get("next-month").fire("click");
  assert.equal(planner.get("next-month").disabled, true);
  assert.equal(planner.state().selectedDate, "2027-01-01");
  planner.windowEvents.get("beforeprint")();
  assert.equal(planner.get("month-title").textContent, "January 2027");
  planner.windowEvents.get("afterprint")();
  assert.equal(planner.get("month-title").textContent, "December 2027");
  planner.get("calendar-days").querySelector('[data-date="2027-12-31"]').fire("click");
  assert.equal(planner.get("next").disabled, true);
  assert.equal(planner.state().selectedDate, "2027-12-31");
});

test("calendar arrow navigation crosses months without selecting or leaving 2027", () => {
  const planner = app();
  planner.get("calendar-days").querySelector('[data-date="2027-01-01"]').fire("keydown", { key: "ArrowLeft" });
  assert.equal(planner.value("calendarMonth"), "2027-01");
  planner.get("calendar-days").querySelector('[data-date="2027-01-31"]').fire("keydown", { key: "ArrowRight" });
  assert.equal(planner.value("calendarMonth"), "2027-02");
  assert.equal(planner.state().selectedDate, "2027-01-01");
});

test("unsaved workout changes stay visible with an explicit storage error", () => {
  const planner = app();
  planner.runtime.localStorage.setItem = () => { throw new Error("Quota exceeded"); };
  planner.get("gym-arms").fire("click");
  assert.equal(planner.value("currentDay().gymGroup"), "Arms");
  assert.match(planner.get("status").textContent, /Not saved/);
  assert.equal(planner.errors.length, 1);
});

test("workouts alternate by Monday week, change exercises for every group, then repeat", () => {
  const planner = app();
  const names = group => planner.value(`workoutPlan("${group}", state.selectedDate).map(exercise => exercise.name).join("|")`);
  for (const group of ["Chest", "Back", "Shoulders", "Legs", "Arms", "Core"]) {
    const first = names(group);
    planner.value('moveTo("2027-01-03")');
    assert.equal(names(group), first);
    planner.value('moveTo("2027-01-04")');
    const second = names(group);
    assert.notEqual(second.split("|").sort().join("|"), first.split("|").sort().join("|"));
    assert.equal(second.split("|").length, 5);
    planner.value('moveTo("2027-01-11")');
    assert.equal(names(group), first);
    planner.value('moveTo("2027-01-01")');
  }
  assert.match(planner.get("workout-cycle").textContent, /Plan A/);
});

const habit = periods => ({ id: "walk", name: "Walk", periods: periods || [{ start: "2027-01-01", end: null }] });
const stats = (definition, log, today) => {
  context.definition = definition; context.log = log; context.today = today;
  return run("habitStats(definition, log, today)");
};
const logDays = dates => Object.fromEntries(dates.map(date => [date, { walk: true }]));

test("streaks use yesterday grace, longest runs, and exclude future completions", () => {
  const log = logDays(["2027-01-01", "2027-01-02", "2027-01-04", "2027-01-05", "2027-01-07"]);
  assert.deepEqual(stats(habit(), log, "2027-01-06"), { current: 2, longest: 2, percent: 67, completed: 4, total: 6 });
  log["2027-01-06"] = { walk: true };
  assert.deepEqual(stats(habit(), log, "2027-01-06"), { current: 3, longest: 3, percent: 83, completed: 5, total: 6 });
  assert.equal(stats(habit(), log, "2027-01-09").current, 0);
});

test("inactive periods break streaks without entering the percentage denominator", () => {
  const definition = habit([{ start: "2027-01-01", end: "2027-01-03" }, { start: "2027-01-05", end: null }]);
  const log = logDays(["2027-01-01", "2027-01-02", "2027-01-03", "2027-01-05", "2027-01-06"]);
  assert.deepEqual(stats(definition, log, "2027-01-06"), { current: 2, longest: 2, percent: 100, completed: 4, total: 4 });
  assert.equal(stats(definition, log, "2027-01-04").current, 0);
});

test("no eligible dates show unavailable stats, and year-end statistics stop at December 31", () => {
  assert.deepEqual(stats(habit(), {}, "2026-12-30"), { current: null, longest: null, percent: null, completed: 0, total: 0 });
  assert.equal(stats(habit(), logDays(["2027-12-30"]), "2028-01-01").current, 0);
  assert.equal(stats(habit(), logDays(["2027-12-31"]), "2028-01-01").current, 1);
  assert.equal(stats(habit(), {}, "2028-01-01").total, 365);
});

test("legacy backups gain five habits, while new habit history round trips intact", () => {
  const legacy = validate(backup({}));
  assert.equal(legacy.habits.length, 5);
  assert.deepEqual(legacy.habitLog, {});
  const original = { ...backup({}), habits: [habit()], habitLog: logDays(["2027-01-01"]), habitView: "month" };
  assert.deepEqual(validate(JSON.parse(JSON.stringify(original))), original);
});

test("malformed habit histories and unknown completion IDs reject the whole backup", () => {
  const original = { ...backup({}), habits: [habit()], habitLog: {}, habitView: "daily" };
  for (const invalid of [
    { ...original, habits: [habit(), habit()] },
    { ...original, habits: [habit([{ start: "2027-01-04", end: "2027-01-03" }])] },
    { ...original, habits: [habit([{ start: "2027-01-01", end: null }, { start: "2027-02-01", end: null }])] },
    { ...original, habitLog: { "2027-01-01": { unknown: true } } },
    { ...original, habitLog: { "2027-02-29": { walk: true } } },
    { ...original, habitLog: { "2027-01-01": { walk: "yes" } } },
    { ...original, habitView: "year" }
  ]) assert.throws(() => validate(invalid), /habit/i);
});

test("future habit dates are locked against both UI and direct toggles before 2027", () => {
  const planner = app(backup({}), "2026-12-30T12:00:00Z");
  const inputs = planner.get("habit-daily").children.map(row => row.children[0]);
  assert.equal(inputs.length, 5);
  assert.ok(inputs.every(input => input.disabled && !input.checked));
  planner.value('toggleHabit("steps", "2027-01-01", true)');
  assert.deepEqual(planner.state().habitLog, {});
  assert.match(planner.get("status").textContent, /locked/i);
});

test("adding, renaming, archiving, restoring and deleting retain IDs and correct history", () => {
  const planner = app(backup({}), "2027-01-06T12:00:00Z");
  planner.get("new-habit").value = "Read";
  planner.get("habit-form").fire("submit");
  const id = planner.state().habits.at(-1).id;
  planner.value(`toggleHabit("${id}", "2027-01-01", true)`);
  planner.value(`renameHabit("${id}", "Reading")`);
  assert.equal(planner.state().habitLog["2027-01-01"][id], true);
  assert.equal(planner.state().habits.at(-1).name, "Reading");
  planner.value('moveTo("2027-01-03")');
  planner.value(`archiveHabit("${id}")`);
  assert.equal(planner.state().habits.at(-1).periods[0].end, "2027-01-03");
  planner.value(`toggleHabit("${id}", "2027-01-03", true)`);
  assert.equal(planner.state().habitLog["2027-01-03"], undefined);
  planner.value('moveTo("2027-01-05")');
  planner.value(`restoreHabit("${id}")`);
  planner.value(`toggleHabit("${id}", "2027-01-05", true)`);
  const stored = JSON.parse(planner.storage.get("a-little-room-2027-v1"));
  const reloaded = app(stored, "2027-01-06T12:00:00Z");
  assert.equal(reloaded.state().habitLog["2027-01-01"][id], true);
  assert.equal(reloaded.state().habitLog["2027-01-05"][id], true);
  reloaded.value(`deleteHabit("${id}")`);
  assert.equal(reloaded.state().habits.some(item => item.id === id), false);
  assert.deepEqual(reloaded.state().habitLog, {});
});

test("week and month views have exact ranges and future grid cells remain disabled", () => {
  const planner = app(backup({}), "2027-01-06T12:00:00Z");
  planner.value('moveTo("2027-01-06")');
  assert.equal(planner.value('habitRange("week", state.selectedDate).join("|")'), "2027-01-04|2027-01-05|2027-01-06|2027-01-07|2027-01-08|2027-01-09|2027-01-10");
  planner.value('setHabitView("week")');
  const table = planner.get("habit-grid").children[0];
  const head = table.children.find(child => child.tagName === "thead");
  const body = table.children.find(child => child.tagName === "tbody");
  assert.equal(head.children[0].children.length, 8);
  assert.equal(body.children[0].children[4].children[0].disabled, true);
  planner.value('setHabitView("month")');
  assert.equal(planner.value('habitRange("month", state.selectedDate).length'), 31);
  assert.equal(planner.get("habit-daily").hidden, true);
  assert.equal(planner.state().habitView, "month");
});

test("open planners unlock the new real day at local midnight without a reload", () => {
  const planner = app(backup({}), "2026-12-31T12:00:00Z");
  assert.equal(planner.get("habit-daily").children[0].children[0].disabled, true);
  assert.ok(planner.timers[0].delay > 0 && planner.timers[0].delay <= 86400100);
  planner.advanceTo("2027-01-01T12:00:00Z");
  planner.timers[0].callback();
  assert.equal(planner.get("habit-daily").children[0].children[0].disabled, false);
  assert.equal(planner.timers.length, 2);
});

test("daily checkbox toggling clears completions and prevents chronological lifecycle edits", () => {
  const planner = app(backup({}), "2027-01-06T12:00:00Z");
  const checkbox = planner.get("habit-daily").children[0].children[0];
  checkbox.checked = true;
  checkbox.fire("change");
  assert.equal(planner.state().habitLog["2027-01-01"].steps, true);
  const checked = planner.get("habit-daily").children[0].children[0];
  checked.checked = false;
  checked.fire("change");
  assert.deepEqual(planner.state().habitLog, {});
  planner.value('moveTo("2027-01-04"); archiveHabit("steps"); moveTo("2027-01-03"); restoreHabit("steps")');
  assert.equal(planner.state().habits[0].periods.length, 1);
  assert.match(planner.get("status").textContent, /Restore on or after/);
  planner.value('renameHabit("steps", "   ")');
  assert.equal(planner.state().habits[0].name, "10k steps");
  planner.runtime.window.confirm = () => false;
  planner.value('deleteHabit("steps")');
  assert.equal(planner.state().habits[0].id, "steps");
});

test("tracker backup buttons export all data and import a validated complete planner", async () => {
  const planner = app(backup({}), "2027-01-06T12:00:00Z");
  planner.value('toggleHabit("water", "2027-01-01", true)');
  planner.get("habit-export").fire("click");
  const exported = JSON.parse(await planner.blobs[0].text());
  assert.deepEqual(exported, planner.state());
  const replacement = { ...backup({}), habits: [habit()], habitLog: logDays(["2027-01-01"]), habitView: "week" };
  await planner.get("import-file").fire("change", { target: { value: "backup.json", files: [{ text: async () => JSON.stringify(replacement) }] } });
  assert.deepEqual(planner.state().habits, replacement.habits);
  assert.deepEqual(planner.state().habitLog, replacement.habitLog);
  assert.equal(planner.state().habitView, "week");
  const before = planner.state();
  await planner.get("import-file").fire("change", { target: { value: "invalid.json", files: [{ text: async () => '{"habits":[]}' }] } });
  assert.deepEqual(planner.state(), before);
  assert.match(planner.get("status").textContent, /Import rejected/);
});

function cloudApp() {
  const planner = app();
  const content = planner.value("sharedContent(state)");
  let row = { revision: 1, payload: JSON.parse(JSON.stringify(content)) };
  const calls = [];
  planner.runtime.fetch = async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith("planner_read")) return { ok: true, json: async () => row };
    const request = JSON.parse(options.body);
    if (request.expected_revision !== row.revision) return { ok: true, json: async () => ({ ok: false, revision: row.revision }) };
    row = { revision: row.revision + 1, payload: request.new_payload };
    return { ok: true, json: async () => ({ ok: true, revision: row.revision }) };
  };
  planner.value('CLOUD_CONFIG.url = "https://example.supabase.co"; CLOUD_CONFIG.key = "sb_publishable_example"');
  return { ...planner, calls, getRow: () => row, setRow: value => { row = value; } };
}

test("shared content excludes device preferences and unused blank daily pages", () => {
  const planner = app();
  const before = planner.value("JSON.stringify(sharedContent(state))");
  planner.value('state.theme = "dark"; state.habitView = "month"; moveTo("2027-03-10")');
  assert.equal(planner.value("JSON.stringify(sharedContent(state))"), before);
});

test("cloud configuration rejects secret keys and non-Supabase destinations", () => {
  context.config = { url: "https://example.supabase.co", key: "sb_publishable_example" };
  assert.equal(run("validateCloudConfig(config).url"), context.config.url);
  for (const config of [
    { url: "https://evil.example", key: "sb_publishable_example" },
    { url: "http://example.supabase.co", key: "sb_publishable_example" },
    { url: "https://example.supabase.co", key: "sb_secret_example" }
  ]) {
    context.config = config;
    assert.throws(() => run("validateCloudConfig(config)"));
  }
});

test("a successful shared save reaches another device while its preferences stay local", async () => {
  const first = cloudApp();
  await first.value("startCloud()");
  first.get("notes").value = "Shared note";
  first.get("notes").fire("input");
  await first.value("flushCloud()");
  assert.equal(first.getRow().payload.days["2027-01-01"].notes, "Shared note");
  const second = cloudApp();
  second.setRow(first.getRow());
  second.value('state.theme = "dark"; state.selectedDate = "2027-04-02"');
  await second.value("startCloud()");
  assert.equal(second.state().days["2027-01-01"].notes, "Shared note");
  assert.equal(second.state().selectedDate, "2027-04-02");
  assert.equal(second.state().theme, "dark");
  assert.match(first.get("cloud-status").textContent, /Shared/);
});

test("a stale save keeps the draft and never overwrites another visitor", async () => {
  const planner = cloudApp();
  await planner.value("startCloud()");
  planner.get("notes").value = "My draft";
  planner.get("notes").fire("input");
  planner.setRow({ revision: 2, payload: { ...planner.getRow().payload, days: {} } });
  await planner.value("flushCloud()");
  assert.equal(planner.getRow().revision, 2);
  assert.equal(planner.state().days["2027-01-01"].notes, "My draft");
  assert.equal(planner.get("shared-fields").disabled, true);
  assert.match(planner.get("cloud-status").textContent, /conflict/i);
  assert.ok(planner.storage.get("a-little-room-2027-cloud-draft"));
});

test("automatic refresh loads new revisions, but not over an unfinished input", async () => {
  const planner = cloudApp();
  await planner.value("startCloud()");
  const changed = { ...planner.getRow().payload, days: { "2027-01-02": { ...day(), gymGroup: "Back" } } };
  planner.setRow({ revision: 2, payload: changed });
  planner.runtime.document.activeElement = planner.get("new-task");
  planner.get("new-task").value = "Not submitted";
  await planner.value("pollCloud()");
  assert.equal(planner.value("sync.revision"), 1);
  planner.get("new-task").value = "";
  planner.runtime.document.activeElement = planner.runtime.document.body;
  await planner.value("pollCloud()");
  assert.equal(planner.state().days["2027-01-02"].gymGroup, "Back");
});

test("automatic refresh continues with the empty to-do field focused after submitting", async () => {
  const planner = cloudApp();
  await planner.value("startCloud()");
  planner.get("new-task").value = "First device task";
  planner.get("task-form").fire("submit");
  await planner.value("flushCloud()");
  assert.equal(planner.get("new-task").value, "");
  const remote = JSON.parse(JSON.stringify(planner.getRow()));
  remote.revision++;
  remote.payload.days["2027-01-01"].tasks.push({
    id: "remote", originId: "remote", text: "Other device task", done: false, carriedFrom: null
  });
  planner.setRow(remote);
  await planner.value("pollCloud()");
  assert.equal(planner.state().days["2027-01-01"].tasks.length, 2);
  assert.equal(planner.value("sync.revision"), remote.revision);
});

test("focused unchanged notes allow automatic refresh, but edited text waits", async () => {
  const planner = cloudApp();
  await planner.value("startCloud()");
  const remote = JSON.parse(JSON.stringify(planner.getRow()));
  remote.revision++;
  remote.payload.days["2027-01-01"] = { ...day(), gymGroup: "Chest", notes: "Remote note" };
  planner.setRow(remote);
  planner.runtime.document.activeElement = planner.get("notes");
  await planner.value("pollCloud()");
  assert.equal(planner.get("notes").value, "Remote note");
  planner.get("notes").value = "Editing now";
  planner.setRow({ ...remote, revision: remote.revision + 1 });
  await planner.value("pollCloud()");
  assert.equal(planner.get("notes").value, "Editing now");
  assert.equal(planner.value("sync.revision"), remote.revision);
});

test("unsubmitted task and habit names survive polling even after leaving their fields", async () => {
  for (const id of ["new-task", "new-habit"]) {
    const planner = cloudApp();
    await planner.value("startCloud()");
    planner.get(id).value = "Unsubmitted draft";
    planner.runtime.document.activeElement = planner.runtime.document.body;
    planner.setRow({ ...planner.getRow(), revision: 2 });
    await planner.value("pollCloud()");
    assert.equal(planner.value("sync.revision"), 1);
    assert.equal(planner.get(id).value, "Unsubmitted draft");
  }
});

test("network failure disables editing, preserves the draft, and retry uses its original revision", async () => {
  const planner = cloudApp();
  await planner.value("startCloud()");
  const request = planner.runtime.fetch;
  planner.runtime.fetch = async () => { throw new Error("Network unavailable"); };
  planner.get("notes").value = "Keep this";
  planner.get("notes").fire("input");
  await planner.value("flushCloud()");
  assert.equal(planner.get("shared-fields").disabled, true);
  assert.match(planner.get("cloud-status").textContent, /not shared/i);
  planner.runtime.fetch = request;
  await planner.value("flushCloud()");
  assert.equal(planner.getRow().payload.days["2027-01-01"].notes, "Keep this");
});

test("empty databases require explicit publication and race-safe initialization", async () => {
  const planner = cloudApp();
  planner.setRow({ revision: 0, payload: null });
  await planner.value("startCloud()");
  assert.equal(planner.calls.length, 1);
  assert.equal(planner.get("cloud-publish").hidden, false);
  planner.runtime.window.confirm = () => false;
  await planner.value("publishLocal()");
  assert.equal(planner.getRow().revision, 0);
  planner.runtime.window.confirm = () => true;
  await planner.value("publishLocal()");
  assert.equal(planner.getRow().revision, 1);
});

test("a reload recovers unsaved drafts without silently replacing shared data", async () => {
  for (const currentRevision of [1, 2]) {
    const planner = cloudApp();
    const draft = planner.state();
    draft.days["2027-01-01"].notes = "Recovered draft";
    planner.storage.set("a-little-room-2027-cloud-draft", JSON.stringify({
      url: "https://example.supabase.co", revision: 1, state: draft
    }));
    planner.setRow({ ...planner.getRow(), revision: currentRevision });
    await planner.value("startCloud()");
    assert.equal(planner.state().days["2027-01-01"].notes, "Recovered draft");
    assert.equal(planner.value("sync.revision"), 1);
    assert.equal(planner.value("sync.phase"), currentRevision === 1 ? "offline" : "conflict");
    planner.runtime.window.confirm = () => false;
    await planner.value("loadLatest()");
    assert.ok(planner.storage.get("a-little-room-2027-cloud-draft"));
    planner.runtime.window.confirm = () => true;
    await planner.value("loadLatest()");
    assert.equal(planner.state().days["2027-01-01"].notes, "");
    assert.equal(planner.storage.get("a-little-room-2027-cloud-draft"), undefined);
  }
});

test("invalid recovery records are kept until the visitor explicitly loads shared content", async () => {
  const planner = cloudApp();
  planner.storage.set("a-little-room-2027-cloud-draft", "not JSON");
  await planner.value("startCloud()");
  assert.equal(planner.value("sync.phase"), "conflict");
  assert.equal(planner.storage.get("a-little-room-2027-cloud-draft"), "not JSON");
  assert.match(planner.get("cloud-status").textContent, /not overwritten/);
});

test("initial network failures are retried by automatic reads", async () => {
  const planner = cloudApp();
  const fetch = planner.runtime.fetch;
  planner.runtime.fetch = async () => { throw new Error("Offline"); };
  await planner.value("startCloud()");
  assert.equal(planner.get("shared-fields").disabled, true);
  assert.ok(planner.timers.some(timer => timer.delay === 5000));
  planner.runtime.fetch = fetch;
  await planner.value("pollCloud()");
  assert.equal(planner.get("shared-fields").disabled, false);
});

test("first publication cannot replace data published by a competing device", async () => {
  const planner = cloudApp();
  planner.setRow({ revision: 0, payload: null });
  await planner.value("startCloud()");
  const content = planner.value("sharedContent(state)");
  planner.setRow({ revision: 1, payload: content });
  await planner.value("publishLocal()");
  assert.equal(planner.getRow().revision, 1);
  assert.equal(planner.value("sync.phase"), "conflict");
});

test("HTTP and invalid-acknowledgement failures never claim a shared save", async () => {
  for (const response of [
    { ok: false, status: 401 },
    { ok: true, json: async () => ({ ok: true, revision: 100 }) }
  ]) {
    const planner = cloudApp();
    await planner.value("startCloud()");
    planner.get("notes").value = "Retain on error";
    planner.get("notes").fire("input");
    planner.runtime.fetch = async () => response;
    await planner.value("flushCloud()");
    assert.equal(planner.value("sync.phase"), "offline");
    assert.equal(planner.state().days["2027-01-01"].notes, "Retain on error");
    assert.match(planner.get("cloud-status").textContent, /not shared/i);
  }
});
