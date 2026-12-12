import { NextRequest, NextResponse } from 'next/server';
import { createReadStream, realpathSync, statSync } from 'fs';
import { resolve, sep } from 'path';
import {
  getPlatformS3PublicUrl,
  getPlatformStorageProvider,
} from '@postmill-ai/helpers/storage/platform-storage';
import { isMarketingCore } from '@postmill-ai/nestjs-libraries/feature-flags/product-profile';
// @ts-ignore
import mime from 'mime';
async function* nodeStreamToIterator(stream: any) {
  for await (const chunk of stream) {
    yield chunk;
  }
}
function iteratorToStream(iterator: any) {
  return new ReadableStream({
    async pull(controller) {
      const { value, done } = await iterator.next();
      if (done) {
        controller.close();
      } else {
        controller.enqueue(new Uint8Array(value));
      }
    },
  });
}
// Canonical (symlink-resolved) upload root, memoized lazily once per root so
// the symlink containment check below compares canonical paths. Keyed by the
// configured root so an env change (tests) re-resolves.
let cachedRealRoot: { root: string; real: string } | undefined;
const realRootFor = (root: string) => {
  if (cachedRealRoot?.root !== root) {
    cachedRealRoot = { root, real: realpathSync(root) };
  }
  return cachedRealRoot.real;
};
type ByteRange =
  | { kind: 'full' }
  | { kind: 'partial'; start: number; end: number }
  | { kind: 'unsatisfiable' };

const parseByteRange = (range: string | null, size: number): ByteRange => {
  const match = range?.match(/^bytes=(\d+)-(\d*)$/);
  if (!match) return { kind: 'full' };
  const start = Number(match[1]);
  const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  if (start >= size || end < start) return { kind: 'unsatisfiable' };
  return { kind: 'partial', start, end };
};

export const GET = async (
  request: NextRequest,
  context: {
    params: Promise<{
      path?: string[];
    }>;
  }
) => {
  const { path } = await context.params;
  const marketingCore = isMarketingCore();
  if (marketingCore) {
    const cookie = request.headers.get('cookie');
    if (!cookie) return new NextResponse(null, { status: 401 });
    const backend = process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:3000';
    const result = await fetch(new URL('/files/authorize-local-read', backend), {
      headers: { cookie, 'x-postmill-upload-path': '/uploads/' + (path ?? []).join('/') },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    }).catch(() => null);
    if (result?.status !== 204) {
      const status = result?.status === 401 || result?.status === 403 ? result.status : 503;
      return new NextResponse(null, { status, headers: { 'Cache-Control': 'private, no-store' } });
    }
  }
  let platform: { provider: 'local' | 's3'; publicUrl?: string };
  try {
    const provider = getPlatformStorageProvider();
    platform = {
      provider,
      publicUrl: provider === 's3' ? getPlatformS3PublicUrl() : undefined,
    };
  } catch {
    return new NextResponse('Not found', { status: 404 });
  }

  if (platform.provider === 's3') {
    if (marketingCore) return new NextResponse(null, { status: 404 });
    const segments = path ?? [];
    if (
      !segments.length ||
      segments.some(
        (segment) =>
          !segment ||
          segment === '.' ||
          segment === '..' ||
          segment.includes('\\') ||
          segment.includes('\0'),
      )
    ) {
      return new NextResponse('Not found', { status: 404 });
    }
    const key = segments.map((segment) => encodeURIComponent(segment)).join('/');
    const search = request.nextUrl?.search || '';
    return NextResponse.redirect(`${platform.publicUrl}/${key}${search}`, {
      status: 307,
      headers: {
        'Cache-Control': 'public, max-age=300',
        'Access-Control-Allow-Origin': '*',
      },
    });
  }

  const dir = process.env.UPLOAD_DIRECTORY;
  if (!dir) {
    // Fail closed: an unset upload root must not become a 500 (or a relative
    // "undefined/..." path read).
    return new NextResponse('Not found', { status: 404 });
  }
  const root = resolve(dir);
  const filePath = resolve(root, (path ?? []).join('/'));
  if (filePath !== root && !filePath.startsWith(root + sep)) {
    return new NextResponse('Not found', { status: 404 });
  }
  let fileStats;
  try {
    // Stat before streaming: an ENOENT read stream's unhandled 'error' throws
    // process-level.
    fileStats = statSync(filePath);
  } catch {
    return new NextResponse('Not found', { status: 404 });
  }
  if (!fileStats.isFile()) {
    // Reject directories (EISDIR) and anything that is not a regular file.
    return new NextResponse('Not found', { status: 404 });
  }
  try {
    // resolve() does not follow symlinks: also contain the canonical target
    // inside the canonical root so a planted symlink cannot escape.
    const realPath = realpathSync(filePath);
    const realRoot = realRootFor(root);
    if (realPath !== realRoot && !realPath.startsWith(realRoot + sep)) {
      return new NextResponse('Not found', { status: 404 });
    }
  } catch {
    return new NextResponse('Not found', { status: 404 });
  }
  const contentType = mime.getType(filePath) || 'application/octet-stream';
  const headers: Record<string, string> = {
    'Content-Type': contentType,
    'Last-Modified': fileStats.mtime.toUTCString(),
    'Cache-Control': marketingCore ? 'private, no-store' : 'public, max-age=31536000, immutable',
    'Accept-Ranges': 'bytes',
    ...(marketingCore ? {
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; img-src 'self'; media-src 'self'; sandbox",
    } : { 'Access-Control-Allow-Origin': '*' }),
  };
  const byteRange = parseByteRange(request.headers.get('range'), fileStats.size);
  if (byteRange.kind === 'unsatisfiable') {
    return new NextResponse(null, {
      status: 416,
      headers: {
        ...headers,
        'Content-Range': `bytes */${fileStats.size}`,
        'Content-Length': '0',
      },
    });
  }

  const start = byteRange.kind === 'partial' ? byteRange.start : 0;
  const end = byteRange.kind === 'partial' ? byteRange.end : fileStats.size - 1;
  const response = createReadStream(
    filePath,
    byteRange.kind === 'partial' ? { start, end } : {},
  );
  // Swallow late stream errors (e.g. the file is removed between stat and
  // read) instead of an unhandled process-level throw.
  response.on('error', () => {});
  const iterator = nodeStreamToIterator(response);
  const webStream = iteratorToStream(iterator);
  return new Response(webStream, {
    status: byteRange.kind === 'partial' ? 206 : 200,
    headers: {
      ...headers,
      'Content-Length': (end - start + 1).toString(),
      ...(byteRange.kind === 'partial'
        ? { 'Content-Range': `bytes ${start}-${end}/${fileStats.size}` }
        : {}),
    },
  });
};
