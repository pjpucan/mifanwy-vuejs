CREATE TABLE "warehouse_bin_stock" (
	"id" text PRIMARY KEY NOT NULL,
	"bin_id" text NOT NULL,
	"variant_id" text NOT NULL,
	"quantity" integer NOT NULL,
	"allocated" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "warehouse_bin_variant" UNIQUE("bin_id","variant_id"),
	CONSTRAINT "warehouse_bin_not_overpicked" CHECK (allocated >= 0 AND allocated <= quantity)
);
--> statement-breakpoint
CREATE TABLE "warehouse_bin" (
	"id" text PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"location_id" text NOT NULL,
	CONSTRAINT "warehouse_bin_code" UNIQUE("location_id","code")
);
--> statement-breakpoint
CREATE TABLE "warehouse_pick_line" (
	"id" text PRIMARY KEY NOT NULL,
	"pick_list_id" text NOT NULL,
	"bin_stock_id" text NOT NULL,
	"bin_code" text NOT NULL,
	"title" text NOT NULL,
	"sku" text NOT NULL,
	"quantity" integer NOT NULL,
	"picked" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "warehouse_pick_list" (
	"id" text PRIMARY KEY NOT NULL,
	"order_id" text NOT NULL,
	"order_number" integer NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "warehouse_bin_stock" ADD CONSTRAINT "warehouse_bin_stock_bin_id_warehouse_bin_id_fk" FOREIGN KEY ("bin_id") REFERENCES "public"."warehouse_bin"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "warehouse_pick_line" ADD CONSTRAINT "warehouse_pick_line_pick_list_id_warehouse_pick_list_id_fk" FOREIGN KEY ("pick_list_id") REFERENCES "public"."warehouse_pick_list"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "warehouse_pick_line" ADD CONSTRAINT "warehouse_pick_line_bin_stock_id_warehouse_bin_stock_id_fk" FOREIGN KEY ("bin_stock_id") REFERENCES "public"."warehouse_bin_stock"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "warehouse_bin_stock_variant" ON "warehouse_bin_stock" USING btree ("variant_id");--> statement-breakpoint
CREATE INDEX "warehouse_pick_line_list" ON "warehouse_pick_line" USING btree ("pick_list_id");--> statement-breakpoint
CREATE UNIQUE INDEX "warehouse_one_list_per_order" ON "warehouse_pick_list" USING btree ("order_id") WHERE status <> 'canceled';