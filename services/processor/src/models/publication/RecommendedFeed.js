import { createHash } from 'node:crypto';
import { Publication } from '../../schema/Publication.js';

// Read lightweight candidates in indexed publication-ID order. Each group is
// ranked before slicing client pages, so changing the requested limit preserves
// the order. Freezing only this group's remaining IDs keeps cursors bounded.
const WINDOW_SIZE = 128;
const DAY_MS = 86_400_000;
const ID = /^[a-f0-9]{24}$/;
const MAX_PACKED_LENGTH = WINDOW_SIZE * 16; // 12 bytes per ObjectId in base64url

function rankCandidate(publication, discovery) {
  const date = publication.createdAt ? new Date(publication.createdAt).getTime() : NaN;
  const publishedAt = Number.isFinite(date) ? date : publication._id.getTimestamp().getTime();
  const views = Math.max(0, Number(publication.views?.total) || 0);
  const engagement = discovery
    ? views + 3 * (publication.likes?.count || 0) + 4 * (publication.commentCount || 0) + 6 * (publication.shares || 0)
    : views;
  const bonus = Math.round(Math.min(14, 2 * Math.log2(Math.max(0, engagement) + 1)) * DAY_MS);
  return { id: String(publication._id), publishedAt, score: publishedAt + bonus };
}

function filterKey(query) {
  const selections = ['inferenceModel', 'videoModel', 'language'].map(field => (
    typeof query[field] === 'string' ? query[field].trim() : ''
  ));
  if (query.sort === 'discovery') selections.push('discovery');
  return createHash('sha256').update(JSON.stringify(selections)).digest('hex').slice(0, 16);
}

function encodeCursor(scope, before, remaining) {
  if (!before && !remaining.length) return null;
  const packed = Buffer.from(remaining.join(''), 'hex').toString('base64url');
  return ['r1', scope, before || '', packed].join('.');
}

function decodeCursor(cursor, scope) {
  const invalid = () => Object.assign(new Error('Invalid recommended publication cursor.'), { status: 400 });
  if (typeof cursor !== 'string' || cursor.length > MAX_PACKED_LENGTH + 64) throw invalid();
  const parts = cursor.split('.');
  const [version, key, before, packed] = parts;
  if (parts.length !== 4 || version !== 'r1' || key !== scope || (before && !ID.test(before))
      || (!before && !packed) || packed.length > MAX_PACKED_LENGTH || packed.length % 16 !== 0
      || !/^[A-Za-z0-9_-]*$/.test(packed)) throw invalid();
  const remaining = Buffer.from(packed, 'base64url').toString('hex').match(/.{24}/g) || [];
  if (new Set(remaining).size !== remaining.length) throw invalid();
  return { before, remaining };
}

export async function getRecommendedPublicationPage({ baseQuery, query, limit, cursor }) {
  const scope = filterKey(query);
  const discovery = query.sort === 'discovery';
  const projection = { _id: 1, createdAt: 1, 'views.total': 1 };
  if (discovery) Object.assign(projection, {
    'likes.count': 1, shares: 1, commentCount: { $cond: [{ $isArray: '$comments' }, { $size: '$comments' }, 0] },
  });
  let { before, remaining } = cursor ? decodeCursor(cursor, scope) : { before: null, remaining: [] };
  const selected = [];
  while (selected.length < limit) {
    if (!remaining.length) {
      const candidates = await Publication.find(before ? { ...baseQuery, _id: { $lt: before } } : baseQuery)
        .select(projection).sort({ _id: -1 }).limit(WINDOW_SIZE + 1).lean().exec();
      const page = candidates.slice(0, WINDOW_SIZE);
      before = candidates.length > WINDOW_SIZE ? String(page.at(-1)._id) : null;
      // Stable sort preserves descending ID order for ties, even for older
      // records that only carry their ObjectId timestamp.
      remaining = page.map(item => rankCandidate(item, discovery)).sort((a, b) => b.score - a.score || b.publishedAt - a.publishedAt)
        .map(item => item.id);
    }
    selected.push(...remaining.splice(0, limit - selected.length));
    if (!remaining.length && !before) break;
  }
  // Recheck moderation and requested filters on every read, including frozen
  // pages. Only hydrate the actual page, never the whole candidate window.
  const records = selected.length ? await Publication.find({ ...baseQuery, _id: { $in: selected } }).lean().exec() : [];
  const byId = new Map(records.map(record => [String(record._id), record]));
  return {
    items: selected.map(id => byId.get(id)).filter(Boolean),
    nextCursor: encodeCursor(scope, before, remaining),
  };
}
