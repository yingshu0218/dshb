#!/usr/bin/env node
/* backend.mjs — 电商工作站本地/自托管后端（零依赖 Node HTTP · V1.0）
 * 端点（与画布「服务配置」协议逐字对齐）：
 *   GET  /                本机画布（也可单独启动前端）
 *   POST /ecom/generate   Node 渲染全套图（core.buildSuite）→ {images, mainCount, detailCount}（主图在前）
 *   POST /agent/copy      LLM 文案改写        → {title, points:[...≤5]}
 *   POST /agent/review    AI 审图（视觉模型） → {pass, issues:[{type,detail}]}（未配 LLM 时放行）
 *   POST /agent/run       自定义 Agent        → {text}
 *   POST /agent/chat      对话 Agent          → {reply, actions:[{tool,args}]}
 *   GET  /health          → 版本 / LLM / 平台清单
 * 密钥全部服务端环境变量（浏览器不再持有 LLM 密钥）：
 *   BAILIAN_API_KEY（Token Plan，优先使用）/ BAILIAN_CHAT_MODEL / BAILIAN_IMAGE_MODEL
 *   LLM_API_KEY / LLM_BASE_URL / LLM_MODEL / LLM_PROTO(openai|anthropic|auto)
 *   IMG_API_KEY / IMG_BASE_URL / IMG_MODEL（AI 背景，OpenAI images 兼容）
 *   BACKEND_KEY（可选访问令牌；设置后要求 Authorization: Bearer <BACKEND_KEY>，画布在「API Key」里填同一个）
 * 启动：node backend.mjs [--port 8788]，默认仅监听本机。可用 HOST 和 ALLOWED_ORIGINS（逗号分隔）配置自托管。
 */
import http from "node:http";
import { readFile, access } from "node:fs/promises";
import core from "./core.js";
import { createBailian } from "./bailian.mjs";
import { referenceShots, renderReference } from "./reference.mjs";

const args = process.argv.slice(2);
if (process.env.NODE_ENV !== "test") {
  try { process.loadEnvFile(new URL("./.env.local", import.meta.url)); }
  catch (e) { if (e.code !== "ENOENT") throw e; }
}
const ENV = process.env;
const bailian = createBailian(ENV);
if (bailian && (ENV.HTTPS_PROXY || ENV.https_proxy)) http.setGlobalProxyFromEnv?.();
const PORT = +(args.includes("--port") ? args[args.indexOf("--port") + 1] : (ENV.PORT || 8788));
const HOST = ENV.HOST || "127.0.0.1";
const allowedOrigins = new Set((ENV.ALLOWED_ORIGINS ?? "http://127.0.0.1:5173,http://localhost:5173")
  .split(",").map(s => s.trim()).filter(Boolean));
const canvasPage = new URL("../ecom-agent-canvas/index.html", import.meta.url);
const exampleFile = new URL("./local-examples/chips.json", import.meta.url);

const LLM = bailian ? {
  base: bailian.base, model: bailian.chatModel, proto: "openai", key: ENV.BAILIAN_API_KEY,
} : {
  key: ENV.LLM_API_KEY || "",
  base: (ENV.LLM_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, ""),
  model: ENV.LLM_MODEL || "gpt-4o",
  proto: ENV.LLM_PROTO || "auto",
};
const IMG = bailian ? { model: bailian.imageModel, generateBackground: bailian.generateBackground }
  : { key: ENV.IMG_API_KEY || "", url: (ENV.IMG_BASE_URL || "").replace(/\/+$/, ""), model: ENV.IMG_MODEL || "" };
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
  if (bailian) return bailian.chat(messages, system, maxTok);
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
// 模型可能返回 args:"标题" 或 args:{title:"标题"}，画布使用前一种形式。
function canvasActions(actions) {
  const valid = [];
  for (const action of Array.isArray(actions) ? actions : []) {
    const tool = action?.tool;
    if (tool === "generate" || tool === "lock_subject") {
      valid.push({ tool });
      continue;
    }
    if (!["set_title", "set_points", "set_template", "set_platform"].includes(tool)) continue;
    let args = action.args;
    if (args && typeof args === "object" && !Array.isArray(args)) {
      args = args[tool.slice(4)] ?? args.value ?? args.text ?? args.items ?? Object.values(args)[0];
    }
    if (tool === "set_points") {
      if (typeof args === "string") args = args.split(/[\n；;]/);
      if (!Array.isArray(args)) continue;
      args = args.filter(p => typeof p === "string" && p.trim()).slice(0, 5);
      if (!args.length) continue;
    } else {
      if (typeof args !== "string" || !args.trim()) continue;
      if (tool === "set_platform" && !Object.hasOwn(core.PLATFORMS, args)) continue;
      if (tool === "set_template" && !["reference", "main", "promo", "poster", "split"].includes(args)) continue;
    }
    valid.push({ tool, args });
  }
  return valid;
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
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(obj));
}
function buf2dataURL(buf) {
  const png = buf[0] === 0x89 && buf[1] === 0x50;
  return "data:image/" + (png ? "png" : "jpeg") + ";base64," + buf.toString("base64");
}
function asImageSrc(s) {
  const m = typeof s === "string" && s.match(/^data:image\/[\w.+-]+;base64,([\s\S]+)$/i);
  if (!m) throw Object.assign(new Error("image 需要图片 dataURL"), { code: 400 });
  return Buffer.from(m[1], "base64");
}
function productImage(src) {
  if (typeof src !== "string" || !/^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/]+=*$/i.test(src)) {
    throw Object.assign(new Error("需要 PNG、JPEG 或 WebP 图片数据"), { code: 400 });
  }
  return { type: "image_url", image_url: { url: src } };
}

