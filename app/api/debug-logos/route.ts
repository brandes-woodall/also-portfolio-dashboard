import { NextResponse } from 'next/server';

export async function GET() {
  const API_KEY = process.env.NEXT_PUBLIC_GOOGLE_SHEETS_API_KEY ?? '';
  const folderId = '1QseEiCC11A5XnRNInl6nDFCUoPpONpK-';

  const params = new URLSearchParams({
    q: `'${folderId}' in parents`,
    fields: 'nextPageToken,files(id,name)',
    pageSize: '10',
    key: API_KEY,
  });

  const url = `https://www.googleapis.com/drive/v3/files?${params}`;
  const res = await fetch(url, { cache: 'no-store' });
  const body = await res.json();

  return NextResponse.json({
    status: res.status,
    keyLength: API_KEY.length,
    keyPrefix: API_KEY.slice(0, 8),
    fileCount: body.files?.length ?? 0,
    files: body.files?.slice(0, 5),
    error: body.error ?? null,
  });
}
