CREATE TABLE `staffCheckins` (
	`id` int AUTO_INCREMENT NOT NULL,
	`churchId` int NOT NULL,
	`staffId` int NOT NULL,
	`kind` enum('in','out') NOT NULL,
	`latitude` varchar(20) NOT NULL,
	`longitude` varchar(20) NOT NULL,
	`accuracyMeters` int,
	`distanceMeters` int,
	`onSite` boolean,
	`createdAt` datetime(3) NOT NULL,
	CONSTRAINT `staffCheckins_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `staffMembers` (
	`id` int AUTO_INCREMENT NOT NULL,
	`churchId` int NOT NULL,
	`name` varchar(120) NOT NULL,
	`role` enum('leader','paid_volunteer') NOT NULL,
	`pinHash` varchar(64) NOT NULL,
	`active` boolean NOT NULL DEFAULT true,
	`createdAt` datetime(3) NOT NULL,
	CONSTRAINT `staffMembers_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `staffCheckins` ADD CONSTRAINT `staffCheckins_churchId_churches_id_fk` FOREIGN KEY (`churchId`) REFERENCES `churches`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `staffCheckins` ADD CONSTRAINT `staffCheckins_staffId_staffMembers_id_fk` FOREIGN KEY (`staffId`) REFERENCES `staffMembers`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `staffMembers` ADD CONSTRAINT `staffMembers_churchId_churches_id_fk` FOREIGN KEY (`churchId`) REFERENCES `churches`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `staffCheckins_church_idx` ON `staffCheckins` (`churchId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `staffCheckins_staff_idx` ON `staffCheckins` (`staffId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `staffMembers_church_idx` ON `staffMembers` (`churchId`);--> statement-breakpoint
CREATE INDEX `staffMembers_pin_idx` ON `staffMembers` (`churchId`,`pinHash`);