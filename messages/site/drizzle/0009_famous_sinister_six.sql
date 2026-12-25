CREATE TABLE `app_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`agent` text NOT NULL,
	`assignment` text NOT NULL,
	`pk` text NOT NULL,
	`device` text NOT NULL,
	`created` integer NOT NULL,
	`expires` integer NOT NULL,
	`request` text NOT NULL,
	`decision` text
);
--> statement-breakpoint
CREATE INDEX `active_app_requests` ON `app_requests` (`device`,`expires`);