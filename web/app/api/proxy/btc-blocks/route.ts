/**
 * Proxy route for Bitcoin block data from mempool.space.
 * Avoids CORS and third-party proxy rate limits by fetching server-side.
 */

import { NextResponse } from "next/server";

const MEMPOOL_API = "https://mempool.space/api/v1/blocks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const res = await fetch(MEMPOOL_API, {
      headers: {
        Accept: "application/json",
      },
      next: { revalidate: 0 },
    });

    if (!res.ok) {
      return NextResponse.json(
        { error: `mempool.space error: ${res.status} ${res.statusText}` },
        { status: res.status }
      );
    }

    const data = await res.json();

    if (!Array.isArray(data) || data.length === 0) {
      return NextResponse.json(
        { error: "Invalid or empty data from mempool.space" },
        { status: 502 }
      );
    }

    return NextResponse.json(data, {
      headers: {
        "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { error: `BTC blocks proxy failed: ${message}` },
      { status: 502 }
    );
  }
}
