/*
  Warnings:

  - Made the column `sscBoard` on table `admission_applications` required. This step will fail if there are existing NULL values in that column.
  - Made the column `sscYear` on table `admission_applications` required. This step will fail if there are existing NULL values in that column.
  - Made the column `sscGpa` on table `admission_applications` required. This step will fail if there are existing NULL values in that column.
  - Made the column `hscBoard` on table `admission_applications` required. This step will fail if there are existing NULL values in that column.
  - Made the column `hscYear` on table `admission_applications` required. This step will fail if there are existing NULL values in that column.
  - Made the column `hscGpa` on table `admission_applications` required. This step will fail if there are existing NULL values in that column.
  - Made the column `guardianOccupation` on table `admission_applications` required. This step will fail if there are existing NULL values in that column.
  - Made the column `presentAddress` on table `admission_applications` required. This step will fail if there are existing NULL values in that column.
  - Made the column `permanentAddress` on table `admission_applications` required. This step will fail if there are existing NULL values in that column.
  - Made the column `qualification` on table `instructor_profiles` required. This step will fail if there are existing NULL values in that column.
  - Made the column `resumePublicId` on table `instructor_profiles` required. This step will fail if there are existing NULL values in that column.
  - Made the column `resumeUrl` on table `instructor_profiles` required. This step will fail if there are existing NULL values in that column.

*/
-- AlterTable
ALTER TABLE "admission_applications" ALTER COLUMN "sscBoard" SET NOT NULL,
ALTER COLUMN "sscYear" SET NOT NULL,
ALTER COLUMN "sscGpa" SET NOT NULL,
ALTER COLUMN "hscBoard" SET NOT NULL,
ALTER COLUMN "hscYear" SET NOT NULL,
ALTER COLUMN "hscGpa" SET NOT NULL,
ALTER COLUMN "guardianOccupation" SET NOT NULL,
ALTER COLUMN "presentAddress" SET NOT NULL,
ALTER COLUMN "permanentAddress" SET NOT NULL;

-- AlterTable
ALTER TABLE "instructor_profiles" ALTER COLUMN "qualification" SET NOT NULL,
ALTER COLUMN "resumePublicId" SET NOT NULL,
ALTER COLUMN "resumeUrl" SET NOT NULL;
