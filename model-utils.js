export function fileStamp(time = new Date()) {
  return new Date(time - time.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 19)
    .replace("T", "_")
    .replace(/[-:]/g, "")
}

export async function digest(text) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))
  return new Uint8Array(hash).toHex()
}
