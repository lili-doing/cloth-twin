#!/usr/bin/env python3
"""把 manifest + 预览图打包成一个双击即开的单文件 HTML（零依赖、零服务器、零联网）。"""
import base64
import json
import os

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(BASE, "assets")
PREVIEWS = os.path.join(BASE, "previews")
OUT = os.path.join(BASE, "总览-双击打开.html")

manifest = json.load(open(os.path.join(ASSETS, "manifest.json"), encoding="utf-8"))

ROUTES = {
    "A": ("A · Ready Player Me", "在线捏脸 → 导出 GLB", "半写实卡通", "成品在你自己 RPM 账号里；本机只有官方灰模模板", "#5b9dff"),
    "B": ("B · 写实扫描", "摄影测量扫描真人 → GLB", "照片级写实", "Sketchfab 需 OAuth 才能下载；已用 three.js 官方真人扫描头代表", "#e06666"),
    "C": ("C · MakeHuman", "开源参数化捏人 → 本地导出 GLB", "半写实白模", "CC0 授权最干净，体型/脸型可调；本机由 base.obj 转换而来", "#6fcf97"),
    "D": ("D · AI 文/图生 3D", "文字或照片 → AI 生成模型", "视工具而定", "HuggingFace 超时 + 在线工具需账号付费，本次未产出", "#9aa0a6"),
    "E": ("E · 现成模型库", "three.js / Khronos 等公开 GLB 直接下载", "卡通~写实不等", "本次产出最多，作为风格与写实度对照组", "#f2c94c"),
}

def route_key(route):
    return route.strip()[0] if route else "E"

def stars(n):
    return "★" * n + "☆" * (5 - n)

def b64png(name):
    p = os.path.join(PREVIEWS, name + ".png")
    if not os.path.exists(p):
        return ""
    return "data:image/png;base64," + base64.b64encode(open(p, "rb").read()).decode()

html = []
html.append("""<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>角色资产测试场 · 总览</title>
<style>
:root{--bg:#0e1116;--panel:#171c24;--panel2:#1f2530;--line:#2b323d;--txt:#e8edf4;--muted:#98a2b3}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--txt);font-family:-apple-system,"Segoe UI","Microsoft YaHei",sans-serif;line-height:1.6}
.wrap{max-width:1240px;margin:0 auto;padding:32px 24px 64px}
h1{font-size:24px;margin:0 0 8px;font-weight:600}
.lead{color:var(--muted);font-size:14px;margin:0 0 24px}
.notice{background:#1a2633;border:1px solid #2f4a6b;border-left:3px solid #5b9dff;border-radius:8px;padding:14px 18px;font-size:13px;margin-bottom:32px}
.notice b{color:#8fc0ff}
h2{font-size:17px;margin:36px 0 14px;font-weight:600;padding-bottom:8px;border-bottom:1px solid var(--line)}
.routes{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}
.route{background:var(--panel);border:1px solid var(--line);border-top:3px solid var(--line);border-radius:10px;padding:14px 16px}
.route .rk{font-size:13px;font-weight:600;margin-bottom:4px}
.route .rd{font-size:12px;color:var(--txt);margin-bottom:6px}
.route .rw{font-size:12px;color:var(--muted)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(360px,1fr));gap:16px}
.card{background:var(--panel);border:1px solid var(--line);border-radius:12px;overflow:hidden;display:flex;flex-direction:column}
.card .img{width:100%;background:#0a0d12;display:block}
.card .body{padding:16px}
.badge{display:inline-block;font-size:11px;font-weight:600;padding:3px 9px;border-radius:20px;color:#0a0d12;margin-bottom:8px}
.cname{font-size:15px;font-weight:600;margin:0 0 6px}
.stars{color:#ffc45b;font-size:13px;margin-left:8px}
.meta{font-size:12px;color:var(--muted);margin:2px 0}
.meta b{color:#c7d0dc;font-weight:500}
.hl{font-size:12px;color:#cdd6e2;background:var(--panel2);border-radius:6px;padding:8px 10px;margin-top:10px}
.tags{margin-top:10px}
.tag{display:inline-block;font-size:10px;color:var(--muted);border:1px solid var(--line);border-radius:5px;padding:1px 6px;margin:3px 4px 0 0}
.routebar{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.notep{font-size:12px;color:var(--muted);background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:12px 16px;margin-top:10px}
code{background:var(--panel2);padding:2px 6px;border-radius:4px;font-size:12px;color:#9fd0ff}
</style></head><body><div class="wrap">
<h1>角色资产测试场</h1>
<p class="lead">独立于 ClothTwin · 10 个不同体系的现成角色 · 用来对比"哪个效果好"</p>
<div class="notice">
<b>先说清楚一件事：</b>这些角色不是现场"建模"出来的，而是从各处拿到的<b>现成成品资产</b>。
每个角色下面都标了它走的是哪条获取路线（A/B/C/D/E）。路线说明见下方"五条路线"表格。
本页<b>双击即可打开</b>，不需要服务器、不需要联网。
</div>
<h2>五条获取路线 · 对应关系速查</h2>
<div class="routes">""")

