#!/bin/sh
# Regenerates the media format fixtures in this folder. Run from the repository root after `yarn install`:
#   sh gallery/tests/fixtures/formats/generate.sh
# Requires ffmpeg with libx264, libvpx and libvpx-vp9. Output is not byte-for-byte reproducible across
# encoder versions, but the dimensions, orientation and markers that the tests check are.
set -eu
cd "$(dirname "$0")"

# Images: 120x80 landscape (portrait variants are 80x120) with a red block in the top-left corner and blue
# elsewhere, so tests can tell whether EXIF orientation was applied.
NODE_PATH="../../../node_modules:../../../../node_modules" node --input-type=module <<'JS'
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const sharp = createRequire(import.meta.url)('sharp');

function marker(width, height) {
  const data = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const red = x < width / 3 && y < height / 3;
      data.set(red ? [220, 30, 30] : [30, 60, 200], (y * width + x) * 3);
    }
  }
  return sharp(data, { raw: { width, height, channels: 3 } });
}

const landscape = () => marker(120, 80);
await landscape().jpeg({ quality: 70 }).toFile('image-jpg.jpg');
await landscape().jpeg({ quality: 70 }).toFile('image-jpeg.jpeg');
await landscape().jpeg({ quality: 70 }).toFile('image-uppercase.JPG');
await landscape().png().toFile('image-png.png');
await marker(80, 120).ensureAlpha(0.5).png().toFile('image-png-alpha-portrait.png');
await landscape().webp({ quality: 70 }).toFile('image-webp.webp');
await landscape().avif({ quality: 50 }).toFile('image-avif.avif');
await landscape().tiff({ compression: 'lzw' }).toFile('image-tiff.tiff');
await landscape().tiff({ compression: 'lzw' }).toFile('image-tif.tif');

// Two-frame animated GIF; only the first frame is used for thumbnails.
const frame = await landscape().raw().toBuffer();
const blank = Buffer.alloc(frame.length, 255);
await sharp(Buffer.concat([frame, blank]), { raw: { width: 120, height: 160, channels: 3, pageHeight: 80 } })
  .gif({ delay: [100, 100] })
  .toFile('image-gif-animated.gif');

writeFileSync(
  'image-svg.svg',
  '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80" viewBox="0 0 120 80">' +
    '<rect width="120" height="80" fill="#1e3cc8"/><rect width="40" height="27" fill="#dc1e1e"/></svg>\n',
);

// Stored as 80x120 pixels rotated so that EXIF orientation 6 (rotate 90° clockwise) displays the 120x80 image.
await sharp(await landscape().rotate(-90).jpeg({ quality: 70 }).toBuffer())
  .withMetadata({ orientation: 6 })
  .toFile('image-exif-orientation-6.jpg');
// Stored upside down with EXIF orientation 3 (rotate 180°).
await sharp(await landscape().rotate(180).jpeg({ quality: 70 }).toBuffer())
  .withMetadata({ orientation: 3 })
  .toFile('image-exif-orientation-3.jpg');

writeFileSync('corrupt-image.jpg', 'this is not a JPEG file\n');
JS

# Videos: 1 second, 120x80 test pattern at 5 fps, no audio, red block in the top-left corner.
SRC="color=c=0x1e3cc8:s=120x80:r=5:d=1,drawbox=x=0:y=0:w=40:h=27:c=0xdc1e1e:t=fill,format=yuv420p"
v() { ffmpeg -v error -y -f lavfi -i "$SRC" -an "$@"; }
v -c:v libx264 -preset veryslow -crf 35 -movflags +faststart video-mp4.mp4
v -c:v libx264 -preset veryslow -crf 35 video-uppercase.MP4
v -c:v libx264 -preset veryslow -crf 35 video-mov.mov
v -c:v libx264 -preset veryslow -crf 35 video-m4v.m4v
v -c:v libx264 -preset veryslow -crf 35 video-mkv.mkv
v -c:v libvpx-vp9 -crf 50 -b:v 0 video-webm.webm
v -c:v mpeg4 -q:v 10 video-avi.avi
v -c:v wmv2 -q:v 10 video-wmv.wmv
v -c:v flv -q:v 10 video-flv.flv
v -c:v mpeg4 -q:v 10 -f 3gp video-3gp.3gp
# Phone-style portrait clip: 120x80 pixels stored with a 90° display matrix, so players show it as 80x120.
v -c:v libx264 -preset veryslow -crf 35 rotated-tmp.mp4
ffmpeg -v error -y -display_rotation:v:0 -90 -i rotated-tmp.mp4 -c copy video-rotated-portrait.mp4
rm rotated-tmp.mp4
printf 'this is not a video file\n' > corrupt-video.mp4
