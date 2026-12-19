/* core.js — 电商成图核心（Node 版 · 与前端 index.html V3.2 同步）
 * PLATFORMS / TEMPLATE_LIBRARY 由前端源码机械提取，三端（画布 / MCP / 脚本）共用同一份定义；
 * 渲染器为同一套图层原语的 Node 移植（@napi-rs/canvas）。
 * V1.0 同步内容：五平台注册表（含 TikTok Shop）、pure-white 纯白合规图、
 * noTextFirst（TK 主图禁文字）、AI 背景管线（getAiBkg，AI 只出画面禁文字）、
 * 抖音 3:4 变体（mk34）、平台体积上限自动降质（exportBuffer）、统一命名规范。
 */
const { createCanvas, GlobalFonts, loadImage } = require("@napi-rs/canvas");
const fs = require("fs");
const path = require("path");

/* ---------- 字体注册（CJK） ---------- */
function findCJKFont() {
  const candidates = [
    "/usr/share/fonts/truetype/wqy/wqy-microhei.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc",
  ];
  for (const c of candidates) if (fs.existsSync(c)) return c;
  const walk = (d, depth) => {
    if (depth > 4) return null;
    let ents;
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return null; }
    for (const e of ents) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { const r = walk(p, depth + 1); if (r) return r; }
      else if (/\.(ttf|otf|ttc)$/i.test(e.name) && /cjk|wqy|han|hei|song|kai|ming/i.test(e.name)) return p;
    }
    return null;
  };
  return walk("/usr/share/fonts", 0);
}
const fontPath = findCJKFont();
if (fontPath) {
  try { GlobalFonts.registerFromPath(fontPath, "EcomCJK"); } catch (e) { console.error("font register failed:", e.message); }
}
const FONT = (fontPath ? "EcomCJK, " : "") + '"Microsoft YaHei", SimHei, "PingFang SC", sans-serif';

/* ---------- 平台规格（与前端 PLATFORMS 注册表逐字同步） ---------- */
const PLATFORMS={
  tb:{name:"淘宝/天猫",main:800,detail:750,mainMin:800,mainCount:5,maxKB:3072,
      white:{req:true,slot:5},ratio34:false,detailMaxH:1500,
      note:"主图 800×800（1:1）· 共 5 张，第 5 张纯白底图（38K~300KB）· 详情宽 750px，单张高 ≤1500px"},
  jd:{name:"京东",main:800,detail:790,mainMin:800,mainCount:5,maxKB:3072,
      white:{req:false},ratio34:false,detailMaxH:1500,
      note:"主图 800×800（1:1）· 详情宽 790px · 场景图建议 1500×790"},
  pdd:{name:"拼多多",main:750,detail:750,mainMin:480,mainCount:10,maxKB:1024,
      white:{req:true,slot:1},ratio34:false,detailMaxH:1500,
      note:"主图 ≥480×480（推荐 750×750，1:1）· 轮播 ≤10 张、单张 ≤1MB · 白底图严审：纯白无阴影杂色 · 详情宽 480~1200px"},
  dy:{name:"抖音商城",main:800,detail:750,mainMin:600,mainCount:9,maxKB:3072,
      white:{req:true,slot:1},ratio34:true,detailMaxH:2000,
      note:"主图 1:1 或 3:4，≥600px（建议 800×800）· 白底图主体占比不足将限流 · 详情单张 ≤2000px，宽 750px"},
  tk:{name:"TikTok Shop",main:1000,detail:800,mainMin:600,mainCount:9,maxKB:5120,
      white:{req:true,slot:1},noTextFirst:true,ratio34:false,detailMaxH:2000,
      note:"首图禁任何文字/水印/促销贴片（纯白或中性底）· 1:1，≥600px（建议 1000×1000）· ≤9 张、单张 ≤5MB · 5 张图达 Good 流量档"}
};

