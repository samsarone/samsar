import { useMemo } from 'react';
import { useMediaQuery } from 'react-responsive';

const layouts = {
  small: { targetRatio: 1, maxItems: 2, maxHeight: 370, gap: 12 },
  medium: { targetRatio: 2.5, maxItems: 3, maxHeight: 440, gap: 16 },
  large: { targetRatio: 3.4, maxItems: 4, maxHeight: 500, gap: 16 },
};

export function usePublicationLayout() {
  const large = useMediaQuery({ minWidth: 1024 });
  const medium = useMediaQuery({ minWidth: 640 });
  return large ? layouts.large : medium ? layouts.medium : layouts.small;
}

// Lay out each fetched batch independently so appending a cursor leaves the
// reader's current row, keyboard focus and scroll position intact.
function publicationRows(items, { targetRatio, maxItems }) {
  const rows = [];
  for (const item of items) {
    const row = rows.at(-1);
    if (!row || row.items.length === maxItems
      || Math.abs(row.ratio - targetRatio) <= Math.abs(row.ratio + item.aspectRatio - targetRatio)) {
      rows.push({ items: [item], ratio: item.aspectRatio });
    } else {
      row.items.push(item);
      row.ratio += item.aspectRatio;
    }
  }
  return rows;
}

export default function PublicationMosaic({ items, layout, renderTile }) {
  const rows = useMemo(() => publicationRows(items, layout), [items, layout]);
  return <div className="flex w-full flex-col" style={{ gap: layout.gap }}>
    {rows.map((row) => <div key={row.items[0].id} className="flex w-full items-start" style={{
      gap: layout.gap, maxWidth: layout.maxHeight * row.ratio + layout.gap * (row.items.length - 1),
    }}>
      {row.items.map((item) => <div key={item.id} className="min-w-0" style={{ flex: `${100 * item.aspectRatio / row.ratio} 1 0px` }}>
        {renderTile(item)}
      </div>)}
    </div>)}
  </div>;
}
