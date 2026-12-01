import { Migration } from '@mikro-orm/migrations';

export class Migration20261130121929_delivery_projects extends Migration {

  override name = 'Migration20261130121929';

  override up(): void | Promise<void> {
    this.addSql(`create table "delivery_lead_links" ("id" uuid not null default gen_random_uuid(), "organization_id" uuid not null, "tenant_id" uuid not null, "deal_id" uuid not null, "prospect_id" uuid null, "touch_id" uuid null, "created_at" timestamptz not null, "updated_at" timestamptz not null, "deleted_at" timestamptz null, primary key ("id"));`);
    this.addSql(`create unique index "delivery_lead_links_deal_unique" on "delivery_lead_links" ("organization_id", "deal_id") where "deleted_at" is null;`);
    this.addSql(`create index "delivery_lead_links_touch_idx" on "delivery_lead_links" ("organization_id", "touch_id");`);
    this.addSql(`create index "delivery_lead_links_prospect_idx" on "delivery_lead_links" ("organization_id", "prospect_id");`);

    this.addSql(`create table "delivery_milestone_templates" ("id" uuid not null default gen_random_uuid(), "organization_id" uuid not null, "tenant_id" uuid not null, "name" varchar(200) not null, "is_default" boolean not null default false, "items" jsonb not null, "created_at" timestamptz not null, "updated_at" timestamptz not null, "deleted_at" timestamptz null, primary key ("id"));`);
    this.addSql(`create index "delivery_milestone_templates_default_idx" on "delivery_milestone_templates" ("organization_id", "is_default");`);

    this.addSql(`create table "delivery_projects" ("id" uuid not null default gen_random_uuid(), "organization_id" uuid not null, "tenant_id" uuid not null, "name" varchar(200) not null, "deal_id" uuid null, "customer_company_id" uuid null, "customer_person_id" uuid null, "owner_user_id" uuid null, "status" text not null default 'planned', "start_date" date null, "end_date" date null, "description" varchar(2000) null, "created_at" timestamptz not null, "updated_at" timestamptz not null, "deleted_at" timestamptz null, primary key ("id"));`);
    this.addSql(`create unique index "delivery_projects_deal_unique" on "delivery_projects" ("organization_id", "deal_id") where "deleted_at" is null and "deal_id" is not null;`);
    this.addSql(`create index "delivery_projects_status_idx" on "delivery_projects" ("organization_id", "status");`);
    this.addSql(`create index "delivery_projects_company_idx" on "delivery_projects" ("organization_id", "customer_company_id");`);

    this.addSql(`create table "delivery_project_members" ("id" uuid not null default gen_random_uuid(), "organization_id" uuid not null, "tenant_id" uuid not null, "project_id" uuid not null, "user_id" uuid not null, "role" text not null default 'member', "created_at" timestamptz not null, "updated_at" timestamptz not null, "deleted_at" timestamptz null, primary key ("id"));`);
    this.addSql(`create unique index "delivery_project_members_unique" on "delivery_project_members" ("project_id", "user_id") where "deleted_at" is null;`);
    this.addSql(`create index "delivery_project_members_user_idx" on "delivery_project_members" ("organization_id", "user_id");`);
    this.addSql(`create index "delivery_project_members_project_idx" on "delivery_project_members" ("organization_id", "project_id");`);

    this.addSql(`create table "delivery_project_milestones" ("id" uuid not null default gen_random_uuid(), "organization_id" uuid not null, "tenant_id" uuid not null, "project_id" uuid not null, "title" varchar(200) not null, "sequence" int not null default 0, "due_date" date null, "status" text not null default 'open', "completed_at" timestamptz null, "completed_by_user_id" uuid null, "created_at" timestamptz not null, "updated_at" timestamptz not null, "deleted_at" timestamptz null, primary key ("id"));`);
    this.addSql(`create index "delivery_project_milestones_due_idx" on "delivery_project_milestones" ("organization_id", "status", "due_date");`);
    this.addSql(`create index "delivery_project_milestones_project_idx" on "delivery_project_milestones" ("organization_id", "project_id", "sequence");`);
  }

}
