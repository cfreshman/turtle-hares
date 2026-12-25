ALTER TABLE `workspace` ADD `waiting` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `workspace` ADD `finished` integer DEFAULT 0 NOT NULL;