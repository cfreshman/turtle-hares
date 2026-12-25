CREATE TABLE `agent_track_notes` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`id` text NOT NULL,
	`track` text NOT NULL,
	`iv` text NOT NULL,
	`box` text NOT NULL,
	`created` integer NOT NULL,
	FOREIGN KEY (`track`) REFERENCES `agent_tracks`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `agent_track_notes_id_unique` ON `agent_track_notes` (`id`);--> statement-breakpoint
CREATE INDEX `agent_track_notes_track` ON `agent_track_notes` (`track`,`seq`);--> statement-breakpoint
CREATE TABLE `agent_tracks` (
	`id` text PRIMARY KEY NOT NULL,
	`revision` integer NOT NULL,
	`op` text NOT NULL,
	`iv` text NOT NULL,
	`box` text NOT NULL,
	`updated` integer NOT NULL
);
