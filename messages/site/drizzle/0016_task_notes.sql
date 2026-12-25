CREATE TABLE `task_notes` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`id` text NOT NULL,
	`task` text NOT NULL,
	`tag` text NOT NULL,
	`iv` text,
	`box` text,
	`created` integer NOT NULL,
	`removed` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `task_notes_id_unique` ON `task_notes` (`id`);--> statement-breakpoint
CREATE INDEX `task_notes_page` ON `task_notes` (`task`,`removed`,`seq`);