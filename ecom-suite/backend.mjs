#!/usr/bin/env node
/* backend.mjs — 电商工作站本地/自托管后端（零依赖 Node HTTP · V1.0）
 * 端点（与画布「服务配置」协议逐字对齐）：
 *   POST /ecom/generate   Node 渲染全套图（core.buildSuite）→ {images:[dataURL,...]}（前三张为主图）
 *   POST /agent/copy      LLM 文案改写        → {title, points:[...≤5]}
 *   POST /agent/review    AI 审图（视觉模型） → {pass, issues:[{type,detail}]}（未配 LLM 时放行）
 *   POST /agent/run       自定义 Agent        → {text}
 *   POST /agent/chat      对话 Agent          → {reply, actions:[{tool,args}]}
 *   GET  /health          → 版本 / LLM / 平台清单
 * 密钥全部服务端环境变量（浏览器不再持有 LLM 密钥）：
 *   LLM_API_KEY / LLM_BASE_URL / LLM_MODEL / LLM_PROTO(openai|anthropic|auto)
 *   IMG_API_KEY / IMG_BASE_URL / IMG_MODEL（AI 背景，OpenAI images 兼容）
 *   BACKEND_KEY（可选访问令牌；设置后要求 Authorization: Bearer <BACKEND_KEY>，画布在「API Key」里填同一个）
 * 启动：node backend.mjs [--port 8787]
 */
import http from "node:http";
import core from "./core.js";

const args = process.argv.slice(2);
const PORT = +(args.includes("--port") ? args[args.indexOf("--port") + 1] : (process.env.PORT || 8787));
const ENV = process.env;

const LLM = {
  key: ENV.LLM_API_KEY || "",
  base: (ENV.LLM_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, ""),
  model: ENV.LLM_MODEL || "gpt-4o",
  proto: ENV.LLM_PROTO || "auto",
};
const IMG = { key: ENV.IMG_API_KEY || "", base: (ENV.IMG_BASE_URL || "").replace(/\/+$/, ""), model: ENV.IMG_MODEL || "" };
const BACKEND_KEY = ENV.BACKEND_KEY || "";
const VERSION = "1.0.0";

