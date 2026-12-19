import core from "./core.js";

// 前端按同一份清单逐张请求。每张都是独立的参考图任务，可单独重试。
const shots = [
  ["hero", "主视觉", "main", "品牌广告主视觉。商品正面完整，占画面高度约78%，略微倾斜，有立体光泽。用包装上的代表性色彩做极简满版影棚背景。让与产品直接相关的少量元素从前景到后景自然散落或定格在空中，制造扑面而来的动势。"],
  ["close", "细节特写", "main", "近距离微距商业摄影。前景用侧逆光拍出商品本身最有吸引力的材质、纹理或内容物，真实细节清晰，景深自然。后景一侧是同一件参考商品的完整包装，品牌清楚可识别。"],
  ["scene", "生活场景", "main", "自然光生活方式摄影。将一件商品放在真实使用环境里，呈现使用时刻，包装正面清楚，相关道具少而精。居家或户外真实空间，有前后层次，柔和日光和投影。"],
  ["flat", "俯拍陈列", "main", "正上方俯拍的创意平面静物摄影。单件商品沿对角线放置，正面清晰。使用与包装撞色的实物背景，搭配少量与内容物或使用方式相关的真实物件，几何秩序鲜明，明亮硬光与短阴影。"],
  ["white", "白底原图", "main", ""],
  ["cover", "详情首屏", "detail", "品牌宣传海报。顶部约25%为大标题区，下方完整展示一件商品，商品占画面宽度约65%，近大远小的场景元素增强纵深，充满视觉冲击力。"],
  ["texture", "卖点特写", "detail", "重点展现第一个卖点。由商品或内容物的微距特写铺满竖版画面，呈现具体材质和细节。结合侧光和局部放大，前景细节占画面约三分之二。可以不出现包装。文字排在上方自然留白处。"],
  ["usage", "使用场景", "detail", "有故事的生活方式海报。一件完整商品与真实生活场景融为一体，展现商品如何被使用。与方形场景主图换一个角度和时刻，画面充满生活气息，标题在上方。"],
  ["facts", "商品信息", "detail", "简洁、准确的商品信息页。明亮的浅色影棚背景，画面中上部完整清晰地摆放一件正面商品，底部用留白和细分隔线排版指定的商品信息，信息清楚易读。禁止虚构背面、配料表、认证、二维码或参数。"],
].map(([id, name, kind, direction]) => ({ id, name, kind, direction }));

export const referenceShots = shots.map(({ id, name, kind }) => ({ id, name, kind }));
const invalid = message => Object.assign(new Error(message), { code: 400 });

function promptFor(shot, o) {
  const { title, points = [], scene, spec, crowd, style } = o;
  const captions = {
    cover: [title, points[0]], texture: [points[1] || points[0] || title],
    usage: [points[2] || points[1] || title], facts: ["商品信息", title, spec],
  };
  const words = captions[shot.id]?.filter(Boolean);
  return [
    "参考图1是本次唯一商品的正面实拍，其他参考图若有则是同款补充素材。制作一张可直接用于中国电商的成品图。",
    "严格保持参考商品身份。原包装图案、颜色、形状、商标、文字、口味和净含量必须原样保留，不重新设计包装。不混用其他款式，不增加包装件数。不得照抄参考图的白底。",
    // 每屏只传该屏要用的字，避免模型把整份商品资料和字段名排在图上。
    !words ? "商品资料，供理解画面：" + JSON.stringify({ title, points, scene, spec, crowd })
      : shot.id === "usage" && scene ? "按以下环境布景，请勿把场景说明写在图上：" + scene : "",
    "系列视觉要求：" + (style || "从参考图取品牌色，真实商业摄影，精致灯光，色彩明快，突出产品本身。"),
    (words ? "竖版商品详情页。" : "方形电商主图。") + shot.direction,
    words
      ? "包装之外，仅排印下面" + words.length + "句文案，逐字准确，每句出现一次，禁止增添小字、副标题、引号或其他文字。标题使用醒目中文粗体，自然融入摄影，四边留足安全距离。文案如下：\n" + words.join("\n")
      : "包装以外不要出现任何文字、标签、角标和数字，以实物摄影表现，不做文字海报。",
    "满版单幅成片，禁止拼图、画框、界面、促销贴纸、水印及虚构功效。食品只呈现包装明确对应的食材和口味。",
  ].join("\n");
}

export async function renderReference(body, platform, client) {
  if (!client) throw Object.assign(new Error("参考图成套需要配置百炼"), { code: 503 });
  const shot = shots.find(item => item.id === body.shot);
  if (!shot) throw invalid("未知参考图版式");
  const extra = body.references ?? [];
  if (!Array.isArray(extra) || extra.length > 2) throw invalid("一件商品最多使用 3 张参考图");
  const refs = [body.image, ...extra];
  for (const src of refs) {
    if (typeof src !== "string" || src.length > 13981060 || !/^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/]+=*$/i.test(src)) {
      throw invalid("参考图须为不超过 10 MB 的 PNG、JPEG 或 WebP");
    }
  }
  const main = shot.kind === "main";
  const width = main ? platform.main : platform.detail;
  const height = main ? width : Math.round(width * 5 / 3);
  const canvas = core.cv(width, height);
  const ctx = canvas.getContext("2d");
  const white = shot.id === "white";
  if (white) {
    // 白底图使用商家原片，保留原装印刷小字。
    const source = await core.loadImageAny(Buffer.from(refs[0].split(",")[1], "base64"));
    const product = core.lockSubject(source, 32);
    const scale = .98 * width / Math.max(product.width, product.height);
    const w = product.width * scale, h = product.height * scale;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(product, (width - w) / 2, (height - h) / 2, w, h);
  } else {
    const generated = await client.generateImage({
      references: refs, prompt: promptFor(shot, body),
      width: main ? 1024 : 960, height: main ? 1024 : 1600,
    });
    ctx.drawImage(generated, 0, 0, width, height);
  }
  const bytes = core.exportBuffer(canvas, platform.maxKB);
  const mime = bytes[0] === 0x89 ? "png" : "jpeg";
  return { mode: "reference", shot: shot.id, name: shot.name, model: white ? null : client.imageModel,
    platform: platform.name, mainCount: main ? 1 : 0, detailCount: main ? 0 : 1, count: 1,
    images: ["data:image/" + mime + ";base64," + bytes.toString("base64")] };
}
