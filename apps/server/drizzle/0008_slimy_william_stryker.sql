CREATE TABLE `character_inventory_items` (
	`id` text PRIMARY KEY NOT NULL,
	`character_id` text NOT NULL,
	`slot` text NOT NULL,
	`label` text NOT NULL,
	`charges` integer,
	`max_charges` integer,
	`bulk` real DEFAULT 0 NOT NULL,
	FOREIGN KEY (`character_id`) REFERENCES `characters`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `character_inventory_items_character_id_slot_unique` ON `character_inventory_items` (`character_id`,`slot`);