ALTER TABLE `characters` ADD `lifecycle_status` text DEFAULT 'active' NOT NULL;
--> statement-breakpoint
ALTER TABLE `characters` ADD `retirement_benefit` text;
--> statement-breakpoint
ALTER TABLE `characters` ADD `retired_at` text;
