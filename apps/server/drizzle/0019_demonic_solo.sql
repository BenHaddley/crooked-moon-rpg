CREATE TABLE `campaign_invites` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`code_hash` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` text NOT NULL,
	`expires_at` text,
	`max_uses` integer DEFAULT 1 NOT NULL,
	`uses` integer DEFAULT 0 NOT NULL,
	`revoked_at` text,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `campaign_invites_code_hash_unique` ON `campaign_invites` (`code_hash`);--> statement-breakpoint
CREATE TABLE `character_levels` (
	`id` text PRIMARY KEY NOT NULL,
	`character_id` text NOT NULL,
	`level` integer NOT NULL,
	`class_id` text NOT NULL,
	`hit_die_roll` integer,
	`hp_gained` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`character_id`) REFERENCES `characters`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `character_levels_character_id_level_unique` ON `character_levels` (`character_id`,`level`);--> statement-breakpoint
ALTER TABLE `character_conditions` ADD `duration_type` text DEFAULT 'indefinite' NOT NULL;--> statement-breakpoint
ALTER TABLE `character_conditions` ADD `remaining_rounds` integer;