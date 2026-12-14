ALTER TABLE `scenes` ADD `walls` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `scenes` ADD `revealed_cells` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `tokens` ADD `vision_radius` real;