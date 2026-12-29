// 模型身份判定：生图卡只列生图模型，对话卡只列语言模型。
// 两头把关：拉取 /v1/models 时过滤（providers.js ai-models / chat.js chat-models-fetch）
//          + 启动回读时清洗已存清单（state.js applyInvariants，老配置里混进的一并清掉）。
// 生图=白名单（认得出是生图的才进）；对话=黑名单（排除生图/音频/视频/向量/审核/实时等非对话模型）。
// 纯函数、不依赖 electron，state.js 在 providers.js 之前加载也能直接 require。
const IMG_RE = /image|banana|flux|dall-?e|imagen|stable-?diffusion|sdxl|\bsd3|seedream|kolors|midjourney|\bmj\b|ideogram|recraft|hidream|kontext|cogview|playground-v|wanx|hunyuan-image|gpt-image|z-image|firefly|janus|pixart|dreamshaper|juggernaut|omnigen|bagel|jimeng|nano.?banana|seededit|grok-image|香蕉|生图|绘图|画图|文生图|图生图/i;
const NONCHAT_RE = /embed|\btts\b|whisper|audio|speech|transcri|rerank|moderation|video|\bveo\b|sora|kling|runway|hailuo|\bwan\d|wan-|realtime|\bclip\b|bge-|\be5-|voice|music|suno|upscale|remove-?bg|rembg|\bocr\b|trellis|hunyuan3d/i;

function isImageModel(id) { return IMG_RE.test(String(id || '')); }
function isChatModel(id) {
  const s = String(id || '');
  return !!s && !IMG_RE.test(s) && !NONCHAT_RE.test(s);
}

// 最新生图模型自动分流：Nano Banana 3 / Gemini 图像系默认走 Gemini generateContent；
// GPT image 2.6 / 2.1 / Seedream 5.5 / FLUX / Qwen-Image 等走 OpenAI 图片接口；
// 中转站若 /v1/models 带了 supported_endpoint_types，以它为准（只有 openai → openai；只有 gemini → gemini）。
function normalizeEndpoints(eps) {
  let arr = eps;
  if (typeof arr === 'string') { try { arr = JSON.parse(arr); } catch { arr = arr.split(/[,\s]+/); } }
  if (!Array.isArray(arr)) return [];
  return arr.map((x) => String(x || '').toLowerCase().trim()).filter(Boolean);
}
function pickImageApi(id, endpoints, protocol) {
  const name = String(id || '');
  const eps = normalizeEndpoints(endpoints);
  const proto = String(protocol || 'auto').toLowerCase();
  if (proto === 'gemini') return 'gemini';
  const isGem = /banana|gemini|imagen/i.test(name) && !/gpt-image/i.test(name);
  const isOpen = /gpt-image|dall-?e|seedream|seededit|flux|stable|sdxl|\bsd3|kolors|recraft|ideogram|midjourney|qwen-image|wanx|hunyuan-image|z-image|grok-image|hidream|kontext|cogview/i.test(name);
  if (eps.includes('gemini') && !eps.includes('openai')) return 'gemini';
  if (eps.includes('openai') && !eps.includes('gemini')) return 'openai';
  if (eps.includes('gemini') && eps.includes('openai')) return (isGem && !isOpen) ? 'gemini' : 'openai';
  if (proto === 'openai' && isOpen) return 'openai';
  if (isGem && !isOpen) return 'gemini';
  if (isOpen) return 'openai';
  return proto === 'gemini' ? 'gemini' : 'openai';
}

// 给下拉/日志用的友好显示名；只做展示，实际请求仍用原始模型 ID。
function prettyModelName(id) {
  const s = String(id || '');
  const clean = s.replace(/^\[[^\]]+\]\s*/g, '').trim();
  let m = clean.match(/^(?:gemini[-_ ]?)?nano[-_ ]?banana(?:[-_ ]?(pro))?(?:[-_ ]?(\d+(?:\.\d+)?))?/i);
  if (m) return 'Nano Banana' + (m[1] ? ' Pro' : '') + (m[2] ? ' ' + m[2] : '') + (/^\[/i.test(s) ? ' · ' + (s.match(/^\[([^\]]+)\]/) || [])[1] : '');
  m = clean.match(/gemini[-_ ]?(\d+(?:\.\d+)?).*image/i);
  if (m) return 'Gemini ' + m[1] + ' 生图' + (/^\[/i.test(s) ? ' · ' + (s.match(/^\[([^\]]+)\]/) || [])[1] : '');
  m = clean.match(/gpt-image[-_ ]?(\d+(?:\.\d+)?)(?:[-_ ]?(.+))?/i);
  if (m) return 'GPT Image ' + m[1] + (m[2] ? ' ' + m[2].replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : '');
  m = clean.match(/seedream[-_ ]?(\d+(?:\.\d+)?)/i);
  if (m) return 'Seedream ' + m[1];
  return s;
}

module.exports = { isImageModel, isChatModel, pickImageApi, normalizeEndpoints, prettyModelName };