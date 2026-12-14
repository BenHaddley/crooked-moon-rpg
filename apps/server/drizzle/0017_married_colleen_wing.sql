CREATE TABLE `asset_archives` (
	`id` text PRIMARY KEY NOT NULL,
	`library_id` text NOT NULL,
	`filename` text NOT NULL,
	`source_path` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`checksum_sha256` text,
	`status` text DEFAULT 'detected' NOT NULL,
	`error_message` text,
	`files_extracted` integer DEFAULT 0 NOT NULL,
	`files_total` integer,
	`detected_at` text NOT NULL,
	`imported_at` text,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`library_id`) REFERENCES `asset_libraries`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `asset_archives_library_id_filename_unique` ON `asset_archives` (`library_id`,`filename`);--> statement-breakpoint
CREATE TABLE `asset_files` (
	`id` text PRIMARY KEY NOT NULL,
	`library_id` text NOT NULL,
	`archive_id` text NOT NULL,
	`relative_path` text NOT NULL,
	`name` text NOT NULL,
	`category` text NOT NULL,
	`width` integer,
	`height` integer,
	`size_bytes` integer NOT NULL,
	`thumbnail_path` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`library_id`) REFERENCES `asset_libraries`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`archive_id`) REFERENCES `asset_archives`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `asset_files_library_id_relative_path_unique` ON `asset_files` (`library_id`,`relative_path`);--> statement-breakpoint
CREATE TABLE `asset_libraries` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`directory` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `asset_libraries_key_unique` ON `asset_libraries` (`key`);--> statement-breakpoint
CREATE TABLE `scene_map_assets` (
	`id` text PRIMARY KEY NOT NULL,
	`scene_id` text NOT NULL,
	`asset_file_id` text NOT NULL,
	`x` real NOT NULL,
	`y` real NOT NULL,
	`scale` real DEFAULT 1 NOT NULL,
	`rotation` real DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`scene_id`) REFERENCES `scenes`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`asset_file_id`) REFERENCES `asset_files`(`id`) ON UPDATE no action ON DELETE no action
);
