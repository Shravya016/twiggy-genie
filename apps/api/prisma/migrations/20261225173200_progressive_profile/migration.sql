-- Progressive profile completion: preferences stay unknown until confirmed.
-- Existing rows keep their current values. Previously stored allergen lists,
-- including explicit empty lists, are treated as already confirmed.

ALTER TABLE "Profile" ALTER COLUMN "name" DROP NOT NULL;
ALTER TABLE "Profile" ALTER COLUMN "diet" DROP NOT NULL;
ALTER TABLE "Profile" ALTER COLUMN "city" DROP NOT NULL;

ALTER TABLE "Profile" ADD COLUMN "allergensConfirmed" BOOLEAN NOT NULL DEFAULT false;
UPDATE "Profile" SET "allergensConfirmed" = true;
ALTER TABLE "Profile" ALTER COLUMN "allergensConfirmed" SET DEFAULT false;
