CREATE TABLE `relocation_lease` (
	`id` integer PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`expires` integer NOT NULL,
	`sealed` integer DEFAULT 0 NOT NULL
);
