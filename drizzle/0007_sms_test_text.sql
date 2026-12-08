-- One-time test text after Twilio approved (866) 655-PRAY (requested by Michael, Dec 7 2026).
INSERT INTO `outboundMessages` (`channel`, `kind`, `recipient`, `body`, `sendAfter`, `attempts`, `createdAt`)
VALUES ('sms', 'sms_test', '+18622487472', 'LifeLine test: church texts now send from (866) 655-PRAY. If you got this, texting works. – Claude', NOW(3), 0, NOW(3));
