import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  r2Url,
  cfImg,
  cfSrcset,
  photoLabel,
  shuffle,
  packRows,
} from '../src/lib/gallery.ts';

describe('Gallery URL & label helpers', () => {
  it('encodes filenames with spaces in R2 and Cloudflare Image Resizing URLs', () => {
    const url = r2Url('flying dutchman.webp');
    assert.ok(url.endsWith('/flying%20dutchman.webp'));

    const resized = cfImg('flying dutchman.webp', 600);
    assert.ok(resized.includes('/cdn-cgi/image/width=600,quality=80,format=auto/'));
    assert.ok(resized.endsWith('/flying%20dutchman.webp'));

    const srcset = cfSrcset('cat1.webp');
    assert.ok(srcset.includes('400w'));
    assert.ok(srcset.includes('1280w'));
  });

  it('formats accessible photo labels from filenames', () => {
    assert.equal(photoLabel('flying_dutchman.webp'), 'flying dutchman');
    assert.equal(photoLabel('dinoball-.webp'), 'dinoball');
    assert.equal(photoLabel('.webp'), 'photo');
  });
});

describe('shuffle and packRows', () => {
  it('shuffles without mutating the input or losing elements', () => {
    const input = [1, 2, 3, 4, 5, 6, 7, 8];
    const out = shuffle(input);
    assert.notEqual(out, input);
    assert.deepEqual([...out].sort((a, b) => a - b), input);
  });

  it('packs portrait (cost 1) and landscape (cost 2) items into rows of max 4 columns', () => {
    const items = [
      { id: 1, landscape: false },
      { id: 2, landscape: false },
      { id: 3, landscape: true },
      { id: 4, landscape: true },
      { id: 5, landscape: false },
      { id: 6, landscape: false },
      { id: 7, landscape: true },
    ];
    const rows = packRows(items, (x) => x.landscape);

    for (const row of rows) {
      assert.ok(row.cols <= 4, `row exceeded 4 cols: ${row.cols}`);
      const actualCols = row.items.reduce((sum, x) => sum + (x.landscape ? 2 : 1), 0);
      assert.equal(actualCols, row.cols);
    }

    // First mixed row puts landscape on the left, second mixed row alternates to the right
    assert.equal(rows[0].items[0].landscape, true);
    assert.equal(rows[1].items[0].landscape, false);
    assert.equal(rows[1].items[rows[1].items.length - 1].landscape, true);
  });
});