for k, (name, how, style, note, color) in ROUTES.items():
    html.append(f'<div class="route" style="border-top-color:{color}">'
                f'<div class="rk" style="color:{color}">{name}</div>'
                f'<div class="rd">{how}</div>'
                f'<div class="rw">风格：{style}<br>{note}</div></div>')
html.append("</div>")

html.append('<h2>10 个角色 · 每个对应哪条路线</h2><div class="grid">')
for ch in manifest["characters"]:
    rk = route_key(ch["route"])
    rname, rh, rstyle, rnote, color = ROUTES.get(rk, ROUTES["E"])
    img = b64png(ch["id"])
    tags = "".join(f'<span class="tag">{t}</span>' for t in ch.get("tags", []))
    html.append(f'<div class="card">')
    if img:
        html.append(f'<img class="img" src="{img}" alt="{ch["name"]}">')
    html.append(f'<div class="body">'
                f'<span class="badge" style="background:{color}">{ch["route"]}</span>'
                f'<div class="cname">{ch["name"]}<span class="stars">{stars(ch["realism"])}</span></div>'
                f'<div class="meta"><b>来源</b>：{ch["origin"]}</div>'
                f'<div class="meta"><b>授权</b>：{ch["license"]}</div>'
                f'<div class="meta"><b>形态</b>：{ch["style"]}</div>'
                f'<div class="hl">{ch["highlight"]}</div>'
                f'<div class="tags">{tags}</div>'
                f'</div></div>')
html.append("</div>")

html.append("""
<h2>为什么没有 D / CC5 / Daz / 正版 MetaHuman？</h2>
<div class="notep">
<b>D · AI 生 3D</b>：HuggingFace 本机超时，Tripo/Meshy 等在线工具需要注册账号和付费额度，本次没有产出资产。<br>
<b>CC5 / Daz3D / 正版 MetaHuman</b>：都是闭源商业资产、绑定各自的软件与引擎（UE / CC 软件），
本机没有这些软件，也不允许自由分发成品 GLB，所以本次不产出。
若你有授权，在这类机器上导出 GLB 放进 <code>assets/</code>，再把条目加进 <code>assets/manifest.json</code> 即可。
</div>
<h2>想要能旋转的 3D 查看器？</h2>
<div class="notep">双击 <code>启动查看器.bat</code>（它会先起本地服务器、再打开浏览器）。
查看器里可以旋转、切换角色、调灯光。若 bat 窗口提示端口占用或浏览器未自动打开，手动访问
<code>http://localhost:8899/</code>。注意：直接双击 index.html 会因浏览器安全限制读不到本地文件。</div>
</div></body></html>""")

with open(OUT, "w", encoding="utf-8") as f:
    f.write("\n".join(html))

print(f"生成: {OUT}")
print(f"大小: {os.path.getsize(OUT):,} bytes ({os.path.getsize(OUT)/1024/1024:.2f} MB)")
print(f"角色: {len(manifest['characters'])} 个")
