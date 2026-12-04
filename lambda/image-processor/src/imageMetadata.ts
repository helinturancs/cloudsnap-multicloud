export interface ImageDimensions {
  width: number;
  height: number;
}

/**
 * Extracts image width and height from raw PNG, GIF, JPEG, or WebP headers
 * without native image binaries so the Lambda stays small and portable.
 */
export function parseImageDimensions(buf: Uint8Array): ImageDimensions | null {
  if (buf.length < 24) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A, IHDR width/height at offsets 16..23
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    return {
      width: view.getUint32(16, false),
      height: view.getUint32(20, false),
    };
  }

  // GIF87a / GIF89a: width/height little-endian at offsets 6..9
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) {
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    return {
      width: view.getUint16(6, true),
      height: view.getUint16(8, true),
    };
  }

  // JPEG: scan SOF0..SOF3 markers (0xFF 0xC0..0xC3)
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < buf.length) {
      if (buf[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = buf[offset + 1];
      if (marker >= 0xc0 && marker <= 0xc3) {
        const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
        return {
          height: view.getUint16(offset + 5, false),
          width: view.getUint16(offset + 7, false),
        };
      }
      if (offset + 3 >= buf.length) break;
      const segmentLength = (buf[offset + 2] << 8) | buf[offset + 3];
      if (segmentLength < 2) break;
      offset += 2 + segmentLength;
    }
  }

  // WebP VP8X: "RIFF....WEBPVP8X"
  if (
    buf.length >= 30 &&
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[12] === 0x56 &&
    buf[13] === 0x50 &&
    buf[14] === 0x38 &&
    buf[15] === 0x58
  ) {
    const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
    const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
    return { width, height };
  }

  return null;
}
