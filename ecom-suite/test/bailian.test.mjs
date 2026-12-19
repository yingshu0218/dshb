import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import core from "../core.js";
import { createBailian } from "../bailian.mjs";

const key = "test-only-bailian-key";
const gateway = "https://token-plan.cn-beijing.maas.aliyuncs.com";
const chatURL = gateway + "/compatible-mode/v1/chat/completions";
const imageURL = gateway + "/api/v1/services/aigc/multimodal-generation/generation";
const downloadURL = "https://example.invalid/test.png";
const chatModel = "deepseek-v4.1-flash", imageModel = "qwen-image-3.0-pro";
const product = core.cv(80, 100);
product.getContext("2d").fillRect(25, 5, 30, 90);
const image = product.toDataURL("image/png");
const bg = core.cv(40, 40), ctx = bg.getContext("2d");
ctx.fillStyle = "#107050";
ctx.fillRect(0, 0, 40, 40);
const copy = { title: "柑橘香沐浴露", points: ["按压泵头", "琥珀瓶身"] };

test("百炼工作台走本机 HTTP，所有上游请求均由测试替身接收", async t => {
  const calls = [];
  let reply;
  const mockFetch = t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({ url, auth: init.headers?.Authorization, body: init.body && JSON.parse(init.body) });
    if (url === chatURL) return Response.json({ choices: [{ message: { content: JSON.stringify(reply) } }] });
    if (url === imageURL) return Response.json({
      output: { choices: [{ message: { content: [{ image: downloadURL }] } }] },
    });
    if (url === downloadURL) return new Response(bg.toBuffer("image/png"));
    throw new Error("意外上游请求");
  });
  const env = process.env;
  process.env = { ...env, NODE_ENV: "test", HOST: "127.0.0.1", PORT: "0", BACKEND_KEY: "",
    BAILIAN_API_KEY: key, BAILIAN_CHAT_MODEL: "", BAILIAN_IMAGE_MODEL: "", HTTPS_PROXY: "", https_proxy: "" };
  let server;
  try {
    ({ server } = await import("../backend.mjs"));
  } finally {
    process.env = env;
    // 百炼客户端已持有替身，恢复本机 HTTP 客户端。
    mockFetch.mock.restore();
  }
  t.after(() => server.close());
  if (!server.listening) await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  const post = (path, body) => fetch(base + path, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });

  await t.test("状态接口只显示模型信息，禁止访问密钥文件", async () => {
    const status = await (await fetch(base + "/health")).json();
    assert.equal(status.provider, "bailian");
    assert.equal(status.llm.model, chatModel);
    assert.equal(status.img.model, imageModel);
    assert.ok(status.llm.vision && status.img.configured);
    assert.equal(status.referenceShots.filter(s => s.kind === "main").length, 5);
    assert.equal(status.referenceShots.filter(s => s.kind === "detail").length, 4);
    assert.ok(!JSON.stringify(status).includes(key));
    assert.equal((await fetch(base + "/.env.local")).status, 404);
    assert.equal(calls.length, 0);
  });
  await t.test("将对话中的对象参数转成画布接受的字符串和列表", async () => {
    reply = { reply: "已填写", actions: [
      { tool: "set_title", args: { title: copy.title } },
      { tool: "set_points", args: { points: copy.points } },
      { tool: "set_platform", args: "tb" }, { tool: "set_template", args: "unknown" },
    ] };
    const res = await post("/agent/chat", { message: "填写商品信息" });
    assert.deepEqual((await res.json()).actions, [
      { tool: "set_title", args: copy.title }, { tool: "set_points", args: copy.points },
      { tool: "set_platform", args: "tb" },
    ]);
    assert.equal(calls.at(-1).url, chatURL);
    assert.equal(calls.at(-1).auth, "Bearer " + key);
  });
  await t.test("识图文案、单次生图、海报合成和审图串联", async () => {
    reply = copy;
    const r = await post("/agent/copy", { auto: true, product_image: image });
    const generated = await r.json();
    assert.deepEqual(generated, { ...copy, model: chatModel });
    const chat = calls.at(-1).body;
    assert.equal(chat.model, chatModel);
    assert.equal(chat.enable_thinking, false);
    assert.equal(chat.messages.at(-1).content[1].image_url.url, image);
    const res = await post("/ecom/generate", { ...generated, image, includeBackground: true, scene: "浴室" });
    const result = await res.json();
    assert.equal(res.status, 200);
    assert.equal(calls.filter(c => c.url === imageURL).length, 1);
    const gen = calls.at(-2);
    assert.equal(gen.auth, "Bearer " + key);
    assert.equal(gen.body.model, imageModel);
    assert.equal(gen.body.parameters.size, "1024*1024");
    const prompt = gen.body.input.messages[0].content[0].text;
    for (const word of [copy.title, ...copy.points, "浴室"]) assert.ok(prompt.includes(word));
    assert.equal(calls.at(-1).url, downloadURL);
    assert.equal(calls.at(-1).auth, undefined);
    assert.equal(result.background.model, imageModel);
    assert.match(result.background.src, /^data:image\/png;base64,/);
    assert.deepEqual([result.mainCount, result.detailCount], [4, 5]);
    async function pixel(src) {
      const c = core.cv(1, 1).getContext("2d");
      c.drawImage(await core.loadImageAny(src), 0, 400, 1, 1, 0, 0, 1, 1);
      return Array.from(c.getImageData(0, 0, 1, 1).data);
    }
    assert.deepEqual(await pixel(result.images[1]), [16, 112, 80, 255]);
    assert.deepEqual(await pixel(result.images[3]), [255, 255, 255, 255]);
    reply = { pass: true, issues: [] };
    const review = await post("/agent/review", { product_image: image, generated_image: result.images[1],
      brief: { scene: "浴室" }, copy });
    assert.deepEqual(await review.json(), reply);
    const parts = calls.at(-1).body.messages.at(-1).content;
    assert.match(parts[0].text, /浴室/);
    assert.ok(parts[0].text.includes(copy.title));
    assert.deepEqual(parts.slice(1).map(p => p.image_url.url), [image, result.images[1]]);
  });
  const extra = bg.toDataURL("image/png");
  const reference = { ...copy, mode: "reference", image, references: [extra] };
  await t.test("文案与成品主图都使用同款参考图，按平台尺寸交付", async () => {
    reply = { ...copy, spec: "70克" };
    const data = await (await post("/agent/copy", {
      mode: "reference", auto: true, product_image: image, references: [extra],
    })).json();
    assert.equal(data.spec, "70克");
    const content = calls.at(-1).body.messages.at(-1).content;
    assert.deepEqual(content.slice(1).map(c => c.image_url.url), [image, extra]);
    const res = await post("/ecom/generate", { ...reference, shot: "hero" });
    assert.equal(res.status, 200);
    const result = await res.json();
    assert.deepEqual([result.shot, result.model, result.mainCount, result.detailCount], ["hero", imageModel, 1, 0]);
    const { input, parameters } = calls.at(-2).body;
    const parts = input.messages[0].content;
    assert.deepEqual(parts.slice(0, -1), [{ image }, { image: extra }]);
    assert.ok(parts.at(-1).text.includes(copy.title));
    assert.equal(parameters.size, "1024*1024");
    const main = await core.loadImageAny(result.images[0]);
    assert.deepEqual([main.width, main.height], [800, 800]);
  });
  await t.test("详情特写只传当前屏标题，单张重做仅请求一张竖图", async () => {
    const n = calls.length;
    const res = await post("/ecom/generate", { ...reference, shot: "texture",
      points: ["首屏标题", "薄脆口感", "观影分享"] });
    assert.equal(res.status, 200);
    const result = await res.json();
    assert.deepEqual([result.mainCount, result.detailCount], [0, 1]);
    assert.deepEqual(calls.slice(n).map(c => c.url), [imageURL, downloadURL]);
    const { input, parameters } = calls[n].body;
    const prompt = input.messages[0].content.at(-1).text;
    assert.match(prompt, /薄脆口感/);
    assert.doesNotMatch(prompt, /首屏标题|观影分享/);
    assert.equal(parameters.size, "960*1600");
    assert.equal(parameters.n, 1);
    const detail = await core.loadImageAny(result.images[0]);
    assert.deepEqual([detail.width, detail.height], [750, 1250]);
  });
  await t.test("白底图本地制作，拒绝无效版式、外部参考链接和过量参考图", async () => {
    const n = calls.length;
    const res = await post("/ecom/generate", { ...reference, shot: "white" });
    assert.equal(res.status, 200);
    const result = await res.json();
    assert.equal(result.model, null);
    assert.equal(result.images.length, 1);
    for (const bad of [{ shot: "unknown" }, { references: [downloadURL] }, { references: [extra, extra, extra] }]) {
      assert.equal((await post("/ecom/generate", { ...reference, shot: "hero", ...bad })).status, 400);
    }
    assert.equal(calls.length, n);
  });
  await t.test("大促模板不调用生图，拒绝用外部链接替代商品图", async () => {
    const n = calls.length;
    const promo = await post("/ecom/generate", { ...copy, image, template: "promo" });
    assert.equal((await promo.json()).background, undefined);
    assert.equal((await post("/agent/copy", { product_image: downloadURL })).status, 400);
    assert.equal(calls.length, n);
  });
});

test("上游报错时不隐式切换模型或退回渐变背景，错误中无密钥", async () => {
  let count = 0;
  const ai = createBailian({ BAILIAN_API_KEY: key }, async () => {
    count++;
    return Response.json({ message: key, code: "QuotaExceeded" }, { status: 429 });
  });
  await assert.rejects(core.buildSuite(product, copy, core.PLATFORMS.tb, "main", ai), e =>
    e.code === 502 && e.message.includes("QuotaExceeded") && !e.message.includes(key));
  assert.equal(count, 1);
});
