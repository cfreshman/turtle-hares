CREATE TABLE `msgs` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`id` text NOT NULL,
	`device` text NOT NULL,
	`sender` text NOT NULL,
	`iv` text NOT NULL,
	`box` text NOT NULL,
	`at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `msgs_id_unique` ON `msgs` (`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `nonce` ON `msgs` (`device`,`sender`,`iv`);--> statement-breakpoint
CREATE INDEX `delivery` ON `msgs` (`device`,`seq`);--> statement-breakpoint
CREATE TABLE `peer` (
	`id` integer PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`pk` text NOT NULL,
	`hash` text NOT NULL,
	`at` integer NOT NULL,
	`subscription` text,
	`lastpush` text,
	`seen` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `requests` (
	`code` text PRIMARY KEY NOT NULL,
	`pk` text NOT NULL,
	`hash` text NOT NULL,
	`expires` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `pending_expiry` ON `requests` (`expires`);