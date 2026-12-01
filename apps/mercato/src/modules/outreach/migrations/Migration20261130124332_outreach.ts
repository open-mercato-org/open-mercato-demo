import { Migration } from '@mikro-orm/migrations';

export class Migration20261130124332_outreach extends Migration {

  override name = 'Migration20261130124332';

  override up(): void | Promise<void> {
    this.addSql(`create table "outreach_drafts" ("id" uuid not null default gen_random_uuid(), "organization_id" uuid not null, "tenant_id" uuid not null, "prospect_id" uuid not null, "customer_person_id" uuid not null, "hook_id" uuid not null, "hook_title" varchar(200) null, "hook_match_reason" jsonb null, "channel" varchar(40) not null, "subject" varchar(120) null, "body" text not null, "original_body" text null, "char_count" int not null, "status" varchar(30) not null default 'pending_approval', "facts_used" text[] not null, "figures_used" jsonb not null, "origin" varchar(20) not null, "agent_run_id" varchar(100) null, "edited" boolean not null default false, "created_by_user_id" uuid null, "approved_by_user_id" uuid null, "approved_at" timestamptz null, "superseded_reason" varchar(40) null, "created_at" timestamptz not null, "updated_at" timestamptz not null, "deleted_at" timestamptz null, primary key ("id"));`);
    this.addSql(`create unique index "outreach_drafts_active_unique" on "outreach_drafts" ("organization_id", "prospect_id", "channel") where "deleted_at" is null and "status" in ('pending_approval', 'approved');`);
    this.addSql(`create index "outreach_drafts_person_idx" on "outreach_drafts" ("organization_id", "customer_person_id");`);
    this.addSql(`create index "outreach_drafts_hook_idx" on "outreach_drafts" ("organization_id", "hook_id", "status");`);
    this.addSql(`create index "outreach_drafts_prospect_idx" on "outreach_drafts" ("organization_id", "prospect_id", "status");`);

    this.addSql(`create table "outreach_prospect_holds" ("id" uuid not null default gen_random_uuid(), "organization_id" uuid not null, "tenant_id" uuid not null, "prospect_id" uuid not null, "unanswered_count" int not null, "held_at" timestamptz not null, "resumed_at" timestamptz null, "resumed_by_user_id" uuid null, "resume_reason" varchar(500) null, "created_at" timestamptz not null, "updated_at" timestamptz not null, "deleted_at" timestamptz null, primary key ("id"));`);
    this.addSql(`create index "outreach_prospect_holds_prospect_idx" on "outreach_prospect_holds" ("organization_id", "prospect_id", "held_at");`);

    this.addSql(`create table "outreach_touches" ("id" uuid not null default gen_random_uuid(), "organization_id" uuid not null, "tenant_id" uuid not null, "prospect_id" uuid not null, "customer_person_id" uuid not null, "customer_company_id" uuid null, "draft_id" uuid null, "channel" varchar(20) not null, "action" varchar(30) not null, "outcome" varchar(20) not null, "outcome_at" timestamptz null, "sender_user_id" uuid not null, "owner_user_id" uuid null, "occurred_at" timestamptz not null, "text" text null, "note" text null, "follow_up_due_at" timestamptz null, "customer_interaction_id" uuid null, "created_at" timestamptz not null, "updated_at" timestamptz not null, "deleted_at" timestamptz null, primary key ("id"));`);
    this.addSql(`create index "outreach_touches_person_idx" on "outreach_touches" ("organization_id", "customer_person_id");`);
    this.addSql(`create index "outreach_touches_due_idx" on "outreach_touches" ("organization_id", "outcome", "follow_up_due_at");`);
    this.addSql(`create index "outreach_touches_prospect_occurred_idx" on "outreach_touches" ("organization_id", "prospect_id", "occurred_at" desc);`);
  }

}
