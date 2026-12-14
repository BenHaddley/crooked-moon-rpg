import { createReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join, normalize, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import yauzl from "yauzl";
import type { FastifyInstance } from "fastify";

// Every known downloadable asset pack this app can detect, keyed so a
// second pack later is one more entry, not a rewrite of the scan logic.
// The Forgotten Adventures Core Mapmaking Pack currently ships as
// "Core_Mapmaking_Pack_Part1_v1.11.zip" / "..._Part2_..." / "..._Part3_..."
// / "..._Webp_v1.02.zip" - note the 4th isn't named "Part4", so this is
// deliberately a broad prefix match, not a rigid Part-N scheme, and must
// not be tightened to specific version numbers.
export interface KnownLibraryPattern {
  key: string;
  name: string;
  // Directory name (relative to ASSET_LIBRARY_DIR) this library extracts into.
  directorySegment: string;
  pattern: RegExp;
}

export const KNOWN_LIBRARY_PATTERNS: KnownLibraryPattern[] = [
  {
    key: "forgotten-adventures-core",
    name: "Forgotten Adventures Core",
    directorySegment: "Forgotten-Adventures/Core",
    pattern: /^Core_Mapmaking_Pack_.*\.zip$/i,
  },
];

export interface DetectedArchiveCandidate {
  library: KnownLibraryPattern;
  filename: string;
  sourcePath: string;
  sizeBytes: number;
}

/** Lists ~/Downloads (or DOWNLOADS_DIR, or `directoryOverride` when supplied) and matches filenames against every known pack pattern. Never opens/reads anything here - just readdir + stat. */
export async function scanDownloadsForArchives(fastify: FastifyInstance, directoryOverride?: string): Promise<DetectedArchiveCandidate[]> {
  const scanDir = directoryOverride || fastify.config.downloadsDir;
  let entries: string[];
  try {
    entries = await readdir(scanDir);
  } catch {
    // The directory doesn't exist or isn't readable - report zero
    // candidates rather than throwing; this is a normal, reportable state,
    // not an error (e.g. a fresh install with nothing downloaded yet, or a
    // typo'd custom path the caller will see as "found nothing").
    return [];
  }
  const candidates: DetectedArchiveCandidate[] = [];
  for (const filename of entries) {
    const library = KNOWN_LIBRARY_PATTERNS.find((p) => p.pattern.test(filename));
    if (!library) continue;
    const sourcePath = join(scanDir, filename);
    const info = await stat(sourcePath).catch(() => null);
    if (!info || !info.isFile()) continue;
    candidates.push({ library, filename, sourcePath, sizeBytes: info.size });
  }
  return candidates;
}

/**
 * A download is "stable" once its size hasn't changed across a short
 * recheck window - a still-growing file is reported incomplete immediately,
 * never opened. This alone doesn't prove the zip is valid (a stalled/failed
 * download can also have a stable-but-truncated size) - see
 * verifyZipIntegrity for the check that actually catches that case.
 */
export async function checkArchiveStability(path: string, knownSizeBytes: number, delayMs = 2000): Promise<boolean> {
  await new Promise((resolve) => setTimeout(resolve, delayMs));
  const info = await stat(path).catch(() => null);
  return !!info && info.isFile() && info.size === knownSizeBytes;
}

/**
 * Opens the zip and walks every entry via yauzl's lazy-entries mode,
 * confirming the central directory reads cleanly end-to-end. This is the
 * check that actually distinguishes "ready" from "downloading/incomplete" -
 * a truncated mid-download zip can still successfully `open()` (its local
 * headers are fine) but fail partway through a real entry walk.
 */
export function verifyZipIntegrity(path: string): Promise<{ ok: true; entryCount: number } | { ok: false }> {
  return new Promise((resolve) => {
    yauzl.open(path, { lazyEntries: true, autoClose: true }, (err, zipfile) => {
      if (err || !zipfile) return resolve({ ok: false });
      let entryCount = 0;
      zipfile.on("entry", () => {
        entryCount++;
        zipfile.readEntry();
      });
      zipfile.on("end", () => resolve({ ok: true, entryCount }));
      zipfile.on("error", () => resolve({ ok: false }));
      zipfile.readEntry();
    });
  });
}

/** Streamed sha256 of the whole archive - only call this once stability+integrity both pass, it's the expensive step (potentially GBs). */
export async function computeChecksum(path: string): Promise<string> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(path), hash);
  return hash.digest("hex");
}

/**
 * Zip-slip defense: resolves a zip entry's destination path and verifies it
 * stays within the target library directory. A malicious or corrupt entry
 * name like "../../../etc/passwd" must never be allowed to write outside
 * libraryDir - this is the single choke point that guarantees that,
 * shared by both the integrity-check path (which doesn't write anything)
 * and the real extraction step in asset-import.ts.
 */
export function resolveSafeEntryPath(libraryDir: string, entryName: string): string | null {
  const normalizedRoot = normalize(libraryDir);
  const dest = normalize(join(normalizedRoot, entryName));
  if (dest !== normalizedRoot && !dest.startsWith(normalizedRoot + sep)) return null;
  return dest;
}
