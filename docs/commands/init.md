# init

Scans a folder for images and videos and creates a `gallery.json` file.

```bash
spg init [options]
```

## How it works

This command initializes a new gallery by scanning a folder (and optionally its subfolders) for images and videos. The command will prompt you to enter:

- Gallery title
- Gallery description
- Header image (selected from your photos)
- URL where the gallery will be hosted

All of these settings can later be edited in the `gallery.json` file.

> **Note:** The URL is important if you want the automatically generated social media images to work correctly, as it needs to be an absolute URL.

> **Tip:** Theme and thumbnail settings can be specified via CLI flags (`--theme`, `--thumbnail-size`, `--thumbnail-edge`) for users who know what they want upfront. These are stored in `gallery.json` and follow the [configuration hierarchy](../configuration.md#thumbnail-configuration): CLI → gallery.json → themeConfig.json → built-in defaults.

After that, the command will create a `gallery` folder and a `gallery.json` file in it. The `gallery.json` file contains all the information about the gallery, including the title, description, header image, URL, thumbnail settings (if specified), and all images and videos in the gallery.

## Options

| Option                        | Description                                                | Default               |
| ----------------------------- | ---------------------------------------------------------- | --------------------- |
| `-p, --photos <path>`         | Path to folder containing photos                           | Current directory     |
| `-g, --gallery <path>`        | Where to create the gallery                                | Same as photos folder |
| `-r, --recursive`             | Create galleries from subdirectories                       | `false`               |
| `-d, --default`               | Use default settings (skip prompts)                        | `false`               |
| `-f, --force`                 | Force override existing galleries without asking           | `false`               |
| `--cta-banner`                | Add a Simple Photo Gallery CTA banner to the gallery       | `false`               |
| `--sidecar-captions`          | Read captions from Markdown sidecar files (`photo.jpg.md`) | `false`               |
| `--theme <package\|path>`     | Theme to store in gallery.json                             | None                  |
| `--thumbnail-size <pixels>`   | Thumbnail size in pixels to store in gallery.json          | Theme/default (300)   |
| `--thumbnail-edge <mode>`     | Size application mode: auto, width, or height              | Theme/default (auto)  |
| `-v, --verbose`               | Show detailed output                                       |                       |
| `-q, --quiet`                 | Only show warnings/errors                                  |                       |
| `-h, --help`                  | Show command help                                          |                       |

## Examples

```bash
# Create gallery in current folder
spg init

# Scan specific folder
spg init -p /path/to/photos

# Create gallery in different location
spg init -p /photos -g /gallery

# Scan subdirectories and create multiple galleries
spg init -r

# Skip interactive prompts
spg init -d

# Read captions from Markdown files next to the photos (see Gallery Configuration > Captions)
spg init --sidecar-captions

# Force override existing gallery
spg init -f

# Combine options
spg init -r -d -f

# Initialize with a specific theme and thumbnail settings
spg init --theme @simple-photo-gallery/theme-modern --thumbnail-size 400

# Initialize with custom thumbnail edge mode
spg init --thumbnail-size 300 --thumbnail-edge height
```

## Creating the gallery in a folder other than the photos folder

The simplest way to create the gallery is in the same folder where your photos are. However, this means you will have the `index.html` file and the `gallery` folder alongside your photos. If you want to keep your photo folders clean and not add any files, you can create the gallery in a different folder using the `-g` flag.

If you do this, you will need to choose how the gallery links to your photos and there are two options for that:

### Copy all photos to the gallery folder

This is the simplest option and will copy all photos to the `gallery` folder. This is the default option, and you will be able to upload the entire gallery folder to your hosting provider.

### Link to photos uploaded separately

If you want to avoid copying the photos to the gallery folder, you can tell Simple Photo Gallery the URL where they are uploaded and upload them separately from the gallery. For this, you can use the `-b` or `--base-url` option in the [`simple-photo-gallery build`](./build.md) command.

This is especially useful for large galleries as static page hosting providers often have a limit on the size of the files you can upload. In this case, you can upload the photos to some kind of bucket storage that doesn't support hosting sites like for example [Cloudflare R2](https://www.cloudflare.com/developer-platform/r2/), [AWS S3](https://aws.amazon.com/s3/) or [DigitalOcean Spaces](https://www.digitalocean.com/products/spaces), while you keep hosting the gallery itself on another provider like [Cloudflare Pages](https://pages.cloudflare.com/), [GitHub Pages](https://pages.github.com/), [Vercel](https://vercel.com/) or [Netlify](https://www.netlify.com/).

Keep in mind that the local files will be used when scanning the photos and when generating the thumbnails. The URL where they are hosted will only be used to link to them in the gallery.

## Recursive gallery initialization

The `-r` or `--recursive` flag can be used to create galleries from all subdirectories of the photos folder. This is useful if you have a lot of photos in subdirectories and you want to create a gallery for each subdirectory.

```bash
spg init -r
```

The command will recursively scan all subdirectories of the photos folder and create a separate gallery for each subdirectory. This has the same effect as running the command multiple times with the `-p` flag set to each subdirectory.

What the recursive option does in addition is create links between the galleries, and sub-galleries will appear as links in each folder's gallery. This way, you can navigate between the galleries and sub-galleries.

> **Note:** If you have a lot of subdirectories, you might want to use the `-d` or `--default` flag to skip the interactive prompts.

## Overriding existing galleries

By default, if a gallery already exists in the target directory, the command will ask you whether you want to override it. You can use the `-f` or `--force` flag to skip this confirmation and automatically override any existing galleries.

```bash
# Force override without confirmation
spg init -f

# Useful in scripts and automated workflows
spg init -p /photos -f -d
```

This is particularly useful when:

- Running the command in automated scripts or CI/CD pipelines
- Re-initializing galleries after making changes to your photos
- You want to reset your gallery configuration
