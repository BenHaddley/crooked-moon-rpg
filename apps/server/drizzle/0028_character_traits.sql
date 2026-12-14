CREATE TABLE `character_traits` (
	`id` text PRIMARY KEY NOT NULL,
	`character_id` text NOT NULL,
	`trait_id` text NOT NULL,
	`source` text NOT NULL,
	`xp_spent` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`character_id`) REFERENCES `characters`(`id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `character_traits_character_id_trait_id_unique` ON `character_traits` (`character_id`,`trait_id`);
