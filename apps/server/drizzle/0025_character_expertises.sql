CREATE TABLE `character_expertises` (
	`id` text PRIMARY KEY NOT NULL,
	`character_id` text NOT NULL,
	`name` text NOT NULL,
	`category` text NOT NULL,
	`current_uses` integer NOT NULL,
	`max_uses` integer NOT NULL,
	`advancement_uses` integer DEFAULT 0 NOT NULL,
	`source` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`character_id`) REFERENCES `characters`(`id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `character_expertises_character_id_name_unique` ON `character_expertises` (`character_id`,`name`);
