import { media } from '../../../../../../lib/server/handlers';
import { options } from '../../../../../../lib/server/sharing';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const OPTIONS = options;
export async function GET(request: Request, context: { params: Promise<{ leaseId: string }> }) {
  return media((await context.params).leaseId, true)(request);
}
