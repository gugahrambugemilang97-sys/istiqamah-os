import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export function GET() {
  return NextResponse.json({ cloud: !!process.env.DATABASE_URL });
}
