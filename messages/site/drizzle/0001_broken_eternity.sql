CREATE TABLE `scans` (
	`id` text PRIMARY KEY NOT NULL,
	`expires` integer NOT NULL,
	`status` text NOT NULL,
	`code` text,
	`proof` text,
	`hash` text
);
