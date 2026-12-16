import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const REPLAY_DIR = path.join(process.cwd(), "public", "replays");
const SAFE_FILENAME_RE = /^[a-zA-Z0-9._-]+\.json$/;

function isSafeFilename(name: string): boolean {
  return (
    Boolean(name) &&
    !name.includes("/") &&
    !name.includes("\\") &&
    !name.includes("..") &&
    SAFE_FILENAME_RE.test(name)
  );
}

export async function GET(request: NextRequest) {
  const file = request.nextUrl.searchParams.get("file");

  if (file !== null) {
    if (!isSafeFilename(file)) {
      return NextResponse.json({ error: "Invalid replay filename" }, { status: 400 });
    }
    try {
      const content = await readFile(path.join(REPLAY_DIR, file), "utf8");
      return NextResponse.json(JSON.parse(content));
    } catch {
      return NextResponse.json({ error: "Replay file not found" }, { status: 404 });
    }
  }

  try {
    const entries = await readdir(REPLAY_DIR);
    const files = entries.filter((name) => isSafeFilename(name)).sort();
    return NextResponse.json(files);
  } catch {
    return NextResponse.json([]);
  }
}
