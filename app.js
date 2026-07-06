/* 高考志愿填报助手 · 纯前端逻辑，无任何依赖。
   位次查询：读 data.js 里的真实一分一段表（离线、可复现）。
   AI 建议：把真实位次喂给 OpenAI 兼容接口，让大模型总结+联网给建议。 */
(function () {
  "use strict";
  var D = (typeof window !== "undefined" && window.GK_DATA) || {};
  var M = (typeof window !== "undefined" && window.GK_META) || { years: [], provinces: [], group: {} };
  var $ = function (id) { return document.getElementById(id); };
  var lastQuery = null; // 记住上次查询结果，供 AI 用

  /* ---------- 全国框架：省份/年份/科类 ---------- */
  function fillSelect(el, items, keep) {
    var cur = keep && el.value;
    el.innerHTML = "";
    items.forEach(function (v) {
      var o = document.createElement("option");
      o.value = v; o.textContent = v; el.appendChild(o);
    });
    if (cur && items.indexOf(cur) >= 0) el.value = cur;
  }
  function provinces() { return M.provinces; }
  function years() { return M.years; }
  // 科类按省份分组 + 年份自适应（新高考过渡省份，改革首年前是文/理）
  function catsFor(prov, year) {
    var g = M.group[prov];
    if (g === "zh") return ["综合"];
    if (g === "xw3" || g === "xw4") return ["物理类", "历史类"];
    if (g === "xw5") return (parseInt(year, 10) <= 2024) ? ["文科", "理科"] : ["物理类", "历史类"];
    return ["物理类", "历史类"];
  }
  function hasData(p, y, c) { return !!(D[p] && D[p][y] && D[p][y]["科类"][c]); }
  // 动态汇总已录入的真实数据，避免文案写死后与数据脱节
  function coveredText() {
    var parts = [];
    Object.keys(D).forEach(function (p) {
      Object.keys(D[p]).sort().forEach(function (y) {
        parts.push(p + " " + y + "（" + Object.keys(D[p][y]["科类"]).join("/") + "）");
      });
    });
    return parts.join("、");
  }

  function refreshYear() { refreshCat(); }
  function refreshCat() { fillSelect($("cat"), catsFor($("prov").value, $("year").value), true); showSource(); }
  function showSource() {
    var p = $("prov").value, y = $("year").value, c = $("cat").value;
    if (hasData(p, y, c)) $("dataSrc").textContent = "数据来源：" + D[p][y].source;
    else $("dataSrc").textContent = "该组合数据收录中：本工具只用真实一分一段，未收录不显示假位次。目前已收录：" + coveredText() + "。";
  }

  /* ---------- 位次查询（核心：真实数据） ---------- */
  function getCat() {
    var p = $("prov").value, y = $("year").value, c = $("cat").value;
    if (!hasData(p, y, c)) return null;
    var obj = D[p][y]["科类"][c];
    return { prov: p, year: y, cat: c, node: D[p][y], data: obj };
  }
  function lookup(obj, score) {
    var t = obj.table;
    if (score >= obj.topScore) return { aboveTop: true, rankEnd: obj.topRank };
    var keys = Object.keys(t).map(Number);
    var minScore = Math.min.apply(null, keys);
    if (score < minScore) return { below: true, minScore: minScore };
    if (t[score] === undefined) return { gap: true };
    var cum = t[score];
    var higher = (t[score + 1] !== undefined) ? t[score + 1]
                 : (score + 1 >= obj.topScore ? obj.topRank : cum);
    return { rank: cum, rankStart: higher + 1, rankEnd: cum, count: cum - higher };
  }

  function doQuery() {
    var ctx = getCat();
    var res = $("result");
    if (!ctx) {
      lastQuery = null; updateAiBtn();
      res.className = "result show";
      res.innerHTML = '<div style="color:#b45309">' + $("prov").value + " " + $("year").value + " " + $("cat").value +
        " 的一分一段数据<strong>正在收录中</strong>。</div>" +
        '<div class="hint">这个工具只用省考试院公布的真实数据，没收录的组合不会给你编一个假位次。' +
        "目前已收录：" + coveredText() + "。想加哪个省，把它的一分一段原始页面丢进 data-raw，仿照脚本解析即可。</div>";
      return;
    }
    var score = parseInt($("score").value, 10);
    if (isNaN(score) || score < 0 || score > 750) {
      res.className = "result show"; res.innerHTML = "请输入 0–750 的有效分数。"; return;
    }
    var r = lookup(ctx.data, score);
    var html = "";
    if (r.below) {
      html = "分数低于该表最低分（" + r.minScore + "），超出可查范围。";
    } else if (r.aboveTop) {
      html = '<div class="rank-big">全省前 <b>' + r.rankEnd + "</b> 名以内（顶尖分段合并统计）</div>";
    } else {
      html = '<div class="rank-big">' + score + " 分 · 全省位次约 <b>" + r.rankEnd + "</b> 名</div>";
      html += '<div class="meta">';
      html += "<div><span class='tag'>同分区间</span>第 " + r.rankStart + " – " + r.rankEnd + " 名，约 " + r.count + " 人同分</div>";
      // 批次线对照
      var b = ctx.data.batch || {};
      Object.keys(b).forEach(function (name) {
        var bs = b[name], diff = score - bs;
        var word = diff >= 0 ? ("过线 " + diff + " 分") : ("差 " + (-diff) + " 分");
        var color = diff >= 0 ? "#0e7490" : "#b45309";
        html += "<div><span class='tag'>" + name + "线 " + bs + "</span><span style='color:" + color + "'>" + word + "</span></div>";
      });
      html += "</div>";
      html += '<div class="hint">' + ctx.node.note + "</div>";
    }
    res.className = "result show";
    res.innerHTML = html;

    lastQuery = { ctx: ctx, score: score, r: r };
    updateAiBtn();
  }

  /* ---------- AI 建议 ---------- */
  function cfg() {
    return {
      base: ($("baseUrl").value || "").trim().replace(/\/$/, ""),
      key: ($("apiKey").value || "").trim(),
      model: ($("model").value || "").trim(),
      search: $("search").checked
    };
  }
  function saveCfg() {
    var c = cfg();
    try {
      localStorage.setItem("gk_cfg", JSON.stringify({ base: c.base, model: c.model, search: c.search }));
      localStorage.setItem("gk_key", c.key); // key 单独存，方便用户单独清
    } catch (e) {}
    updateAiBtn();
  }
  function loadCfg() {
    try {
      var c = JSON.parse(localStorage.getItem("gk_cfg") || "{}");
      $("baseUrl").value = c.base || "https://api.deepseek.com";
      $("model").value = c.model || "deepseek-chat";
      $("search").checked = !!c.search;
      $("apiKey").value = localStorage.getItem("gk_key") || "";
    } catch (e) {}
  }
  function ready() { var c = cfg(); return lastQuery && c.base && c.key && c.model; }
  function updateAiBtn() {
    var btn = $("aiBtn");
    if (!lastQuery) { btn.disabled = true; btn.textContent = "先查位次，再生成建议"; return; }
    if (!ready()) { btn.disabled = true; btn.textContent = "请先在上方 ⚙ 填好 API 配置"; return; }
    btn.disabled = false; btn.textContent = "生成填报建议";
  }

  function buildPrompt(q) {
    var d = q.ctx, r = q.r;
    var pos = r.aboveTop ? ("全省前 " + r.rankEnd + " 名") : ("全省约第 " + r.rankEnd + " 名");
    var b = d.data.batch || {};
    var lines = [
      "考生情况（位次为省考试院一分一段表真实数据，请以此为锚）：",
      "- 省份：" + d.prov + "　年份：" + d.year + "　科类：" + d.cat,
      "- 分数：" + q.score + " 分",
      "- 位次：" + pos,
      "- 批次线：" + Object.keys(b).map(function (k) { return k + " " + b[k] + " 分"; }).join("；"),
      "",
      "请基于该位次给出高考志愿填报建议，要求：",
      "1) 先用一句话解读这个位次大致处于什么水平；",
      "2) 用「冲 / 稳 / 保」三档，各推荐 3-4 所院校，并标注大致适配的专业方向；",
      "   优先参考往年录取位次接近该考生位次的院校，说明为什么放这一档；",
      "3) 给 2-3 条针对该分段的实用提醒（如是否够得上批次、专业级差、服从调剂等）；",
      "4) 结尾提醒以官方招生计划和录取数据为准。",
      "用简洁的中文，分小标题输出，不要写免责长篇大论。"
    ];
    return lines.join("\n");
  }

  function callAI() {
    if (!ready()) return;
    var c = cfg();
    var q = lastQuery;
    var out = $("aiOut"), st = $("status"), btn = $("aiBtn");
    out.className = "ai-out show"; out.innerHTML = "";
    st.className = "status"; st.textContent = "正在思考…";
    btn.disabled = true;

    var body = {
      model: c.model,
      stream: true,
      temperature: 0.6,
      messages: [
        { role: "system", content: "你是资深高考志愿规划师，熟悉位次法填报。回答务实、克制、有梯度。" },
        { role: "user", content: buildPrompt(q) }
      ]
    };
    if (c.search) { body.enable_search = true; body.extra_body = { enable_search: true }; }

    var acc = "";
    fetch(c.base + "/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + c.key },
      body: JSON.stringify(body)
    }).then(function (resp) {
      if (!resp.ok) return resp.text().then(function (t) { throw new Error("HTTP " + resp.status + " " + t.slice(0, 300)); });
      var reader = resp.body.getReader(), dec = new TextDecoder(), buf = "";
      function pump() {
        return reader.read().then(function (res) {
          if (res.done) {
            var tail = extractDeltas(buf + "\n"); acc += tail.text;
            out.innerHTML = mdToHtml(acc);
            st.textContent = "完成 ✓"; btn.disabled = false; return;
          }
          buf += dec.decode(res.value, { stream: true });
          var parts = buf.split("\n");
          buf = parts.pop();
          var got = extractDeltas(parts.join("\n") + "\n");
          if (got.text) { acc += got.text; out.innerHTML = mdToHtml(acc); }
          st.textContent = "正在生成…";
          return pump();
        });
      }
      return pump();
    }).catch(function (err) {
      st.className = "status err";
      st.textContent = "请求失败：" + err.message;
      btn.disabled = false;
    });
  }

  /* ---------- SSE 增量解析（纯函数，可测） ---------- */
  function extractDeltas(chunk) {
    var text = "";
    chunk.split("\n").forEach(function (line) {
      line = line.trim();
      if (line.indexOf("data:") !== 0) return;
      var payload = line.slice(5).trim();
      if (payload === "" || payload === "[DONE]") return;
      try {
        var j = JSON.parse(payload);
        var delta = j.choices && j.choices[0] && j.choices[0].delta;
        if (delta && delta.content) text += delta.content;
      } catch (e) {}
    });
    return { text: text };
  }

  /* ---------- 极简 markdown 渲染 ---------- */
  function esc(s) { return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
  function inline(s) {
    return esc(s)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  }
  function mdToHtml(md) {
    var lines = md.split("\n"), html = "", inUl = false;
    function closeUl() { if (inUl) { html += "</ul>"; inUl = false; } }
    lines.forEach(function (ln) {
      var t = ln.replace(/\s+$/, "");
      var h = t.match(/^#{1,4}\s+(.*)/);
      if (h) { closeUl(); html += "<h3>" + inline(h[1]) + "</h3>"; return; }
      var li = t.match(/^[-*]\s+(.*)/) || t.match(/^\d+[.、)]\s+(.*)/);
      if (li) { if (!inUl) { html += "<ul>"; inUl = true; } html += "<li>" + inline(li[1]) + "</li>"; return; }
      if (t === "") { closeUl(); return; }
      closeUl();
      html += "<p style='margin:8px 0'>" + inline(t) + "</p>";
    });
    closeUl();
    return html;
  }

  /* ---------- 绑定 ---------- */
  function init() {
    fillSelect($("prov"), provinces());
    fillSelect($("year"), years());
    // 默认落在有数据的组合，第一眼就能查
    $("prov").value = "河南"; $("year").value = "2024";
    refreshCat();
    $("cat").value = "理科";
    showSource();
    loadCfg();
    updateAiBtn();

    $("prov").addEventListener("change", refreshCat);
    $("year").addEventListener("change", refreshCat);
    $("cat").addEventListener("change", showSource);
    $("queryBtn").addEventListener("click", doQuery);
    $("score").addEventListener("keydown", function (e) { if (e.key === "Enter") doQuery(); });
    $("aiBtn").addEventListener("click", callAI);
    $("cfgToggle").addEventListener("click", function () {
      var box = $("cfgBox");
      box.style.display = box.style.display === "none" ? "block" : "none";
    });
    ["baseUrl", "apiKey", "model", "search"].forEach(function (id) {
      $(id).addEventListener("change", saveCfg);
      $(id).addEventListener("input", saveCfg);
    });
  }

  // 暴露给测试脚本用（Node 里 require 时可复用纯函数）
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { lookup: lookup, mdToHtml: mdToHtml, extractDeltas: extractDeltas, buildPrompt: buildPrompt };
  } else {
    document.addEventListener("DOMContentLoaded", init);
  }
})();
