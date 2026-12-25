CREATE TABLE `meters` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`device` text NOT NULL,
	`ref` text NOT NULL,
	`kind` text NOT NULL,
	`stamp` integer NOT NULL,
	`packet` text NOT NULL,
	`visible` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `meter_ref` ON `meters` (`device`,`kind`,`ref`);--> statement-breakpoint
CREATE INDEX `meter_seq` ON `meters` (`device`,`seq`);--> statement-breakpoint
ALTER TABLE `assignments` ADD `step` integer;--> statement-breakpoint
ALTER TABLE `assignments` ADD `total_steps` integer;--> statement-breakpoint
ALTER TABLE `assignments` ADD `render_phase` text;