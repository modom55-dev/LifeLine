CREATE TABLE `prayerWall` (
	`id` int AUTO_INCREMENT NOT NULL,
	`churchId` int NOT NULL,
	`displayName` varchar(80),
	`body` text NOT NULL,
	`phone` varchar(40),
	`audience` enum('wall','leaders') NOT NULL DEFAULT 'wall',
	`status` enum('pending','approved','removed') NOT NULL DEFAULT 'pending',
	`prayCount` int NOT NULL DEFAULT 0,
	`createdAt` datetime(3) NOT NULL,
	`approvedAt` datetime(3),
	`expiresAt` datetime(3),
	CONSTRAINT `prayerWall_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `eventSignups` (
	`id` int AUTO_INCREMENT NOT NULL,
	`churchId` int NOT NULL,
	`eventKey` varchar(190) NOT NULL,
	`eventTitle` varchar(160) NOT NULL,
	`eventDate` varchar(10) NOT NULL,
	`name` varchar(120) NOT NULL,
	`phone` varchar(40),
	`partySize` int NOT NULL DEFAULT 1,
	`note` varchar(300),
	`tokenHash` varchar(64) NOT NULL,
	`createdAt` datetime(3) NOT NULL,
	CONSTRAINT `eventSignups_id` PRIMARY KEY(`id`),
	CONSTRAINT `eventSignups_tokenHash_unique` UNIQUE(`tokenHash`)
);
--> statement-breakpoint
ALTER TABLE `prayerWall` ADD CONSTRAINT `prayerWall_churchId_churches_id_fk` FOREIGN KEY (`churchId`) REFERENCES `churches`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `eventSignups` ADD CONSTRAINT `eventSignups_churchId_churches_id_fk` FOREIGN KEY (`churchId`) REFERENCES `churches`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `prayerWall_church_status_idx` ON `prayerWall` (`churchId`,`status`);--> statement-breakpoint
CREATE INDEX `eventSignups_church_event_idx` ON `eventSignups` (`churchId`,`eventDate`);