/* ---------- 模板图层定义（与前端共用同一份 JSON · 含 pure-white 合规图） ---------- */
const TEMPLATE_LIBRARY=[
{
  id:"main-white",
  name:"A · 白底极简",
  aspect:"1:1",
  size:"main",
  background:[
    {type:"rect",x:0,y:0,w:1,h:1,fill:"#FFFFFF"},
    {type:"rect",x:0,y:.30,w:1,h:.004,fill:"hsl({{h}},50%,96%)"}
  ],
  layers:[
    {type:"image",cx:.5,cy:.40,maxW:.62,maxH:.46,shadow:true},
    {type:"text",var:"title",x:.5,y:.685,size:.065,weight:"800",color:"#15191E",align:"center",maxW:.82,maxLines:2,lineH:.08},
    {type:"chips",var:"points",max:3,cy:.835,style:"light",size:.031},
    {type:"pill",var:"promo",x:0,y:.0675,padX:.045,h:.0675,size:.0325,align:"left",radius:0,fill:"#FF5000",color:"#FFFFFF",weight:"700"}
  ]
},
{
  id:"main-poster",
  name:"B · 渐变海报",
  aspect:"1:1",
  size:"main",
  background:[
    {type:"grad",x:0,y:0,x2:.3,y2:1,from:"hsl({{h}},{{s}}%,42%)",to:"hsl({{h}},{{s2}}%,20%)"},
    {type:"circle",cx:.86,cy:.18,r:.30,fill:"rgba(255,255,255,.07)"},
    {type:"circle",cx:.10,cy:.88,r:.22,fill:"rgba(255,255,255,.07)"}
  ],
  layers:[
    {type:"text",var:"title",x:.07,y:.16,size:.0775,weight:"800",color:"#FFFFFF",align:"left",maxW:.86,maxLines:2,lineH:.095},
    {type:"pill",var:"promo",x:.07,flow:true,gap:0,padX:.05,h:.0625,size:.0325,align:"left",fill:"#FFFFFF",color:"hsl({{h}},{{s}}%,35%)",weight:"700"},
    {type:"image",cx:.5,cy:.64,maxW:.58,maxH:.40,shadow:true},
    {type:"chips",var:"points",max:3,cy:.905,style:"dark",size:.031}
  ]
},
{
  id:"main-split",
  name:"C · 左右卖点",
  aspect:"1:1",
  size:"main",
  background:[
    {type:"rect",x:0,y:0,w:1,h:1,fill:"#FFFFFF"},
    {type:"rect",x:0,y:0,w:.55,h:1,fill:"hsl({{h}},55%,94%)"}
  ],
  layers:[
    {type:"image",cx:.275,cy:.5,maxW:.40,maxH:.62,shadow:true},
    {type:"pill",var:"promo",align:"right",x:.955,y:.05,padX:.04,h:.055,size:.0275,fill:"#FF5000",color:"#FFFFFF",weight:"700"},
    {type:"text",var:"title",x:.605,y:.175,size:.055,weight:"800",color:"#15191E",align:"left",maxW:.34,maxLines:3,lineH:.07},
    {type:"checklist",var:"points",max:3,x:.605,flow:true,gap:.0325,font:.034,color:"#3D434B",dot:"#FF5000",maxW:.34,textX:.0525,maxLines:2}
  ]
},
{
  id:"pure-white",
  name:"W · 纯白合规图",
  aspect:"1:1",
  size:"main",
  background:[{type:"rect",x:0,y:0,w:1,h:1,fill:"#FFFFFF"}],
  layers:[{type:"image",cx:.5,cy:.5,maxW:.62,maxH:.62}]
}];
function findTpl(id){return TEMPLATE_LIBRARY.find(t=>t.id===id)}

