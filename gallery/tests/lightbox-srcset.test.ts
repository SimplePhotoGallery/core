import { GalleryDataSchema, MediaFileSchema } from '../../common/src/gallery';
import { resolveGalleryData } from '../../common/src/theme';

describe('lightbox responsive images', () => {
  test('validates and resolves media srcset data', async () => {
    const srcset = 'https://cdn.example/photo-1280.avif 1280w, https://cdn.example/photo-1920.avif 1920w';
    const galleryData = GalleryDataSchema.parse({
      title: 'Gallery',
      description: '',
      headerImage: 'hero.jpg',
      metadata: {},
      subGalleries: {
        title: '',
        galleries: [],
      },
      sections: [
        {
          images: [
            {
              type: 'image',
              filename: 'photo.jpg',
              width: 4000,
              height: 3000,
              srcset,
            },
          ],
        },
      ],
    });

    const resolved = await resolveGalleryData(galleryData);

    expect(resolved.sections[0].images[0].srcset).toBe(srcset);
  });
});

describe('lightbox video sources', () => {
  const sources = [
    { src: 'variants/mobile.mp4', type: 'video/mp4', media: '(max-width: 900px)' },
    { src: 'https://cdn.example/full.mp4', type: 'video/mp4' },
  ];

  test.each([sources, [], undefined].map((videoSources) => ({ videoSources })))(
    'resolves ordered sources and uses the original for an empty or omitted list',
    async ({ videoSources }) => {
      const media = { type: 'video', filename: 'clip.mov', width: 1920, height: 1080, videoSources };
      const gallery = GalleryDataSchema.parse({
        title: 'Gallery',
        description: '',
        headerImage: '',
        metadata: {},
        subGalleries: { title: '', galleries: [] },
        sections: [{ images: [media] }],
      });
      const { sections } = await resolveGalleryData(gallery);
      expect(sections[0].images[0].videoSources).toEqual(videoSources?.length ? sources : undefined);
      expect(sections[0].images[0].imagePath).toBe('clip.mov');
    },
  );

  test('rejects a video source missing its URL', () => {
    const media = { type: 'video', filename: 'clip.mov', width: 1, height: 1, videoSources: [{ type: 'video/mp4' }] };
    expect(MediaFileSchema.safeParse(media).success).toBe(false);
  });
});
