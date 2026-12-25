CREATE TABLE `current_dream` (
	`slot` integer PRIMARY KEY NOT NULL,
	`device` text NOT NULL,
	`root` text NOT NULL,
	`id` text NOT NULL,
	`observed` integer NOT NULL,
	`expires` integer NOT NULL,
	`image` integer NOT NULL,
	`envelope` text NOT NULL,
	`visible` integer,
	`release` text
);
--> statement-breakpoint
ALTER TABLE `assignments` ADD `background` integer DEFAULT 0 NOT NULL;