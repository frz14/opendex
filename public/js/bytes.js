// base64 for byte arrays, in chunks so a 1 MB banner doesn't overflow the call stack.
export function b64encode(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export const b64decode = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