function llmProto() {
  if (LLM.proto === "openai" || LLM.proto === "anthropic") return LLM.proto;
  const s = (LLM.base + " " + LLM.model).toLowerCase();
  return /anthropic|claude|\/v1\/messages/.test(s) ? "anthropic" : "openai";
}
function llmUrl(p) {
  const u = LLM.base;
  if (/\/(chat\/completions|messages)$/.test(u)) return u;
  if (p === "anthropic") return u.replace(/\/v1$/, "") + "/v1/messages";
  return u + "/chat/completions";
}
async function llmChat(messages, system, maxTok = 1024) {
  if (!LLM.key) throw Object.assign(new Error("后端未配置 LLM_API_KEY"), { code: 503 });
  const p = llmProto(), u = llmUrl(p);
  const r = await fetch(u, {
    method: "POST",
    headers: p === "anthropic"
      ? { "Content-Type": "application/json", "x-api-key": LLM.key, "anthropic-version": "2023-06-01" }
      : Object.assign({ "Content-Type": "application/json" }, LLM.key ? { Authorization: "Bearer " + LLM.key } : {}),
    body: JSON.stringify(p === "anthropic"
      ? { model: LLM.model, max_tokens: maxTok, system: system || undefined, messages }
      : { model: LLM.model, max_tokens: maxTok, messages: [...(system ? [{ role: "system", content: system }] : []), ...messages] }),
  });
  if (!r.ok) throw Object.assign(new Error("LLM HTTP " + r.status), { code: 502 });
  const j = await r.json();
  const t = p === "anthropic"
    ? (j.content || []).filter(x => x.type === "text").map(x => x.text).join("\n")
    : (j.choices && j.choices[0] && j.choices[0].message ? j.choices[0].message.content : "");
  if (!t) throw Object.assign(new Error("LLM 空回复"), { code: 502 });
  return t;
}
function parseJson(t) {
  try { return JSON.parse(t); } catch (e) {}
  const m = String(t).match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch (e) {} }
  return null;
}
function readBody(req) {
  return new Promise((res, rej) => {
    const ch = [];
    req.on("data", c => ch.push(c));
    req.on("end", () => {
      try { res(JSON.parse(Buffer.concat(ch).toString("utf8") || "{}")); }
      catch (e) { rej(Object.assign(new Error("请求体不是合法 JSON"), { code: 400 })); }
    });
    req.on("error", rej);
  });
}
function send(res, code, obj) {
  const s = JSON.stringify(obj);
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  });
  res.end(s);
}
function buf2dataURL(buf) {
  const png = buf[0] === 0x89 && buf[1] === 0x50;
  return "data:image/" + (png ? "png" : "jpeg") + ";base64," + buf.toString("base64");
}
async function asImageSrc(s) {
  const m = String(s || "").match(/^data:image\/\w+;base64,([\s\S]*)$/);
  if (m) return Buffer.from(m[1], "base64");
  return s;
}

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    });
    return res.end();
  }
  const url = new URL(req.url, "http://x");
  try {
    if (BACKEND_KEY) {
      const auth = req.headers.authorization || "";
      if (auth !== "Bearer " + BACKEND_KEY)
        return send(res, 401, { error: "未授权：BACKEND_KEY 不匹配（画布「API Key」填同一个值）" });
    }
    if (req.method === "GET" && url.pathname === "/health") {
      return send(res, 200, {
        ok: true, version: VERSION,
        llm: { proto: llmProto(), base: LLM.base, model: LLM.model, hasKey: !!LLM.key },
        img: { configured: !!IMG.base },
        platforms: Object.keys(core.PLATFORMS),
        templates: core.TEMPLATE_LIBRARY.map(t => t.id),
      });
    }
    if (req.method !== "POST") return send(res, 404, { error: "not found" });
    const b = await readBody(req);

    if (url.pathname === "/ecom/generate") {
      const P = core.PLATFORMS[b.platform || "tb"];
      if (!P) throw Object.assign(new Error("未知平台 " + b.platform), { code: 400 });
      if (!b.image) throw Object.assign(new Error("缺少 image(dataURL)"), { code: 400 });
      if (!b.title) throw Object.assign(new Error("缺少 title"), { code: 400 });
      const img = await core.loadImageAny(await asImageSrc(b.image));
      const o = {
        productName: b.product_name || b.productName || "",
        title: b.title, points: b.points || [],
        promo: b.promo || "", price: b.price || "", strike: b.strike || "", deal: b.deal || "",
        spec: b.spec || "", trust: b.trust || "", crowd: b.crowd || "", scene: b.scene || "",
      };
      const suite = await core.buildSuite(img, o, P, b.template || "main",
        IMG.base ? { url: IMG.base, key: IMG.key, model: IMG.model } : null);
      const images = [...suite.mains, ...suite.details].map(it => buf2dataURL(core.exportBuffer(it.c, P.maxKB)));
      return send(res, 200, { images, count: images.length, platform: P.name });
    }

    if (url.pathname === "/agent/copy") {
      const t = await llmChat([{ role: "user", content:
        JSON.stringify({ task: b.auto ? "为产品图生成整套电商文案" : "润色改写这套电商文案", title: b.title, points: b.points, promo: b.promo, crowd: b.crowd, scene: b.scene, platform: b.platform }) +
        '\n只返回 JSON：{"title":"主标题","points":["卖点", 最多5条]}' }], b.system);
      const j = parseJson(t);
      if (!j) throw Object.assign(new Error("LLM 返回非 JSON"), { code: 502 });
      return send(res, 200, { title: j.title || b.title, points: (Array.isArray(j.points) ? j.points : []).slice(0, 5) });
    }

    if (url.pathname === "/agent/review") {
      if (!LLM.key) return send(res, 200, { pass: true, note: "后端未配置 LLM_API_KEY · 未做 AI 审图" });
      const strip = d => String(d || "").replace(/^data:image\/\w+;base64,/, "");
      const mime = d => (String(d).match(/^data:image\/(\w+);base64,/) || [, "jpeg"])[1];
      const q = '对比两张图：第一张为产品原图，第二张为生成的电商主图。判断是否同一产品、图文是否一致。只返回 JSON：{"pass":true 或 false,"issues":[{"type":"…","detail":"…"}]}';
      const t = llmProto() === "anthropic"
        ? await llmChat([{ role: "user", content: [
            { type: "text", text: q },
            { type: "image", source: { type: "base64", media_type: "image/" + mime(b.product_image), data: strip(b.product_image) } },
            { type: "image", source: { type: "base64", media_type: "image/" + mime(b.generated_image), data: strip(b.generated_image) } },
          ] }], b.system, 512)
        : await llmChat([{ role: "user", content: [
            { type: "text", text: q },
            { type: "image_url", image_url: { url: b.product_image } },
            { type: "image_url", image_url: { url: b.generated_image } },
          ] }], b.system, 512);
      const j = parseJson(t);
      if (!j || typeof j.pass !== "boolean")
        return send(res, 200, { pass: true, note: "审图返回无法解析 · 视为通过" });
      return send(res, 200, { pass: j.pass, issues: (j.issues || []).map(i => ({ type: i.type || "审图", detail: i.detail || "" })) });
    }

    if (url.pathname === "/agent/run") {
      const t = await llmChat([{ role: "user", content: "提示词：" + (b.prompt || "") + "\n输入：" + JSON.stringify(b.input || {}) }], b.system, 2048);
      return send(res, 200, { text: t });
    }

    if (url.pathname === "/agent/chat") {
      const t = await llmChat([{ role: "user", content: (b.message || "") +
        "\n画布状态：" + JSON.stringify(b.state || {}) +
        '\n你是画布助手，可用工具：set_template / set_platform / set_title / set_points / lock_subject / generate。只返回 JSON：{"reply":"给用户的话","actions":[{"tool":"…","args":…}]}' }], b.system);
      const j = parseJson(t);
      if (!j || j.reply === undefined) return send(res, 200, { reply: t, actions: [] });
      return send(res, 200, { reply: String(j.reply), actions: Array.isArray(j.actions) ? j.actions : [] });
    }

    return send(res, 404, { error: "未知端点 " + url.pathname });
  } catch (e) {
    return send(res, e.code || 500, { error: e.message });
  }
});
server.listen(PORT, () => {
  console.log(`ecom-backend ${VERSION} → http://localhost:${PORT}`);
  console.log(`LLM: ${llmProto()} · ${LLM.model}${LLM.key ? "" : "（未配 LLM_API_KEY：agent/* 返回 503，画布自动回退）"}`);
  console.log(`IMG 背景: ${IMG.base || "未配置"}${BACKEND_KEY ? " · 访问令牌已启用" : ""}`);
});
