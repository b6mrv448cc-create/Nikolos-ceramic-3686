import { sqliteTable, integer, text } from "drizzle-orm/sqlite-core";

/**
 * You can write your custom database schema here.
 * Use this file for also re-exporting any generated schema for drizzle to generate proper migrations.
 */

/**
 * Durable store for the product catalog (Turso/libSQL — survives deploys/restarts and is
 * shared across every instance, unlike the local `data/products.json` file it replaces).
 * The full `Product` object (see products-store.ts) is kept as one JSON blob in `data` so the
 * existing, already-battle-tested Product shape (optional fields, nested images/variants/
 * optionVariants arrays) never has to be mapped field-by-field into relational columns — this
 * is the smallest-possible-diff way to make the catalog durable without redesigning it.
 * `sortOrder` is the only thing kept out of the blob and promoted to a real column, because it
 * is literally what `ORDER BY` needs to reproduce the admin's manual drag-reorder.
 */
export const products = sqliteTable("products", {
  id: integer("id").primaryKey(),
  sortOrder: integer("sort_order").notNull(),
  data: text("data", { mode: "json" }).notNull(),
});
