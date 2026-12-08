export class RequestError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = 'RequestError';
  }
}

export function getUserAgent(request: Request) {
  const value = request.headers.get('user-agent');
  if (value && value.length > 512) throw new RequestError(431, 'Request header terlalu panjang.');
  return value;
}

// Check actual bytes, including chunked requests; Content-Length is only an early rejection.
export async function readJsonBody(request: Request, maxBytes: number, timeoutMs = 5_000): Promise<unknown> {
  const origin = request.headers.get('origin');
  const requestUrl = new URL(request.url);
  const allowedOrigins = new Set([requestUrl.origin]);
  // Next's production adapter can use an internal localhost URL. The browser's
  // Host remains authoritative for same-origin requests; browsers cannot forge it.
  // Do not substitute an untrusted X-Forwarded-Host header here.
  const host = request.headers.get('host');
  if (host && !/[\s/@\\?#]/.test(host)) {
    try { allowedOrigins.add(new URL(`${requestUrl.protocol}//${host}`).origin); } catch { /* invalid host is not trusted */ }
  }
  if (process.env.NEXT_PUBLIC_SITE_URL) allowedOrigins.add(new URL(process.env.NEXT_PUBLIC_SITE_URL).origin);
  if (request.headers.get('sec-fetch-site') === 'cross-site' || (origin && !allowedOrigins.has(origin))) {
    throw new RequestError(403, 'Origin request tidak diizinkan.');
  }
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new RequestError(415, 'Content-Type harus application/json.');
  }
  const encoding = request.headers.get('content-encoding');
  if (encoding && encoding.toLowerCase() !== 'identity') throw new RequestError(415, 'Encoding request tidak didukung.');
  getUserAgent(request);
  const length = request.headers.get('content-length');
  if (length !== null && (!/^\d+$/.test(length) || !Number.isSafeInteger(Number(length)))) {
    throw new RequestError(400, 'Content-Length tidak valid.');
  }
  if (length !== null && Number(length) > maxBytes) throw new RequestError(413, 'Request terlalu besar.');
  if (!request.body) throw new RequestError(400, 'Body JSON wajib diisi.');

  const reader = request.body.getReader();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const read = async () => {
    let size = 0;
    const chunks: Uint8Array[] = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) throw new RequestError(413, 'Request terlalu besar.');
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown; }
    catch { throw new RequestError(400, 'Body JSON tidak valid.'); }
  };
  try {
    return await Promise.race([
      read(),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new RequestError(408, 'Waktu membaca request habis.')), timeoutMs); }),
    ]);
  } catch (error) {
    void reader.cancel().catch(() => undefined);
    if (error instanceof RequestError) throw error;
    throw new RequestError(400, 'Body request tidak dapat dibaca.');
  } finally {
    clearTimeout(timer);
  }
}
