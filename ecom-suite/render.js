#!/usr/bin/env node
/* render.js — 命令行入口（供 Skill / 脚本调用）
 * 命令：
 *   node render.js templates
 *   node render.js generate --image <path|url> --title "..." --points "a;b;c" [--platform tb|jd|pdd|dy]
 *                           [--template main|promo] [--promo "..."] [--price 129] [--strike 199]
 *                           [--deal "..."] [--spec-file params.txt] [--trust-file service.txt]
 *                           [--crowd "..."] [--scene "..."] [--out <dir>]
 *   node render.js lock --image <path> [--tolerance 60] [--out <dir>]
 *   node render.js stitch --in a.png,b.png --out long.png
 *   node render.js sample --out sample.png   生成示例产品图
 */
const core = require("./core.js");
const fs = require("fs");
const path = require("path");

function argv() {
  const args = process.argv.slice(2), m = { _: [] };
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith("--")) m[args[i].slice(2)] = args[i + 1] ?? "", i++;
    else m._.push(args[i]);
  }
  return m;
}
(async () => {
  const a = argv();
  const cmd = a._[0] || "help";
  if (cmd === "templates") {
    console.log(JSON.stringify({
      templates: core.TEMPLATE_LIBRARY.map(t => ({ id: t.id, name: t.name, layers: t.layers.length })),
      platforms: core.PLATFORMS,
    }, null, 2));
  } else if (cmd === "sample") {
    const c = core.cv(800, 800), x = c.getContext("2d");
    const g = x.createLinearGradient(0, 0, 0, 800);
    g.addColorStop(0, "#F6F0E7"); g.addColorStop(1, "#EAE0D2");
    x.fillStyle = g; x.fillRect(0, 0, 800, 800);
    const bg = x.createLinearGradient(330, 0, 470, 0);
    bg.addColorStop(0, "#6B4318"); bg.addColorStop(.5, "#9A6524"); bg.addColorStop(1, "#5C3A12");
    x.fillStyle = bg; x.fillRect(330, 300, 140, 370);
    x.fillStyle = "#1E2126"; x.fillRect(362, 238, 76, 72);
    console.log(core.savePNG(c, a.out || "sample-product.png"));
  } else if (cmd === "generate") {
    if (!a.image && !a["image-path"]) { console.error("缺少 --image"); process.exit(1); }
    const imgSrc = a.image || a["image-path"];
    const img = await core.loadImageAny(imgSrc);
    const P = core.PLATFORMS[a.platform || "tb"];
    const readLines = f => (f && fs.existsSync(f)) ? fs.readFileSync(f, "utf8") : (f || "");
    const o = {
      productName: a.name || path.basename(imgSrc).replace(/\.[^.]+$/, ""),
      title: a.title || "",
      points: (a.points ? a.points.split(/[;；]/) : []).map(s => s.trim()).filter(Boolean),
      promo: a.promo || "", price: a.price || "", strike: a.strike || "", deal: a.deal || "",
      spec: readLines(a["spec-file"]), trust: readLines(a["trust-file"]),
      crowd: a.crowd || "", scene: a.scene || "",
    };
    if (!o.title) { console.error("缺少 --title"); process.exit(1); }
    const ai = (a["ai-url"] || a.ai_url) ? { url: a["ai-url"] || a.ai_url, key: a["ai-key"] || a.ai_key || "", model: a["ai-model"] || a.ai_model || "" } : null;
    const suite = await core.buildSuite(img, o, P, a.template || "main", ai);
    const out = [];
    for (const it of [...suite.mains, ...suite.details]) {
      const size = it.c.width + "×" + it.c.height;
      const fn = core.safeName(`${it.n} · ${P.name}-${size}.png`);
      out.push(core.saveBytes(it.c, path.join(a.out || ".", fn), P.maxKB));
    }
    console.log(JSON.stringify({ generated: out.length, platform: P.name, kb_limit: P.maxKB || null, files: out }, null, 2));
  } else if (cmd === "lock") {
    const img = await core.loadImageAny(a.image || a["image-path"]);
    const cut = core.lockSubject(img, +(a.tolerance || 60));
    const layers = core.analyzeLayers(cut);
    const cutPath = core.savePNG(cut, path.join(a.out || ".", "subject-cutout.png"));
    console.log(JSON.stringify({ cutout: cutPath, layers }, null, 2));
  } else if (cmd === "stitch") {
    const list = [];
    for (const f of (a.in || "").split(",").filter(Boolean)) {
      list.push(await core.loadImageAny(f.trim()));
    }
    const long = core.stitchCanvases(list);
    console.log(core.savePNG(long, a.out || "detail-long.png"));
  } else {
    console.log("用法见文件头注释：templates / generate / lock / stitch / sample");
  }
})().catch(e => { console.error("ERROR:", e.message); process.exit(1); });
