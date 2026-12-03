import { GalleryDataSchema } from '../../common/src/gallery';
import { resolveGalleryData } from '../../common/src/theme';

function galleryWith(overrides: Record<string, unknown>) {
  return GalleryDataSchema.parse({
    title: 'Gallery',
    description: '',
    headerImage: 'hero.jpg',
    metadata: {},
    subGalleries: { title: '', galleries: [] },
    sections: [],
    ...overrides,
  });
}

describe('custom stylesheet', () => {
  test('passes the stylesheet URL from gallery.json through to themes', async () => {
    const resolved = await resolveGalleryData(galleryWith({ stylesheetUrl: ' custom.css ' }));

    expect(resolved.stylesheetUrl).toBe('custom.css');
  });

  test('omits the stylesheet when it is not set or empty', async () => {
    const unset = await resolveGalleryData(galleryWith({}));
    const empty = await resolveGalleryData(galleryWith({ stylesheetUrl: '  ' }));

    expect(unset.stylesheetUrl).toBeUndefined();
    expect(empty.stylesheetUrl).toBeUndefined();
  });

  test('rejects non-string stylesheet URLs', () => {
    expect(() => galleryWith({ stylesheetUrl: ['a.css'] })).toThrow();
  });
});
