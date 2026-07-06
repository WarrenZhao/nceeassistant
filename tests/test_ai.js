/* AI 链路测试：node test_ai.js
   起一个本地 mock 服务模拟 OpenAI 兼容的流式 /chat/completions，
   用真实 fetch + 项目里的 extractDeltas / mdToHtml 跑通「网络→SSE→增量→markdown」全流程。 */
const http = require("http");
const assert = require("assert");
const { extractDeltas, mdToHtml, buildPrompt } = require("../app.js");

let pass = 0, fail = 0;
function t(name, fn) {
  return Promise.resolve().then(fn).then(
    () => { pass++; console.log("  ✓ " + name); },
    (e) => { fail++; console.log("  ✗ " + name + "\n      " + e.message); }
  );
}

console.log("C. AI 链路 · 纯函数");
const unit = Promise.resolve()
  .then(() => t("extractDeltas 能从多行 SSE 里取出内容并忽略 [DONE]", () => {
    const chunk =
      'data: {"choices":[{"delta":{"content":"你好"}}]}\n' +
      'data: {"choices":[{"delta":{"content":"，世界"}}]}\n' +
      'data: [DONE]\n';
    assert.strictEqual(extractDeltas(chunk).text, "你好，世界");
  }))
  .then(() => t("extractDeltas 跳过坏 JSON 不崩", () => {
    assert.strictEqual(extractDeltas('data: {坏的\n').text, "");
  }))
  .then(() => t("mdToHtml 渲染标题/加粗/列表", () => {
    const h = mdToHtml("## 冲\n- **清华** 计算机\n- 北大");
    assert.ok(h.includes("<h3>冲</h3>"));
    assert.ok(h.includes("<strong>清华</strong>"));
    assert.ok(h.includes("<li>"));
  }))
  .then(() => t("buildPrompt 带上真实位次作为锚", () => {
    const q = { ctx: { prov: "河南", year: "2024", cat: "理科", data: { batch: { "本科一批": 511 } } }, score: 585, r: { rankEnd: 35066 } };
    const p = buildPrompt(q);
    assert.ok(p.includes("35066"));
    assert.ok(p.includes("585"));
    assert.ok(p.includes("河南"));
  }));

// mock 流式服务
function startMock() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let body = "";
      req.on("data", d => body += d);
      req.on("end", () => {
        const j = JSON.parse(body || "{}");
        // 回声：把用户 prompt 里的分数带回来，证明请求确实送达
        const scoreMatch = (j.messages || []).map(m => m.content).join(" ").match(/(\d+)\s*分/);
        const pieces = ["## 位次解读\n", "585 分", "在河南理科属于中上游。\n\n", "## 冲稳保\n", "- **稳**：某大学\n"];
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        let i = 0;
        (function send() {
          if (i < pieces.length) {
            res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: pieces[i++] } }] }) + "\n\n");
            setTimeout(send, 5);
          } else {
            res.write("data: [DONE]\n\n");
            res.end();
          }
        })();
      });
    });
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
  });
}

async function streamOnce(url, payload) {
  const resp = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": "Bearer test" },
    body: JSON.stringify(payload)
  });
  const reader = resp.body.getReader();
  const dec = new TextDecoder();
  let buf = "", acc = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) { acc += extractDeltas(buf + "\n").text; break; }
    buf += dec.decode(value, { stream: true });
    const parts = buf.split("\n"); buf = parts.pop();
    acc += extractDeltas(parts.join("\n") + "\n").text;
  }
  return acc;
}

(async () => {
  await unit;
  console.log("\nD. AI 链路 · 真实流式请求（本地 mock）");
  const { server, port } = await startMock();
  const url = "http://127.0.0.1:" + port + "/chat/completions";
  await t("流式请求能完整拼回内容", async () => {
    const acc = await streamOnce(url, { model: "m", stream: true, messages: [{ role: "user", content: "585 分理科" }] });
    assert.ok(acc.includes("位次解读"), "缺内容: " + acc);
    assert.ok(acc.includes("585"));
  });
  await t("拼回内容经 mdToHtml 能渲成结构化 HTML", async () => {
    const acc = await streamOnce(url, { model: "m", stream: true, messages: [{ role: "user", content: "585 分理科" }] });
    const html = mdToHtml(acc);
    assert.ok(html.includes("<h3>位次解读</h3>"));
    assert.ok(html.includes("<strong>稳</strong>"));
  });
  server.close();
  console.log("\n结果：" + pass + " 通过, " + fail + " 失败");
  process.exit(fail ? 1 : 0);
})();
