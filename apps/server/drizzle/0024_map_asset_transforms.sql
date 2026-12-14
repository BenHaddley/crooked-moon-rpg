ALTER TABLE `scene_map_assets` ADD `scale_x` real DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE `scene_map_assets` ADD `scale_y` real DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE `scene_map_assets` ADD `locked` integer DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE `scene_map_assets` ADD `layer` text DEFAULT 'objects' NOT NULL;
--> statement-breakpoint
ALTER TABLE `scene_map_assets` ADD `z_index` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE `scene_map_assets` SET `scale_x` = `scale`, `scale_y` = `scale`;