/* ---------- 基础绘制工具 ---------- */
const cv = (w, h) => createCanvas(Math.max(1, w | 0), Math.max(1, h | 0));
function rr(x, px, py, w, h, r) {
  x.beginPath(); x.moveTo(px + r, py);
  x.arcTo(px + w, py, px + w, py + h, r); x.arcTo(px + w, py + h, px, py + h, r);
  x.arcTo(px, py + h, px, py, r); x.arcTo(px, py, px + w, py, r); x.closePath();
}
function wrapText(x, text, maxW) {
  const chars = [...String(text)], lines = []; let cur = "";
  for (const ch of chars) {
    if (x.measureText(cur + ch).width > maxW && cur) { lines.push(cur); cur = ch; } else cur += ch;
  }
  if (cur) lines.push(cur); return lines;
}
function fitDraw(x, img, cx2, cy2, maxW, maxH, shadow) {
  const r = img.width / img.height; let w = maxW, h = w / r;
  if (h > maxH) { h = maxH; w = h * r; }
  const px = cx2 - w / 2, py = cy2 - h / 2;
  x.save();
  if (shadow) { x.shadowColor = "rgba(0,0,0,.30)"; x.shadowBlur = maxW * .07; x.shadowOffsetY = 12; }
  x.drawImage(img, px, py, w, h); x.restore();
  return { x: px, y: py, w, h };
}
function chipRow(x, texts, cy2, W, style) {
  x.font = `600 ${25 / 800 * W}px ${FONT}`;
  const pad = 16 / 800 * W, gap = 12 / 800 * W, h = 46 / 800 * W, fs = 25 / 800 * W;
  const ws = texts.map(t => x.measureText(t).width + pad * 2);
  const total = ws.reduce((a, b) => a + b, 0) + gap * (texts.length - 1);
  let cx2 = (W - total) / 2;
  texts.forEach((t, i) => {
    rr(x, cx2, cy2 - h / 2, ws[i], h, h / 2);
    if (style === "dark") { x.fillStyle = "rgba(255,255,255,.94)"; x.fill(); x.fillStyle = "#B33B00"; }
    else { x.fillStyle = "#FFF1EA"; x.fill(); x.strokeStyle = "#FFB98F"; x.lineWidth = 1.6; x.stroke(); x.fillStyle = "#D84600"; }
    x.textAlign = "center"; x.textBaseline = "middle";
    x.fillText(t, cx2 + ws[i] / 2, cy2 + 1);
    x.textAlign = "left"; x.textBaseline = "alphabetic";
    cx2 += ws[i] + gap;
  });
}
function rgb2hsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  let h = 0, s = 0;
  if (mx !== mn) {
    const d = mx - mn;
    s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn);
    h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60;
  }
  return [h, s * 100, l * 100];
}
function dominantHue(img) {
  const c = cv(48, 48), x = c.getContext("2d");
  x.drawImage(img, 0, 0, 48, 48);
  const d = x.getImageData(0, 0, 48, 48).data;
  let best = null, bs = -1;
  for (let i = 0; i < 48 * 48; i++) {
    const [h, s, l] = rgb2hsl(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
    const score = (s / 100) * (1 - Math.abs(l - 55) / 70);
    if (score > bs) { bs = score; best = [h, s, l]; }
  }
  if (!best || bs < .18) return [20, 82, 50];
  return [best[0], Math.min(85, Math.max(45, best[1])), Math.min(60, Math.max(30, best[2]))];
}
const hsl = (h, s, l, a = 1) => `hsla(${h.toFixed(0)},${s}%,${l}%,${a})`;
function safeName(t) {
  return String(t).replace(/[\\/:*?"<>|]/g, "-").replace(/\s+$/, "");
}

/* ---------- 图层渲染器（V3.2 · noText 跳过文字层 · grad 支持 AI 背景 bkg） ---------- */
function resolveVars(str, vars) {
  return String(str).replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] !== undefined ? vars[k] : "");
}
function buildVars(o, bkg) {
  const [h, sa] = o.cols[0];
  return { title: o.title, points: o.points, promo: o.promo, bkg: bkg || null,
           h: Math.round(h), s: Math.round(sa), s2: Math.round(sa) + 6 };
}
function renderTemplate(tpl, W, ctx, vars, img, noText) {
  let flowY = 0;
  function layer(L) {
    if (noText && ["text", "chips", "pill", "checklist"].includes(L.type)) return;
    switch (L.type) {
      case "rect": {
        ctx.fillStyle = resolveVars(L.fill, vars);
        rr(ctx, L.x * W, L.y * W, L.w * W, L.h * W, (L.radius || 0) * W); ctx.fill(); break;
      }
      case "circle": {
        if (vars.bkg) break;
        ctx.fillStyle = resolveVars(L.fill, vars);
        ctx.beginPath(); ctx.arc(L.cx * W, L.cy * W, L.r * W, 0, 7); ctx.fill(); break;
      }
      case "grad": {
        if (vars.bkg) {
          ctx.drawImage(vars.bkg, L.x * W, L.y * W, W, W);
          if (!noText) {
            const shade = ctx.createLinearGradient(0, 0, 0, W * .44);
            shade.addColorStop(0, "rgba(0,0,0,.48)");
            shade.addColorStop(1, "rgba(0,0,0,0)");
            ctx.fillStyle = shade;
            ctx.fillRect(0, 0, W, W * .44);
          }
          break;
        }
        const g = ctx.createLinearGradient(L.x * W, L.y * W, L.x2 * W, L.y2 * W);
        g.addColorStop(0, resolveVars(L.from, vars));
        g.addColorStop(1, resolveVars(L.to, vars));
        ctx.fillStyle = g; ctx.fillRect(L.x * W, L.y * W, W, W); break;
      }
      case "image":
        fitDraw(ctx, img, L.cx * W, L.cy * W, L.maxW * W, L.maxH * W, !!L.shadow); break;
      case "text": {
        ctx.font = `${L.weight || "400"} ${L.size * W}px ${FONT}`;
        ctx.fillStyle = resolveVars(L.color, vars);
        ctx.textAlign = L.align || "left";
        const lines = wrapText(ctx, resolveVars("{{" + L.var + "}}", vars), L.maxW * W).slice(0, L.maxLines);
        lines.forEach((l, i) => ctx.fillText(l, L.x * W, L.y * W + i * L.lineH * W));
        flowY = L.y + lines.length * L.lineH;
        ctx.textAlign = "left"; break;
      }
      case "chips":
        chipRow(ctx, (vars[L.var] || []).slice(0, L.max), L.cy * W, W, L.style); break;
      case "checklist": {
        let y = (L.flow ? flowY + (L.gap || 0) : L.y);
        const items = (vars[L.var] || []).slice(0, L.max);
        ctx.font = `600 ${L.font * W}px ${FONT}`;
        ctx.fillStyle = resolveVars(L.color, vars);
        for (const pt of items) {
          const cx2 = L.x * W, cyv = y * W;
          ctx.fillStyle = L.dot; ctx.beginPath(); ctx.arc(cx2 + .01875 * W, cyv - .01125 * W, .01875 * W, 0, 7); ctx.fill();
          ctx.strokeStyle = "#FFFFFF"; ctx.lineWidth = .00425 * W; ctx.lineCap = "round"; ctx.lineJoin = "round";
          ctx.beginPath();
          ctx.moveTo(cx2 + .0106 * W, cyv - .0113 * W); ctx.lineTo(cx2 + .0169 * W, cyv - .005 * W); ctx.lineTo(cx2 + .0275 * W, cyv - .0175 * W);
          ctx.stroke();
          ctx.fillStyle = resolveVars(L.color, vars);
          const wl = wrapText(ctx, pt, L.maxW * W).slice(0, L.maxLines);
          ctx.fillText(wl[0], (L.x + L.textX) * W, cyv);
          y += .0425;
          if (wl[1]) { ctx.fillText(wl[1], (L.x + L.textX) * W, y * W); y += .0425; }
          y += .0325;
        }
        flowY = y; break;
      }
      case "pill": {
        const txt = resolveVars("{{" + L.var + "}}", vars);
        if (!txt) break;
        ctx.font = `${L.weight || "700"} ${L.size * W}px ${FONT}`;
        const tw = ctx.measureText(txt).width, w = tw + 2 * L.padX * W, h = L.h * W;
        let px = L.align === "right" ? L.x * W - w : L.align === "center" ? L.x * W - w / 2 : L.x * W;
        const py = (L.flow ? flowY + (L.gap || 0) : L.y) * W;
        const rad = L.radius !== undefined ? L.radius * W : h / 2;
        rr(ctx, px, py, w, h, rad); ctx.fillStyle = resolveVars(L.fill, vars); ctx.fill();
        ctx.fillStyle = resolveVars(L.color, vars); ctx.textAlign = "center";
        ctx.fillText(txt, px + w / 2, py + h / 2 + L.size * W * .34);
        ctx.textAlign = "left"; break;
      }
    }
  }
  (tpl.background || []).forEach(layer);
  tpl.layers.forEach(layer);
}
function renderMainById(id, img, o, W, noText, bkg) {
  const t = findTpl(id);
  if (!t) throw new Error("unknown template id: " + id);
  const c = cv(W, W), x = c.getContext("2d");
  renderTemplate(t, W, x, buildVars(o, bkg), img, noText);
  return c;
}

/* ---------- AI 生图管线（Node 版 · OpenAI images 兼容 · AI 只出无字背景） ---------- */
async function getAiBkg(o, W, ai) {
  if (ai?.generateBackground) return ai.generateBackground(o, W);
  if (!ai || !ai.url) return null;
  try {
    const u0 = ai.url.replace(/\/+$/, "");
    const u = /\/images\/generations$/.test(u0) ? u0 : u0.replace(/\/v1$/, "") + "/v1/images/generations";
    const r = await fetch(u, { method: "POST",
      headers: Object.assign({ "Content-Type": "application/json" }, ai.key ? { Authorization: "Bearer " + ai.key } : {}),
      body: JSON.stringify({ model: ai.model || "gpt-image-1", size: "1024x1024",
        prompt: "e-commerce product scene background, clean composition, empty center area reserved for product placement, soft studio lighting" + (o.scene ? ", " + o.scene + " theme" : "") + ", strictly forbidden: any text, any letters, any words, any numbers, any typography, any labels, any logos, any watermarks" }) });
    if (!r.ok) return null;
    const j = await r.json();
    const d = j.data && j.data[0] || {};
    const b64 = d.b64_json || (String(d.url || "").startsWith("data:") ? d.url.split(",", 2)[1] : "");
    const im = b64 ? await loadImage(Buffer.from(b64, "base64"))
      : (d.url ? await loadImage(d.url) : null);
    if (!im || !im.width) return null;
    const c = cv(W, W), x = c.getContext("2d");
    const k = Math.max(W / im.width, W / im.height);
    x.drawImage(im, (W - im.width * k) / 2, (W - im.height * k) / 2, im.width * k, im.height * k);
    return c;
  } catch (e) { return null; }
}

/* ---------- 抖音 3:4 变体（边缘取色补底） ---------- */
function mk34(c) {
  const W = c.width, H = Math.round(W * 4 / 3), o = cv(W, H), x = o.getContext("2d");
  const d = c.getContext("2d").getImageData(0, 0, 1, 1).data;
  x.fillStyle = "rgb(" + d[0] + "," + d[1] + "," + d[2] + ")"; x.fillRect(0, 0, W, H);
  x.drawImage(c, 0, (H - W) / 2); return o;
}

/* ---------- 平台体积上限自动降质（maxKB：pdd 1024 · tk 5120） ---------- */
function exportBuffer(c, maxKB) {
  let buf = c.toBuffer("image/png");
  if (maxKB && buf.length > maxKB * 1024) {
    for (let q = .92; q >= .5; q -= .07) {
      try { buf = c.toBuffer("image/jpeg", q); } catch (e) { break; }
      if (buf.length <= maxKB * 1024) break;
    }
  }
  return buf;
}
function saveBytes(canvas, outPath, maxKB) {
  fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
  fs.writeFileSync(outPath, exportBuffer(canvas, maxKB));
  return outPath;
}

/* ---------- 详情页 ---------- */
function parseKV(txt) {
  return String(txt || "").split("\n").map(l => {
    const m = l.replace(/：/g, ":").split(":");
    return [m[0].trim(), m.slice(1).join(":").trim()];
  }).filter(r => r[0] && r[1]);
}
function detailHeader(x, W, h, eyebrow, title) {
  x.fillStyle = hsl(h, 55, 96); x.fillRect(0, 0, W, 210);
  try { x.letterSpacing = "6px"; } catch (e) {}
  x.fillStyle = hsl(h, 80, 72, .9); x.font = `600 22px ${FONT}`; x.fillText(eyebrow, 60, 92);
  try { x.letterSpacing = "0px"; } catch (e) {}
  x.fillStyle = "#15191E"; x.font = `800 54px ${FONT}`; x.fillText(title, 60, 164);
  x.fillStyle = "#FF5000"; x.fillRect(60, 192, 72, 8);
}
function detailCover(img, o) {
  const W = 750, H = 1000, c = cv(W, H), x = c.getContext("2d");
  const [h, s] = o.cols[0];
  const g = x.createLinearGradient(0, 0, W * .4, H);
  g.addColorStop(0, hsl(h, s, 40)); g.addColorStop(1, hsl(h, s + 6, 18));
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.fillStyle = "rgba(255,255,255,.07)";
  x.beginPath(); x.arc(W * .9, H * .12, W * .4, 0, 7); x.fill();
  x.fillStyle = "rgba(255,255,255,.55)"; x.font = `600 22px ${FONT}`; x.fillText("PRODUCT DETAIL", 60, 92);
  x.fillStyle = "#fff"; x.font = `800 66px ${FONT}`;
  wrapText(x, o.title, W - 120).slice(0, 2).forEach((l, i) => x.fillText(l, 60, 168 + i * 80));
  const nl = Math.min(2, wrapText(x, o.title, W - 120).slice(0, 2).length);
  let py = 252 + (nl - 1) * 80;
  if (o.promo) {
    x.font = `700 25px ${FONT}`;
    const w = x.measureText(o.promo).width + 38;
    rr(x, 60, py, w, 48, 24); x.fillStyle = "#fff"; x.fill();
    x.fillStyle = hsl(h, s, 35); x.textAlign = "center"; x.fillText(o.promo, 60 + w / 2, py + 32); x.textAlign = "left";
  }
  fitDraw(x, img, W / 2, H * .66, W * .72, H * .48, true);
  for (let i = 0; i < 3; i++) {
    x.fillStyle = i === 0 ? "rgba(255,255,255,.95)" : "rgba(255,255,255,.35)";
    x.beginPath(); x.arc(W / 2 - 30 + i * 30, H - 52, 6, 0, 7); x.fill();
  }
  return c;
}
function detailPoint(img, o, idx, pt, total) {
  const W = 750, H = 1000, c = cv(W, H), x = c.getContext("2d");
  const [h, s] = o.cols[0];
  x.fillStyle = "#FFFFFF"; x.fillRect(0, 0, W, H);
  x.fillStyle = hsl(h, 55, 96); x.fillRect(0, 0, W, 210);
  x.fillStyle = hsl(h, 80, 72, .9); x.font = `800 190px ${FONT}`;
  x.fillText(String(idx + 1).padStart(2, "0"), 46, 198);
  x.fillStyle = hsl(h, s, 38); x.font = `700 24px ${FONT}`;
  x.fillText(`核心卖点 · ${idx + 1}/${total}`, 60, 90);
  x.fillStyle = "#15191E"; x.font = `800 54px ${FONT}`;
  const tl = wrapText(x, pt, W - 140).slice(0, 2);
  tl.forEach((l, i) => x.fillText(l, 60, 164 + i * 62));
  x.fillStyle = "#FF5000"; x.fillRect(60, tl.length > 1 ? 258 : 232, 72, 8);
  const cs = [o.crowd ? `适合 ${o.crowd}` : "", o.scene ? `用在 ${o.scene}` : ""].filter(Boolean).join(" · ");
  if (cs) { x.fillStyle = "#7A828E"; x.font = `600 24px ${FONT}`; x.fillText(cs, 60, (tl.length > 1 ? 258 : 232) + 44); }
  fitDraw(x, img, W / 2, H * .60, W * .72, H * .42, true);
  x.fillStyle = "#7A828E"; x.font = `400 22px ${FONT}`; x.textAlign = "center";
  x.fillText("— 详情持续下滑查看更多卖点 —", W / 2, H - 64); x.textAlign = "left";
  return c;
}
function detailSpec(img, o) {
  const W = 750, H = 1000, c = cv(W, H), x = c.getContext("2d");
  const [h] = o.cols[0];
  x.fillStyle = "#FFFFFF"; x.fillRect(0, 0, W, H);
  detailHeader(x, W, h, "SPECIFICATION", "产品参数");
  const rows = parseKV(o.spec).slice(0, 7);
  if (!rows.length) {
    x.fillStyle = "#7A828E"; x.font = `600 26px ${FONT}`; x.textAlign = "center";
    x.fillText("未提供产品参数", W / 2, 560); x.textAlign = "left";
  }
  let y = 250;
  rows.forEach((r, i) => {
    if (i % 2 === 0) { x.fillStyle = "#FAFBFC"; x.fillRect(60, y, W - 120, 100); }
    x.fillStyle = "#7A828E"; x.font = `500 26px ${FONT}`; x.fillText(r[0], 90, y + 62);
    x.fillStyle = "#15191E"; x.font = `700 28px ${FONT}`;
    const vl = wrapText(x, r[1], W - 390).slice(0, 2);
    x.fillText(vl[0], 300, y + 63);
    if (vl[1]) x.fillText(vl[1], 300, y + 98);
    y += 100;
  });
  x.fillStyle = "#E8EAEE"; x.fillRect(60, H - 120, W - 120, 2);
  x.fillStyle = "#7A828E"; x.font = `400 22px ${FONT}`; x.textAlign = "center";
  x.fillText("参数以实物为准 · 详情持续下滑查看", W / 2, H - 70); x.textAlign = "left";
  return c;
}
function detailTrust(img, o) {
  const W = 750, H = 1000, c = cv(W, H), x = c.getContext("2d");
  const [h] = o.cols[0];
  x.fillStyle = "#FFFFFF"; x.fillRect(0, 0, W, H);
  detailHeader(x, W, h, "TRUST & SERVICE", "放心购买");
  const items = [...String(o.trust || "").split("\n").map(t => t.trim()).filter(Boolean)].slice(0, 4);
  if (!items.length) {
    x.fillStyle = "#7A828E"; x.font = `600 26px ${FONT}`; x.textAlign = "center";
    x.fillText("未提供信任信息", W / 2, 560); x.textAlign = "left";
  }
  let y = 280;
  items.forEach(t => {
    x.fillStyle = hsl(h, 60, 96); rr(x, 60, y, 630, 150, 16); x.fill();
    x.strokeStyle = hsl(h, 60, 86); x.lineWidth = 1.5; x.stroke();
    x.fillStyle = hsl(h, 80, 60, .15); x.beginPath(); x.arc(140, y + 75, 34, 0, 7); x.fill();
    x.strokeStyle = "#FF5000"; x.lineWidth = 6; x.lineCap = "round"; x.lineJoin = "round";
    x.beginPath(); x.moveTo(124, y + 76); x.lineTo(136, y + 88); x.lineTo(158, y + 62); x.stroke();
    x.fillStyle = "#15191E"; x.font = `700 32px ${FONT}`;
    const wl = wrapText(x, t, 440).slice(0, 2);
    x.fillText(wl[0], 210, y + 68);
    if (wl[1]) x.fillText(wl[1], 210, y + 114);
    y += 180;
  });
  x.fillStyle = "#E8EAEE"; x.fillRect(60, H - 120, W - 120, 2);
  x.fillStyle = "#7A828E"; x.font = `400 22px ${FONT}`; x.textAlign = "center";
  x.fillText("服务承诺以平台规则为准", W / 2, H - 70); x.textAlign = "left";
  return c;
}

/* ---------- 大促模板 ---------- */
function priceTag(x, cx2, cy2, o, pal, sc) {
  sc = sc || 1;
  x.font = `800 ${52 * sc}px ${FONT}`;
  const pw = x.measureText("¥" + o.price).width;
  let sw = 0;
  x.font = `500 ${22 * sc}px ${FONT}`;
  if (o.strike) sw = x.measureText("¥" + o.strike).width + 26 * sc;
  x.font = `700 ${24 * sc}px ${FONT}`;
  const dw = o.deal ? x.measureText(o.deal).width + 26 * sc : 0;
  const w = 34 * sc + pw + (sw || 0) + (dw || 0) + 30 * sc, h = 96 * sc, px = cx2 - w / 2;
  rr(x, px, cy2 - h / 2, w, h, 16 * sc); x.fillStyle = pal.gold; x.fill();
  x.fillStyle = pal.deep;
  x.font = `800 ${20 * sc}px ${FONT}`; x.fillText("到手价", px + 20 * sc, cy2 - 22 * sc);
  x.font = `800 ${52 * sc}px ${FONT}`; x.fillText("¥" + o.price, px + 20 * sc, cy2 + 32 * sc);
  let sx = px + 20 * sc + pw + 18 * sc;
  if (o.strike) {
    x.font = `500 ${22 * sc}px ${FONT}`; x.fillStyle = "rgba(0,0,0,.42)";
    x.fillText("¥" + o.strike, sx, cy2 + 24 * sc);
    const stw = x.measureText("¥" + o.strike).width;
    x.strokeStyle = "rgba(0,0,0,.5)"; x.lineWidth = 2.4 * sc;
    x.beginPath(); x.moveTo(sx - 3 * sc, cy2 + 17 * sc); x.lineTo(sx + stw + 3 * sc, cy2 + 17 * sc); x.stroke();
    sx += sw;
  }
  if (o.deal) { x.font = `700 ${24 * sc}px ${FONT}`; x.fillStyle = pal.deep; x.fillText(o.deal, sx, cy2 + 22 * sc); }
}
const PROMO_PAL = [
  { g1: "hsl(4,74%,42%)", g2: "hsl(352,70%,17%)", gold: "#F5C64A", deep: "#7A0E12" },
  { g1: "hsl(263,55%,40%)", g2: "hsl(256,62%,14%)", gold: "#EFC75E", deep: "#221040" },
];
function promoMain(img, o, v, W) {
  const c = cv(W, W), x = c.getContext("2d");
  const pal = PROMO_PAL[v];
  const g = x.createLinearGradient(0, 0, W, W);
  g.addColorStop(0, pal.g1); g.addColorStop(1, pal.g2);
  x.fillStyle = g; x.fillRect(0, 0, W, W);
  x.fillStyle = "rgba(245,198,74,.10)";
  x.beginPath(); x.arc(W * .88, W * .14, W * .26, 0, 7); x.fill();
  x.beginPath(); x.arc(W * .06, W * .9, W * .2, 0, 7); x.fill();
  const camp = o.promo || "限时大促";
  x.font = `800 28px ${FONT}`;
  const cw = x.measureText(camp).width + 44;
  rr(x, 48, 56, cw, 58, 29); x.fillStyle = pal.gold; x.fill();
  x.fillStyle = pal.deep; x.textAlign = "center"; x.fillText(camp, 48 + cw / 2, 93); x.textAlign = "left";
  x.fillStyle = "#fff"; x.font = `800 56px ${FONT}`; x.textAlign = "center";
  wrapText(x, o.title, W * .8).slice(0, 2).forEach((l, i) => x.fillText(l, W / 2, 196 + i * 68));
  x.textAlign = "left";
  fitDraw(x, img, W / 2, W * .5, W * .54, W * .36, true);
  if (o.price) priceTag(x, W / 2, W * .86, o, pal, 1);
  return c;
}
function promoCover(img, o) {
  const W = 750, H = 1000, c = cv(W, H), x = c.getContext("2d");
  const pal = PROMO_PAL[0];
  const g = x.createLinearGradient(0, 0, W * .5, H);
  g.addColorStop(0, pal.g1); g.addColorStop(1, pal.g2);
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.fillStyle = "rgba(245,198,74,.10)";
  x.beginPath(); x.arc(W * .9, H * .1, W * .4, 0, 7); x.fill();
  const camp = o.promo || "限时大促";
  x.font = `800 26px ${FONT}`;
  const cw = x.measureText(camp).width + 44;
  rr(x, 60, 64, cw, 54, 27); x.fillStyle = pal.gold; x.fill();
  x.fillStyle = pal.deep; x.textAlign = "center"; x.fillText(camp, 60 + cw / 2, 99); x.textAlign = "left";
  x.fillStyle = "#fff"; x.font = `800 62px ${FONT}`;
  wrapText(x, o.title, W - 120).slice(0, 2).forEach((l, i) => x.fillText(l, 60, 196 + i * 76));
  fitDraw(x, img, W / 2, H * .46, W * .7, H * .44, true);
  if (o.price) priceTag(x, W / 2, H * .74, o, pal, 1);
  x.textAlign = "center"; x.fillStyle = pal.gold; x.font = `700 30px ${FONT}`;
  x.fillText("—— 大促价 · 全渠道同步 ——", W / 2, H - 90); x.textAlign = "left";
  return c;
}
function promoDeal(o) {
  const W = 750, H = 1000, c = cv(W, H), x = c.getContext("2d");
  x.fillStyle = "#FFFFFF"; x.fillRect(0, 0, W, H);
  const g = x.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, "hsl(4,74%,42%)"); g.addColorStop(1, "hsl(352,70%,22%)");
  x.fillStyle = g; x.fillRect(0, 0, W, 230);
  x.fillStyle = "#fff"; x.font = `800 54px ${FONT}`; x.fillText("优惠一览", 60, 140);
  x.fillStyle = "#F5C64A"; x.fillRect(60, 172, 88, 9);
  x.font = `500 22px ${FONT}`; x.fillStyle = "rgba(255,255,255,.85)";
  x.fillText("大促活动期间 · 以下优惠可叠加", 60, 214);
  const rows = [["到手价", o.price ? "¥" + o.price + (o.strike ? "（划线价 ¥" + o.strike + "）" : "") : ""],
                ["满减优惠", o.deal], ["活动标签", o.promo]].filter(r => r[1]);
  if (!rows.length) {
    x.fillStyle = "#7A828E"; x.font = `600 26px ${FONT}`; x.textAlign = "center";
    x.fillText("未提供促销信息", W / 2, 560); x.textAlign = "left";
  }
  let y = 300;
  rows.forEach(([lab, val]) => {
    x.fillStyle = "#FFF8EE"; rr(x, 60, y, 630, 130, 16); x.fill();
    x.strokeStyle = "#F0DCA8"; x.lineWidth = 1.5; x.stroke();
    x.fillStyle = "#B03020"; rr(x, 92, y + 42, 150, 46, 23); x.fill();
    x.fillStyle = "#fff"; x.font = `700 24px ${FONT}`; x.textAlign = "center";
    x.fillText(lab, 92 + 75, y + 73); x.textAlign = "left";
    x.fillStyle = "#15191E"; x.font = `800 42px ${FONT}`;
    x.fillText(val, 278, y + 82);
    y += 162;
  });
  x.fillStyle = "#F5C64A"; x.fillRect(60, H - 84, 630, 7);
  return c;
}

