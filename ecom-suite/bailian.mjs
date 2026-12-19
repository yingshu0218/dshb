import core from "./core.js";

const gateway = "https://token-plan.cn-beijing.maas.aliyuncs.com";
const upstreamError = message => Object.assign(new Error(message), { code: 502 });

// 只使用套餐对应的地址。浏览器只能提交商品信息，不能指定密钥、上游或模型。
export function createBailian(env, request = fetch) {
  const key = env.BAILIAN_API_KEY?.trim();
  if (!key) return null;
  const chatModel = env.BAILIAN_CHAT_MODEL || "deepseek-v4.1-flash";
  const imageModel = env.BAILIAN_IMAGE_MODEL || "qwen-image-3.0-pro";
  const base = gateway + "/compatible-mode/v1";

  async function post(url, body, timeout) {
    const label = "百炼 " + body.model;
    let res, result;
    try {
      res = await request(url, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(timeout),
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
        body: JSON.stringify(body),
      });
      result = await res.json().catch(() => null);
    } catch (e) {
      throw upstreamError(label + (e.name === "TimeoutError" ? " 请求超时" : " 连接失败，请检查网络"));
    }
    if (!res.ok || !result || result.error || result.code) {
      // 不转发上游错误原文，避免把鉴权信息、临时下载链接等带回浏览器。
      const code = String(result?.error?.code || result?.code || "");
      const safeCode = /^[\w.-]{1,64}$/.test(code) && !code.includes(key) ? " · " + code : "";
      throw upstreamError(label + " 请求失败（HTTP " + res.status + safeCode + "）");
    }
    return result;
  }

  async function chat(messages, system, maxTokens) {
    const result = await post(base + "/chat/completions", {
      model: chatModel, max_tokens: maxTokens, enable_thinking: false,
      messages: system ? [{ role: "system", content: system }, ...messages] : messages,
    }, 90000);
    const text = result.choices?.[0]?.message?.content;
    if (typeof text !== "string" || !text.trim()) throw upstreamError(chatModel + " 未返回有效内容");
    return text.replaceAll(key, "[已隐藏]");
  }

  async function generateBackground(o, size) {
    const prompt = [
      "为电商商品制作一张正方形商业摄影空景。以下商品资料仅用于选择色调、道具和氛围，画面中不要出现商品或文案。",
      JSON.stringify({ 商品: o.title, 卖点: o.points, 场景: o.scene, 人群: o.crowd }),
      "柔和的侧光和自然投影，有质感的台面位于画面高度约八成处。画面中央留空放置商品，少量道具只放在边缘。",
      "上方三分之一用深色低对比度留白，底部干净。禁止文字、字母、数字、标签、标志、水印、包装、瓶罐和人物。",
    ].join("\n");
    return generateImage({ prompt, width: size, height: size });
  }

  async function generateImage({ prompt, references = [], width, height }) {
    const content = [...references.map(image => ({ image })), { text: prompt }];
    const result = await post(gateway + "/api/v1/services/aigc/multimodal-generation/generation", {
      model: imageModel,
      input: { messages: [{ role: "user", content }] },
      parameters: { size: width + "*" + height, n: 1, prompt_extend: false, watermark: false },
    }, 240000);
    const parts = result.output?.choices?.[0]?.message?.content;
    const src = Array.isArray(parts) && parts.find(part => part?.image)?.image;
    if (typeof src !== "string" || !src.startsWith("https://")) {
      throw upstreamError(imageModel + " 未返回图片");
    }
    // 图片是临时签名链接。下载不带密钥，失败时也不重复提交生图任务。
    try {
      const res = await request(src, { signal: AbortSignal.timeout(60000), redirect: "error" });
      if (!res.ok) throw new Error();
      const image = await core.loadImageAny(Buffer.from(await res.arrayBuffer()));
      if (!image.width || !image.height) throw new Error();
      const canvas = core.cv(width, height);
      const scale = Math.max(width / image.width, height / image.height);
      const w = image.width * scale, h = image.height * scale;
      canvas.getContext("2d").drawImage(image, (width-w)/2, (height-h)/2, w, h);
      return canvas;
    } catch {
      throw upstreamError(imageModel + " 已生成图片，但下载或解码失败");
    }
  }

  return { base, chatModel, imageModel, chat, generateImage, generateBackground };
}
