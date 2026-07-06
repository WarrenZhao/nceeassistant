/* 测试：node test.js
   A. 功能测试   —— lookup() 位次计算是否正确
   B. 真实性测试 —— data.js 是否与省考试院原始页面逐行一致 + 官方公布锚点对齐 */
const fs = require("fs");
const path = require("path");
const assert = require("assert");

const { lookup } = require("../app.js");

// 载入 data.js / meta.js（它们写的是 window.GK_DATA/GK_META = {...};）
const win = {};
new Function("window", fs.readFileSync(path.join(__dirname, "..", "data.js"), "utf8"))(win);
new Function("window", fs.readFileSync(path.join(__dirname, "..", "meta.js"), "utf8"))(win);
const D = win.GK_DATA;
const MT = win.GK_META;

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log("  ✓ " + name); }
  catch (e) { fail++; console.log("  ✗ " + name + "\n      " + e.message); }
}

const li = D["河南"]["2024"]["科类"]["理科"];
const we = D["河南"]["2024"]["科类"]["文科"];
const wu25 = D["河南"]["2025"]["科类"]["物理类"];
const ls25 = D["河南"]["2025"]["科类"]["历史类"];
const bj24 = D["北京"]["2024"]["科类"]["综合"];
const bj25 = D["北京"]["2025"]["科类"]["综合"];
const bj26 = D["北京"]["2026"]["科类"]["综合"];

console.log("A. 功能测试（位次计算）");
t("585 分理科 → 位次 35066，同分约 836 人", () => {
  const r = lookup(li, 585);
  assert.strictEqual(r.rankEnd, 35066);
  assert.strictEqual(r.rankStart, 34231);
  assert.strictEqual(r.count, 836);
});
t("600 分理科 → 位次 23638", () => {
  assert.strictEqual(lookup(li, 600).rankEnd, 23638);
});
t("超高分 720 理科 → 落在前 10 名合并段", () => {
  const r = lookup(li, 720);
  assert.strictEqual(r.aboveTop, true);
  assert.strictEqual(r.rankEnd, 10);
});
t("90 分理科 → 低于最低可查分", () => {
  assert.strictEqual(lookup(li, 90).below, true);
});
t("521 分文科 → 位次 25688（恰为一本线人数）", () => {
  assert.strictEqual(lookup(we, 521).rankEnd, 25688);
});
t("位次随分数单调：分越高位次越靠前", () => {
  assert.ok(lookup(li, 600).rankEnd < lookup(li, 585).rankEnd);
  assert.ok(lookup(we, 600).rankEnd < lookup(we, 521).rankEnd);
});
t("2025 河南物理类 600 分 → 位次 45887；本科线 427 → 348358", () => {
  assert.strictEqual(lookup(wu25, 600).rankEnd, 45887);
  assert.strictEqual(lookup(wu25, 427).rankEnd, 348358);
});
t("2025 河南历史类 600 分 → 位次 6178；本科线 471 → 90174", () => {
  assert.strictEqual(lookup(ls25, 600).rankEnd, 6178);
  assert.strictEqual(lookup(ls25, 471).rankEnd, 90174);
});
t("北京 2024/2025/2026 综合：本科线位次对齐官方", () => {
  assert.strictEqual(lookup(bj24, 434).rankEnd, 44923);
  assert.strictEqual(lookup(bj25, 430).rankEnd, 53994);
  assert.strictEqual(lookup(bj26, 429).rankEnd, 59457);
});
t("北京 2026 综合 600 分 → 位次 12682；顶段 700 分落在前 111 名", () => {
  assert.strictEqual(lookup(bj26, 600).rankEnd, 12682);
  assert.strictEqual(lookup(bj26, 700).aboveTop, true);
  assert.strictEqual(lookup(bj26, 700).rankEnd, 111);
});
t("北京底部分数段（本科线以下）不逐分收录：370 分超出可查范围", () => {
  assert.strictEqual(lookup(bj26, 370).below, true);
});

console.log("\nB0. 全国框架元数据");
t("覆盖全国 31 个省级行政区", () => {
  assert.strictEqual(MT.provinces.length, 31);
  assert.strictEqual(Object.keys(MT.group).length, 31);
});
t("支持 2024/2025/2026 三年", () => {
  assert.deepStrictEqual(MT.years.slice().sort(), ["2024", "2025", "2026"]);
});
t("科类按省按年自适应：河南 2024 文/理，2025/2026 物/历；北京恒为综合", () => {
  const cats = (p, y) => {
    const g = MT.group[p];
    if (g === "zh") return ["综合"];
    if (g === "xw5") return (+y <= 2024) ? ["文科", "理科"] : ["物理类", "历史类"];
    return ["物理类", "历史类"];
  };
  assert.deepStrictEqual(cats("河南", "2024"), ["文科", "理科"]);
  assert.deepStrictEqual(cats("河南", "2025"), ["物理类", "历史类"]);
  assert.deepStrictEqual(cats("河南", "2026"), ["物理类", "历史类"]);
  assert.deepStrictEqual(cats("北京", "2026"), ["综合"]);
  assert.deepStrictEqual(cats("江苏", "2024"), ["物理类", "历史类"]);
});

