ALTER TABLE `campaigns` ADD `visibility` text DEFAULT 'private' NOT NULL;--> statement-breakpoint
ALTER TABLE `campaigns` ADD `join_password_hash` text;--> statement-breakpoint
UPDATE `campaigns` SET `visibility` = 'public' WHERE `is_public` = 1;