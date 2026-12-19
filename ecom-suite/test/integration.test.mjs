import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import core from "../core.js";

const cwd = fileURLToPath(new URL("../", import.meta.url));
const sample = core.cv(100, 100);
sample.getContext("2d").fillRect(25, 10, 50, 80);
const image = sample.toDataURL("image/png");
const copy = { title: "暖香沐浴露", points: ["细腻泡沫", "清爽易冲洗"] };

test("MCP generate_images 等待整套图输出，平台名不会创建子目录", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "dshb-mcp-"));
  try {
    const request = { jsonrpc: "2.0", id: 1, method: "tools/call", params: {
      name: "generate_images", arguments: { image_path: image, ...copy, platform: "tb", out_dir: dir },
    }};
    const reply = JSON.parse(execFileSync(process.execPath, ["server.mjs"], {
      cwd, input: JSON.stringify(request) + "\n", encoding: "utf8", timeout: 20000, windowsHide: true,
    }));
    assert.equal(reply.error, undefined, reply.error?.message);
    const { files, generated } = JSON.parse(reply.result.content[0].text);
    assert.equal(generated, 9);
    assert.equal(new Set(files).size, 9);
    for (const f of files) {
      assert.equal(path.dirname(f), dir);
      assert.ok(statSync(f).size > 0);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("主图会绘制文字图层，禁文字时跳过", () => {
  const render = (title, noText) => core.renderMainById("main-white", sample,
    { ...copy, title, cols: [[20, 82, 50]] }, 400, noText).toBuffer("image/png");
  assert.ok(!render("A", false).equals(render("B", false)));
  assert.ok(render("A", true).equals(render("B", true)));
  if (process.platform === "win32") assert.ok(!render("中", false).equals(render("文", false)));
});

test("HTTP 后端与画布联调", { timeout: 30000 }, async t => {
  const origin = "http://127.0.0.1:5173";
  const server = spawn(process.execPath, ["backend.mjs", "--port", "0"], {
    cwd, windowsHide: true, stdio: ["ignore", "pipe", "inherit"],
    env: { ...process.env, NODE_ENV: "test", BAILIAN_API_KEY: "", HOST: "127.0.0.1", ALLOWED_ORIGINS: origin,
      BACKEND_KEY: "local-test", LLM_API_KEY: "", IMG_BASE_URL: "", IMG_API_KEY: "" },
  });
  t.after(() => server.kill());
  const lines = createInterface({ input: server.stdout });
  const [startup] = await once(lines, "line");
  const base = startup.match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  const headers = { Origin: origin, Authorization: "Bearer local-test", "Content-Type": "application/json" };
  const post = (url, data) => fetch(base + url, { method: "POST", headers, body: JSON.stringify(data) });

  await t.test("画布、跨域预检、身份验证与无模型时的响应", async () => {
    assert.match(await (await fetch(base)).text(), /创作画布/);
    const preflight = await fetch(base + "/ecom/generate", { method: "OPTIONS", headers: { Origin: origin } });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
    assert.equal((await fetch(base + "/health")).status, 401);
    const health = await (await fetch(base + "/health", { headers })).json();
    assert.ok(health.ok && !health.llm.hasKey && !health.img.configured);
    for (const name of ["chat", "copy", "run"]) {
      assert.equal((await post("/agent/" + name, {})).status, 503);
    }
    assert.match((await (await post("/agent/review", {})).json()).note, /未做 AI 审图/);
    assert.equal((await post("/ecom/generate", copy)).status, 400);
  });
  for (const [platform, template, mains, details] of [
    ["tb", "main", 4, 5], ["dy", "main", 8, 5], ["tb", "promo", 2, 6],
  ]) {
    await t.test(platform + " " + template + " 区分主图与详情图", async () => {
      const response = await post("/ecom/generate", { image, ...copy, platform, template });
      assert.equal(response.status, 200);
      const r = await response.json();
      assert.deepEqual([r.mainCount, r.detailCount, r.count, r.images.length],
        [mains, details, mains + details, mains + details]);
      const lastMain = await core.loadImageAny(r.images[mains - 1]);
      const firstDetail = await core.loadImageAny(r.images[mains]);
      assert.equal(lastMain.height, platform === "dy" ? 1067 : 800);
      assert.equal(firstDetail.width, 750);
    });
  }
});
