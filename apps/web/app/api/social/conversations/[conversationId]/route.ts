import { conversation } from '../../../../../lib/server/social';
import { options } from '../../../../../lib/server/sharing';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const OPTIONS = options;
export async function GET(request: Request, context: { params: Promise<{ conversationId: string }> }) {
  return conversation((await context.params).conversationId)(request);
}
