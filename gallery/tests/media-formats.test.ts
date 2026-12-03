import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

import { GalleryDataSchema } from '@simple-photo-gallery/common';
import sharp from 'sharp';

import { IMAGE_EXTENSIONS, VIDEO_EXTENSIONS } from '../src/config';
import { scanDirectory } from '../src/modules/init';

import type { GalleryData, MediaFile } from '@simple-photo-gallery/common';
import type { ConsolaInstance } from 'consola';

jest.setTimeout(180_000);

const testDir = process.cwd();
const fixturesDir = path.resolve(testDir, 'tests', 'fixtures', 'formats');
const tsxPath = path.resolve(testDir, '..', 'node_modules', '.bin', 'tsx');
const cliPath = path.resolve(testDir, 'src', 'index.ts');

const hasVideoTools = ['ffmpeg', 'ffprobe'].every((tool) => spawnSync(tool, ['-version']).status === 0);
const videoTest = hasVideoTools ? test : test.skip;

const THUMBNAIL_SIZE = 30;

interface FormatFixture {
  filename: string;
  /** Display dimensions, after EXIF orientation or the video display matrix is applied */
  width: number;
  height: number;
  /** Whether the red marker is expected in the top-left corner of the thumbnail */
  markerTopLeft: boolean;
}

const landscape = (filename: string): FormatFixture => ({ filename, width: 120, height: 80, markerTopLeft: true });

const IMAGE_FIXTURES: FormatFixture[] = [
  landscape('image-jpg.jpg'),
  landscape('image-jpeg.jpeg'),
  landscape('image-uppercase.JPG'),
  landscape('image-png.png'),
  { filename: 'image-png-alpha-portrait.png', width: 80, height: 120, markerTopLeft: true },
  landscape('image-gif-animated.gif'),
  landscape('image-webp.webp'),
  landscape('image-tiff.tiff'),
  landscape('image-tif.tif'),
  landscape('image-svg.svg'),
  landscape('image-avif.avif'),
  // Stored as 80x120 pixels with EXIF orientation 6, displayed as 120x80
  landscape('image-exif-orientation-6.jpg'),
  // Stored upside down with EXIF orientation 3
  landscape('image-exif-orientation-3.jpg'),
];

const VIDEO_FIXTURES: FormatFixture[] = [
  landscape('video-mp4.mp4'),
  landscape('video-uppercase.MP4'),
  landscape('video-mov.mov'),
  landscape('video-m4v.m4v'),
  landscape('video-mkv.mkv'),
  landscape('video-webm.webm'),
  landscape('video-avi.avi'),
  landscape('video-wmv.wmv'),
  landscape('video-flv.flv'),
  landscape('video-3gp.3gp'),
  // Phone-style portrait clip: 120x80 pixels with a 90° display matrix
  { filename: 'video-rotated-portrait.mp4', width: 80, height: 120, markerTopLeft: false },
];

const CORRUPT_IMAGE = 'corrupt-image.jpg';
const CORRUPT_VIDEO = 'corrupt-video.mp4';

const createMockUI = (): ConsolaInstance =>
  ({
    info: jest.fn(),
    start: jest.fn(),
    success: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
    warn: jest.fn(),
  }) as unknown as ConsolaInstance;

function runCli(args: string[]): { status: number; output: string } {
  const result = spawnSync(tsxPath, [cliPath, ...args], {
    env: { ...process.env, SPG_TELEMETRY_PROVIDER: 'none' },
    encoding: 'utf8',
    timeout: 120_000,
  });

  if (result.error) {
    throw result.error;
  }

  return { status: result.status ?? -1, output: `${result.stdout}${result.stderr}` };
}

function readGallery(galleryDir: string): GalleryData {
  return GalleryDataSchema.parse(JSON.parse(readFileSync(path.join(galleryDir, 'gallery', 'gallery.json'), 'utf8')));
}

/** Expected thumbnail size for the default 'auto' edge: the longer side gets THUMBNAIL_SIZE */
function expectedThumbnailSize({ width, height }: FormatFixture): { width: number; height: number } {
  return width >= height
    ? { width: THUMBNAIL_SIZE, height: Math.round((THUMBNAIL_SIZE * height) / width) }
    : { width: Math.round((THUMBNAIL_SIZE * width) / height), height: THUMBNAIL_SIZE };
}

