import { execFile, spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import process from 'node:process';
import { promisify } from 'node:util';

import sharp from 'sharp';

import { resizeImage, type ImageEncodeOptions, type ThumbnailSizeDimension } from './image';

import type { Dimensions } from '../types';
import type { Buffer } from 'node:buffer';

export interface VideoToolchainStatus {
  available: boolean;
  missing: string[];
  installHint: string;
}

/**
 * Checks whether the external ffmpeg tools required for video thumbnails are available.
 * @returns Availability, missing executable names, and a platform-specific install hint
 */
export function checkVideoToolchain(): VideoToolchainStatus {
  const requiredTools = ['ffmpeg', 'ffprobe'];
  const missing = requiredTools.filter((tool) => {
    const result = spawnSync(tool, ['-version'], { stdio: 'ignore' });
    return Boolean(result.error) || result.status !== 0;
  });

  return {
    available: missing.length === 0,
    missing,
    installHint: getFfmpegInstallHint(),
  };
}

function getFfmpegInstallHint(): string {
  switch (process.platform) {
    case 'darwin': {
      return 'Install ffmpeg with: brew install ffmpeg';
    }
    case 'win32': {
      return 'Install ffmpeg with: winget install Gyan.FFmpeg';
    }
    default: {
      return 'Install ffmpeg with your package manager, for example: sudo apt install ffmpeg';
    }
  }
}

/**
 * Gets the display dimensions of a video using ffprobe. Videos recorded in portrait on phones are usually
 * stored in landscape with a rotation in the display matrix (or a legacy `rotate` tag); for those the
 * width and height are swapped so they match what players, and the extracted thumbnail frame, show.
 * @param filePath - Path to the video file
 * @returns Promise resolving to video dimensions
 * @throws Error if no video stream found or invalid dimensions
 */
export async function getVideoDimensions(filePath: string): Promise<Dimensions> {
  const { stdout } = await promisify(execFile)('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'stream=codec_type,width,height:stream_side_data=rotation:stream_tags=rotate',
    '-of',
    'json',
    filePath,
  ]);
  let data: {
    streams?: Array<{
      codec_type: string;
      width?: number;
      height?: number;
      tags?: { rotate?: string };
      side_data_list?: Array<{ rotation?: number }>;
    }>;
  };
  try {
    data = JSON.parse(stdout);
  } catch {
    throw new Error('ffprobe returned invalid JSON');
  }
  const videoStream = data?.streams?.find((stream) => stream.codec_type === 'video');

  if (!videoStream) {
    throw new Error('No video stream found');
  }

  const rotation =
    videoStream.side_data_list?.find((sideData) => typeof sideData.rotation === 'number')?.rotation ??
    Number(videoStream.tags?.rotate ?? 0);
  const isQuarterTurn = Math.abs(Math.round(rotation / 90)) % 2 === 1;

  const dimensions = {
    width: (isQuarterTurn ? videoStream.height : videoStream.width) || 0,
    height: (isQuarterTurn ? videoStream.width : videoStream.height) || 0,
  };

  if (dimensions.width === 0 || dimensions.height === 0) {
    throw new Error('Invalid video dimensions');
  }

  return dimensions;
}

/**
 * Creates regular and retina thumbnails for a video by extracting the first frame
 * @param inputPath - Path to the video file
 * @param videoDimensions - Original video dimensions
 * @param outputPath - Path where thumbnail should be saved
 * @param outputPathRetina - Path where retina thumbnail should be saved
 * @param size - Target size for thumbnail
 * @param sizeDimension - How to apply size: 'auto' (longer edge), 'width', or 'height'
 * @param verbose - Whether to enable verbose ffmpeg output
 * @param onStderr - Optional handler for ffmpeg stderr output when verbose
 * @param encodeOptions - Encoding options (format, quality, effort)
 * @returns Promise resolving to thumbnail dimensions
 */
export async function createVideoThumbnails(
  inputPath: string,
  videoDimensions: Dimensions,
  outputPath: string,
  outputPathRetina: string,
  size: number,
  sizeDimension: ThumbnailSizeDimension = 'auto',
  verbose: boolean = false,
  onStderr?: (message: string) => void,
  encodeOptions: ImageEncodeOptions = {},
): Promise<Dimensions> {
  // Calculate dimensions maintaining aspect ratio based on sizeDimension
  const aspectRatio = videoDimensions.width / videoDimensions.height;

  let width: number;
  let height: number;

  if (sizeDimension === 'width') {
    // Apply size to width, calculate height from aspect ratio
    width = size;
    height = Math.round(size / aspectRatio);
  } else if (sizeDimension === 'height') {
    // Apply size to height, calculate width from aspect ratio
    width = Math.round(size * aspectRatio);
    height = size;
  } else {
    // 'auto': Apply size to longer edge
    if (videoDimensions.width > videoDimensions.height) {
      width = size;
      height = Math.round(size / aspectRatio);
    } else {
      width = Math.round(size * aspectRatio);
      height = size;
    }
  }

  // Use ffmpeg to extract first frame as a temporary file, then process with sharp
  const tempFramePath = `${outputPath}.${randomUUID()}.png`;

  try {
    await new Promise<void>((resolve, reject) => {
      const ffmpeg = spawn('ffmpeg', [
        '-nostdin',
        '-i',
        inputPath,
        '-vframes',
        '1',
        '-y',
        '-loglevel',
        'error',
        tempFramePath,
      ]);

      let stderr = '';
      ffmpeg.stderr.on('data', (data: Buffer) => {
        const message = data.toString();
        stderr = (stderr + message).slice(-4096);
        if (verbose) onStderr?.(message);
      });

      ffmpeg.once('error', (error) => reject(new Error(`Failed to start ffmpeg: ${error.message}`)));
      ffmpeg.once('close', (code, signal) => {
        if (code === 0) {
          resolve();
        } else {
          const status = signal ? `signal ${signal}` : `code ${code}`;
          reject(new Error(`ffmpeg exited with ${status}${stderr.trim() ? `: ${stderr.trim()}` : ''}`));
        }
      });
    });

    // Decode the extracted frame once for both thumbnails.
    const frameImage = sharp(await fs.readFile(tempFramePath));
    await resizeImage(frameImage, outputPath, width, height, encodeOptions);
    await resizeImage(frameImage, outputPathRetina, width * 2, height * 2, encodeOptions);
    return { width, height };
  } finally {
    await fs.rm(tempFramePath, { force: true });
  }
}
