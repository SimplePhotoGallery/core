import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

import {
  buildImageGalleryStructuredData,
  resolveGalleryData,
  serializeJsonLd,
  STRUCTURED_DATA_MAX_ITEMS,
} from '@simple-photo-gallery/common/theme';
import { copySync } from 'fs-extra';

import type { GalleryData, MediaFile } from '@simple-photo-gallery/common';

const fixturePath = path.resolve(process.cwd(), 'tests', 'fixtures', 'single');
const modernThemePath = path.resolve(process.cwd(), '..', 'themes', 'modern');
const tsxPath = path.resolve(process.cwd(), '..', 'node_modules', '.bin', 'tsx');
const cliPath = path.resolve(process.cwd(), 'src', 'index.ts');

const MALICIOUS = '</script><script>alert(1)</script>';

function createGallery(overrides: Partial<GalleryData> = {}, images?: MediaFile[]): GalleryData {
  return {
    title: 'Trip',
    description: 'A **great** [trip](https://example.com)',
    headerImage: 'a.jpg',
    metadata: {},
    sections: [
      {
        images: images ?? [
          {
            type: 'image',
            filename: 'a.jpg',
            alt: 'Sunset at **Mount Fuji**',
            width: 1200,
            height: 800,
            thumbnail: { path: 'a.avif', pathRetina: 'a@2x.avif', width: 300, height: 200 },
          },
          { type: 'video', filename: 'clip.mp4', width: 1920, height: 1080 },
        ],
      },
    ],
    subGalleries: { title: 'Sub Galleries', galleries: [] },
    ...overrides,
  };
}

async function build(gallery: GalleryData) {
  return buildImageGalleryStructuredData(await resolveGalleryData(gallery));
}

describe('buildImageGalleryStructuredData', () => {
  test('describes the gallery and resolves media URLs against the gallery URL', async () => {
    const data = await build(
      createGallery({
        url: 'https://photos.example.com/trip',
        metadata: { language: 'en', author: 'Jane Doe', image: '/gallery/images/social-media-card.jpg' },
      }),
    );

    expect(data).toEqual({
      '@context': 'https://schema.org',
      '@type': 'ImageGallery',
      name: 'Trip',
      description: 'A great trip',
      url: 'https://photos.example.com/trip',
      inLanguage: 'en',
      author: { '@type': 'Person', name: 'Jane Doe' },
      image: 'https://photos.example.com/gallery/images/social-media-card.jpg',
      mainEntity: {
        '@type': 'ItemList',
        numberOfItems: 2,
        itemListElement: [
          {
            '@type': 'ImageObject',
            name: 'Sunset at Mount Fuji',
            caption: 'Sunset at Mount Fuji',
            contentUrl: 'https://photos.example.com/trip/a.jpg',
            thumbnailUrl: 'https://photos.example.com/trip/gallery/images/a.avif',
            width: 1200,
            height: 800,
          },
          {
            '@type': 'VideoObject',
            name: 'clip.mp4',
            contentUrl: 'https://photos.example.com/trip/clip.mp4',
            width: 1920,
            height: 1080,
          },
        ],
      },
    });
  });

  test('uses absolute media and thumbnail base URLs without a gallery URL and omits relative URLs', async () => {
    const data = await build(
      createGallery({ mediaBaseUrl: 'https://cdn.example.com/photos', metadata: { image: '/social.jpg' } }),
    );

    expect(data).not.toHaveProperty('url');
    expect(data).not.toHaveProperty('image');
    const items = (data!.mainEntity as { itemListElement: Record<string, unknown>[] }).itemListElement;
    expect(items[0].contentUrl).toBe('https://cdn.example.com/photos/a.jpg');
    // The thumbnail is a relative path and there is no base URL, so it is left out
    expect(items[0]).not.toHaveProperty('thumbnailUrl');
  });

  test('omits the item list when no media URL can be made absolute', async () => {
    const data = await build(createGallery());

    expect(data).toMatchObject({ '@type': 'ImageGallery', name: 'Trip' });
    expect(data).not.toHaveProperty('mainEntity');
    expect(JSON.stringify(data)).not.toContain('a.jpg');
  });

  test('prefers the canonical URL and keeps explicit absolute media URLs', async () => {
    const data = await build(
      createGallery({ url: 'https://example.com/trip/', metadata: { canonicalUrl: 'https://www.example.com/trip/' } }, [
        { type: 'image', filename: 'a.jpg', url: 'https://img.example.net/a.jpg', width: 10, height: 10 },
      ]),
    );

    expect(data!.url).toBe('https://www.example.com/trip/');
    const items = (data!.mainEntity as { itemListElement: Record<string, unknown>[] }).itemListElement;
    expect(items[0].contentUrl).toBe('https://img.example.net/a.jpg');
  });

  test('caps the listed items and reports the total count', async () => {
    const images: MediaFile[] = Array.from({ length: STRUCTURED_DATA_MAX_ITEMS + 25 }, (_, index) => ({
      type: 'image',
      filename: `img_${index}.jpg`,
      width: 100,
      height: 100,
    }));
    const data = await build(createGallery({ url: 'https://example.com/' }, images));
    const list = data!.mainEntity as { numberOfItems: number; itemListElement: unknown[] };

    expect(list.itemListElement).toHaveLength(STRUCTURED_DATA_MAX_ITEMS);
    expect(list.numberOfItems).toBe(STRUCTURED_DATA_MAX_ITEMS + 25);
  });

  test('can be disabled with metadata.structuredData', async () => {
    await expect(
      build(createGallery({ url: 'https://example.com/', metadata: { structuredData: false } })),
    ).resolves.toBeUndefined();
  });

  test('strips markup and HTML from captions', async () => {
    const data = await build(
      createGallery({ url: 'https://example.com/' }, [
        { type: 'image', filename: 'a.jpg', alt: `<b>bold</b> ${MALICIOUS} & more`, width: 1, height: 1 },
      ]),
    );
    const caption = (data!.mainEntity as { itemListElement: Record<string, unknown>[] }).itemListElement[0].caption;

    expect(caption).not.toMatch(/<\/?(b|script)/);
    expect(caption).toContain('& more');
  });
});

