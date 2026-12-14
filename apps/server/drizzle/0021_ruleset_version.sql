ALTER TABLE `characters` ADD `ruleset_version` text DEFAULT 'playtest2' NOT NULL;--> statement-breakpoint
UPDATE `characters` SET `ruleset_version` = 'legacy';
