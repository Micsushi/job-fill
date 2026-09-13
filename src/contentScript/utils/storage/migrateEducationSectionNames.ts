/**
 * For a short period of time, greenhouse react saved education sections as just the section number.
 * this would pose a problem of making it reusable in workday which has multiple types of repeating sections.
 * this migration converts any existing sections named "1" or "2" etc. to "education 1" etc..
 * 
 * it will only run once.
 */
const EDUCATION_MIGRATION_KEY = "educationMigrationCompleted_aee586a3-3230-4cb1-a841-0a7101983910"


async function migrationCompleted(): Promise<boolean> {
  const data = await chrome.storage.local.get(EDUCATION_MIGRATION_KEY)
  return !!data[EDUCATION_MIGRATION_KEY]
}

async function markMigrationAsCompleted() {
  await chrome.storage.local.set({[EDUCATION_MIGRATION_KEY]: true})
}

async function runMigration() {
  console.log("migrating education")
  const {answers1010} = await chrome.storage.local.get("answers1010")
  if (!answers1010) {
    return
  }

  const store = answers1010.store || []
  for (const item of store) {
    const record = Array.isArray(item) ? item[1] : item
    if (
      record &&
      typeof record.section === 'string' &&
      record.section.length === 1 &&
      /^\d$/.test(record.section)
    ) {
      record.section = 'education ' + record.section
    }
  }
  await chrome.storage.local.set({ answers1010 })
}

export const migrateEducation = async () => {
  if (!(await migrationCompleted())) {
    await runMigration()
    await markMigrationAsCompleted()
  }
}
