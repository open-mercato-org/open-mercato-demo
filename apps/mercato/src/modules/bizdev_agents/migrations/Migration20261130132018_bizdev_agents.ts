import { Migration } from '@mikro-orm/migrations';

export class Migration20261130132018_bizdev_agents extends Migration {

  override name = 'Migration20261130132018';

  override up(): void | Promise<void> {
    this.addSql(`create table "bizdev_pipeline_runs" ("id" uuid not null default gen_random_uuid(), "organization_id" uuid not null, "tenant_id" uuid not null, "subject_kind" text not null, "subject_id" uuid not null, "customer_company_id" uuid null, "customer_person_id" uuid null, "prospect_id" uuid null, "strategy_id" uuid null, "last_process" text not null, "last_step" text not null, "status" text not null, "process_instance_id" uuid null, "workflow_instance_id" uuid null, "agent_run_id" varchar(100) null, "agent_id" varchar(100) null, "on_behalf_of_user_id" uuid null, "match_reason" jsonb null, "error_message" text null, "details" jsonb null, "last_draft_band" text null, "last_draft_next_action" text null, "started_at" timestamptz null, "finished_at" timestamptz null, "created_at" timestamptz not null, "updated_at" timestamptz not null, "deleted_at" timestamptz null, primary key ("id"));`);
    this.addSql(`create unique index "bizdev_pipeline_runs_subject_unique" on "bizdev_pipeline_runs" ("tenant_id", "organization_id", "subject_kind", "subject_id") where "deleted_at" is null;`);
    this.addSql(`create index "bizdev_pipeline_runs_prospect_idx" on "bizdev_pipeline_runs" ("organization_id", "prospect_id");`);
    this.addSql(`create index "bizdev_pipeline_runs_person_idx" on "bizdev_pipeline_runs" ("organization_id", "customer_person_id");`);
    this.addSql(`create index "bizdev_pipeline_runs_company_idx" on "bizdev_pipeline_runs" ("organization_id", "customer_company_id");`);
  }

}
