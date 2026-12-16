ALTER TABLE `servingContacts` ADD `serving` boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `servingContacts` ADD `news` boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE TABLE `textReplies` (
	`id` int AUTO_INCREMENT NOT NULL,
	`churchId` int NOT NULL,
	`phone` varchar(32) NOT NULL,
	`name` varchar(120) NOT NULL DEFAULT '',
	`body` text NOT NULL,
	`createdAt` datetime(3) NOT NULL,
	CONSTRAINT `textReplies_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `voicePrayers` (
	`id` int AUTO_INCREMENT NOT NULL,
	`churchId` int NOT NULL,
	`title` varchar(120) NOT NULL,
	`speaker` varchar(120) NOT NULL,
	`mime` varchar(40) NOT NULL,
	`seconds` int NOT NULL DEFAULT 0,
	`data` mediumblob NOT NULL,
	`createdAt` datetime(3) NOT NULL,
	CONSTRAINT `voicePrayers_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `textReplies` ADD CONSTRAINT `textReplies_churchId_fk` FOREIGN KEY (`churchId`) REFERENCES `churches`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `voicePrayers` ADD CONSTRAINT `voicePrayers_churchId_fk` FOREIGN KEY (`churchId`) REFERENCES `churches`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `textReplies_church_idx` ON `textReplies` (`churchId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `voicePrayers_church_idx` ON `voicePrayers` (`churchId`,`createdAt`);
