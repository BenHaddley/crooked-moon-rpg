CREATE TABLE `replacement_background_offers` (
	`id` text PRIMARY KEY NOT NULL,
	`predecessor_character_id` text NOT NULL,
	`owner_user_id` text NOT NULL,
	`campaign_id` text,
	`background_ids` text NOT NULL,
	`roll_count` integer NOT NULL,
	`used_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`predecessor_character_id`) REFERENCES `characters`(`id`),
	FOREIGN KEY (`owner_user_id`) REFERENCES `users`(`id`),
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`)
);
