CREATE TABLE `scene_check_attempts` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`scene_id` text NOT NULL,
	`check_id` text NOT NULL,
	`label` text NOT NULL,
	`token_id` text,
	`token_name` text NOT NULL,
	`user_id` text,
	`total` integer,
	`dc` integer,
	`success` integer,
	`outcome_text` text,
	`condition_applied` text,
	`helped_by` text,
	`party_result` integer DEFAULT false NOT NULL,
	`at` text NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`scene_id`) REFERENCES `scenes`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `scene_check_attempts_check_idx` ON `scene_check_attempts` (`check_id`);--> statement-breakpoint
CREATE INDEX `scene_check_attempts_campaign_idx` ON `scene_check_attempts` (`campaign_id`);--> statement-breakpoint
ALTER TABLE `scene_checks` ADD `range_feet` integer;--> statement-breakpoint
ALTER TABLE `scene_checks` ADD `passive_reveal` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `scene_checks` ADD `group_check` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `scene_checks` ADD `resolved_at` text;--> statement-breakpoint
ALTER TABLE `scene_checks` ADD `resolved_success` integer;--> statement-breakpoint
-- Inventory rows added before item weights were imported kept weight 0;
-- take the compendium weight for them (custom items have no item_id).
UPDATE `character_inventory_items` SET `weight` = (
	SELECT json_extract(`compendium_entries`.`data`, '$.weightLb') FROM `compendium_entries` WHERE `compendium_entries`.`id` = `character_inventory_items`.`item_id`
) WHERE `weight` = 0 AND `item_id` IS NOT NULL AND (
	SELECT json_extract(`compendium_entries`.`data`, '$.weightLb') FROM `compendium_entries` WHERE `compendium_entries`.`id` = `character_inventory_items`.`item_id`
) > 0;