async function topLeftPixel(imagePath: string): Promise<number[]> {
  const pixel = await sharp(imagePath).removeAlpha().extract({ left: 1, top: 1, width: 1, height: 1 }).raw().toBuffer();
  return [...pixel];
}

describe('media format coverage with real files', () => {
  let galleryDir: string;
  let thumbnailsRun: { status: number; output: string };
  let imagesByFilename: Map<string, MediaFile>;

  beforeAll(() => {
    galleryDir = mkdtempSync(path.join(os.tmpdir(), 'spg-media-formats-'));
    cpSync(fixturesDir, galleryDir, { recursive: true });

    const initRun = runCli(['init', '--photos', galleryDir, '--default']);
    expect(initRun.status).toBe(0);

    thumbnailsRun = runCli(['thumbnails', '--gallery', galleryDir, '--thumbnail-size', String(THUMBNAIL_SIZE)]);
    imagesByFilename = new Map(readGallery(galleryDir).sections[0].images.map((image) => [image.filename, image]));
  });

  afterAll(() => {
    if (galleryDir && existsSync(galleryDir)) {
      rmSync(galleryDir, { recursive: true, force: true });
    }
  });

  test('has a fixture for every supported extension', () => {
    const fixtureExtensions = (fixtures: FormatFixture[]) =>
      new Set(fixtures.map((fixture) => path.extname(fixture.filename).toLowerCase()));

    expect([...fixtureExtensions(IMAGE_FIXTURES)].sort()).toEqual([...IMAGE_EXTENSIONS].sort());
    expect([...fixtureExtensions(VIDEO_FIXTURES)].sort()).toEqual([...VIDEO_EXTENSIONS].sort());
  });

  test('scan detects every format, including uppercase extensions, and ignores other files', async () => {
    const { mediaFiles } = await scanDirectory(fixturesDir, createMockUI());
    const detected = Object.fromEntries(mediaFiles.map((file) => [file.filename, file.type]));

    const expected = Object.fromEntries([
      ...IMAGE_FIXTURES.map((fixture) => [fixture.filename, 'image']),
      ...VIDEO_FIXTURES.map((fixture) => [fixture.filename, 'video']),
      [CORRUPT_IMAGE, 'image'],
      [CORRUPT_VIDEO, 'video'],
    ]);

    expect(detected).toEqual(expected);
    expect(detected).not.toHaveProperty(['README.md']);
    expect(detected).not.toHaveProperty(['generate.sh']);
  });

  const checkThumbnails = async (fixture: FormatFixture) => {
    const mediaFile = imagesByFilename.get(fixture.filename);
    expect(mediaFile).toBeDefined();
    expect({ width: mediaFile!.width, height: mediaFile!.height }).toEqual({
      width: fixture.width,
      height: fixture.height,
    });

    const thumbnail = mediaFile!.thumbnail;
    expect(thumbnail).toBeDefined();
    expect(thumbnail!.blurHash).toEqual(expect.any(String));
    expect(thumbnail!.blurHash!.length).toBeGreaterThanOrEqual(6);

    const expectedSize = expectedThumbnailSize(fixture);
    expect({ width: thumbnail!.width, height: thumbnail!.height }).toEqual(expectedSize);

    const thumbnailPath = path.join(galleryDir, 'gallery', 'images', thumbnail!.path);
    const retinaPath = path.join(galleryDir, 'gallery', 'images', thumbnail!.pathRetina);
    expect(thumbnail!.path).toBe(`${path.parse(fixture.filename).name}.avif`);
    expect(thumbnail!.pathRetina).toBe(`${path.parse(fixture.filename).name}@2x.avif`);

    const thumbnailMetadata = await sharp(thumbnailPath).metadata();
    const retinaMetadata = await sharp(retinaPath).metadata();
    expect({ width: thumbnailMetadata.width, height: thumbnailMetadata.height }).toEqual(expectedSize);
    expect({ width: retinaMetadata.width, height: retinaMetadata.height }).toEqual({
      width: expectedSize.width * 2,
      height: expectedSize.height * 2,
    });

    if (fixture.markerTopLeft) {
      // The fixtures have a red block in the top-left corner and are blue elsewhere, so a rotated or
      // mirrored thumbnail shows blue here.
      const [red, , blue] = await topLeftPixel(retinaPath);
      expect(red).toBeGreaterThan(150);
      expect(blue).toBeLessThan(120);
    }
  };

  test.each(IMAGE_FIXTURES.map((fixture) => [fixture.filename, fixture] as const))(
    'creates thumbnails for image %s',
    async (_filename, fixture) => {
      await checkThumbnails(fixture);
    },
  );

  videoTest.each(VIDEO_FIXTURES.map((fixture) => [fixture.filename, fixture] as const))(
    'creates thumbnails for video %s',
    async (_filename, fixture) => {
      await checkThumbnails(fixture);
    },
  );

  test('reports corrupt files without stopping the other files', () => {
    const failedFiles = hasVideoTools ? [CORRUPT_IMAGE, CORRUPT_VIDEO] : [CORRUPT_IMAGE];

    expect(thumbnailsRun.status).toBe(1);
    expect(thumbnailsRun.output).toContain(`Error processing ${CORRUPT_IMAGE}: unsupported image format`);
    expect(thumbnailsRun.output).toContain(
      `${failedFiles.length} media ${failedFiles.length === 1 ? 'file' : 'files'} failed during thumbnail processing: ${failedFiles.join(', ')}`,
    );

    if (hasVideoTools) {
      expect(thumbnailsRun.output).toContain(`Error processing ${CORRUPT_VIDEO}`);
    } else {
      expect(thumbnailsRun.output).toContain('not available');
    }

    expect(imagesByFilename.get(CORRUPT_IMAGE)?.thumbnail).toBeUndefined();
    expect(imagesByFilename.get(CORRUPT_VIDEO)?.thumbnail).toBeUndefined();

    const processedFixtures = hasVideoTools ? [...IMAGE_FIXTURES, ...VIDEO_FIXTURES] : IMAGE_FIXTURES;
    for (const fixture of processedFixtures) {
      expect(imagesByFilename.get(fixture.filename)?.thumbnail).toBeDefined();
    }
  });
});

