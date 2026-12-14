import { z } from "zod";

// One logical, GM-facing library (e.g. "Forgotten Adventures Core") that
// possibly many source archives merge into - see AssetArchiveSchema.
export const AssetLibrarySchema = z.object({
  id: z.string().uuid(),
  key: z.string().min(1),
  name: z.string().min(1),
  directory: z.string().min(1),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type AssetLibrary = z.infer<typeof AssetLibrarySchema>;

export const AssetArchiveStatusSchema = z.enum(["detected", "downloading", "ready", "importing", "imported", "error", "cancelled"]);
export type AssetArchiveStatus = z.infer<typeof AssetArchiveStatusSchema>;

export const AssetArchiveSchema = z.object({
  id: z.string().uuid(),
  libraryId: z.string().uuid(),
  filename: z.string().min(1),
  sourcePath: z.string().min(1),
  sizeBytes: z.number().int().min(0),
  checksumSha256: z.string().nullable(),
  status: AssetArchiveStatusSchema,
  errorMessage: z.string().nullable(),
  filesExtracted: z.number().int().min(0),
  filesTotal: z.number().int().min(0).nullable(),
  detectedAt: z.string().datetime(),
  importedAt: z.string().datetime().nullable(),
  updatedAt: z.string().datetime(),
});
export type AssetArchive = z.infer<typeof AssetArchiveSchema>;

export const AssetFileSchema = z.object({
  id: z.string().uuid(),
  libraryId: z.string().uuid(),
  archiveId: z.string().uuid(),
  relativePath: z.string().min(1),
  name: z.string().min(1),
  category: z.string(),
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  sizeBytes: z.number().int().min(0),
  thumbnailPath: z.string().nullable(),
  createdAt: z.string().datetime(),
});
export type AssetFile = z.infer<typeof AssetFileSchema>;

// A library plus its archives and a few rollup counts the Settings page
// needs directly, so it doesn't have to recompute them client-side.
export const AssetLibrarySummarySchema = AssetLibrarySchema.extend({
  archives: z.array(AssetArchiveSchema),
  indexedAssetCount: z.number().int().min(0),
});
export type AssetLibrarySummary = z.infer<typeof AssetLibrarySummarySchema>;

// A decorative, non-combat prop placed on a scene's map from an asset
// library - deliberately separate from DroppedItem (that's inventory loot
// with pickup/bulk/charges semantics that don't apply to a painted floor
// tile) and from Token (no HP/AC/combat participation).
export const SceneMapAssetSchema = z.object({
  id: z.string().uuid(),
  sceneId: z.string().uuid(),
  assetFileId: z.string().uuid(),
  x: z.number(),
  y: z.number(),
  scaleX: z.number().min(0.05).max(50),
  scaleY: z.number().min(0.05).max(50),
  // Radians - Pixi's own rotation unit, stored as-is rather than degrees so
  // the renderer never needs to convert.
  rotation: z.number(),
  flipH: z.boolean(),
  flipV: z.boolean(),
  locked: z.boolean(),
  layer: z.enum(["floor", "objects", "overhead"]),
  zIndex: z.number().int().min(-10000).max(10000),
  createdAt: z.string().datetime(),
  // Denormalized join, same pattern as DroppedItemSchema.item - lets the
  // client render/inspect a placed asset without a second round-trip.
  assetFile: AssetFileSchema.optional(),
});
export type SceneMapAsset = z.infer<typeof SceneMapAssetSchema>;

export const CreateMapAssetInputSchema = z.object({
  assetFileId: z.string().uuid(),
  x: z.number(),
  y: z.number(),
  // scale is accepted only for old placement clients and is normalized by
  // the route into both canonical axes. Responses never expose it.
  scale: z.number().min(0.05).max(50).optional(),
  scaleX: z.number().min(0.05).max(50).default(1),
  scaleY: z.number().min(0.05).max(50).default(1),
  rotation: z.number().default(0),
  flipH: z.boolean().default(false),
  flipV: z.boolean().default(false),
  locked: z.boolean().default(false),
  layer: z.enum(["floor", "objects", "overhead"]).default("objects"),
  zIndex: z.number().int().min(-10000).max(10000).default(0),
});
export type CreateMapAssetInput = z.infer<typeof CreateMapAssetInputSchema>;

export const UpdateMapAssetInputSchema = z.object({
  x: z.number().optional(),
  y: z.number().optional(),
  scaleX: z.number().min(0.05).max(50).optional(),
  scaleY: z.number().min(0.05).max(50).optional(),
  rotation: z.number().optional(),
  flipH: z.boolean().optional(),
  flipV: z.boolean().optional(),
  locked: z.boolean().optional(),
  layer: z.enum(["floor", "objects", "overhead"]).optional(),
  zIndex: z.number().int().min(-10000).max(10000).optional(),
});
export type UpdateMapAssetInput = z.infer<typeof UpdateMapAssetInputSchema>;

// Chosen per import/reindex against the real storage-preview numbers the GM
// is already looking at, not a fixed global setting - see
// resolveThumbnailPreset() in asset-import.ts for the actual size/quality
// each one maps to. "standard" (256px/q70) matches what every thumbnail
// generated before this existed used, kept as the default so not picking
// one doesn't silently change existing behavior.
export const ThumbnailPresetSchema = z.enum(["compact", "standard", "high"]);
export type ThumbnailPreset = z.infer<typeof ThumbnailPresetSchema>;

export const ImportReadyArchivesInputSchema = z.object({
  archiveIds: z.array(z.string().uuid()).optional(),
  thumbnailPreset: ThumbnailPresetSchema.optional(),
});
export type ImportReadyArchivesInput = z.infer<typeof ImportReadyArchivesInputSchema>;

export const ReindexLibraryInputSchema = z.object({
  thumbnailPreset: ThumbnailPresetSchema.optional(),
});
export type ReindexLibraryInput = z.infer<typeof ReindexLibraryInputSchema>;

// directory, when supplied, overrides the server's own configured
// Downloads folder for this one scan - lets a GM point at wherever a pack
// actually sits (already extracted, on another drive, a folder Downloads
// itself was never used for) instead of being locked to one fixed path.
export const RefreshDownloadsInputSchema = z.object({
  directory: z.string().min(1).max(4096).optional(),
});
export type RefreshDownloadsInput = z.infer<typeof RefreshDownloadsInputSchema>;

// Registers an already-extracted folder of images as a library directly,
// no zip/archive involved - see routes/asset-libraries.ts's add-folder route.
export const AddLocalFolderInputSchema = z.object({
  name: z.string().min(1).max(80),
  directory: z.string().min(1).max(4096),
  thumbnailPreset: ThumbnailPresetSchema.optional(),
});
export type AddLocalFolderInput = z.infer<typeof AddLocalFolderInputSchema>;

export const AssetFilePageSchema = z.object({
  assets: z.array(AssetFileSchema),
  nextCursor: z.string().nullable(),
});
export type AssetFilePage = z.infer<typeof AssetFilePageSchema>;

// Dry-run for "Add an already-extracted folder" - lets the Settings page
// show a real file count and a rough size estimate before committing to a
// full walk/thumbnail pass, and before that pass could ever threaten the
// server's own storage budget.
export const PreviewFolderInputSchema = z.object({
  directory: z.string().min(1).max(4096),
});
export type PreviewFolderInput = z.infer<typeof PreviewFolderInputSchema>;

export const PreviewFolderResultSchema = z.object({
  fileCount: z.number().int().min(0),
  originalBytes: z.number().min(0),
  estimatedThumbnailBytes: z.number().min(0),
  // The server's own current free space, alongside the estimate above so
  // the client can compare them directly without a second round trip.
  availableBytes: z.number().nullable(),
});
export type PreviewFolderResult = z.infer<typeof PreviewFolderResultSchema>;

// One directory listing for the server-side folder browser - see
// browseDirectory() in asset-import.ts for why this exists instead of a
// native OS picker (no browser API can hand back an absolute filesystem
// path). entries are subdirectories only; parent is null at the filesystem
// root.
export const BrowseDirectoryEntrySchema = z.object({
  name: z.string().min(1),
  path: z.string().min(1),
});
export const BrowseDirectoryResultSchema = z.object({
  path: z.string().min(1),
  parent: z.string().nullable(),
  entries: z.array(BrowseDirectoryEntrySchema),
});
export type BrowseDirectoryResult = z.infer<typeof BrowseDirectoryResultSchema>;

// Backs the single "Add Assets" entry point - one path in, auto-routed to
// whichever of Scan For Archives / Add An Already-Extracted Folder
// actually fits, instead of the GM needing to already know which applies.
export const SniffFolderInputSchema = z.object({
  directory: z.string().min(1).max(4096),
});
export type SniffFolderInput = z.infer<typeof SniffFolderInputSchema>;

export const SniffFolderResultSchema = z.object({
  kind: z.enum(["archives", "images", "empty"]),
  zipCount: z.number().int().min(0),
  imageCount: z.number().int().min(0),
});
export type SniffFolderResult = z.infer<typeof SniffFolderResultSchema>;

// Pushed over /api/ws/asset-libraries whenever any asset-library DB state
// changes - always the full current list (same shape GET /asset-libraries
// returns), never a diff, so the client never has to merge partial state.
export const AssetLibraryProgressEventSchema = z.object({
  type: z.literal("libraries:updated"),
  libraries: z.array(AssetLibrarySummarySchema),
});
export type AssetLibraryProgressEvent = z.infer<typeof AssetLibraryProgressEventSchema>;