describe('serializeJsonLd', () => {
  test('escapes characters that could break out of the script element', () => {
    const data = { name: `${MALICIOUS} & <!-- \u2028\u2029` };
    const serialized = serializeJsonLd(data);

    expect(serialized).not.toMatch(/[<>&\u2028\u2029]/);
    expect(serialized).toContain(String.raw`\u003c/script\u003e`);
    expect(serialized).toContain(String.raw`\u2028\u2029`);
    expect(JSON.parse(serialized)).toEqual(data);
  });
});

describe('structured data in the built gallery', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(path.join(os.tmpdir(), 'spg-structured-data-'));
    copySync(fixturePath, tempDir);
  });

  afterEach(() => {
    if (existsSync(tempDir)) {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  const runCli = (args: string[]) =>
    execFileSync(tsxPath, [cliPath, ...args], { env: { ...process.env, SPG_TELEMETRY_PROVIDER: 'none' }, stdio: 'pipe' });

  const readJsonLdScripts = (html: string) =>
    [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\S\s]*?)<\/script>/g)].map((match) => match[1]);

  test('renders one escaped ImageGallery JSON-LD script', () => {
    runCli(['init', '--photos', tempDir, '--default']);

    const galleryJsonPath = path.join(tempDir, 'gallery', 'gallery.json');
    const galleryData = JSON.parse(readFileSync(galleryJsonPath, 'utf8')) as GalleryData;
    galleryData.title = `Trip ${MALICIOUS}`;
    galleryData.url = 'https://photos.example.com/trip/';
    galleryData.sections[0].images[0].alt = `Caption ${MALICIOUS}\u2028next`;
    writeFileSync(galleryJsonPath, JSON.stringify(galleryData, null, 2));

    runCli(['build', '--gallery', tempDir, '--theme', modernThemePath]);

    const html = readFileSync(path.join(tempDir, 'index.html'), 'utf8');
    const scripts = readJsonLdScripts(html);
    expect(scripts).toHaveLength(1);
    expect(scripts[0]).not.toMatch(/<\/script|[<>\u2028]/i);

    const data = JSON.parse(scripts[0]);
    expect(data['@type']).toBe('ImageGallery');
    expect(data.name).toBe(`Trip ${MALICIOUS}`);
    expect(data.url).toBe('https://photos.example.com/trip/');
    expect(data.image).toBe('https://photos.example.com/trip/gallery/images/social-media-card.jpg');
    expect(data.mainEntity.numberOfItems).toBe(3);
    expect(data.mainEntity.itemListElement.map((item: { contentUrl: string }) => item.contentUrl)).toEqual([
      'https://photos.example.com/trip/img_1.jpg',
      'https://photos.example.com/trip/img_2.jpg',
      'https://photos.example.com/trip/img_3.jpg',
    ]);
    expect(data.mainEntity.itemListElement[0].thumbnailUrl).toBe(
      'https://photos.example.com/trip/gallery/images/img_1.avif',
    );
    expect(data.mainEntity.itemListElement[0].caption).toContain('Caption');
  });

  test('omits the script when structured data is disabled', () => {
    runCli(['init', '--photos', tempDir, '--default']);

    const galleryJsonPath = path.join(tempDir, 'gallery', 'gallery.json');
    const galleryData = JSON.parse(readFileSync(galleryJsonPath, 'utf8')) as GalleryData;
    galleryData.metadata.structuredData = false;
    writeFileSync(galleryJsonPath, JSON.stringify(galleryData, null, 2));

    runCli(['build', '--gallery', tempDir, '--theme', modernThemePath, '--no-thumbnails']);

    const html = readFileSync(path.join(tempDir, 'index.html'), 'utf8');
    expect(readJsonLdScripts(html)).toHaveLength(0);
  });
});
