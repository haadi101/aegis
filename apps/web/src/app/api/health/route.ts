import { NextResponse } from "next/server";
import { getServerConfig } from "@/lib/x402-server";

export const dynamic = "force-dynamic";

export async function GET() {
  const config = getServerConfig();
  return NextResponse.json({
    ok: true,
    service: "@aegis/web",
    network: config.network,
    contractId: config.contractId || null,
    contractSource: config.contractSource,
    timestamp: new Date().toISOString(),
  });
}
