import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTargetImageDimensions,
  estimateDataUrlBytes,
  shouldCompressImageFile,
} from './imageCompress.ts';

describe('imageCompress pure helpers', () => {
  it('skips non-image files and files below threshold', () => {
    assert.equal(shouldCompressImageFile(500 * 1024, 'application/pdf', 280 * 1024), false);
    assert.equal(shouldCompressImageFile(120 * 1024, 'image/jpeg', 280 * 1024), false);
    assert.equal(shouldCompressImageFile(0, 'image/png', 100), false);
  });

  it('flags large jpeg/png/webp images for compression', () => {
    assert.equal(shouldCompressImageFile(900 * 1024, 'image/jpeg', 280 * 1024), true);
    assert.equal(shouldCompressImageFile(400 * 1024, 'image/png', 280 * 1024), true);
    assert.equal(shouldCompressImageFile(600 * 1024, 'image/webp', 280 * 1024), true);
  });

  it('preserves dimensions when already within maxDimension', () => {
    assert.deepEqual(computeTargetImageDimensions(1024, 768, 1600), { width: 1024, height: 768 });
  });

  it('scales landscape and portrait images proportionally', () => {
    const land = computeTargetImageDimensions(4000, 2000, 1600);
    assert.deepEqual(land, { width: 1600, height: 800 });

    const port = computeTargetImageDimensions(1800, 3600, 1200);
    assert.deepEqual(port, { width: 600, height: 1200 });
  });

  it('estimates decoded byte length accurately from base64 data URLs', () => {
    assert.equal(estimateDataUrlBytes('data:image/jpeg;base64,AAAA'), 3);
    assert.equal(estimateDataUrlBytes('data:image/jpeg;base64,AA=='), 1);
    assert.equal(estimateDataUrlBytes('invalid'), 0);
  });
});
