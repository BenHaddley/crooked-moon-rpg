DROP TABLE `character_levels`;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_characters` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_user_id` text NOT NULL,
	`campaign_id` text,
	`name` text NOT NULL,
	`image` text,
	`species_id` text,
	`background_id` text,
	`strength` integer DEFAULT 0 NOT NULL,
	`agility` integer DEFAULT 0 NOT NULL,
	`mind` integer DEFAULT 0 NOT NULL,
	`unspent_xp` integer DEFAULT 0 NOT NULL,
	`total_xp` integer DEFAULT 0 NOT NULL,
	`favor` integer DEFAULT 0 NOT NULL,
	`current_stamina` integer DEFAULT 0 NOT NULL,
	`max_stamina` integer DEFAULT 0 NOT NULL,
	`current_gc` integer DEFAULT 0 NOT NULL,
	`wounded_backpack_slots` text DEFAULT '[]' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`owner_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_characters`("id", "owner_user_id", "campaign_id", "name", "image", "species_id", "background_id", "favor", "current_stamina", "max_stamina", "wounded_backpack_slots", "created_at", "updated_at")
SELECT "id", "owner_user_id", "campaign_id", "name", "image", "species_id", "background_id", "favor", "current_stamina", "max_stamina", "wounded_backpack_slots", "created_at", "updated_at" FROM `characters`;
--> statement-breakpoint
DROP TABLE `characters`;--> statement-breakpoint
ALTER TABLE `__new_characters` RENAME TO `characters`;--> statement-breakpoint
PRAGMA foreign_keys=ON;
