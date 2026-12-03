import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

// resolveThemeDir uses import.meta, which ts-jest cannot evaluate; the test galleries set no theme so it
// is never called, but the module is still imported by thumbnails/index.ts, so mock it.
jest.mock('../src/modules/build', () => ({
  resolveThemeDir: jest.fn().mockResolvedValue('/tmp/theme'),
}));

import { processGalleryThumbnails } from '../src/modules/thumbnails';

import type { ConsolaInstance } from 'consola';

const fixtureImages = path.resolve(process.cwd(), 'tests', 'fixtures', 'single');

const createMockUI = (): ConsolaInstance =>
  ({
    info: jest.fn(),
    start: jest.fn(),
    success: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
    box: jest.fn(),
    warn: jest.fn(),
  }) as unknown as ConsolaInstance;

function setupGallery(rootDir: string, filenames: string[]): void {
  mkdirSync(path.join(rootDir, 'gallery'), { recursive: true });

  for (const name of filenames) {
    copyFileSync(path.join(fixtureImages, name), path.join(rootDir, name));
  }

  const galleryData = {
    title: 'Test',
    description: 'Test gallery',
    headerImage: filenames[0],
    metadata: {},
    sections: [{ images: filenames.map((filename) => ({ type: 'image', filename, width: 0, height: 0 })) }],
    subGalleries: { title: 'Sub', galleries: [] },
  };

  writeFileSync(path.join(rootDir, 'gallery', 'gallery.json'), JSON.stringify(galleryData, null, 2));
}

function setupGalleryJson(rootDir: string, filenames: string[]): void {
  mkdirSync(path.join(rootDir, 'gallery'), { recursive: true });

  const galleryData = {
    title: 'Test',
    description: 'Test gallery',
    headerImage: filenames[0],
    metadata: {},
    sections: [{ images: filenames.map((filename) => ({ type: 'image', filename, width: 0, height: 0 })) }],
    subGalleries: { title: 'Sub', galleries: [] },
  };

  writeFileSync(path.join(rootDir, 'gallery', 'gallery.json'), JSON.stringify(galleryData, null, 2));
}

function readGalleryJson(rootDir: string): { sections: { images: Record<string, unknown>[] }[] } {
  return JSON.parse(readFileSync(path.join(rootDir, 'gallery', 'gallery.json'), 'utf8'));
}

describe('processGalleryThumbnails progress persistence', () => {
  let tempDir: string;
  let filenames: string[];

  beforeEach(() => {
    tempDir = mkdtempSync(path.join(os.tmpdir(), 'spg-progress-'));
    filenames = readdirSync(fixtureImages)
      .filter((file) => file.toLowerCase().endsWith('.jpg'))
      .slice(0, 3);
    setupGallery(tempDir, filenames);
  });

  afterEach(() => {
    if (existsSync(tempDir)) {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test('persists thumbnails and timestamps and leaves no temporary file behind', async () => {
    const count = await processGalleryThumbnails(tempDir, createMockUI());

    expect(count).toBe(filenames.length);

    const data = readGalleryJson(tempDir);
    for (const image of data.sections[0].images) {
      const thumbnail = image.thumbnail as { path: string; blurHash?: string } | undefined;
      expect(thumbnail).toBeDefined();
      expect(thumbnail!.blurHash).toBeDefined();
      expect(image.lastMediaTimestamp).toBeDefined();
      expect(existsSync(path.join(tempDir, 'gallery', 'images', thumbnail!.path))).toBe(true);
    }

    // The atomic write should not leave the temporary file behind
    expect(existsSync(path.join(tempDir, 'gallery', 'gallery.json.tmp'))).toBe(false);
  });

  test('a second run resumes without regenerating existing thumbnails', async () => {
    await processGalleryThumbnails(tempDir, createMockUI());

    const imagesDir = path.join(tempDir, 'gallery', 'images');
    const firstRun = readdirSync(imagesDir).sort();
    const firstTimestamps = readGalleryJson(tempDir).sections[0].images.map((image) => image.lastMediaTimestamp);

    await expect(processGalleryThumbnails(tempDir, createMockUI())).resolves.toBe(0);

    const secondRun = readdirSync(imagesDir).sort();
    const secondTimestamps = readGalleryJson(tempDir).sections[0].images.map((image) => image.lastMediaTimestamp);

    // Already-processed files are skipped, so the thumbnails and their recorded timestamps are unchanged
    expect(secondRun).toEqual(firstRun);
    expect(secondTimestamps).toEqual(firstTimestamps);
  });

  test('rebuilds when effective settings change or a retina thumbnail is missing', async () => {
    const initial = { size: 80, edge: 'width', format: 'jpeg', quality: 70 } as const;
    const updated = { ...initial, size: 140 };
    const ui = createMockUI();

    await expect(processGalleryThumbnails(tempDir, ui, initial)).resolves.toBe(filenames.length);
    await expect(processGalleryThumbnails(tempDir, ui, updated)).resolves.toBe(filenames.length);
    expect(readGalleryJson(tempDir).sections[0].images[0].thumbnail).toMatchObject({ width: 140 });

    const quality = { ...updated, quality: 90 };
    await expect(processGalleryThumbnails(tempDir, ui, quality)).resolves.toBe(filenames.length);
    await expect(processGalleryThumbnails(tempDir, ui, quality)).resolves.toBe(0);

    const firstRetina = path.join(tempDir, 'gallery', 'images', `${path.parse(filenames[0]).name}@2x.jpg`);
    rmSync(firstRetina);
    await expect(processGalleryThumbnails(tempDir, ui, quality)).resolves.toBe(1);
    expect(existsSync(firstRetina)).toBe(true);
  });

  test('refreshes old thumbnail metadata once and keeps custom media fields', async () => {
    const ui = createMockUI();
    const settings = { size: 80, edge: 'width' } as const;
    await processGalleryThumbnails(tempDir, ui, settings);

    const data = readGalleryJson(tempDir);
    const first = data.sections[0].images[0];
    const thumbnail = first.thumbnail as { configKey?: string };
    delete thumbnail.configKey;
    first.alt = 'Custom caption';
    first.srcset = 'large.jpg 1920w';
    writeFileSync(path.join(tempDir, 'gallery', 'gallery.json'), JSON.stringify(data));

    await expect(processGalleryThumbnails(tempDir, ui, settings)).resolves.toBe(1);
    expect(readGalleryJson(tempDir).sections[0].images[0]).toMatchObject({
      alt: 'Custom caption',
      srcset: 'large.jpg 1920w',
      thumbnail: { configKey: expect.any(String) },
    });
    await expect(processGalleryThumbnails(tempDir, ui, settings)).resolves.toBe(0);
  });

  test('reports failed media files and exits non-zero', async () => {
    rmSync(tempDir, { recursive: true, force: true });
    tempDir = mkdtempSync(path.join(os.tmpdir(), 'spg-progress-'));
    copyFileSync(path.join(fixtureImages, 'img_1.jpg'), path.join(tempDir, 'img_1.jpg'));
    setupGalleryJson(tempDir, ['img_1.jpg', 'missing.jpg']);
    const ui = createMockUI();

    await expect(processGalleryThumbnails(tempDir, ui)).rejects.toThrow('Failed to process 1 media file');

    expect(ui.warn).toHaveBeenCalledWith(expect.stringContaining('missing.jpg'));

    const data = readGalleryJson(tempDir);
    expect(data.sections[0].images[0].thumbnail).toBeDefined();
    expect(data.sections[0].images[1].thumbnail).toBeUndefined();
  });
});
