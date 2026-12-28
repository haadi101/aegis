import React from "react";
import { getServerConfig } from "@/lib/x402-server";
import { MissionControl } from "@/components/MissionControl";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const initialConfig = getServerConfig();
  return <MissionControl initialConfig={initialConfig} />;
}
