import { createHash } from 'node:crypto';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const MAGIC = 'atto.native.bundle.v1\n';

// Raw bytes only. This is a reference contract, not a filesystem loader.
export function encodeBinding(object, map) {
  if (!Buffer.isBuffer(object) || !Buffer.isBuffer(map)) throw new TypeError('expected byte buffers');
  if (object.length === 0 || map.length === 0) throw new RangeError('empty artifact');
  return Buffer.from(MAGIC + 'object-sha256=' + sha(object) + '\nsource-map-sha256=' + sha(map) + '\n', 'ascii');
}

export function verifyBinding(manifest, object, map, expectedDigest) {
  if (!Buffer.isBuffer(manifest) || typeof expectedDigest !== 'string' ||
      expectedDigest.length !== 64 || !/^[0-9a-f]{64}$/.test(expectedDigest)) return false;
  if (manifest.length !== 184 || sha(manifest) !== expectedDigest) return false;
  try { return manifest.equals(encodeBinding(object, map)); }
  catch { return false; }
}
