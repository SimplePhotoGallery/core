# Media format fixtures

Tiny real files, one per extension the CLI supports, used by `tests/media-formats.test.ts`. Every file has a unique basename so the formats are tested independently of each other.

- Images are 120 × 80 pixels (the alpha PNG is 80 × 120) with a red block in the top-left corner and blue elsewhere, so a thumbnail that was rotated or mirrored by mistake shows blue in that corner.
- `image-exif-orientation-6.jpg` is stored as 80 × 120 pixels with EXIF orientation 6 and `image-exif-orientation-3.jpg` is stored upside down with orientation 3. Both display as the 120 × 80 image.
- `image-gif-animated.gif` has two frames; thumbnails use the first one.
- Videos are one second of the same pattern at 5 fps without audio, in H.264 (mp4, MP4, mov, m4v, mkv), VP9 (webm), MPEG-4 Part 2 (avi, 3gp), WMV2 (wmv) and Sorenson H.263 (flv).
- `video-rotated-portrait.mp4` stores 120 × 80 pixels with a 90° display matrix, the way phones record portrait video, so it displays as 80 × 120.
- `corrupt-image.jpg` and `corrupt-video.mp4` are plain text with a media extension.

Regenerate the files from the repository root after `yarn install` with:

```sh
sh gallery/tests/fixtures/formats/generate.sh
```

The script needs FFmpeg with libx264, libvpx and libvpx-vp9. Encoders don't produce byte-identical files across versions, but the dimensions, orientation and markers the tests check stay the same.
