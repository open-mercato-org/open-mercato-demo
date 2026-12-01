import { Migration } from '@mikro-orm/migrations';

export class Migration20261130123957_prospects extends Migration {

  override name = 'Migration20261130123957';

  override up(): void | Promise<void> {
    this.addSql(`create table "prospects" ("id" uuid not null default gen_random_uuid(), "organization_id" uuid not null, "tenant_id" uuid not null, "customer_person_id" uuid not null, "customer_company_id" uuid not null, "strategy_id" uuid not null, "strategy_version_id" uuid null, "owner_user_id" uuid null, "operator_user_id" uuid null, "warmth_level" text null, "fit_score" smallint null, "warmth_score" smallint null, "timing_score" smallint null, "weighted_score" smallint null, "band" text null, "next_action" text null, "intro_user_id" uuid null, "score_breakdown" jsonb null, "outreach_state" text not null default 'active', "scored_at" timestamptz null, "created_at" timestamptz not null, "updated_at" timestamptz not null, "deleted_at" timestamptz null, primary key ("id"));`);
    this.addSql(`create unique index "prospects_person_strategy_unique" on "prospects" ("organization_id", "customer_person_id", "strategy_id") where "deleted_at" is null;`);
    this.addSql(`create index "prospects_company_idx" on "prospects" ("organization_id", "customer_company_id");`);
    this.addSql(`create index "prospects_strategy_idx" on "prospects" ("organization_id", "strategy_id");`);
    this.addSql(`create index "prospects_operator_idx" on "prospects" ("organization_id", "operator_user_id");`);
    this.addSql(`create index "prospects_owner_idx" on "prospects" ("organization_id", "owner_user_id");`);

    this.addSql(`create table "prospect_company_facts" ("id" uuid not null default gen_random_uuid(), "organization_id" uuid not null, "tenant_id" uuid not null, "customer_company_id" uuid not null, "strategy_id" uuid null, "key" varchar(120) not null, "value" text not null, "source_url" text not null, "observed_at" date not null, "confidence" real null, "status" text not null, "origin" text not null, "agent_run_id" varchar(100) null, "recorded_by_user_id" uuid null, "confirmed_by_user_id" uuid null, "confirmed_at" timestamptz null, "rejected_by_user_id" uuid null, "rejected_at" timestamptz null, "rejected_reason" text null, "superseded_by_fact_id" uuid null, "created_at" timestamptz not null, "updated_at" timestamptz not null, "deleted_at" timestamptz null, primary key ("id"));`);
    this.addSql(`create index "prospect_company_facts_status_idx" on "prospect_company_facts" ("organization_id", "status");`);
    this.addSql(`create index "prospect_company_facts_company_key_status_idx" on "prospect_company_facts" ("organization_id", "customer_company_id", "key", "status");`);

    this.addSql(`create table "prospect_company_profiles" ("id" uuid not null default gen_random_uuid(), "organization_id" uuid not null, "tenant_id" uuid not null, "customer_company_id" uuid not null, "strategy_id" uuid not null, "source" text not null, "discovery_reason" text null, "agent_run_id" varchar(100) null, "research_status" text not null default 'pending', "last_researched_at" timestamptz null, "notes" text null, "created_by_user_id" uuid null, "created_at" timestamptz not null, "updated_at" timestamptz not null, "deleted_at" timestamptz null, primary key ("id"));`);
    this.addSql(`create unique index "prospect_company_profiles_company_strategy_unique" on "prospect_company_profiles" ("organization_id", "customer_company_id", "strategy_id") where "deleted_at" is null;`);
    this.addSql(`create index "prospect_company_profiles_strategy_idx" on "prospect_company_profiles" ("organization_id", "strategy_id");`);

    this.addSql(`create table "prospect_seats" ("id" uuid not null default gen_random_uuid(), "organization_id" uuid not null, "tenant_id" uuid not null, "customer_company_id" uuid not null, "strategy_id" uuid not null, "customer_person_id" uuid not null, "rank" smallint not null, "role" text not null, "seat_title" varchar(200) not null, "rationale" text null, "source_url" text null, "origin" text not null, "agent_run_id" varchar(100) null, "created_at" timestamptz not null, "updated_at" timestamptz not null, "deleted_at" timestamptz null, primary key ("id"));`);
    this.addSql(`create unique index "prospect_seats_person_unique" on "prospect_seats" ("organization_id", "customer_company_id", "strategy_id", "customer_person_id") where "deleted_at" is null;`);
    this.addSql(`create unique index "prospect_seats_rank_unique" on "prospect_seats" ("organization_id", "customer_company_id", "strategy_id", "rank") where "deleted_at" is null;`);
    this.addSql(`create index "prospect_seats_person_idx" on "prospect_seats" ("organization_id", "customer_person_id");`);
    this.addSql(`create index "prospect_seats_company_strategy_idx" on "prospect_seats" ("organization_id", "customer_company_id", "strategy_id");`);

    this.addSql(`create table "prospect_team_connections" ("id" uuid not null default gen_random_uuid(), "organization_id" uuid not null, "tenant_id" uuid not null, "user_id" uuid not null, "customer_person_id" uuid null, "full_name" text not null, "company_name" text null, "position" text null, "profile_url" text null, "profile_url_key" varchar(64) null, "name_company_key" varchar(64) null, "strength" text not null, "source" text not null, "connected_on" date null, "matched_at" timestamptz null, "created_at" timestamptz not null, "updated_at" timestamptz not null, "deleted_at" timestamptz null, primary key ("id"));`);
    this.addSql(`create unique index "prospect_team_connections_user_url_unique" on "prospect_team_connections" ("organization_id", "user_id", "profile_url_key") where "deleted_at" is null and "profile_url_key" is not null;`);
    this.addSql(`create index "prospect_team_connections_name_key_idx" on "prospect_team_connections" ("organization_id", "name_company_key");`);
    this.addSql(`create index "prospect_team_connections_url_key_idx" on "prospect_team_connections" ("organization_id", "profile_url_key");`);
    this.addSql(`create index "prospect_team_connections_person_idx" on "prospect_team_connections" ("organization_id", "customer_person_id");`);
    this.addSql(`create index "prospect_team_connections_user_idx" on "prospect_team_connections" ("organization_id", "user_id");`);
  }

}
