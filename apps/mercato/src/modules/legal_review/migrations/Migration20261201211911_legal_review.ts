import { Migration } from '@mikro-orm/migrations';

export class Migration20261201211911_legal_review extends Migration {

  override name = 'Migration20261201211911';

  override up(): void | Promise<void> {
    this.addSql(`create table "legal_review_cases" ("id" uuid not null default gen_random_uuid(), "organization_id" uuid not null, "tenant_id" uuid not null, "reference" text not null, "title" text not null, "description" text null, "client_company_id" uuid not null, "client_name" text not null, "responsible_user_id" uuid null, "practice_area" text not null default 'commercial', "status" text not null default 'intake', "source_interaction_id" uuid null, "created_at" timestamptz not null, "updated_at" timestamptz not null, "deleted_at" timestamptz null, primary key ("id"));`);
    this.addSql(`create index "legal_review_cases_interaction_idx" on "legal_review_cases" ("tenant_id", "organization_id", "source_interaction_id");`);
    this.addSql(`create index "legal_review_cases_client_idx" on "legal_review_cases" ("tenant_id", "organization_id", "client_company_id");`);
    this.addSql(`create index "legal_review_cases_scope_idx" on "legal_review_cases" ("tenant_id", "organization_id", "deleted_at");`);

    this.addSql(`alter table "legal_review_matters" add "case_id" uuid null;`);
    this.addSql(`create index "legal_review_matters_case_idx" on "legal_review_matters" ("tenant_id", "organization_id", "case_id");`);
  }

  override down(): void | Promise<void> {
    this.addSql(`drop index "legal_review_matters_case_idx";`);
    this.addSql(`alter table "legal_review_matters" drop column "case_id";`);
    this.addSql(`drop table if exists "legal_review_cases" cascade;`);
  }

}
