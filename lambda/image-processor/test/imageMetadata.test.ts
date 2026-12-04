import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseImageDimensions } from '../src/imageMetadata.js';

describe('Lambda image metadata parser', () => {
  it('parses PNG IHDR dimensions', () => {
    const pngHeader = new Uint8Array(24);
    pngHeader.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    const view = new DataView(pngHeader.buffer);
    view.setUint32(16, 1920, false);
    view.setUint32(20, 1080, false);

    assert.deepEqual(parseImageDimensions(pngHeader), {
      width: 1920,
      height: 1080,
    });
  });

  it('parses GIF dimensions', () => {
    const gifHeader = new Uint8Array(24);
    gifHeader.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 0); // GIF89a
    const view = new DataView(gifHeader.buffer);
    view.setUint16(6, 640, true);
    view.setUint16(8, 480, true);

    assert.deepEqual(parseImageDimensions(gifHeader), {
      width: 640,
      height: 480,
    });
  });

  it('returns null for unknown binary buffers', () => {
    const randomBytes = new Uint8Array(32).fill(0x11);
    assert.equal(parseImageDimensions(randomBytes), null);
  });
});
