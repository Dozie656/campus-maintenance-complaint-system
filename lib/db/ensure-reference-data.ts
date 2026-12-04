import { connect } from "@/lib/db/connection";
import { CategoryModel } from "@/lib/db/models/category";
import { LocationModel } from "@/lib/db/models/location";
import { DEFAULT_CATEGORIES, DEFAULT_LOCATIONS } from "@/lib/db/reference-defaults";

let ensured: Promise<void> | null = null;

/**
 * Ensures the fixed reference collections exist. Categories/locations are
 * meant to be editable in Mongo, but an empty collection (fresh DB / new
 * deployment) breaks the complaint form and validation. This seeds the
 * defaults once per process when the collections are empty; it never
 * overwrites existing records (admins may have customized them).
 */
export async function ensureReferenceData(): Promise<void> {
  if (!ensured) {
    ensured = ensureReferenceDataOnce().catch((err) => {
      // Allow a retry on the next request if the DB was temporarily unreachable.
      ensured = null;
      throw err;
    });
  }
  return ensured;
}

async function ensureReferenceDataOnce(): Promise<void> {
  await connect();

  const [categoryCount, locationCount] = await Promise.all([
    CategoryModel.estimatedDocumentCount(),
    LocationModel.estimatedDocumentCount(),
  ]);

  if (categoryCount === 0) {
    await Promise.all(
      DEFAULT_CATEGORIES.map((cat) =>
        CategoryModel.updateOne(
          { systemType: cat.systemType },
          { $setOnInsert: cat },
          { upsert: true },
        ),
      ),
    );
  }

  if (locationCount === 0) {
    await Promise.all(
      DEFAULT_LOCATIONS.map((loc) =>
        LocationModel.updateOne(
          { name: loc.name },
          { $setOnInsert: loc },
          { upsert: true },
        ),
      ),
    );
  }
}
