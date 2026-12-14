CREATE TABLE `scene_dropped_items` (
	`id` text PRIMARY KEY NOT NULL,
	`scene_id` text NOT NULL,
	`x` real NOT NULL,
	`y` real NOT NULL,
	`dropped_by_character_id` text,
	`dropped_by_name` text,
	`label` text NOT NULL,
	`charges` integer,
	`max_charges` integer,
	`bulk` real DEFAULT 0 NOT NULL,
	`ac_bonus` integer DEFAULT 0 NOT NULL,
	`quantity` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`scene_id`) REFERENCES `scenes`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `characters` ADD `current_stamina` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `characters` ADD `max_stamina` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `characters` ADD `wounded_backpack_slots` text DEFAULT '[]' NOT NULL;