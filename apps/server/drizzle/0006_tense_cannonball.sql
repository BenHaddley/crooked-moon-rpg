ALTER TABLE `scenes` ADD `grid_opacity` integer DEFAULT 100 NOT NULL;--> statement-breakpoint
ALTER TABLE `scenes` ADD `grid_visible` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `scenes` ADD `snap_to_grid` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `scenes` ADD `feet_per_cell` real DEFAULT 5 NOT NULL;