#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
把从省教育考试院渠道抓来的原始一分一段表，解析成 app 用的紧凑数据，并生成全国元数据。
- 数据源在下方 MANIFEST 里逐条登记（省份/年份/科类/原始文件/格式/官方锚点）。
- 每个源都会强制校验：累计人数单调递增 + 与官方公布锚点对齐；不通过直接报错，绝不出脏数据。
输出（相对仓库根）：
  data.js        window.GK_DATA —— 真实一分一段（只含已录入的省份/年份/科类）
  meta.js        window.GK_META —— 全国 31 省 + 三年 + 科类按省按年自适应（框架层）
  data/data.json 备份
新增一个省份/年份：把原始页面丢进 data/raw/，在 MANIFEST 加一条，跑 python3 scripts/build_data.py 即可。
"""
import re, json, os, html

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")            # 仓库根：index.html / *.js 所在
RAW = os.path.join(ROOT, "data", "raw")    # 原始一分一段页面
DATADIR = os.path.join(ROOT, "data")       # data.json 所在

# ---------- 解析器 ----------
def parse_eol_md(path):
    """中国教育在线等来源的 markdown 表格：| 分数 | 人数 | 累计人数 |
       兼容：分数注记（'427（本科线）'）、顶部区间/合并段（'710-750'、'700以上'、'692分以上'）。
       北京等表底部是 10 分一档的分数段（'390-399'、'370→379'），无法拆成逐分、且都在本科线之下，
       因此遇到首行之后的“区间行”即停止（只保留可精确定位的逐分区）。"""
    table = {}
    top_score = None
    seen_first = False
    with open(path, encoding="utf-8") as f:
        for ln in f:
            m = re.match(r'\|\s*([^|]+?)\s*\|\s*(\d+)\s*\|\s*(\d+)\s*\|', ln)
            if not m:
                continue
            cell, cum = m.group(1).strip(), int(m.group(3))
            lead = re.match(r'(\d+)', cell)
            if not lead:
                continue
            score = int(lead.group(1))
            is_range = re.search(r'\d+\s*[-–—→]\s*\d+', cell) is not None
            if not seen_first:  # 首行即“最高分及以上”合并段
                top_score = score; table[score] = cum; seen_first = True; continue
            if is_range:  # 底部分数段开始，停止
                break
            if 100 <= score <= 750:
                table[score] = cum
    return table, top_score

def parse_like_html(path):
    """youkee 转载省考试院数据的 <td> 表格。"""
    with open(path, encoding="utf-8") as f:
        raw = f.read()
    cells = []
    for m in re.finditer(r'<td[^>]*>(.*?)</td>', raw, flags=re.S):
        cells.append(html.unescape(re.sub(r'<[^>]+>', '', m.group(1))).strip())
    table = {}; top_score = None; prev = None
    for a, b, c in zip(cells[0::3], cells[1::3], cells[2::3]):
        rng = re.match(r'(\d+)\s*-\s*(\d+)$', a)
        if rng:
            top_score = int(rng.group(1)); table[top_score] = int(c); prev = top_score; continue
        if not (a.isdigit() and c.isdigit()):
            continue
        score, cum = int(a), int(c)
        if prev is not None and score != prev - 1:
            continue
        table[score] = cum; prev = score
        if score == 100:
            break
    return table, top_score

PARSERS = {"eol_md": parse_eol_md, "like_html": parse_like_html}

# ---------- 数据源登记 ----------
MANIFEST = [
    dict(prov="河南", year="2024", cat="理科", file="henan2024_like_raw.html", fmt="like_html",
         batch={"本科一批": 511, "本科二批": 396, "高职专科": 200},
         source="河南省教育考试院《2024年河南省普通高招分数段统计表（理科）》（经中国教育在线/阳光高考等公布）",
         note="含政策性照顾分；累计人数=该分数及以上考生数，即该分数最低位次。",
         checks={600: 23638, 511: 130195, 100: 573517}),
    dict(prov="河南", year="2024", cat="文科", file="henan2024_wenke_raw.md", fmt="eol_md",
         batch={"本科一批": 521, "本科二批": 428, "高职专科": 185},
         source="河南省教育考试院《2024年河南省普通高招分数段统计表（文科）》（经中国教育在线公布）",
         note="含政策性照顾分；累计人数=该分数及以上考生数，即该分数最低位次。",
         checks={600: 1985, 521: 25688, 100: 358962}),
    dict(prov="河南", year="2025", cat="物理类", file="henan2025_wuli_raw.md", fmt="eol_md",
         batch={"特殊类型资格线": 535, "本科批": 427},
         source="河南省教育考试院《2025年河南省普通高招分数段统计表（物理类）》（经中国教育在线公布）",
         note="新高考首选物理；累计人数=该分数及以上考生数，即该分数最低位次。",
         checks={600: 45887, 427: 348358, 100: 555040}),
    dict(prov="河南", year="2025", cat="历史类", file="henan2025_lishi_raw.md", fmt="eol_md",
         batch={"特殊类型资格线": 552, "本科批": 471},
         source="河南省教育考试院《2025年河南省普通高招分数段统计表（历史类）》（经中国教育在线公布）",
         note="新高考首选历史；累计人数=该分数及以上考生数，即该分数最低位次。",
         checks={600: 6178, 471: 90174, 100: 352175}),
    dict(prov="北京", year="2024", cat="综合", file="beijing2024_raw.md", fmt="eol_md",
         batch={"特殊类型资格线": 523, "本科批": 434},
         source="北京教育考试院《2024年北京市高考考生分数分布》（经中国教育在线公布）",
         note="不分文理（3+3）；含全国性照顾加分；累计人数=该分数及以上考生数。原表 400 分以下为 10 分一档，本表只收录可精确定位的逐分区（≥400）。",
         checks={600: 10787, 434: 44923, 400: 49230}),
    dict(prov="北京", year="2025", cat="综合", file="beijing2025_raw.md", fmt="eol_md",
         batch={"本科批": 430},
         source="北京教育考试院《2025年北京市高考考生分数分布》（经中国教育在线公布）",
         note="不分文理（3+3）；含全国性照顾加分；累计人数=该分数及以上考生数。原表 380 分以下为 10 分一档，本表只收录逐分区（≥380）。",
         checks={600: 11883, 430: 53994, 380: 60485}),
    dict(prov="北京", year="2026", cat="综合", file="beijing2026_raw.md", fmt="eol_md",
         batch={"本科批": 429},
         source="北京教育考试院《2026年北京市高考考生分数分布》（经中国教育在线公布）",
         note="不分文理（3+3）；含全国性照顾加分；累计人数=该分数及以上考生数。原表 380 分以下为 10 分一档，本表只收录逐分区（≥380）。",
         checks={600: 12682, 429: 59457, 380: 65892}),
]

# ---------- 解析 + 校验 + 组装 ----------
DATA = {}
for src in MANIFEST:
    table, top = PARSERS[src["fmt"]](os.path.join(RAW, src["file"]))
    scores = sorted(table.keys(), reverse=True)
    last = 0
    for s in scores:
        if table[s] < last:
            raise SystemExit(f"{src['prov']}{src['year']}{src['cat']}: 累计非单调 at {s}")
        last = table[s]
    for score, expect in src["checks"].items():
        got = table.get(score)
        if got != expect:
            raise SystemExit(f"{src['prov']}{src['year']}{src['cat']}: {score} 分应={expect} 实际={got}")
    top_score = top if top else max(scores)
    node = DATA.setdefault(src["prov"], {}).setdefault(src["year"], {"source": src["source"], "note": src["note"], "科类": {}})
    node["科类"][src["cat"]] = {
        "topScore": top_score, "topRank": table[top_score],
        "batch": src["batch"],
        "table": {str(k): v for k, v in table.items()},
    }
    print(f"[OK] {src['prov']}{src['year']}{src['cat']}: {len(table)} 点, {min(scores)}-{max(scores)}, 总人数≈{max(table.values())}")

# ---------- 全国元数据（框架层） ----------
# 分组决定科类：zh=3+3综合；xw3=2021新高考(物/历)；xw4=2024新高考(物/历)；xw5=2025新高考(24文理/25、26物历)
GROUPS = {
    "zh":  ["北京", "天津", "上海", "山东", "海南", "浙江"],
    "xw3": ["河北", "辽宁", "江苏", "福建", "湖北", "湖南", "广东", "重庆"],
    "xw4": ["黑龙江", "吉林", "甘肃", "安徽", "江西", "贵州", "广西"],
    "xw5": ["山西", "内蒙古", "河南", "四川", "云南", "陕西", "青海", "宁夏", "新疆", "西藏"],
}
PROV_ORDER = ["北京", "天津", "河北", "山西", "内蒙古", "辽宁", "吉林", "黑龙江", "上海", "江苏",
              "浙江", "安徽", "福建", "江西", "山东", "河南", "湖北", "湖南", "广东", "广西",
              "海南", "重庆", "四川", "贵州", "云南", "西藏", "陕西", "甘肃", "青海", "宁夏", "新疆"]
prov_group = {p: g for g, ps in GROUPS.items() for p in ps}
assert len(prov_group) == 31, f"省份分组应为31，实际 {len(prov_group)}"
for p in PROV_ORDER:
    assert p in prov_group, f"{p} 未分组"

META = {"years": ["2026", "2025", "2024"], "provinces": PROV_ORDER, "group": prov_group}

# ---------- 写出 ----------
with open(os.path.join(DATADIR, "data.json"), "w", encoding="utf-8") as f:
    json.dump(DATA, f, ensure_ascii=False, separators=(",", ":"))
with open(os.path.join(ROOT, "data.js"), "w", encoding="utf-8") as f:
    f.write("// 真实一分一段数据（只含已录入）。由 scripts/build_data.py 从省考试院公布数据生成，勿手改。\n")
    f.write("window.GK_DATA = "); json.dump(DATA, f, ensure_ascii=False, separators=(",", ":")); f.write(";\n")
with open(os.path.join(ROOT, "meta.js"), "w", encoding="utf-8") as f:
    f.write("// 全国省份/年份/科类框架（含未录入省份）。由 scripts/build_data.py 生成，勿手改。\n")
    f.write("window.GK_META = "); json.dump(META, f, ensure_ascii=False, separators=(",", ":")); f.write(";\n")

covered = sum(len(y["科类"]) for prov in DATA.values() for y in prov.values())
print(f"已录入真实表 {covered} 张；框架覆盖 {len(PROV_ORDER)} 省 × {len(META['years'])} 年。")
