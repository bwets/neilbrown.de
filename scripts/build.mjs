// Builds the site into _site/: resizes the photos listed in gallery.yml
// and injects the gallery into index.html.
import { readFile, writeFile, mkdir, copyFile, cp, rm, access } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import YAML from 'yaml';

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, '_site');

const FULL = 1600; // longest side of the enlarged photo
const THUMB = 800; // longest side of the thumbnail

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const slugify = (s) =>
  s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'photo';

async function exists(p) {
  try { await access(p); return true; } catch { return false; }
}

async function readGallery() {
  const file = path.join(root, 'gallery.yml');
  if (!(await exists(file))) return [];
  const data = YAML.parse(await readFile(file, 'utf8')) ?? {};
  return Array.isArray(data.photos) ? data.photos : [];
}

async function buildPhotos(entries) {
  const items = [];
  for (const [i, entry] of entries.entries()) {
    const image = typeof entry === 'string' ? entry : entry?.image;
    if (!image) continue;
    // Pages CMS stores "/photos/name.jpg"; accept "photos/name.jpg" too.
    const src = path.join(root, image.replace(/^\/+/, ''));
    if (!(await exists(src))) {
      console.warn(`Skipping missing photo: ${image}`);
      continue;
    }
    const base = `${String(i + 1).padStart(3, '0')}-${slugify(path.parse(src).name)}`;
    try {
      // rotate() applies the EXIF orientation; output carries no metadata (no GPS).
      const full = await sharp(src).rotate()
        .resize(FULL, FULL, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 82 })
        .toFile(path.join(out, 'photos', `${base}.webp`));
      const thumb = await sharp(src).rotate()
        .resize(THUMB, THUMB, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 78 })
        .toFile(path.join(out, 'photos', `${base}-thumb.webp`));
      items.push({
        caption: typeof entry === 'object' && entry.caption ? String(entry.caption) : '',
        full: `photos/${base}.webp`,
        thumb: `photos/${base}-thumb.webp`,
        width: thumb.width,
        height: thumb.height,
      });
      console.log(`Photo ${base}: ${full.width}x${full.height}`);
    } catch (err) {
      console.warn(`Skipping unreadable photo ${image}: ${err.message}`);
    }
  }
  return items;
}

function galleryHtml(items) {
  return items.map((p) => {
    const alt = escapeHtml(p.caption || 'Work by Neil Brown');
    const caption = p.caption ? `<figcaption>${escapeHtml(p.caption)}</figcaption>` : '';
    return `<figure class="gallery-item"><a href="${p.full}" data-caption="${escapeHtml(p.caption)}">` +
      `<img src="${p.thumb}" width="${p.width}" height="${p.height}" loading="lazy" alt="${alt}"></a>${caption}</figure>`;
  }).join('\n          ');
}

await rm(out, { recursive: true, force: true });
await mkdir(path.join(out, 'photos'), { recursive: true });

const items = await buildPhotos(await readGallery());

let html = await readFile(path.join(root, 'index.html'), 'utf8');
if (items.length) {
  html = html.replace(/<!-- \/?IF-GALLERY -->\n?/g, '').replace('<!-- GALLERY -->', galleryHtml(items));
} else {
  // No photos yet: drop the gallery section and its nav link.
  html = html.replace(/[ \t]*<!-- IF-GALLERY -->[\s\S]*?<!-- \/IF-GALLERY -->\n?/g, '');
}
await writeFile(path.join(out, 'index.html'), html);
await copyFile(path.join(root, 'style.css'), path.join(out, 'style.css'));
await cp(path.join(root, 'assets'), path.join(out, 'assets'), { recursive: true });

console.log(`Built _site with ${items.length} photo(s).`);
