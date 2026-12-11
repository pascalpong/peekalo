// Render the canonical Veil card artwork as a silent, seamless marketing loop.
// Requires local FFmpeg. No generation service, account or private media is used.
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tokens } from '../packages/design/src/index.ts';

const sharp = createRequire(new URL('../apps/web/package.json', import.meta.url))('sharp');
const root = new URL('../', import.meta.url);
const cache = new URL('.cache/brand-film/', root);
const output = new URL('apps/site/public/marketing/', root);
await mkdir(cache, { recursive: true });
await mkdir(output, { recursive: true });

const background = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900">
  <defs>
    <radialGradient id="light"><stop stop-color="${tokens.color.text}" stop-opacity=".075"/><stop offset="1" stop-color="${tokens.color.background}" stop-opacity="0"/></radialGradient>
    <radialGradient id="floor"><stop stop-color="${tokens.color.text}" stop-opacity=".07"/><stop offset="1" stop-color="${tokens.color.background}" stop-opacity="0"/></radialGradient>
  </defs>
  <path fill="${tokens.color.background}" d="M0 0h1600v900H0z"/>
  <ellipse cx="1140" cy="380" rx="660" ry="600" fill="url(#light)"/>
  <ellipse cx="1140" cy="833" rx="380" ry="38" fill="url(#floor)"/>
</svg>`;
await sharp(Buffer.from(background)).png().toFile(fileURLToPath(new URL('stage.png', cache)));

function ffmpeg(args) {
  const result = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { encoding: 'utf8' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr || `FFmpeg exited ${result.status}`);
}

// Transform the entire approved master together; its two cards are never redrawn.
// All motion terms share the same ten-second period, so the loop has no jump.
const filters = [
  "[1:v]scale=-1:540,format=rgba,pad=iw+100:ih+100:50:50:color=black@0,rotate=angle='0.032*sin(2*PI*t/10)':ow=iw:oh=ih:c=black@0[mark]",
  "[0:v][mark]overlay=x='1140-w/2+14*sin(2*PI*t/10)':y='451-h/2+18*cos(2*PI*t/10)':eval=frame:format=auto,format=yuv420p[out]",
].join(';');
const film = fileURLToPath(new URL('veil-cards.mp4', output));
ffmpeg([
  '-loop', '1', '-framerate', '30', '-i', fileURLToPath(new URL('stage.png', cache)),
  '-loop', '1', '-framerate', '30', '-i', fileURLToPath(new URL('packages/design/assets/brand/source/mark.png', root)),
  '-filter_complex', filters, '-map', '[out]', '-t', '10', '-an',
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '19', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', film,
]);
const poster = fileURLToPath(new URL('poster.png', cache));
ffmpeg(['-i', film, '-frames:v', '1', poster]);
await writeFile(new URL('veil-cards-poster.webp', output), await sharp(await readFile(poster)).webp({ quality: 88 }).toBuffer());
console.log('Rendered ten-second canonical-card film and matching poster.');
