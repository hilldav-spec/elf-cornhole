# Elf Cornhole

Santa and Mrs. Claus against the reindeer. You throw elves. The elves talk back.

Static web game: `site/` is served as-is. Voice clips were pre-generated with ElevenLabs and are stored base64-encoded in `audio-src/`; the build step `node tools/unpack-audio.js` writes them to `site/audio/`. No API keys anywhere in this repo.
