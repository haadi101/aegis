import { NextResponse } from "next/server";
import { getServerConfig } from "@/lib/x402-server";

export const dynamic = "force-dynamic";

export async function GET() {
  const config = getServerConfig();
  return NextResponse.json(config, {
    headers: { "Cache-Control": "no-store" },
  });
}
