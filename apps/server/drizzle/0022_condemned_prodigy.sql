CREATE TABLE `character_advancements` (
	`id` text PRIMARY KEY NOT NULL,
	`character_id` text NOT NULL,
	`track` text NOT NULL,
	`threshold` integer NOT NULL,
	`choice` text NOT NULL,
	`characteristic` text,
	`stamina_gained` integer DEFAULT 0 NOT NULL,
	`expertise_uses_gained` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`character_id`) REFERENCES `characters`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `character_advancements_character_id_track_threshold_unique` ON `character_advancements` (`character_id`,`track`,`threshold`);--> statement-breakpoint
CREATE TABLE `character_xp_ledger` (
	`id` text PRIMARY KEY NOT NULL,
	`character_id` text NOT NULL,
	`amount` integer NOT NULL,
	`state` text NOT NULL,
	`reason` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`character_id`) REFERENCES `characters`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `characters` ADD `pending_xp` integer DEFAULT 0 NOT NULL;