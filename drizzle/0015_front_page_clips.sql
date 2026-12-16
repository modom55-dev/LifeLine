CREATE TABLE `homeClips` (
	`id` int AUTO_INCREMENT NOT NULL,
	`churchId` int NOT NULL,
	`position` int NOT NULL,
	`videoId` varchar(16) NOT NULL,
	`startAt` int NOT NULL,
	`endAt` int NOT NULL,
	`title` varchar(80) NOT NULL,
	CONSTRAINT `homeClips_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `homeClips` ADD CONSTRAINT `homeClips_churchId_churches_id_fk` FOREIGN KEY (`churchId`) REFERENCES `churches`(`id`) ON DELETE cascade ON UPDATE no action;
