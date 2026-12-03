/** Test-only stand-in for Expo Crypto; production code still uses the native Expo module. */
export function getRandomBytes(size: number): Uint8Array {
  return globalThis.crypto.getRandomValues(new Uint8Array(size))
}
