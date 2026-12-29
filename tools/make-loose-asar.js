// 生成“全松散” app.asar：所有文件都标记 unpacked，Electron 会直接从 app.asar.unpacked 目录读取
// 用法：node make-loose-asar.js <源码目录> <输出app.asar>
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const srcDir = process.argv[2];
const outAsar = process.argv[3];
if (!srcDir || !outAsar) { console.error('用法: node make-loose-asar.js <源码目录> <输出app.asar>'); process.exit(1); }

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function walk(dir, rel) {
  const files = {};
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const r = rel ? rel + '/' + name : name;
    const st = fs.statSync(full);
    if (st.isDirectory()) {
      files[name] = { unpacked: true, files: walk(full, r) };
    } else {
      const hash = sha256(full);
      files[name] = {
        size: st.size,
        integrity: { algorithm: 'SHA256', hash, blockSize: 4194304, blocks: [hash] },
        unpacked: true,
      };
    }
  }
  return files;
}

const header = { files: walk(srcDir, '') };
const jsonBuf = Buffer.from(JSON.stringify(header), 'utf8');
const paddedLen = Math.ceil(jsonBuf.length / 4) * 4;
const pad = paddedLen - jsonBuf.length;
const payloadSize = 4 + paddedLen;   // strLen 字段 + 对齐后的 JSON
const pickleSize = 4 + payloadSize;  // payloadSize 字段 + payload

const head = Buffer.alloc(16);
head.writeUInt32LE(4, 0);
head.writeUInt32LE(pickleSize, 4);
head.writeUInt32LE(payloadSize, 8);
head.writeUInt32LE(jsonBuf.length, 12);

const tail = Buffer.alloc(pad);
fs.writeFileSync(outAsar, Buffer.concat([head, jsonBuf, tail]));
console.log('松散 app.asar 已生成:', outAsar, '(' + fs.statSync(outAsar).size + ' 字节)');