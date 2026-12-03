# Infinite canvas (status row 3.14): plan

Not built yet. This is the plan the next milestone can follow.

## What the user gets

A notebook can be made as a canvas instead of pages. A canvas has no edges. You pan with two fingers (one when finger drawing is off), zoom from 10% to 400%, and write anywhere. The pen, lasso (move, resize, rotate, duplicate), pictures, links, scribble erase, hold to straighten, ruler, laser and recall covers all work as they do on a page. Export gives a PDF of the bounding box of the content, tiled onto A4 pages, or a single large page.

## Storage: no new tables

- A canvas is a notebook with one `notebook_pages` row: `template = 'canvas'`, `width = 0`, `height = 0`. Zero size marks it as unbounded.
- Strokes, text, `page_images`, `note_links` regions and recall covers keep page coordinates. These can now be negative or larger than 1000.
- Add `notebooks.kind` ('pages' | 'canvas') in the next migration, so the library can show a different icon and offer "New canvas".
- Reads use the existing `idx_strokes_page`. For very large canvases, add a tile index: a `stroke_tiles(page_id, tx, ty, stroke_id)` table keyed by 1024-unit tiles. Fill it on write and query it for the visible tiles only. Start without it and add it if loads of 10,000 or more strokes get slow; `bbox` is already stored per stroke.

## Rendering

`InkSurface` already draws in document space with `tx`, `ty` and `scale` shared values, and `controller.ts` keeps one cached `SkPicture` per page. For a canvas:

1. **Viewport** (`viewport.ts`): add an `unbounded` mode. In that mode `clampTranslation` lets the content move freely, with no page stack and no `DOC_MARGIN`. The layout becomes `{ offsets: [0], total: Infinity }`.
2. **Tiles instead of one picture.** One picture for a whole canvas would re-record everything on each change and grow without limit. Split the canvas into 2048-unit tiles. Each tile records its own `SkPicture` from the strokes whose `bbox` meets it (strokes that span a boundary go in both tiles; the picture clips). The controller marks only the touched tiles dirty after a commit, erase or transform.
3. **Draw only what is visible.** `visible` becomes a tile list worked out from the viewport each frame on the UI thread, using a shared value of tile keys. A tile's picture is recorded on the JS side when it first becomes visible. This uses the same pattern as `imageReady`, so it adds no per-frame JS work.
4. **Level of detail.** Below 35% zoom, record tiles at half resolution with simplified paths (`simplifyIndices` from `snap.ts` with a tolerance tied to the zoom). This keeps the cost of a zoomed-out view bounded.

## Interaction changes

- **Paper background:** draw a repeating pattern (grid, dots or plain) as a Skia shader in screen space. Only one rect is drawn per frame.
- **Navigation:** add "Fit content", "Back to last stroke" and a minimap. The minimap is a scaled overview of the tile pictures in a corner and shows only while panning.
- **Lasso and selection:** no changes. They already work in page coordinates, and selections inside one page are unbounded.
- **Recall covers, link hotspots and `OverlayLayer`:** these already work in page coordinates with `offsets[0] = 0`.
- **Page panel:** becomes a "Bookmarks" panel. A canvas bookmark saves a viewport (x, y, zoom). That needs a nullable `viewport_json` column on `page_bookmarks` in the next migration.

## Export

- **PDF:** take the bounding box of all content, split it into A4-proportioned tiles at the current page scale (k = 595 / 1000), skip empty tiles, and draw each tile with the existing `drawInk`, `drawTexts` and `drawImages`, translated. An option allows one large page instead.
- **Markdown:** text sorted top to bottom, the same as on pages.

## Tests

- Viewport: unbounded clamping, and fit-to-content maths.
- Tile assignment: strokes that cross tile edges, and dirty-tile tracking after a transform.
- PDF tiling: a content box that spans tiles gives the expected page count, and empty tiles are skipped.

## Hardware checks (⛔ until done on the tablet)

- Panning smoothness with 5,000 or more strokes on screen at 30% zoom.
- Writing latency while tiles are re-recorded nearby.
- Memory use with 50 or more visible tiles. Cap the picture cache with an LRU, the same way as the decoded image cache.
