import { Migration } from '@mikro-orm/migrations';

export class Migration20261130121929_bizdev_playbooks extends Migration {

  override name = 'Migration20261130121929';

  override up(): void | Promise<void> {
    this.addSql(`create table "bizdev_hooks" ("id" uuid not null default gen_random_uuid(), "organization_id" uuid not null, "tenant_id" uuid not null, "strategy_id" uuid null, "title" text not null, "case_summary" text null, "published_case_url" text null, "published_figures" jsonb not null, "message_template" text null, "channels" text[] not null, "use_when" jsonb null, "dont_use_when" jsonb null, "priority" int not null default 0, "status" text not null default 'draft', "went_live_at" timestamptz null, "went_live_by_user_id" uuid null, "created_at" timestamptz not null, "updated_at" timestamptz not null, "deleted_at" timestamptz null, primary key ("id"));`);
    this.addSql(`create index "bizdev_hooks_strategy_idx" on "bizdev_hooks" ("tenant_id", "organization_id", "strategy_id");`);
    this.addSql(`create index "bizdev_hooks_scope_idx" on "bizdev_hooks" ("tenant_id", "organization_id", "status");`);

    this.addSql(`create table "bizdev_strategies" ("id" uuid not null default gen_random_uuid(), "organization_id" uuid not null, "tenant_id" uuid not null, "name" text not null, "description" text null, "manager_user_id" uuid null, "status" text not null default 'active', "current_version_id" uuid null, "created_at" timestamptz not null, "updated_at" timestamptz not null, "deleted_at" timestamptz null, primary key ("id"));`);
    this.addSql(`create index "bizdev_strategies_scope_idx" on "bizdev_strategies" ("tenant_id", "organization_id", "status");`);

    this.addSql(`create table "bizdev_strategy_versions" ("id" uuid not null default gen_random_uuid(), "organization_id" uuid not null, "tenant_id" uuid not null, "strategy_id" uuid not null, "version_number" int not null, "status" text not null default 'draft', "segment" text not null default '', "industries" text[] not null, "size_min" int null, "size_max" int null, "geographies" text[] not null, "target_seats" jsonb not null, "triggers" jsonb not null, "weights" jsonb not null, "band_thresholds" jsonb not null, "confidence_threshold" numeric(3,2) not null default '0.70', "content_hash" text not null, "changelog" text null, "published_at" timestamptz null, "published_by_user_id" uuid null, "created_at" timestamptz not null, "updated_at" timestamptz not null, "deleted_at" timestamptz null, primary key ("id"));`);
    this.addSql(`create unique index "bizdev_strategy_versions_one_published" on "bizdev_strategy_versions" ("strategy_id") where "status" = 'published' and "deleted_at" is null;`);
    this.addSql(`create unique index "bizdev_strategy_versions_one_draft" on "bizdev_strategy_versions" ("strategy_id") where "status" = 'draft' and "deleted_at" is null;`);
    this.addSql(`create index "bizdev_strategy_versions_scope_idx" on "bizdev_strategy_versions" ("tenant_id", "organization_id", "strategy_id", "status");`);
    this.addSql(`alter table "bizdev_strategy_versions" add constraint "bizdev_strategy_versions_number_unique" unique ("strategy_id", "version_number");`);
  }

}
