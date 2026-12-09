import { NextResponse } from "next/server";
import { flushPush } from "@/lib/push.server";

// Called by the database (pg_net) right after a notification is written.
// Sends every unsent notification to the phones it is meant for.
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const secret = process.env.PUSH_FLUSH_SECRET;
  if (!secret || request.headers.get("x-push-secret") !== secret) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const result = await flushPush();
  return NextResponse.json(result);
}