/* ---------- 主体锁定 / 分层（与前端同算法） ---------- */
function lockSubject(img, tol) {
  tol = tol || 60;
  const MAX = 1000, k = Math.min(1, MAX / Math.max(img.width, img.height));
  const W = Math.round(img.width * k), H = Math.round(img.height * k);
  const c = cv(W, H), x = c.getContext("2d");
  x.drawImage(img, 0, 0, W, H);
  const d = x.getImageData(0, 0, W, H), a = d.data;
  let br = 0, bg = 0, bb = 0, n = 0;
  const acc = i => { br += a[i]; bg += a[i + 1]; bb += a[i + 2]; n++; };
  for (let i = 0; i < W; i++) { acc(i * 4); acc((W * (H - 1) + i) * 4); }
  for (let j = 0; j < H; j++) { acc(j * W * 4); acc((j * W + W - 1) * 4); }
  if (!n) return c;
  br /= n; bg /= n; bb /= n;
  const vis = new Uint8Array(W * H), stack = [];
  const push = idx => {
    if (vis[idx]) return;
    const dr = a[idx * 4] - br, dg = a[idx * 4 + 1] - bg, db = a[idx * 4 + 2] - bb;
    if (Math.sqrt(dr * dr + dg * dg + db * db) < tol) { vis[idx] = 1; stack.push(idx); } else vis[idx] = 2;
  };
  for (let i = 0; i < W; i++) { push(i); push((H - 1) * W + i); }
  for (let j = 0; j < H; j++) { push(j * W); push(j * W + W - 1); }
  while (stack.length) {
    const idx = stack.pop(), i = idx % W, j = (idx - i) / W;
    if (i > 0) push(idx - 1); if (i < W - 1) push(idx + 1);
    if (j > 0) push(idx - W); if (j < H - 1) push(idx + W);
  }
  for (let k2 = 0; k2 < W * H; k2++) if (vis[k2] === 1) a[k2 * 4 + 3] = 0;
  x.putImageData(d, 0, 0);
  return c;
}
function analyzeLayers(cut) {
  const S = Math.min(220, cut.width), k = S / cut.width, H2 = Math.max(1, Math.round(cut.height * k));
  const c = cv(S, H2), x = c.getContext("2d");
  x.drawImage(cut, 0, 0, S, H2);
  const d = x.getImageData(0, 0, S, H2).data;
  const vis = new Uint8Array(S * H2), comps = [];
  for (let i0 = 0; i0 < S * H2; i0++) {
    if (vis[i0] || d[i0 * 4 + 3] < 100) continue;
    let minx = S, maxx = 0, miny = H2, maxy = 0, cnt = 0;
    const st = [i0]; vis[i0] = 1;
    while (st.length) {
      const id = st.pop(); cnt++;
      const ix = id % S, iy = (id - ix) / S;
      if (ix < minx) minx = ix; if (ix > maxx) maxx = ix;
      if (iy < miny) miny = iy; if (iy > maxy) maxy = iy;
      if (ix > 0 && !vis[id - 1] && d[(id - 1) * 4 + 3] >= 100) { vis[id - 1] = 1; st.push(id - 1); }
      if (ix < S - 1 && !vis[id + 1] && d[(id + 1) * 4 + 3] >= 100) { vis[id + 1] = 1; st.push(id + 1); }
      if (iy > 0 && !vis[id - S] && d[(id - S) * 4 + 3] >= 100) { vis[id - S] = 1; st.push(id - S); }
      if (iy < H2 - 1 && !vis[id + S] && d[(id + S) * 4 + 3] >= 100) { vis[id + S] = 1; st.push(id + S); }
    }
    if (cnt > S * H2 * 0.004) comps.push({ minx, maxx, miny, maxy, cnt });
  }
  if (!comps.length) return [{ label: "主体", x: 0, y: 0, w: cut.width, h: cut.height }];
  if (comps.length === 1) {
    const cc = comps[0];
    return [{ label: "主体", x: cc.minx / k, y: cc.miny / k, w: (cc.maxx - cc.minx + 1) / k, h: (cc.maxy - cc.miny + 1) / k }];
  }
  const depth = c2 => {
    let dep = 0;
    for (const o of comps) {
      if (o === c2) continue;
      if (o.minx <= c2.minx + 2 && o.maxx >= c2.maxx - 2 && o.miny <= c2.miny + 2 && o.maxy >= c2.maxy - 2 && o.cnt > c2.cnt) dep++;
    }
    return dep;
  };
  const names = ["主体", "内包装", "外包装", "礼盒"];
  return comps.slice(0, 4).map(cc => {
    const dep = depth(cc), maxd = Math.max(...comps.map(depth));
    return { label: names[Math.min(3, maxd - dep)], x: cc.minx / k, y: cc.miny / k, w: (cc.maxx - cc.minx + 1) / k, h: (cc.maxy - cc.miny + 1) / k };
  });
}

