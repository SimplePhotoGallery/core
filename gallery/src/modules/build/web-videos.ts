import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { promises as fs, statSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

import type { GalleryData } from '@simple-photo-gallery/common';
import type { ConsolaInstance } from 'consola';

interface VideoProbe {
  streams: Array<{
    codec_type: string;
    codec_name: string;
    pix_fmt?: string;
    width?: number;
    height?: number;
    disposition?: { attached_pic?: number };
  }>;
  format: { format_name: string; bit_rate?: string };
}

async function needsWebVideo(input: string): Promise<boolean> {
  const { stdout } = await promisify(execFile)('ffprobe', [
    '-v',
    'error',
    '-protocol_whitelist',
    'file',
    '-show_entries',
    'stream=codec_type,codec_name,pix_fmt,width,height:stream_disposition=attached_pic:format=format_name,bit_rate',
    '-of',
    'json',
    input,
  ]);
  const { streams, format } = JSON.parse(stdout) as VideoProbe;
  const video = streams.find((stream) => stream.codec_type === 'video' && !stream.disposition?.attached_pic);
  if (!video?.width || !video.height) {
    throw new Error('No video stream with dimensions');
  }

  return !(
    path.extname(input).toLowerCase() === '.mp4' &&
    format.format_name.split(',').includes('mp4') &&
    video.codec_name === 'h264' &&
    video.pix_fmt === 'yuv420p' &&
    Math.max(video.width, video.height) <= 1920 &&
    Math.min(video.width, video.height) <= 1080 &&
    Number(format.bit_rate) > 0 &&
    Number(format.bit_rate) <= 8_000_000 &&
    streams.every((stream) => stream.codec_type !== 'audio' || stream.codec_name === 'aac')
  );
}

async function encodeWebVideo(input: string, output: string): Promise<void> {
  await fs.mkdir(path.dirname(output), { recursive: true });
  const temp = path.join(path.dirname(output), `.${randomUUID()}.mp4`);
  try {
    await promisify(execFile)('ffmpeg', [
      '-nostdin',
      '-v',
      'error',
      '-protocol_whitelist',
      'file',
      '-i',
      input,
      '-map',
      '0:V:0',
      '-map',
      '0:a:0?',
      '-map_metadata',
      '-1',
      '-map_chapters',
      '-1',
      '-vf',
      "scale=w='min(iw,if(gte(iw,ih),1920,1080))':h='min(ih,if(gte(iw,ih),1080,1920))':force_original_aspect_ratio=decrease:force_divisible_by=2",
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-crf',
      '23',
      '-maxrate',
      '6M',
      '-bufsize',
      '12M',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-movflags',
      '+faststart',
      temp,
    ]);
    await fs.rename(temp, output);
  } finally {
    await fs.rm(temp, { force: true });
  }
}

/** Add generated playback sources to the build's in-memory gallery. */
export async function prepareWebVideos(data: GalleryData, galleryDir: string, ui: ConsolaInstance): Promise<boolean> {
  let changed = false;
  const outputDir = path.join(galleryDir, 'gallery', 'videos');
  for (const media of data.sections.flatMap((section) => section.images)) {
    if (media.type !== 'video' || media.videoSources?.length) continue;

    const input = path.resolve(data.mediaBasePath || galleryDir, media.filename);
    try {
      const stat = statSync(input, { throwIfNoEntry: false });
      if (!stat && !media.url && !data.mediaBaseUrl) throw new Error(`Missing local file: ${input}`);
      if (!stat) {
        ui.warn(`Skipping web conversion of remote video ${media.filename}: no local original`);
        continue;
      }

      // Version the recipe so a future encoding change invalidates cached copies.
      const key = createHash('sha256')
        .update(JSON.stringify([1, media.filename, stat.size, stat.mtimeMs, stat.ctimeMs]))
        .digest('hex');
      const name = `${key}.mp4`;
      const output = path.join(outputDir, name);
      const cached = statSync(output, { throwIfNoEntry: false });
      if (!cached?.size) {
        if (!(await needsWebVideo(input))) continue;
        ui.info(`Encoding web video: ${media.filename}`);
        await encodeWebVideo(input, output);
      }

      media.videoSources = [{ src: `gallery/videos/${name}`, type: 'video/mp4' }];
      changed = true;
    } catch (error) {
      throw new Error(`Web video conversion failed for ${media.filename}. Check ffmpeg and ffprobe: ${String(error)}`);
    }
  }
  return changed;
}