describe('media files that share a basename', () => {
  let galleryDir: string;

  beforeEach(() => {
    galleryDir = mkdtempSync(path.join(os.tmpdir(), 'spg-media-basename-'));
  });

  afterEach(() => {
    rmSync(galleryDir, { recursive: true, force: true });
  });

  // Known bug: thumbnails are named after the filename without its extension, so pairs such as
  // IMG_1.jpg + IMG_1.mov (iPhone Live Photos) or photo.jpg + photo.png write to the same thumbnail
  // file. Remove `.failing` once thumbnail names are unique per media file.
  test.failing('get separate thumbnails', async () => {
    copyFileSync(path.join(fixturesDir, 'image-jpg.jpg'), path.join(galleryDir, 'pair.jpg'));
    copyFileSync(path.join(fixturesDir, 'image-png-alpha-portrait.png'), path.join(galleryDir, 'pair.png'));

    expect(runCli(['init', '--photos', galleryDir, '--default']).status).toBe(0);
    runCli(['thumbnails', '--gallery', galleryDir, '--thumbnail-size', String(THUMBNAIL_SIZE)]);

    const [jpg, png] = readGallery(galleryDir).sections[0].images;
    expect(jpg.thumbnail).toBeDefined();
    expect(png.thumbnail).toBeDefined();
    expect(jpg.thumbnail!.path).not.toBe(png.thumbnail!.path);

    for (const mediaFile of [jpg, png]) {
      const metadata = await sharp(path.join(galleryDir, 'gallery', 'images', mediaFile.thumbnail!.path)).metadata();
      expect({ width: metadata.width, height: metadata.height }).toEqual({
        width: mediaFile.thumbnail!.width,
        height: mediaFile.thumbnail!.height,
      });
    }
  });
});
