import { REPORT_KEYS, reportFile, reportQuery, type ReportKey } from '@kiosk/validation';
import type { NextRequest } from 'next/server';
import { ApiFailure, call } from '@/lib/api';
import { search } from '@/lib/format';

export async function GET(request: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const query = reportQuery.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!REPORT_KEYS.includes(key as ReportKey) || !query.success)
    return new Response('Not found', { status: 404 });
  try {
    const file = await call('GET', `/v1/admin/reports/${key}${search(query.data)}`, reportFile);
    return new Response(Buffer.from(file.base64, 'base64'), {
      headers: {
        'Content-Type': file.contentType,
        'Content-Disposition': `attachment; filename="${file.filename.replace(/[^\w.-]/g, '_')}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (e) {
    if (e instanceof ApiFailure) return new Response(e.message, { status: e.status });
    throw e;
  }
}
