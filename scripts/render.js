/* 起本地服务 + headless Chrome，生成文章配图（聚焦截图）。
   node render.js  → ../assets/fig-*.png
   通过隐藏无关卡片 + 定制窗口高度，得到干净的单主题配图。 */
const http = require("http");
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");

const APP = path.join(__dirname, "..");           // 仓库根：index.html / *.js
const OUT = path.join(__dirname, "..", "assets");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const mime = { ".html": "text/html", ".js": "application/javascript" };

function serveStatic(res, file) {
  fs.readFile(file, (e, buf) => {
    if (e) { res.writeHead(404); res.end("nf"); return; }
    res.writeHead(200, { "Content-Type": mime[path.extname(file)] || "text/plain" });
    res.end(buf);
  });
}

// 各配图的驱动脚本
function driver(mode, port) {
  const setSel =
    "function pick(p,y,c,s){var P=document.getElementById('prov');P.value=p;P.dispatchEvent(new Event('change'));" +
    "var Y=document.getElementById('year');Y.value=y;Y.dispatchEvent(new Event('change'));" +
    "var C=document.getElementById('cat');C.value=c;C.dispatchEvent(new Event('change'));" +
    "document.getElementById('score').value=s;document.getElementById('queryBtn').click();}";
  const hide =
    "function hide(sel){var e=document.querySelector(sel);if(e)e.style.display='none';}" +
    "function card(i){return document.querySelectorAll('.card')[i];}";
  const cfg =
    "function ai(){document.getElementById('baseUrl').value='http://127.0.0.1:" + port + "';" +
    "document.getElementById('apiKey').value='test-key';document.getElementById('model').value='deepseek-chat';" +
    "document.getElementById('baseUrl').dispatchEvent(new Event('input'));document.getElementById('aiBtn').click();}";
  let body;
  if (mode === "query") {
    body = "pick('北京','2026','综合','620');card(1).style.display='none';hide('.warn');hide('.foot');";
  } else if (mode === "ai") {
    body = "pick('北京','2026','综合','620');card(0).style.display='none';hide('.warn');hide('.foot');ai();";
  } else { // coverage
    body = "pick('广东','2026','物理类','600');card(1).style.display='none';hide('.warn');hide('.foot');";
  }
  return "<script>" + setSel + hide + cfg +
    "window.addEventListener('load',function(){setTimeout(function(){" + body + "},200);});</script>";
}

const server = http.createServer((req, res) => {
  const u = req.url.split("?")[0];
  if (u === "/chat/completions") {
    let b = ""; req.on("data", d => b += d);
    req.on("end", () => {
      const pieces = [
        "## 位次解读\n", "620 分在北京约 8100 位次，稳过本科线，可冲部分 985/211 专业组。\n\n",
        "## 冲 / 稳 / 保\n",
        "- **冲**：北京理工、北京航空航天的热门专业组\n",
        "- **稳**：北京工业大学、首都师范大学主力专业组\n",
        "- **保**：市属院校的优势专业组\n\n",
        "## 提醒\n", "- 北京同分按语文→数学→外语排序；参考往年录取位次而非分数\n"
      ];
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      let i = 0;
      (function s() {
        if (i < pieces.length) { res.write("data: " + JSON.stringify({ choices: [{ delta: { content: pieces[i++] } }] }) + "\n\n"); setTimeout(s, 8); }
        else { res.write("data: [DONE]\n\n"); res.end(); }
      })();
    });
    return;
  }
  const m = u.match(/^\/drive-(query|ai|coverage)\.html$/);
  if (m) {
    let html = fs.readFileSync(path.join(APP, "index.html"), "utf8");
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(html.replace("</body>", driver(m[1], server.address().port) + "</body>"));
    return;
  }
  serveStatic(res, path.join(APP, u === "/" ? "index.html" : u.replace(/^\//, "")));
});

server.listen(0, "127.0.0.1", () => {
  const port = server.address().port;
  fs.mkdirSync(OUT, { recursive: true });
  const shots = [
    ["/drive-query.html", "fig-query.png", "820,640"],
    ["/drive-ai.html", "fig-ai.png", "820,900"],
    ["/drive-coverage.html", "fig-coverage.png", "820,600"],
  ];
  (function next(i) {
    if (i >= shots.length) { server.close(); return; }
    const [route, name, size] = shots[i];
    execFile(CHROME, ["--headless=new", "--disable-gpu", "--hide-scrollbars",
      "--force-device-scale-factor=2", "--window-size=" + size,
      "--virtual-time-budget=6000", "--screenshot=" + path.join(OUT, name),
      "http://127.0.0.1:" + port + route], (err, so, se) => {
      console.log(err ? ("ERR " + name + " " + se) : ("截图完成: " + name));
      next(i + 1);
    });
  })(0);
});
