// Drive logo library — dynamically lists Drive folders at runtime so new logos
// appear automatically without any manifest updates or redeployments.
//
// Source folders:
//   Investors: https://drive.google.com/drive/folders/1QseEiCC11A5XnRNInl6nDFCUoPpONpK-
//   Companies: https://drive.google.com/drive/folders/1tbsbP6OjKT_8qm-cAcqHdrMcPVaNfckY
//
// To add a logo: upload the file to the Drive folder. It appears on next cache refresh.
// The Drive folders are shared as "Anyone with the link" so the API key can list them.

const API_KEY = process.env.NEXT_PUBLIC_GOOGLE_SHEETS_API_KEY ?? '';

const FOLDER_IDS = {
  investors: '1QseEiCC11A5XnRNInl6nDFCUoPpONpK-',
  companies:  '1tbsbP6OjKT_8qm-cAcqHdrMcPVaNfckY',
} as const;

// How long to cache the folder listing (slug → fileId map)
const FOLDER_TTL_MS = 10 * 60 * 1000; // 10 minutes

// How long to cache fetched image bytes
const IMAGE_TTL_MS = 10 * 60 * 1000; // 10 minutes

// ── Slug helpers ─────────────────────────────────────────────────────────────

function slugify(str: string): string {
  return str
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '');
}

/** Convert a Drive filename to the slug used in logo API routes.
 *  e.g. "Bungalow Capital.png" → "bungalow-capital"
 *       "First-Round.png"      → "first-round"
 *       "Also-Capital.png"     → "also-capital"
 */
function filenameToSlug(filename: string): string {
  const base = filename.replace(/\.[^.]+$/, ''); // strip extension
  return slugify(base);
}

// ── Folder listing cache ──────────────────────────────────────────────────────

interface FolderCache {
  map: Map<string, string>; // slug → fileId
  expiresAt: number;
}

const folderCache: Record<string, FolderCache> = {};

async function buildSlugMap(folderId: string): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  let pageToken = '';

  do {
    const params = new URLSearchParams({
      q: `'${folderId}' in parents`,
      fields: 'nextPageToken,files(id,name)',
      pageSize: '1000',
      key: API_KEY,
    });
    if (pageToken) params.set('pageToken', pageToken);

    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files?${params}`,
      { cache: 'no-store' }
    );
    if (!res.ok) break;

    const data = await res.json();
    for (const file of (data.files ?? [])) {
      const slug = filenameToSlug(file.name as string);
      if (slug) map.set(slug, file.id as string);
    }

    pageToken = data.nextPageToken ?? '';
  } while (pageToken);

  return map;
}

// In-flight promises — deduplicate concurrent folder listing requests so a burst
// of simultaneous logo requests (e.g. page load) only triggers ONE Drive API call.
const folderFetch: Record<string, Promise<Map<string, string>>> = {};

async function getSlugMap(kind: 'investors' | 'companies'): Promise<Map<string, string>> {
  const folderId = FOLDER_IDS[kind];
  const cached = folderCache[folderId];
  if (cached && cached.expiresAt > Date.now()) return cached.map;

  // If a listing is already in flight, reuse it instead of making another
  if (!folderFetch[folderId]) {
    folderFetch[folderId] = buildSlugMap(folderId).then(map => {
      folderCache[folderId] = { map, expiresAt: Date.now() + FOLDER_TTL_MS };
      delete folderFetch[folderId];
      return map;
    }).catch(() => {
      delete folderFetch[folderId];
      return new Map<string, string>();
    });
  }

  return folderFetch[folderId];
}

// ── Image byte cache ──────────────────────────────────────────────────────────

const imageCache = new Map<string, { buf: Buffer; mime: string; expiresAt: number }>();

// ── Public API ────────────────────────────────────────────────────────────────

export async function sharedLogo(
  kind: 'investors' | 'companies',
  slug: string
): Promise<{ buf: Buffer; mime: string } | null> {
  const slugMap = await getSlugMap(kind);

  // Try exact slug, then slug with hyphens removed (handles legacy mismatches)
  const fileId = slugMap.get(slug) ?? slugMap.get(slug.replace(/-/g, ''));
  if (!fileId) return null;

  // Return cached image bytes if still fresh
  const cached = imageCache.get(fileId);
  if (cached && cached.expiresAt > Date.now()) return cached;

  // Fetch image via lh3 — works for "anyone with the link" files without
  // needing Drive API download scope. The folder listing gives us current
  // fileIds so new uploads are always picked up fresh.
  const res = await fetch(
    `https://lh3.googleusercontent.com/d/${fileId}`,
    { headers: { 'User-Agent': 'Mozilla/5.0' }, cache: 'no-store' }
  );
  if (!res.ok) return null;

  const buf = Buffer.from(await res.arrayBuffer());
  const mime = res.headers.get('content-type') ?? 'image/png';
  const entry = { buf, mime, expiresAt: Date.now() + IMAGE_TTL_MS };
  imageCache.set(fileId, entry);
  return entry;
}
