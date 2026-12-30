CREATE TABLE "order_email" (
	"id" text PRIMARY KEY NOT NULL,
	"order_id" text NOT NULL,
	"kind" text NOT NULL,
	"to" text NOT NULL,
	"status" text DEFAULT 'waiting' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	CONSTRAINT "order_email_once" UNIQUE("order_id","kind")
);
--> statement-breakpoint
CREATE INDEX "order_email_waiting" ON "order_email" USING btree ("next_attempt_at") WHERE status = 'waiting';