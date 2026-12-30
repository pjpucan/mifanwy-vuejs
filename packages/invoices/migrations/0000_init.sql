CREATE TABLE "invoice" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"prefix" text NOT NULL,
	"sequence" integer NOT NULL,
	"order_id" text NOT NULL,
	"credits_id" text,
	"credited_at" timestamp with time zone,
	"issued_on" date NOT NULL,
	"document" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoice_number" UNIQUE("kind","prefix","sequence"),
	CONSTRAINT "invoice_credited_once" UNIQUE("credits_id")
);
--> statement-breakpoint
CREATE TABLE "invoice_settings" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"next_invoice" integer DEFAULT 1 NOT NULL,
	"next_credit_note" integer DEFAULT 1 NOT NULL,
	"enabled_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_credits_id_invoice_id_fk" FOREIGN KEY ("credits_id") REFERENCES "public"."invoice"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "invoice_one_open" ON "invoice" USING btree ("order_id") WHERE kind = 'invoice' and credited_at is null;--> statement-breakpoint
CREATE INDEX "invoice_date" ON "invoice" USING btree ("issued_on");