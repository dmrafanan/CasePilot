CREATE TABLE `law_upload_pages` (
	`document_id` text NOT NULL,
	`page` integer NOT NULL,
	`text` text NOT NULL,
	FOREIGN KEY (`document_id`) REFERENCES `law_uploads`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `law_upload_page` ON `law_upload_pages` (`document_id`,`page`);--> statement-breakpoint
CREATE TABLE `law_uploads` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant` text NOT NULL,
	`name` text NOT NULL,
	`hash` text NOT NULL,
	`created` text NOT NULL,
	`pages` integer NOT NULL,
	`object_key` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `law_upload_tenant_hash` ON `law_uploads` (`tenant`,`hash`);
--> statement-breakpoint
CREATE TRIGGER matter_chat_on_audit AFTER INSERT ON audit
WHEN NEW.case_id IS NOT NULL AND (
  NEW.action IN ('lead.created','job.succeeded','demo.reply_recorded','demo.medical_review_seeded','document.uploaded','medical.reviewed','invoice.conflict_resolved')
  OR NEW.action GLOB 'intake.*' OR NEW.action GLOB 'case.*' OR NEW.action GLOB 'matter.*'
  OR NEW.action GLOB 'deadline.*' OR NEW.action IN ('evidence.updated','evidence.attachment_uploaded','legal.selected','legal.approved','legal.rejected','draft.approved','draft.rejected','draft.approval_withdrawn')
)
BEGIN
  INSERT INTO operation_state (tenant,key,body,updated)
  VALUES (NEW.tenant,'matter-chat-pending:'||NEW.case_id,json_object('eventId',NEW.id,'attempt',0),NEW.created)
  ON CONFLICT(tenant,key) DO UPDATE SET body=excluded.body,updated=excluded.updated;
END;
