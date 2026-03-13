import { NextResponse } from "next/server";
import { createHash } from "crypto";
import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";

interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
}

interface TranscriptCachePayload {
  text: string;
  segments: TranscriptSegment[];
}

const TRANSCRIPT_CACHE_DIR = path.join(process.cwd(), ".cache", "transcripts");

function getTranscriptCachePath(hash: string): string {
  return path.join(TRANSCRIPT_CACHE_DIR, `${hash}.json`);
}

export async function POST(request: Request) {
  try {
    const formData = await request.formData();
    const audioFile = formData.get("audio") as File | null;
    const apiKey =
      (formData.get("apiKey") as string) || process.env.OPENAI_API_KEY || "";

    if (!audioFile) {
      return NextResponse.json(
        { error: "audio file is required" },
        { status: 400 }
      );
    }

    // File-hash cache: if this exact audio was already transcribed, reuse it.
    const audioBytes = Buffer.from(await audioFile.arrayBuffer());
    const audioHash = createHash("sha256").update(audioBytes).digest("hex");
    const cachePath = getTranscriptCachePath(audioHash);
    try {
      const cachedRaw = await readFile(cachePath, "utf8");
      const cached = JSON.parse(cachedRaw) as TranscriptCachePayload;
      if (cached?.text && Array.isArray(cached?.segments)) {
        return NextResponse.json({
          text: cached.text,
          segments: cached.segments,
          cacheHit: true,
        });
      }
    } catch {
      // Cache miss or invalid cache entry -> continue to OpenAI.
    }

    if (!apiKey) {
      return NextResponse.json(
        { error: "OpenAI API key required for transcription" },
        { status: 400 }
      );
    }

    // Call OpenAI Whisper API
    const whisperForm = new FormData();
    whisperForm.append(
      "file",
      new Blob([audioBytes], {
        type: audioFile.type || "application/octet-stream",
      }),
      audioFile.name || "audio"
    );
    whisperForm.append("model", "whisper-1");
    whisperForm.append("response_format", "verbose_json");
    whisperForm.append("timestamp_granularities[]", "segment");

    const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: whisperForm,
    });

    if (!res.ok) {
      const errText = await res.text();
      return NextResponse.json(
        { error: `Whisper API error: ${errText}` },
        { status: res.status }
      );
    }

    const data = await res.json();
    const payload: TranscriptCachePayload = {
      text: data.text || "",
      segments: (data.segments || []).map(
        (s: { start: number; end: number; text: string }) => ({
          start: s.start,
          end: s.end,
          text: s.text,
        })
      ),
    };

    try {
      await mkdir(TRANSCRIPT_CACHE_DIR, { recursive: true });
      await writeFile(cachePath, JSON.stringify(payload), "utf8");
    } catch (cacheErr) {
      console.warn("Failed to write transcript cache:", cacheErr);
    }

    return NextResponse.json({
      text: payload.text,
      segments: payload.segments,
      cacheHit: false,
    });
  } catch (error) {
    console.error("Transcription error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 }
    );
  }
}
