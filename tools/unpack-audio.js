// Render build step: unpacks base64 voice clips and character sprites.
const fs = require('fs'), path = require('path');
function unpack(srcFile, outDir, ext) {
  fs.mkdirSync(outDir, { recursive: true });
  const clips = JSON.parse(fs.readFileSync(srcFile, 'utf8'));
  let n = 0;
  for (const [id, b64] of Object.entries(clips)) {
    fs.writeFileSync(path.join(outDir, id + ext), Buffer.from(b64, 'base64'));
    n++;
  }
  console.log('wrote', n, ext, 'files to', outDir);
}
const root = path.join(__dirname, '..');
for (const f of fs.readdirSync(path.join(root, 'audio-src')).filter(x => x.endsWith('.json'))) {
  unpack(path.join(root, 'audio-src', f), path.join(root, 'site', 'audio'), '.mp3');
}
const sprites = path.join(root, 'sprite-src', 'sprites.json');
if (fs.existsSync(sprites)) unpack(sprites, path.join(root, 'site', 'sprites'), '.webp');
