CREATE TABLE `peer_calls` (
	`id` text PRIMARY KEY NOT NULL,
	`device` text NOT NULL,
	`agent` text NOT NULL,
	`assignment` text NOT NULL,
	`packet` text NOT NULL,
	`response` text,
	`expires` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `calls_inbox` ON `peer_calls` (`device`,`expires`);--> statement-breakpoint
CREATE INDEX `calls_expiry` ON `peer_calls` (`expires`);
