CREATE TABLE `servingContacts` (
	`id` int AUTO_INCREMENT NOT NULL,
	`churchId` int NOT NULL,
	`name` varchar(120) NOT NULL,
	`alsoListedAs` varchar(200) NOT NULL DEFAULT '',
	`phone` varchar(20) NOT NULL,
	`agreedHow` enum('web','in_person') NOT NULL,
	`agreedAt` datetime(3) NOT NULL,
	CONSTRAINT `servingContacts_id` PRIMARY KEY(`id`),
	CONSTRAINT `servingContacts_church_name` UNIQUE(`churchId`,`name`)
);
--> statement-breakpoint
ALTER TABLE `servingContacts` ADD CONSTRAINT `servingContacts_churchId_fk` FOREIGN KEY (`churchId`) REFERENCES `churches`(`id`) ON DELETE cascade ON UPDATE no action;