export const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://x");
    const origin = req.headers.origin;
    res.setHeader("Vary", "Origin");
    if (origin) {
      if (origin !== "http://" + req.headers.host && !allowedOrigins.has(origin)) {
        return send(res, 403, { error: "未允许该前端来源" });
      }
      res.setHeader("Access-Control-Allow-Origin", origin);
    }
    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
      });
      return res.end();
    }
    if (req.method === "GET" && ["/", "/index.html"].includes(url.pathname)) {
      const html = await readFile(canvasPage);
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      return res.end(html);
    }
    res.on("finish", () => console.log(`${req.method} ${url.pathname} ${res.statusCode}`));
    if (BACKEND_KEY) {
      const auth = req.headers.authorization || "";
      if (auth !== "Bearer " + BACKEND_KEY)
        return send(res, 401, { error: "未授权：BACKEND_KEY 不匹配（画布「API Key」填同一个值）" });
    }
    if (req.method === "GET" && url.pathname === "/examples/chips") {
      const data = await readFile(exampleFile).catch(() => null);
      if (!data) return send(res, 404, { error: "本机未保存薯片案例" });
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      return res.end(data);
    }
    if (req.method === "GET" && url.pathname === "/health") {
      return send(res, 200, {
        ok: true, version: VERSION,
        provider: bailian ? "bailian" : "custom",
        llm: { proto: llmProto(), base: LLM.base, model: LLM.model, hasKey: !!LLM.key, vision: !!bailian },
        img: { configured: !!(bailian || IMG.url), model: IMG.model },
        referenceShots: bailian ? referenceShots : [],
        hasExample: await access(exampleFile).then(() => true, () => false),
        platforms: Object.keys(core.PLATFORMS),
        templates: core.TEMPLATE_LIBRARY.map(t => t.id),
      });
    }
    if (req.method !== "POST") return send(res, 404, { error: "not found" });
    const b = await readBody(req);

    if (url.pathname === "/ecom/generate") {
      const P = core.PLATFORMS[b.platform || "tb"];
      if (!P || !Object.hasOwn(core.PLATFORMS, b.platform || "tb")) throw Object.assign(new Error("未知平台 " + b.platform), { code: 400 });
      if (!b.image) throw Object.assign(new Error("缺少 image(dataURL)"), { code: 400 });
      if (!b.title) throw Object.assign(new Error("缺少 title"), { code: 400 });
      if (b.mode === "reference") return send(res, 200, await renderReference(b, P, bailian));
      const img = await core.loadImageAny(asImageSrc(b.image));
      const o = {
        productName: b.product_name || b.productName || "",
        title: b.title, points: b.points || [],
        promo: b.promo || "", price: b.price || "", strike: b.strike || "", deal: b.deal || "",
        spec: b.spec || "", trust: b.trust || "", crowd: b.crowd || "", scene: b.scene || "",
      };
      const suite = await core.buildSuite(img, o, P, b.template || "main", IMG);
      const images = [...suite.mains, ...suite.details].map(it => buf2dataURL(core.exportBuffer(it.c, P.maxKB)));
      const background = suite.background ? {
        model: IMG.model || "gpt-image-1",
        src: b.includeBackground ? suite.background.toDataURL("image/png") : undefined,
      } : undefined;
      return send(res, 200, { images, count: images.length, platform: P.name,
        mainCount: suite.mains.length, detailCount: suite.details.length, background });
    }

    if (url.pathname === "/agent/copy") {
      const text = JSON.stringify({ task: b.auto ? "为产品图生成整套电商文案" : "润色改写这套电商文案",
        title: b.title, points: b.points, promo: b.promo, spec: b.spec,
        crowd: b.crowd, scene: b.scene, platform: b.platform }) +
        '\n依据已给出的资料和可见特征撰写中文文案，无法判断品类时描述外观，不编造功效、规格、折扣或承诺。' +
        (b.mode === "reference"
          ? '读清图片中的品牌、型号、品类、口味和规格。只返回 JSON，格式 {"title":"品牌及具体商品名","points":["主打卖点短标题","支持该卖点的具体特点","有画面感的使用场景短标题"],"spec":"净含量或可核实的规格"}。标题14字内，三个短标题各10字内，可直接排在详情图中。不要用文件名或包装颜色充当卖点。规格无法确认则留空。'
          : '只返回 JSON，标题不超过14字，卖点每条不超过10字，最多5条。格式 {"title":"主标题","points":["卖点"]}');
      const extras = b.mode === "reference" && Array.isArray(b.references) ? b.references.slice(0, 2) : [];
      const content = bailian && b.product_image
        ? [{ type: "text", text }, productImage(b.product_image), ...extras.map(productImage)] : text;
      const t = await llmChat([{ role: "user", content }], b.system);
      const j = parseJson(t);
      const title = typeof j?.title === "string" ? j.title.trim() : "";
      const points = Array.isArray(j?.points) ? j.points.filter(p => typeof p === "string")
        .map(p => p.trim()).filter(Boolean).slice(0, 5) : [];
      if (!title || !points.length) throw Object.assign(new Error("文案模型未返回有效的标题和卖点"), { code: 502 });
      const spec = b.mode === "reference" && typeof j.spec === "string" ? j.spec.trim() : undefined;
      return send(res, 200, { title, points, spec, model: LLM.model });
    }

    if (url.pathname === "/agent/review") {
      if (!LLM.key) return send(res, 200, { pass: true, note: "后端未配置 LLM_API_KEY · 未做 AI 审图" });
      const strip = d => String(d || "").replace(/^data:image\/\w+;base64,/, "");
      const mime = d => (String(d).match(/^data:image\/(\w+);base64,/) || [, "jpeg"])[1];
      const q = [
        "第一张是商品原图，第二张是排版后的主图。对照原始商品资料，审核主体细节和文案。",
        "原始商品资料：" + JSON.stringify(b.brief || {}),
        "待审核文案：" + JSON.stringify(b.copy || {}),
        "可以更换背景、添加与场景相符的道具、裁去留白、等比缩放商品和排版文字。仅把实际商品的结构、数量、颜色等变化作为主体问题。",
        "核对文字与商品资料和图片，不要求原图上印有标题。标出错字、未经资料支持的功效、参数和促销承诺。仅报告有明确证据的问题。",
        '只返回 JSON，格式 {"pass":true,"issues":[]} 或 {"pass":false,"issues":[{"type":"…","detail":"…"}]}',
      ].join("\n");
      const t = llmProto() === "anthropic"
        ? await llmChat([{ role: "user", content: [
            { type: "text", text: q },
            { type: "image", source: { type: "base64", media_type: "image/" + mime(b.product_image), data: strip(b.product_image) } },
            { type: "image", source: { type: "base64", media_type: "image/" + mime(b.generated_image), data: strip(b.generated_image) } },
          ] }], b.system, 512)
        : await llmChat([{ role: "user", content: [
            { type: "text", text: q },
            productImage(b.product_image), productImage(b.generated_image),
          ] }], b.system, 512);
      const j = parseJson(t);
      if (!j || typeof j.pass !== "boolean")
        return send(res, 200, { pass: null, note: "审图返回无法解析，请人工确认" });
      return send(res, 200, { pass: j.pass, issues: (j.issues || []).map(i => ({ type: i.type || "审图", detail: i.detail || "" })) });
    }

    if (url.pathname === "/agent/run") {
      const input = b.input || {};
      const image = bailian && input.type === "product" && input.image;
      const text = "提示词：" + (b.prompt || "") + "\n输入：" + JSON.stringify(image ? { ...input, image: undefined } : input);
      const content = image ? [{ type: "text", text }, productImage(image)] : text;
      const t = await llmChat([{ role: "user", content }], b.system, 2048);
      return send(res, 200, { text: t });
    }

    if (url.pathname === "/agent/chat") {
      const t = await llmChat([{ role: "user", content: (b.message || "") +
        "\n画布状态：" + JSON.stringify(b.state || {}) +
        '\n你是画布助手。只按明确指令执行操作。仅在用户明确要求出图时调用 generate。' +
        'set_title、set_template、set_platform 的 args 为字符串，set_points 的 args 为字符串数组，lock_subject 和 generate 无需参数。' +
        '只返回 JSON，例如 {"reply":"已填写","actions":[{"tool":"set_title","args":"商品标题"},{"tool":"set_points","args":["卖点"]}]}。无需操作时 actions 为空数组。' }], b.system);
      const j = parseJson(t);
      if (!j || j.reply === undefined) return send(res, 200, { reply: t, actions: [] });
      return send(res, 200, { reply: String(j.reply), actions: canvasActions(j.actions) });
    }

    return send(res, 404, { error: "未知端点 " + url.pathname });
  } catch (e) {
    const status = Number.isInteger(e.code) && e.code >= 400 && e.code < 600 ? e.code : 500;
    return send(res, status, { error: e.message });
  }
});
server.listen(PORT, HOST, () => {
  console.log(`ecom-backend ${VERSION} → http://${HOST}:${server.address().port}`);
  console.log(`LLM: ${llmProto()} · ${LLM.model}${LLM.key ? "" : "（未配 LLM_API_KEY：agent/* 返回 503，画布自动回退）"}`);
  console.log(`IMG 背景: ${bailian ? "百炼 · " + IMG.model : IMG.url || "未配置"}${BACKEND_KEY ? " · 访问令牌已启用" : ""}`);
});
