// Render build step: turns the base64 voice bundles into site/audio/*.mp3.
const fs = require('fs'), path = require('path');
const src = path.join(__dirname, '..', 'audio-src'), out = path.join(__dirname, '..', 'site', 'audio');
fs.mkdirSync(out, { recursive: true });
let n = 0;
for (const f of fs.readdirSync(src).filter(f => f.endsWith('.json'))) {
  const clips = JSON.parse(fs.readFileSync(path.join(src, f), 'utf8'));
  for (const [id, b64] of Object.entries(clips)) { fs.writeFileSync(path.join(out, id + '.mp3'), Buffer.from(b64, 'base64')); n++; }
}
console.log('wrote', n, 'voice clips');