console.log("\nB. 数据真实性测试（对齐官方公布 + 逐行核对原始页面）");
t("理科累计人数全程单调递增（分数降序）", () => {
  const ks = Object.keys(li.table).map(Number).sort((a, b) => b - a);
  let last = 0;
  ks.forEach(s => { assert.ok(li.table[s] >= last, "断裂于 " + s); last = li.table[s]; });
});
t("文科累计人数全程单调递增（分数降序）", () => {
  const ks = Object.keys(we.table).map(Number).sort((a, b) => b - a);
  let last = 0;
  ks.forEach(s => { assert.ok(we.table[s] >= last, "断裂于 " + s); last = we.table[s]; });
});
t("官方锚点：理科 600 分以上 23638 人 / 一本线 511 → 130195 / 满分段累计 573517", () => {
  assert.strictEqual(li.table[600], 23638);
  assert.strictEqual(li.table[511], 130195);
  assert.strictEqual(li.table[100], 573517);
});
t("官方锚点：文科 600 分以上 1985 人 / 一本线 521 → 25688 / 满分段累计 358962", () => {
  assert.strictEqual(we.table[600], 1985);
  assert.strictEqual(we.table[521], 25688);
  assert.strictEqual(we.table[100], 358962);
});

// 逐行独立复核：重新解析原始页面，逐分与 data.js 比对（兼容 '427（本科线）' 注记）
function parseEolRaw(file, lo, hi) {
  const md = fs.readFileSync(path.join(__dirname, "..", "data", "raw", file), "utf8");
  const map = {};
  md.split("\n").forEach(ln => {
    const m = ln.match(/\|\s*(\d+)[^|]*\|\s*(\d+)[^|]*\|\s*(\d+)[^|]*\|/);
    if (m) { const s = +m[1]; if (s >= lo && s <= hi) map[s] = +m[3]; }
  });
  return map;
}
t("文科：data.js 与原始页面逐分累计人数完全一致（100–670）", () => {
  const raw = parseEolRaw("henan2024_wenke_raw.md", 100, 670);
  let n = 0;
  Object.keys(raw).forEach(s => { assert.strictEqual(we.table[s], raw[s], s + " 分不一致"); n++; });
  assert.ok(n > 500, "复核样本过少 " + n);
});
t("2025 物理类：data.js 与原始页面逐分累计人数完全一致（100–709）", () => {
  const raw = parseEolRaw("henan2025_wuli_raw.md", 100, 709);
  let n = 0;
  Object.keys(raw).forEach(s => { assert.strictEqual(wu25.table[s], raw[s], s + " 分不一致"); n++; });
  assert.ok(n > 500, "复核样本过少 " + n);
});
// 北京表底部是 10 分一档，需在遇到区间行时停止（与解析器同逻辑）
function parseBeijingPerPoint(file) {
  const md = fs.readFileSync(path.join(__dirname, "..", "data", "raw", file), "utf8");
  const map = {}; let seen = false;
  for (const ln of md.split("\n")) {
    const m = ln.match(/\|\s*([^|]+?)\s*\|\s*(\d+)\s*\|\s*(\d+)\s*\|/);
    if (!m) continue;
    const cell = m[1].trim(), cum = +m[3];
    const lead = cell.match(/(\d+)/); if (!lead) continue;
    const score = +lead[1];
    const isRange = /\d+\s*[-–—→]\s*\d+/.test(cell);
    if (!seen) { seen = true; continue; }        // 跳过顶段（lookup 用 aboveTop 覆盖）
    if (isRange) break;                           // 到达底部分数段，停止
    if (score >= 100 && score <= 750) map[score] = cum;
  }
  return map;
}
t("北京 2026：data.js 与原始页面逐分累计人数完全一致（≥380 逐分区）", () => {
  const raw = parseBeijingPerPoint("beijing2026_raw.md");
  let n = 0;
  Object.keys(raw).forEach(s => { assert.strictEqual(bj26.table[s], raw[s], s + " 分不一致"); n++; });
  assert.ok(n > 280, "复核样本过少 " + n);
});

console.log("\n结果：" + pass + " 通过, " + fail + " 失败");
process.exit(fail ? 1 : 0);
