import { Migration } from '@mikro-orm/migrations';

export class Migration20261217225514_crm_demo extends Migration {

  override name = 'Migration20261217225514';

  override up(): void | Promise<void> {
    this.addSql(`create table "crm_demo_orders" ("id" uuid not null default gen_random_uuid(), "tenant_id" uuid not null, "organization_id" uuid not null, "deal_id" uuid null, "company_id" uuid null, "person_id" uuid null, "quote_id" uuid null, "order_number" int not null, "sequence_no" int not null default 0, "kind" text not null default 'generated', "seed_key" text null, "company_name" text not null, "contact_name" text not null, "contact_email" text not null, "project" text not null, "city" text not null, "subject" text not null, "inbound_body" text not null, "received_label" text null, "extracted" jsonb null, "missing" jsonb null, "missing_request" text null, "step" text not null default 'read', "step_elapsed_ms" int not null default 0, "step_started_at" timestamptz null, "agent_mode" text not null default 'scripted', "agent_note" text null, "agent_pending" text null, "activity" jsonb null, "calculation" jsonb null, "rules_version" int null, "quote_number" text null, "quote_total" numeric(14,2) null, "quote_created_at" timestamptz null, "draft_subject" text null, "draft_body" text null, "draft_ready_at" timestamptz null, "sent_subject" text null, "sent_body" text null, "sent_at" timestamptz null, "reply_body" text null, "reply_received_at" timestamptz null, "reply_reviewed_at" timestamptz null, "created_at" timestamptz not null, "updated_at" timestamptz not null, "deleted_at" timestamptz null, primary key ("id"));`);
    this.addSql(`create index "crm_demo_orders_tenant_id_organization_id_step_index" on "crm_demo_orders" ("tenant_id", "organization_id", "step");`);
    this.addSql(`alter table "crm_demo_orders" add constraint "crm_demo_orders_tenant_id_organization_id_order_number_unique" unique ("tenant_id", "organization_id", "order_number");`);

    this.addSql(`create table "crm_demo_settings" ("id" uuid not null default gen_random_uuid(), "tenant_id" uuid not null, "organization_id" uuid not null, "pipeline_id" uuid null, "stage_ids" jsonb null, "customer_map" jsonb null, "pricing_rules" jsonb null, "rules_version" int not null default 1, "agent_mode" text not null default 'scripted', "paused" boolean not null default false, "next_order_number" int not null default 1048, "sequence_counter" int not null default 0, "integrations" jsonb null, "permissions" jsonb null, "priority_view" boolean not null default false, "workflow_draft_id" uuid null, "workflow_ids" jsonb null, "highlight_rule" text null, "created_at" timestamptz not null, "updated_at" timestamptz not null, primary key ("id"));`);
    this.addSql(`alter table "crm_demo_settings" add constraint "crm_demo_settings_tenant_id_organization_id_unique" unique ("tenant_id", "organization_id");`);
  }

}
