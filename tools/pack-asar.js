// 把源码目录打回标准 app.asar（保留原始的解包规则，打包后放进 resources 即可）
// 用法：node pack-asar.js <源码目录> <输出app.asar> <输出app.asar.unpacked目录>
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const srcDir = process.argv[2];
const outAsar = process.argv[3];
const outUnpacked = process.argv[4];
if (!srcDir || !outAsar || !outUnpacked) {
  console.error('用法: node pack-asar.js <源码目录> <输出app.asar> <输出app.asar.unpacked目录>');
  process.exit(1);
}

// 原版里就是解包存放的路径（原生模块 + 出厂预设）
const UNPACK_PREFIXES = [
  'node_modules/@koromix/',
  'src/factory_forge_presets/',
  'src/factory_quick_presets/',
];

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

const chunks = [];
let offset = 0;

// 原版 asar 规则：只有“直接包含解包文件”的目录才带 unpacked:true（上层目录不带，带错会找不到 koffi 原生模块）
function hasUnpacked(node) {
  return Object.values(node).some((c) => !c.files && c.unpacked);
}

function walk(dir, rel) {
  const files = {};
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const r = rel ? rel + '/' + name : name;
    const st = fs.statSync(full);
    if (st.isDirectory()) {
      const sub = walk(full, r);
      const entry = { files: sub };
      if (hasUnpacked(sub)) entry.unpacked = true;
      files[name] = entry;
      continue;
    }
    const buf = fs.readFileSync(full);
    const hash = sha256(buf);
    const unpacked = UNPACK_PREFIXES.some((p) => r === p.slice(0, -1) || r.startsWith(p));
    if (unpacked) {
      const dst = path.join(outUnpacked, ...r.split('/'));
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.writeFileSync(dst, buf);
      files[name] = {
        size: buf.length,
        integrity: { algorithm: 'SHA256', hash, blockSize: 4194304, blocks: [hash] },
        unpacked: true,
      };
    } else {
      chunks.push(buf);
      files[name] = {
        size: buf.length,
        integrity: { algorithm: 'SHA256', hash, blockSize: 4194304, blocks: [hash] },
        offset: String(offset),
      };
      offset += buf.length;
    }
  }
  return files;
}

fs.mkdirSync(outUnpacked, { recursive: true });
const header = { files: walk(srcDir, '') };
const jsonBuf = Buffer.from(JSON.stringify(header), 'utf8');
const paddedLen = Math.ceil(jsonBuf.length / 4) * 4;
const payloadSize = 4 + paddedLen;
const pickleSize = 4 + payloadSize;
const head = Buffer.alloc(16);
head.writeUInt32LE(4, 0);
head.writeUInt32LE(pickleSize, 4);
head.writeUInt32LE(payloadSize, 8);
head.writeUInt32LE(jsonBuf.length, 12);
const pad = Buffer.alloc(paddedLen - jsonBuf.length);
fs.writeFileSync(outAsar, Buffer.concat([head, jsonBuf, pad, ...chunks]));
console.log('打包完成:', outAsar, '(' + fs.statSync(outAsar).size + ' 字节)');