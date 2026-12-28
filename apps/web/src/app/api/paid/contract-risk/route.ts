import { handlePaidEndpoint } from "@/lib/x402-server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handlePaidEndpoint(request, "contract-risk");
}
