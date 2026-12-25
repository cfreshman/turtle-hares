CREATE TABLE `live` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`id` text NOT NULL,
	`device` text NOT NULL,
	`sender` text NOT NULL,
	`at` integer NOT NULL,
	`iv` text NOT NULL,
	`box` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `live_id_unique` ON `live` (`id`);--> statement-breakpoint
CREATE INDEX `live_read` ON `live` (`device`,`sender`,`seq`);