#!/usr/bin/env node
/* server.mjs — 电商成图 MCP 服务器（stdio，newline-delimited JSON-RPC）
 * 工具：list_templates / generate_images / lock_subject / stitch_details
 */
import { createInterface } from "node:readline";
import core from "./core.js";
import fs from "node:fs";
import path from "node:path";

const SERVER = { name: "ecom-image-suite", version: "1.0.0" };

const TOOLS = [
  {
    name: "list_templates",
    description: "列出可用的电商主图图层模板（与前端画布共用同一份 TEMPLATE_LIBRARY 定义）及平台规格",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "generate_images",
    description: "根据产品图与文案生成国内电商平台主图（三版式或大促两套）+ 详情页全套（头图/卖点分页/参数图/信任模块）。返回生成的 PNG 文件路径列表。",
    inputSchema: {
      type: "object",
      required: ["image_path", "title"],
      properties: {
        image_path: { type: "string", description: "产品图路径（本地路径 / URL / dataURL）" },
        title: { type: "string", description: "主标题" },
        points: { type: "array", items: { type: "string" }, description: "核心卖点，最多 5 个" },
        promo: { type: "string", description: "促销角标/活动名，选填" },
        price: { type: "string", description: "到手价数字，选填（大促模板显示价格标签）" },
        strike: { type: "string", description: "划线价数字，选填" },
        deal: { type: "string", description: "满减信息，选填" },
        spec: { type: "string", description: "产品参数，每行「名称：值」，选填" },
        trust: { type: "string", description: "信任信息（售后/资质），每行一条，选填" },
        crowd: { type: "string", description: "目标人群，选填" },
        scene: { type: "string", description: "使用场景，选填" },
        platform: { type: "string", enum: ["tb", "jd", "pdd", "dy", "tk"], description: "目标平台，默认 tb" },
        template: { type: "string", enum: ["main", "promo"], description: "功能模板，默认 main" },
        out_dir: { type: "string", description: "输出目录，默认 /tmp/ecom-out" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "lock_subject",
    description: "锁定产品主体（背景泛洪抠图，容差可调），并按连通域+嵌套关系解析层级（主体/内包装/外包装/礼盒）。返回抠图 PNG 路径与层级列表。",
    inputSchema: {
      type: "object",
      required: ["image_path"],
      properties: {
        image_path: { type: "string" },
        tolerance: { type: "number", description: "背景容差 20-140，默认 60" },
        out_dir: { type: "string" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "stitch_details",
    description: "把多张详情页 PNG 竖向拼接为一张长图（宽度取第一张的宽度）。",
    inputSchema: {
      type: "object",
      required: ["image_paths", "out_path"],
      properties: {
        image_paths: { type: "array", items: { type: "string" } },
        out_path: { type: "string" },
      },
      additionalProperties: false,
    },
  },
];

async function callTool(name, args) {
  const outDir = args.out_dir || "/tmp/ecom-out";
  if (name === "list_templates") {
    return {
      templates: core.TEMPLATE_LIBRARY.map(t => ({ id: t.id, name: t.name, layers: t.layers.length })),
      platforms: core.PLATFORMS,
      note: "模板为图层 JSON 定义，前端画布与本服务端渲染器共用同一份",
    };
  }
  if (name === "generate_images") {
    const P = core.PLATFORMS[args.platform || "tb"];
    if (!P) throw new Error("unknown platform: " + args.platform);
    const img = await core.loadImageAny(args.image_path);
    const suite = await core.buildSuite(img, args, P, args.template || "main");
    const files = [];
    for (const m of suite.mains) {
      const f = path.join(outDir, core.safeName(`${P.name}-主图-${m.n.replace(/[· ]/g, "")}-${m.c.width}x${m.c.height}.png`));
      files.push(core.savePNG(m.c, f));
    }
    for (const d of suite.details) {
      const f = path.join(outDir, core.safeName(`${P.name}-详情-${d.n}-${d.c.width}x${d.c.height}.png`));
      files.push(core.savePNG(d.c, f));
    }
    return {
      generated: files.length, files,
      platform: P, template: args.template || "main",
      tip: "可用 stitch_details 把详情页拼接为长图",
    };
  }
  if (name === "lock_subject") {
    const img = await core.loadImageAny(args.image_path);
    const cut = core.lockSubject(img, args.tolerance || 60);
    const layers = core.analyzeLayers(cut);
    const outP = path.join(outDir, "subject-cutout.png");
    core.savePNG(cut, outP);
    return { cutout: outP, layers, note: "层级为本地启发式（连通域+嵌套深度）；AI 分层接入后台后可升级" };
  }
  if (name === "stitch_details") {
    const imgs = [];
    for (const p of args.image_paths) imgs.push(await core.loadImageAny(p));
    const long = core.stitchCanvases(imgs);
    const f = core.savePNG(long, args.out_path);
    return { stitched: f, size: `${long.width}x${long.height}`, pages: imgs.length };
  }
  throw new Error("unknown tool: " + name);
}

const rl = createInterface({ input: process.stdin });
const send = msg => process.stdout.write(JSON.stringify(msg) + "\n");
rl.on("line", async line => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch (e) { return; }
  if (msg.id === undefined) return; // notification
  if (msg.method === "initialize") {
    send({ jsonrpc: "2.0", id: msg.id, result: {
      protocolVersion: "2024-11-05",
      capabilities: { tools: {} },
      serverInfo: SERVER,
    }});
  } else if (msg.method === "tools/list") {
    send({ jsonrpc: "2.0", id: msg.id, result: { tools: TOOLS } });
  } else if (msg.method === "tools/call") {
    try {
      const r = await callTool(msg.params.name, msg.params.arguments || {});
      send({ jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text: JSON.stringify(r, null, 2) }] } });
    } catch (e) {
      send({ jsonrpc: "2.0", id: msg.id, error: { code: -32000, message: e.message } });
    }
  } else {
    send({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "method not found: " + msg.method } });
  }
});