/* ---------- 套装生成（与前端 buildOne/runGenerate 同流程 · async 支持 AI 背景） ---------- */
async function buildSuite(img, o, P, tpl, ai) {
  o = Object.assign({ points: [], promo: "", price: "", strike: "", deal: "", spec: "", trust: "", crowd: "", scene: "", productName: "" }, o);
  o.cols = [dominantHue(img), 0];
  const mains = [], details = [];
  let background = null;
  if (tpl === "promo") {
    mains.push({ n: "红金热烈", c: promoMain(img, o, 0, P.main) });
    mains.push({ n: "紫金高级", c: promoMain(img, o, 1, P.main) });
    details.push({ n: "大促头图", c: promoCover(img, o) });
    details.push({ n: "优惠一览", c: promoDeal(o) });
  } else {
    const nt = !!P.noTextFirst;
    background = await getAiBkg(o, 1024, ai);
    mains.push({ n: "主图A", c: renderMainById("main-white", img, o, P.main, nt) });
    mains.push({ n: "主图B", c: renderMainById("main-poster", img, o, P.main, nt, background) });
    mains.push({ n: "主图C", c: renderMainById("main-split", img, o, P.main, nt) });
    if (P.white && P.white.req) {
      const nm = P.white.slot > 1 ? "白底图·第" + P.white.slot + "张" : "白底首图";
      const it = { n: nm, c: renderMainById("pure-white", img, o, P.main, nt) };
      if (P.white.slot > 1) mains.push(it); else mains.unshift(it);
    }
    if (P.ratio34) mains.slice().forEach(it => mains.push({ n: it.n + "·3:4", c: mk34(it.c) }));
    details.push({ n: "详情头图", c: detailCover(img, o) });
  }
  const cap = tpl === "promo" ? 4 : 5;
  o.points.slice(0, cap).forEach((pt, i) =>
    details.push({ n: "卖点" + String(i + 1).padStart(2, "0"), c: detailPoint(img, o, i, pt, Math.min(cap, o.points.length)) }));
  details.push({ n: "产品参数", c: detailSpec(img, o) });
  details.push({ n: "信任模块", c: detailTrust(img, o) });
  /* 统一命名：产品名 · 主图N / 详情图N（与前端 caption 一致） */
  const pre = o.productName ? o.productName + " · " : "";
  mains.forEach((it, i) => it.n = pre + "主图" + (i + 1));
  details.forEach((it, i) => it.n = pre + "详情图" + (i + 1));
  return { mains, details, background };
}
function stitchCanvases(list) {
  const W = list[0].width;
  const H = list.reduce((a, c) => a + c.height, 0);
  const c = cv(W, H), x = c.getContext("2d");
  let y = 0;
  for (const d of list) { x.drawImage(d, 0, y); y += d.height; }
  return c;
}
async function loadImageAny(src) {
  return loadImage(src);   // 本地路径 / URL / base64 dataURL / Buffer
}
function savePNG(canvas, outPath) {
  fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
  fs.writeFileSync(outPath, canvas.toBuffer("image/png"));
  return outPath;
}

module.exports = {
  PLATFORMS, TEMPLATE_LIBRARY, FONT,
  renderMainById, buildSuite, lockSubject, analyzeLayers, stitchCanvases,
  loadImageAny, savePNG, saveBytes, exportBuffer, mk34, getAiBkg, safeName,
  cv, loadImage,
};
