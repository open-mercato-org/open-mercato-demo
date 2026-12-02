import { Migration } from '@mikro-orm/migrations';

export class Migration20261201220111_legal_review extends Migration {

  override name = 'Migration20261201220111';

  override up(): void | Promise<void> {
    this.addSql(`alter table "legal_review_cases" add "due_at" timestamptz null;`);
  }

  override down(): void | Promise<void> {
    this.addSql(`alter table "legal_review_cases" drop column "due_at";`);
  }

}
